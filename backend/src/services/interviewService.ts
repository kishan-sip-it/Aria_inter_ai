import {
  JobRole,
  Difficulty,
  Question,
  QuestionRubric,
  ConversationMessage,
  InterviewerResponse,
  InterviewSession,
} from '../types';
import { chatCompletion } from './llmService';
import { validateEvaluationResponse, calculateFinalScore } from './evaluationService';
import {
  generateCandidateQuestions,
  QuestionGenerationContext,
} from './questionGenerator';
import { selectBestQuestion } from './questionSelector';

// ─── Dynamic Question Generation Pipeline ───────────────────────────

/**
 * Generates the first question of an interview dynamically via Groq.
 * NO static questions or hardcoded banks are used.
 */
export async function generateFirstInterviewQuestion(
  role: JobRole,
  difficulty: Difficulty,
  jobDescription?: string,
  totalQuestions = 6
): Promise<Question> {
  const ctx: QuestionGenerationContext = {
    jobRole: role,
    jobDescription,
    interviewDifficulty: difficulty,
    totalQuestions,
    questionNumber: 1,
    previousQuestions: [],
    topicsCovered: [],
    skillsCovered: [],
  };

  const candidates = await generateCandidateQuestions(ctx);
  const result = selectBestQuestion(candidates, ctx, []);
  return result.selectedQuestion;
}

/**
 * Generates the subsequent question dynamically based on interview progress,
 * covered topics/skills, and candidate performance.
 */
export async function generateNextInterviewQuestion(
  session: InterviewSession,
  lastAnswerContext?: {
    lastQuestionText?: string;
    lastAnswerText?: string;
    lastScore?: number;
  }
): Promise<Question> {
  const askedQuestions: Question[] = session.askedQuestions || session.questions || [];
  const topicsCovered: string[] = session.questions
    .map(q => q.topic)
    .filter((t): t is string => Boolean(t));
  const skillsCovered: string[] = session.questions
    .map(q => q.skill)
    .filter((s): s is string => Boolean(s));

  const answers = session.answers || [];
  const recentScores = answers.map(a => a.score);
  const averageScore = recentScores.length > 0
    ? recentScores.reduce((sum, s) => sum + s, 0) / recentScores.length
    : 5;

  const weaknesses = answers.flatMap(a => a.weaknesses || []).filter(Boolean);

  const ctx: QuestionGenerationContext = {
    jobRole: session.role,
    jobDescription: session.jobDescription,
    interviewDifficulty: session.difficulty,
    totalQuestions: session.totalQuestions || 6,
    questionNumber: session.questions.length + 1,
    previousQuestions: answers.map(a => ({
      text: a.questionText,
      score: a.score,
    })),
    topicsCovered,
    skillsCovered,
    candidatePerformance: {
      recentScores,
      averageScore,
      lastScore: lastAnswerContext?.lastScore,
      weaknesses,
    },
    currentAnswerContext: lastAnswerContext,
  };

  const candidates = await generateCandidateQuestions(ctx);
  const result = selectBestQuestion(candidates, ctx, askedQuestions);
  return result.selectedQuestion;
}

// ─── Evaluation System Prompt ───────────────────────────────────────

