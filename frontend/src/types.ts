export type Difficulty = 'beginner' | 'intermediate' | 'expert';

export type PredefinedJobRole =
  | 'Full-Stack Developer'
  | 'Frontend Developer'
  | 'Backend Developer'
  | 'AI/ML Engineer'
  | 'Software Engineer'
  | 'DevOps Engineer'
  | 'Data Engineer';

export type JobRole = PredefinedJobRole | (string & {});

export type InterviewAction = 'next_question' | 'follow_up' | 'finish';

export interface Question {
  id: string;
  text: string;
  order: number;
  topic?: string;
  skill?: string;
  difficulty?: Difficulty;
}

export interface FollowUp {
  question: string;
  answer: string;
  timedOut: boolean;
  score: number;
  strengths: string[];
  weaknesses: string[];
  reasoning_summary: string;
}

export interface Answer {
  questionId: string;
  questionText: string;
  answerText: string;
  timedOut: boolean;
  submittedAt: string;
  score: number;
  strengths: string[];
  weaknesses: string[];
  reasoning_summary: string;
  followUps: FollowUp[];
}

export interface QuestionScore {
  questionNumber: number;
  questionText: string;
  score: number;
  strengths: string[];
  weaknesses: string[];
  reasoning_summary: string;
  hasFollowUp: boolean;
}

export interface Scorecard {
  overallScore: number;
  totalQuestions: number;
  answeredQuestions: number;
  strengths: string[];
  improvementAreas: string[];
  summary: string;
  questionBreakdown: QuestionScore[];
  role: JobRole;
  difficulty: Difficulty;
  completedAt: string;
  attemptNumber: number;
}

export interface InterviewSession {
  id: string;
  role: JobRole;
  difficulty: Difficulty;
  jobDescription?: string;
  totalQuestions?: number;
  status: 'active' | 'completed' | 'abandoned';
  questions: Question[];
  answers: Answer[];
  currentQuestionIndex: number;
  currentFollowUpDepth: number;
  createdAt: string;
  completedAt?: string;
  scorecard?: Scorecard;
  attemptNumber: number;
  originalSessionId?: string;
}

export interface AnswerResponse {
  action: InterviewAction;
  message: string;
  score: number;
  reasoning_summary: string;
  strengths: string[];
  weaknesses: string[];
  next_question: string;
  currentQuestionIndex: number;
  scorecard?: Scorecard;
}

export interface AttemptSummary {
  id: string;
  attemptNumber: number;
  status: string;
  scorecard?: Scorecard;
  createdAt: string;
  completedAt?: string;
}

export type LLMErrorCategory =
  | 'quota_exceeded'
  | 'rate_limit'
  | 'auth_error'
  | 'provider_error'
  | 'timeout'
  | 'malformed_output'
  | 'network_error'
  | 'conflict'
  | 'unknown';

export interface AnswerError {
  category: LLMErrorCategory;
  message: string;
  retryable: boolean;
  status?: number;
}

