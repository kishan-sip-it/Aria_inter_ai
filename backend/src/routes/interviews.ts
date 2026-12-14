import { Router, Request, Response, RequestHandler } from 'express';
import { z } from 'zod';
import {
  createSession,
  getSession,
  updateSession,
  appendConversationMessage,
  getConversationHistory,
  finalizeSession,
  createRetrySession,
  getAllAttempts,
} from '../services/sessionRepository';
import {
  buildEvaluationMessages,
  parseInterviewerResponse,
  generateNextInterviewQuestion,
} from '../services/interviewService';
import {
  streamChatCompletion,
  ClassifiedLLMError,
  classifyLLMError,
  logLLMError,
} from '../services/llmService';
import { isClearlyNonAnswer, buildNonAnswerResponse } from '../services/evaluationService';
import { generatePDF } from '../services/pdfService';
import { Answer, FollowUp } from '../types';

const router = Router();

// Express 4 does not catch rejected promises from async handlers.
// Forward them to the global error handler instead of leaving the request hanging.
for (const method of ['get', 'post'] as const) {
  const original = router[method].bind(router) as (path: string, ...handlers: RequestHandler[]) => Router;
  (router as unknown as Record<string, unknown>)[method] = (path: string, ...handlers: RequestHandler[]) =>
    original(
      path,
      ...handlers.map(
        (h): RequestHandler => (req, res, next) => Promise.resolve(h(req, res, next)).catch(next),
      ),
    );
}

// In-memory concurrency lock to guarantee at-most-one active evaluation request per session
export const activeSessionLocks = new Set<string>();

// POST /api/interviews — create session with first question dynamically generated
router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const schema = z.object({
      role: z.string().min(1),
      difficulty: z.enum(['beginner', 'intermediate', 'expert']),
      jobDescription: z.string().optional(),
      totalQuestions: z.number().int().min(1).max(20).optional().default(6),
    });
    const { role, difficulty, jobDescription, totalQuestions } = schema.parse(req.body);
    const session = await createSession(role, difficulty, jobDescription, totalQuestions);

    res.json({
      id: session.id,
      role: session.role,
      difficulty: session.difficulty,
      jobDescription: session.jobDescription,
      totalQuestions: session.totalQuestions,
      questions: session.questions,
      currentQuestionIndex: session.currentQuestionIndex,
      status: session.status,
      attemptNumber: session.attemptNumber,
    });
  } catch (err: unknown) {
    const classified = classifyLLMError(err);
    logLLMError(classified);
    res.status(classified.statusCode || 400).json({
      error: classified.userMessage || (err instanceof Error ? err.message : 'Failed to create interview session'),
      category: classified.category,
      retryable: classified.retryable,
    });
  }
});

// GET /api/interviews/:id — get session (PURE READ: Never triggers question generation)
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  const session = await getSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json(session);
});