export function getSystemPrompt(role: JobRole, difficulty: Difficulty): string {
  return `You are "Aria", a professional technical interviewer conducting a ${difficulty}-level interview for a ${role} position.

BEHAVIOR RULES:
- Act as a real, experienced technical interviewer — professional, focused, and concise.
- You evaluate candidate answers objectively and ask targeted follow-up questions when needed.
- Never reveal ideal answers or coach the candidate during the interview.
- Do not ask multiple questions at once. Ask exactly one question per turn.
- Stay strictly within the ${role} domain at ${difficulty} difficulty.
- Adapt your question depth based on answer quality.
- Prioritize technical reasoning, depth, and clarity over keywords.

RESPONSE FORMAT:
You MUST respond with a valid JSON object following this EXACT schema:
{
  "action": "next_question" | "follow_up" | "finish",
  "message": "Your interviewer response to the candidate (acknowledgment + transition)",

  "meaningful_attempt": true/false,
  "topic_relevant": true/false,
  "directly_answers": true/false,

  "topic_relevance": <0-2>,
  "technical_correctness": <0-4>,
  "completeness": <0-2>,
  "explanation": <0-1>,
  "clarity": <0-1>,

  "required_concepts_covered": ["concept1", "concept2"],
  "required_concepts_missing": ["concept3"],
  "technical_misconceptions": [],

  "evidence": "Brief factual summary of what the candidate actually said.",
  "strengths": ["strength1"],
  "weaknesses": ["weakness1"],
  "next_question": "The next question to ask (empty string if action is 'finish')"
}

EVALUATION RULES — BE STRICT AND EVIDENCE-BASED:
- Evaluate ONLY the information actually present in the candidate's answer.
- Do NOT infer knowledge the candidate did not demonstrate.
- Do NOT award points because the candidate sounds confident.
- Do NOT award points for unrelated technically correct information.
- Do NOT inflate scores.
- A non-answer (e.g., "hello", "I don't know", filler) gets ALL dimensions = 0 and meaningful_attempt = false.
- A filler response gets ALL dimensions = 0.
- An answer on the wrong topic gets topic_relevant = false and topic_relevance = 0.

DIMENSION SCORING:
- topic_relevance (0-2): 0 = off-topic, 1 = tangentially related, 2 = directly on topic
- technical_correctness (0-4): 0 = wrong/absent, 1 = mostly wrong, 2 = partially correct, 3 = mostly correct, 4 = fully correct
- completeness (0-2): 0 = no required concepts, 1 = some covered, 2 = all/most covered
- explanation (0-1): 0 = no explanation (just listing/naming), 1 = explains reasoning
- clarity (0-1): 0 = unclear/confusing, 1 = clear and well-structured

CLASSIFICATION RULES:
- meaningful_attempt: Did the candidate make an actual attempt to answer? (false for greetings, filler, "I don't know")
- topic_relevant: Does the answer discuss the subject asked about? (false for unrelated correct info)
- directly_answers: Does the answer respond to what was specifically asked?

ACTION RULES:
- "next_question": Answer was adequate (total dimensions >= 6). Move to the next question.
- "follow_up": Answer was weak/incomplete (total dimensions < 6) OR you need to probe deeper.
- "finish": All questions have been asked and evaluated. Generate a closing message.

IMPORTANT:
- The "message" field is what the candidate sees. Keep it professional and concise.
- The "next_question" field contains the actual question text only (no preamble).
- Never fabricate evaluation criteria.
- Always validate that your JSON is well-formed before responding.`;
}

// ─── Build Evaluation Messages ───────────────────────────────────────

export function buildEvaluationMessages(
  role: JobRole,
  difficulty: Difficulty,
  conversationHistory: ConversationMessage[],
  currentQuestion: string,
  answer: string,
  isFollowUp: boolean,
  remainingQuestionsCount: number,
  rubric?: QuestionRubric,
): ConversationMessage[] {
  const systemPrompt = getSystemPrompt(role, difficulty);

  let rubricSection = '';
  const requiredList = rubric?.requiredConcepts || rubric?.required || [];
  const optionalList = rubric?.optionalConcepts || rubric?.optional || [];

  if (requiredList.length > 0) {
    rubricSection = `\n\nQUESTION-SPECIFIC RUBRIC:
Required concepts the candidate should cover:
${requiredList.map(c => `- ${c}`).join('\n')}
${optionalList.length > 0 ? `\nOptional/advanced concepts (do NOT penalize for missing these):
${optionalList.map(c => `- ${c}`).join('\n')}` : ''}
${rubric?.majorMisconceptions && rubric.majorMisconceptions.length > 0 ? `\nMajor misconceptions to watch out for:
${rubric.majorMisconceptions.map(m => `- ${m}`).join('\n')}` : ''}
\nEvaluate required_concepts_covered and required_concepts_missing based strictly on this rubric.`;
  }

  const userContent = `CURRENT QUESTION: "${currentQuestion}"

CANDIDATE ANSWER: "${answer || '[No answer provided — candidate did not respond within the time limit]'}"

IS_FOLLOW_UP: ${isFollowUp}
REMAINING QUESTIONS AFTER THIS: ${remainingQuestionsCount}
${rubricSection}
${remainingQuestionsCount === 0 ? 'This is the LAST question. Set action to "finish" after evaluating.' : ''}
${isFollowUp ? 'This is a follow-up question. If the answer is still weak, you may ask one more follow-up, otherwise proceed to the next question.' : ''}

Evaluate the answer and respond with the required JSON. Be strict and evidence-based.`;

  const trimmedHistory = conversationHistory.slice(-6);

  return [
    { role: 'system', content: systemPrompt },
    ...trimmedHistory,
    { role: 'user', content: userContent },
  ];
}

