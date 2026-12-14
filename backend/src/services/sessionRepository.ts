import {
  InterviewSession,
  JobRole,
  Difficulty,
  Answer,
  Scorecard,
  QuestionScore,
  ConversationMessage,
} from '../types';
import { v4 as uuidv4 } from 'uuid';
import { generateFirstInterviewQuestion, generateScorecardSummary } from './interviewService';
import { dbGet, dbSet, dbGetConversation, dbAppendConversation, dbFindFamily } from '../db';

export async function createSession(
  role: JobRole,
  difficulty: Difficulty,
  jobDescription?: string,
  totalQuestions = 6
): Promise<InterviewSession> {
  const id = uuidv4();
  const firstQuestion = await generateFirstInterviewQuestion(role, difficulty, jobDescription, totalQuestions);
  const now = new Date().toISOString();

  const session: InterviewSession = {
    id,
    role,
    difficulty,
    jobDescription,
    totalQuestions,
    status: 'active',
    questions: [firstQuestion],
    askedQuestions: [firstQuestion],
    answers: [],
    currentQuestionIndex: 0,
    currentFollowUpDepth: 0,
    createdAt: now,
    attemptNumber: 1,
  };

  await dbSet(session);
  return session;
}

export async function getSession(id: string): Promise<InterviewSession | null> {
  return dbGet(id);
}

export async function getConversationHistory(id: string): Promise<ConversationMessage[]> {
  return dbGetConversation(id);
}

export async function updateSession(id: string, updates: Partial<InterviewSession>): Promise<void> {
  const session = await dbGet(id);
  if (!session) return;
  const updated = { ...session, ...updates };
  await dbSet(updated);
}

export async function appendConversationMessage(id: string, message: ConversationMessage): Promise<void> {
  await dbAppendConversation(id, message);
}

export async function finalizeSession(sessionId: string): Promise<Scorecard> {
  const session = await getSession(sessionId);
  if (!session) throw new Error('Session not found');

  const questionBreakdown: QuestionScore[] = session.answers.map((answer: Answer, idx: number) => ({
    questionNumber: idx + 1,
    questionText: answer.questionText,
    score: answer.score,
    strengths: answer.strengths,
    weaknesses: answer.weaknesses,
    reasoning_summary: answer.reasoning_summary,
    hasFollowUp: answer.followUps.length > 0,
  }));

  const overallScore = questionBreakdown.length > 0
    ? Math.round(questionBreakdown.reduce((sum, q) => sum + q.score, 0) / questionBreakdown.length * 10) / 10
    : 0;

  const { strengths, improvementAreas, summary } = await generateScorecardSummary(
    session.role,
    session.difficulty,
    questionBreakdown.map(q => ({ questionText: q.questionText, score: q.score, reasoning_summary: q.reasoning_summary }))
  );

  const scorecard: Scorecard = {
    overallScore,
    totalQuestions: session.totalQuestions || session.questions.length,
    answeredQuestions: session.answers.length,
    strengths,
    improvementAreas,
    summary,
    questionBreakdown,
    role: session.role,
    difficulty: session.difficulty,
    completedAt: new Date().toISOString(),
    attemptNumber: session.attemptNumber,
  };

  await updateSession(sessionId, {
    status: 'completed',
    completedAt: new Date().toISOString(),
    scorecard,
  });

  return scorecard;
}

export async function createRetrySession(originalId: string): Promise<InterviewSession> {
  const original = await getSession(originalId);
  if (!original) throw new Error('Original session not found');

  const rootId = original.originalSessionId || originalId;

  const id = uuidv4();
  const now = new Date().toISOString();

  // Find latest attempt number for this root
  const allRelated = await dbFindFamily(rootId);
  const maxAttempt = Math.max(...allRelated.map(s => s.attemptNumber), 0);

  const session: InterviewSession = {
    id,
    role: original.role,
    difficulty: original.difficulty,
    jobDescription: original.jobDescription,
    totalQuestions: original.totalQuestions,
    status: 'active',
    questions: original.questions, // same question set for retry
    askedQuestions: [...(original.askedQuestions || original.questions)],
    answers: [],
    currentQuestionIndex: 0,
    currentFollowUpDepth: 0,
    createdAt: now,
    attemptNumber: maxAttempt + 1,
    originalSessionId: rootId,
  };

  await dbSet(session);
  return session;
}

export async function getAllAttempts(sessionId: string): Promise<InterviewSession[]> {
  const session = await getSession(sessionId);
  if (!session) return [];

  const rootId = session.originalSessionId || sessionId;

  const allRelated = await dbFindFamily(rootId);
  return allRelated.sort((a, b) => a.attemptNumber - b.attemptNumber);
}
