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
import { dbGet, dbSet, dbGetConversation, dbAppendConversation, dbFind } from '../db';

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

  dbSet(session);
  return session;
}

export function getSession(id: string): InterviewSession | null {
  return dbGet(id);
}

export function getConversationHistory(id: string): ConversationMessage[] {
  return dbGetConversation(id);
}

export function updateSession(id: string, updates: Partial<InterviewSession>): void {
  const session = dbGet(id);
  if (!session) return;
  const updated = { ...session, ...updates };
  dbSet(updated);
}

export function appendConversationMessage(id: string, message: ConversationMessage): void {
  dbAppendConversation(id, message);
}

export async function finalizeSession(sessionId: string): Promise<Scorecard> {
  const session = getSession(sessionId);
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

  updateSession(sessionId, {
    status: 'completed',
    completedAt: new Date().toISOString(),
    scorecard,
  });

  return scorecard;
}

export function createRetrySession(originalId: string): InterviewSession {
  const original = getSession(originalId);
  if (!original) throw new Error('Original session not found');

  const rootId = original.originalSessionId || originalId;

  const id = uuidv4();
  const now = new Date().toISOString();

  // Find latest attempt number for this root
  const allRelated = dbFind(s => s.id === rootId || s.originalSessionId === rootId);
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

  dbSet(session);
  return session;
}

export function getAllAttempts(sessionId: string): InterviewSession[] {
  const session = getSession(sessionId);
  if (!session) return [];

  const rootId = session.originalSessionId || sessionId;

  const allRelated = dbFind(s => s.id === rootId || s.originalSessionId === rootId);
  return allRelated.sort((a, b) => a.attemptNumber - b.attemptNumber);
}