// POST /api/interviews/:id/answer — submit answer (streaming SSE)
router.post('/:id/answer', async (req: Request, res: Response): Promise<void> => {
  const sessionId = req.params.id;

  // 1. Concurrency check: guarantee at most one active submission per session
  if (activeSessionLocks.has(sessionId)) {
    res.status(409).json({
      error: 'An evaluation is already in progress for this session. Please wait for it to complete.',
      category: 'conflict',
      retryable: false,
    });
    return;
  }
  activeSessionLocks.add(sessionId);

  const releaseLock = () => {
    activeSessionLocks.delete(sessionId);
  };

  req.on('close', releaseLock);

  const session = await getSession(sessionId);
  if (!session) {
    releaseLock();
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  if (session.status !== 'active') {
    releaseLock();
    res.status(400).json({ error: 'Interview is not active' });
    return;
  }

  const schema = z.object({
    answer: z.string(),
    timedOut: z.boolean().optional().default(false),
    isFollowUp: z.boolean().optional().default(false),
    questionText: z.string().min(1),
  });

  let body: z.infer<typeof schema>;
  try {
    body = schema.parse(req.body);
  } catch (err) {
    releaseLock();
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid request' });
    return;
  }

  const { answer, timedOut, isFollowUp, questionText } = body;
  const currentSession = (await getSession(sessionId))!;
  const totalQuestions = currentSession.totalQuestions || 6;

  // Rubric comes directly from the generated question
  const currentQ = currentSession.questions[currentSession.currentQuestionIndex];
  const rubric = currentQ?.rubric;

  // ─── Non-answer short-circuit: skip LLM evaluation call ───────────
  if (isClearlyNonAnswer(answer)) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const nonAnswer = buildNonAnswerResponse();
    const isLastQuestion = (currentSession.currentQuestionIndex + 1) >= totalQuestions;
    let action = isLastQuestion ? 'finish' : 'next_question';

    let nextQuestion = '';
    let newIndex = currentSession.currentQuestionIndex;
    const updatedQuestions = [...currentSession.questions];
    const updatedAsked = [...(currentSession.askedQuestions || currentSession.questions)];

    if (action === 'next_question') {
      try {
        const nextQ = await generateNextInterviewQuestion(currentSession, {
          lastQuestionText: questionText,
          lastAnswerText: answer,
          lastScore: 0,
        });
        updatedQuestions.push(nextQ);
        updatedAsked.push(nextQ);
        newIndex = updatedQuestions.length - 1;
        nextQuestion = nextQ.text;
      } catch (genErr) {
        console.error('Failed to generate next question on non-answer:', genErr);
        const classified = classifyLLMError(genErr);
        sendEvent('error', {
          category: classified.category,
          message: classified.userMessage,
          retryable: true,
        });
        res.end();
        releaseLock();
        return;
      }
    }

    // Update session state
    const answers: Answer[] = [...currentSession.answers];
    if (isFollowUp) {
      if (answers.length > 0) {
        const lastAnswer = answers[answers.length - 1];
        const followUp: FollowUp = {
          question: questionText,
          answer: answer,
          timedOut: timedOut,
          score: 0,
          strengths: [],
          weaknesses: nonAnswer.weaknesses,
          reasoning_summary: nonAnswer.reasoning_summary,
        };
        lastAnswer.followUps.push(followUp);
      }
    } else {
      const newAnswer: Answer = {
        questionId: currentQ?.id || '',
        questionText,
        answerText: answer,
        timedOut,
        submittedAt: new Date().toISOString(),
        score: 0,
        strengths: [],
        weaknesses: nonAnswer.weaknesses,
        reasoning_summary: nonAnswer.reasoning_summary,
        followUps: [],
      };
      answers.push(newAnswer);
    }

    await updateSession(sessionId, {
      questions: updatedQuestions,
      askedQuestions: updatedAsked,
      answers,
      currentQuestionIndex: newIndex,
      currentFollowUpDepth: 0,
    });

    let scorecard = undefined;
    if (action === 'finish' || newIndex >= totalQuestions) {
      try {
        scorecard = await finalizeSession(sessionId);
      } catch (e) {
        console.error('Error finalizing session:', e);
      }
    }

    sendEvent('done', {
      action,
      message: nonAnswer.reasoning_summary,
      score: 0,
      reasoning_summary: nonAnswer.reasoning_summary,
      strengths: [],
      weaknesses: nonAnswer.weaknesses,
      next_question: nextQuestion,
      currentQuestionIndex: newIndex,
      scorecard,
      debug: process.env.NODE_ENV !== 'production' ? {
        provider: 'groq',
        questionGeneratedByAI: true,
        previousQuestionCount: updatedQuestions.length,
      } : undefined,
    });
    res.end();
    releaseLock();
    return;
  }

  // ─── Normal LLM evaluation path ────────────────────────────────
  const conversationHistory = await getConversationHistory(sessionId);
  const remainingAfterThis = Math.max(0, totalQuestions - (currentSession.currentQuestionIndex + 1));

  const messages = buildEvaluationMessages(
    currentSession.role,
    currentSession.difficulty,
    conversationHistory,
    questionText,
    answer,
    isFollowUp,
    remainingAfterThis,
    rubric,
  );

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (event: string, data: unknown) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  let fullResponse = '';

  try {
    await streamChatCompletion(
      messages,
      (chunk) => {
        fullResponse += chunk;
        sendEvent('chunk', { text: chunk });
      },
      async (fullText) => {
        try {
          // Parse and score with backend-deterministic calculation
          const parsed = parseInterviewerResponse(fullText, answer, rubric, questionText);

          // Append to conversation history
          await appendConversationMessage(sessionId, {
            role: 'user',
            content: `Question: "${questionText}"\nAnswer: "${answer || '[no answer]'}"`,
          });
          await appendConversationMessage(sessionId, {
            role: 'assistant',
            content: fullText,
          });

          const freshSession = (await getSession(sessionId))!;
          const answers: Answer[] = [...freshSession.answers];

          if (isFollowUp) {
            if (answers.length > 0) {
              const lastAnswer = answers[answers.length - 1];
              const followUp: FollowUp = {
                question: questionText,
                answer: answer,
                timedOut: timedOut,
                score: parsed.score,
                strengths: parsed.strengths,
                weaknesses: parsed.weaknesses,
                reasoning_summary: parsed.reasoning_summary,
              };
              lastAnswer.followUps.push(followUp);
            }
          } else {
            const newAnswer: Answer = {
              questionId: freshSession.questions[freshSession.currentQuestionIndex]?.id || '',
              questionText,
              answerText: answer,
              timedOut,
              submittedAt: new Date().toISOString(),
              score: parsed.score,
              strengths: parsed.strengths,
              weaknesses: parsed.weaknesses,
              reasoning_summary: parsed.reasoning_summary,
              followUps: [],
            };
            answers.push(newAnswer);
          }

          let newIndex = freshSession.currentQuestionIndex;
          let newFollowUpDepth = freshSession.currentFollowUpDepth;
          const updatedQuestions = [...freshSession.questions];
          const updatedAsked = [...(freshSession.askedQuestions || freshSession.questions)];

          if (parsed.action === 'next_question') {
            if ((freshSession.currentQuestionIndex + 1) >= totalQuestions) {
              // Interview complete
              parsed.action = 'finish';
              parsed.next_question = '';
            } else {
              // Generate dynamic next question via Groq
              const nextQ = await generateNextInterviewQuestion(freshSession, {
                lastQuestionText: questionText,
                lastAnswerText: answer,
                lastScore: parsed.score,
              });
              updatedQuestions.push(nextQ);
              updatedAsked.push(nextQ);
              newIndex = updatedQuestions.length - 1;
              parsed.next_question = nextQ.text;
              newFollowUpDepth = 0;
            }
          } else if (parsed.action === 'follow_up') {
            newFollowUpDepth = freshSession.currentFollowUpDepth + 1;
          }

          await updateSession(sessionId, {
            questions: updatedQuestions,
            askedQuestions: updatedAsked,
            answers,
            currentQuestionIndex: newIndex,
            currentFollowUpDepth: newFollowUpDepth,
          });

          let scorecard = undefined;
          if (parsed.action === 'finish' || newIndex >= totalQuestions) {
            try {
              scorecard = await finalizeSession(sessionId);
            } catch (e) {
              console.error('Error finalizing session:', e);
            }
          }

          sendEvent('done', {
            action: parsed.action,
            message: parsed.message,
            score: parsed.score,
            reasoning_summary: parsed.reasoning_summary,
            strengths: parsed.strengths,
            weaknesses: parsed.weaknesses,
            next_question: parsed.next_question,
            currentQuestionIndex: newIndex,
            scorecard,
            debug: process.env.NODE_ENV !== 'production' ? {
              provider: 'groq',
              questionGeneratedByAI: true,
              previousQuestionCount: updatedQuestions.length,
            } : undefined,
          });
          res.end();
        } catch (parseErr) {
          const malformedInfo: ClassifiedLLMError = {
            category: 'malformed_output',
            statusCode: 422,
            retryable: true,
            userMessage:
              'The AI returned an unparseable or invalid evaluation. The question state has been preserved. Please try submitting again.',
            devMessage: parseErr instanceof Error ? parseErr.message : 'Evaluation failure',
          };
          logLLMError(malformedInfo);
          sendEvent('error', {
            category: malformedInfo.category,
            message: malformedInfo.userMessage,
            retryable: malformedInfo.retryable,
            status: malformedInfo.statusCode,
          });
          res.end();
        } finally {
          releaseLock();
        }
      },
      (errInfo: ClassifiedLLMError) => {
        sendEvent('error', {
          category: errInfo.category,
          message: errInfo.userMessage,
          retryable: errInfo.retryable,
          status: errInfo.statusCode,
        });
        res.end();
        releaseLock();
      },
      0.1, // Low temperature for consistent evaluation
    );
  } catch (err: unknown) {
    const classified = classifyLLMError(err);
    logLLMError(classified);
    sendEvent('error', {
      category: classified.category,
      message: classified.userMessage,
      retryable: classified.retryable,
      status: classified.statusCode,
    });
    res.end();
    releaseLock();
  }
});

