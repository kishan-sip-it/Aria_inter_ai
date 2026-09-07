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

export type QuestionType =
  | 'conceptual'
  | 'practical'
  | 'debugging'
  | 'scenario'
  | 'architecture'
  | 'tradeoff'
  | 'behavioral'
  | string;

export interface QuestionRubric {
  required: string[];
  optional: string[];
  requiredConcepts?: string[];
  optionalConcepts?: string[];
  majorMisconceptions?: string[];
}

export interface CandidateQuestion {
  text: string;
  type: QuestionType;
  topic: string;
  skill: string;
  difficulty: Difficulty;
  intent?: string;
  rubric: {
    requiredConcepts: string[];
    optionalConcepts?: string[];
    majorMisconceptions?: string[];
  };
}

export interface SkillMapItem {
  name: string;
  importance: 'high' | 'medium' | 'low' | string;
  topics: string[];
}

export interface QuestionCoveragePlan {
  topics: Array<{
    topic: string;
    importance: number;
    targetQuestions: number;
    questionsAsked: number;
  }>;
}

export interface EvaluationDimensions {
  meaningful_attempt: boolean;
  topic_relevant: boolean;
  directly_answers: boolean;
  topic_relevance: number;       // 0–2
  technical_correctness: number; // 0–4
  completeness: number;          // 0–2
  explanation: number;           // 0–1
  clarity: number;               // 0–1
  required_concepts_covered: string[];
  required_concepts_missing: string[];
  technical_misconceptions: string[];
  evidence: string;
  strengths: string[];
  weaknesses: string[];
}

export interface InterviewerResponse {
  action: InterviewAction;
  message: string;
  score: number;
  reasoning_summary: string;
  strengths: string[];
  weaknesses: string[];
  next_question: string;
}

export interface Question {
  id: string;
  text: string;
  order: number;
  topic?: string;
  skill?: string;
  difficulty?: Difficulty;
  type?: QuestionType;
  intent?: string;
  rubric?: QuestionRubric;
  normalizedText?: string;
  hash?: string;
  askedAt?: string;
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

export interface FollowUp {
  question: string;
  answer: string;
  timedOut: boolean;
  score: number;
  strengths: string[];
  weaknesses: string[];
  reasoning_summary: string;
}

export type InterviewStatus = 'active' | 'completed' | 'abandoned';

export interface InterviewSession {
  id: string;
  role: JobRole;
  difficulty: Difficulty;
  jobDescription?: string;
  totalQuestions?: number;
  status: InterviewStatus;
  questions: Question[];
  askedQuestions?: Question[];
  answers: Answer[];
  currentQuestionIndex: number;
  currentFollowUpDepth: number;
  createdAt: string;
  completedAt?: string;
  scorecard?: Scorecard;
  attemptNumber: number;
  originalSessionId?: string;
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

export interface QuestionScore {
  questionNumber: number;
  questionText: string;
  score: number;
  strengths: string[];
  weaknesses: string[];
  reasoning_summary: string;
  hasFollowUp: boolean;
}

export interface ConversationMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}