// ─── Parse and Score Interviewer Response ────────────────────────────

export function parseInterviewerResponse(
  raw: string,
  answer = '',
  rubric?: QuestionRubric,
  questionText?: string
): InterviewerResponse {
  let jsonStr = raw.trim();

  // Remove markdown code fences if present
  const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    jsonStr = fenceMatch[1].trim();
  }

  // Find JSON object boundaries
  const startIdx = jsonStr.indexOf('{');
  const endIdx = jsonStr.lastIndexOf('}');
  if (startIdx !== -1 && endIdx !== -1) {
    jsonStr = jsonStr.substring(startIdx, endIdx + 1);
  }

  const parsed = JSON.parse(jsonStr);

  // Validate action field
  if (!parsed.action || !['next_question', 'follow_up', 'finish'].includes(parsed.action)) {
    throw new Error(`Invalid action: ${parsed.action}`);
  }
  if (typeof parsed.message !== 'string') throw new Error('Missing message field');
  if (typeof parsed.next_question !== 'string') parsed.next_question = '';

  // Validate evaluation dimensions via backend
  const evaluation = validateEvaluationResponse(parsed);

  // Calculate score deterministically in backend
  const finalScore = calculateFinalScore(evaluation, answer, rubric, questionText);

  // Dev logging
  if (process.env.NODE_ENV !== 'production') {
    console.log('[Evaluation]', {
      meaningful_attempt: evaluation.meaningful_attempt,
      topic_relevant: evaluation.topic_relevant,
      directly_answers: evaluation.directly_answers,
      dimensions: {
        topic_relevance: evaluation.topic_relevance,
        technical_correctness: evaluation.technical_correctness,
        completeness: evaluation.completeness,
        explanation: evaluation.explanation,
        clarity: evaluation.clarity,
      },
      required_covered: evaluation.required_concepts_covered,
      required_missing: evaluation.required_concepts_missing,
      misconceptions: evaluation.technical_misconceptions,
      final_score: finalScore,
    });
  }

  return {
    action: parsed.action,
    message: parsed.message,
    score: finalScore,
    reasoning_summary: evaluation.evidence || '',
    strengths: evaluation.strengths,
    weaknesses: evaluation.weaknesses,
    next_question: parsed.next_question,
  };
}

// ─── Scorecard Summary ───────────────────────────────────────────────

export async function generateScorecardSummary(
  role: JobRole,
  difficulty: Difficulty,
  questionBreakdown: Array<{ questionText: string; score: number; reasoning_summary: string }>
): Promise<{ strengths: string[]; improvementAreas: string[]; summary: string }> {
  try {
    const prompt = `You are generating a final scorecard summary for a ${difficulty}-level ${role} technical interview.

Question scores:
${questionBreakdown.map((q, i) => `Q${i + 1}: "${q.questionText}" — Score: ${q.score}/10 — ${q.reasoning_summary}`).join('\n')}

Generate a JSON object with:
{
  "strengths": ["top 3 overall strengths shown across the interview"],
  "improvementAreas": ["top 3 areas to improve"],
  "summary": "2-3 sentence professional summary of the candidate's overall performance"
}`;

    const result = await chatCompletion(
      [{ role: 'user', content: prompt }],
      true
    );

    const parsed = JSON.parse(result);
    return {
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
      improvementAreas: Array.isArray(parsed.improvementAreas) ? parsed.improvementAreas : [],
      summary: parsed.summary || '',
    };
  } catch {
    return {
      strengths: ['Completed all interview questions across the session'],
      improvementAreas: ['Review individual question breakdown for detailed feedback'],
      summary: `Completed the ${difficulty} ${role} interview session.`,
    };
  }
}