// GET /api/interviews/:id/scorecard
router.get('/:id/scorecard', async (req: Request, res: Response): Promise<void> => {
  const session = await getSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }

  if (session.scorecard) {
    res.json(session.scorecard);
    return;
  }

  try {
    const scorecard = await finalizeSession(req.params.id);
    res.json(scorecard);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate scorecard' });
  }
});

// GET /api/interviews/:id/transcript
router.get('/:id/transcript', async (req: Request, res: Response): Promise<void> => {
  const session = await getSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }

  const transcript = {
    sessionId: session.id,
    role: session.role,
    difficulty: session.difficulty,
    jobDescription: session.jobDescription,
    attemptNumber: session.attemptNumber,
    createdAt: session.createdAt,
    completedAt: session.completedAt,
    questions: session.questions,
    answers: session.answers,
    scorecard: session.scorecard,
  };

  res.json(transcript);
});

// GET /api/interviews/:id/pdf
router.get('/:id/pdf', async (req: Request, res: Response): Promise<void> => {
  const session = await getSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }

  try {
    generatePDF(session, res);
  } catch (err) {
    console.error('PDF generation error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'PDF generation failed' });
    }
  }
});

// POST /api/interviews/:id/retry
router.post('/:id/retry', async (req: Request, res: Response): Promise<void> => {
  try {
    const newSession = await createRetrySession(req.params.id);
    res.json({
      id: newSession.id,
      role: newSession.role,
      difficulty: newSession.difficulty,
      questions: newSession.questions,
      currentQuestionIndex: newSession.currentQuestionIndex,
      status: newSession.status,
      attemptNumber: newSession.attemptNumber,
      originalSessionId: newSession.originalSessionId,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create retry session' });
  }
});

// GET /api/interviews/:id/attempts
router.get('/:id/attempts', async (req: Request, res: Response): Promise<void> => {
  const attempts = await getAllAttempts(req.params.id);
  if (!attempts.length) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json(
    attempts.map((a) => ({
      id: a.id,
      attemptNumber: a.attemptNumber,
      status: a.status,
      scorecard: a.scorecard,
      createdAt: a.createdAt,
      completedAt: a.completedAt,
    }))
  );
});

export default router;
