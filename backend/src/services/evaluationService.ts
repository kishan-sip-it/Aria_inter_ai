import { EvaluationDimensions, QuestionRubric } from '../types';

// ─── Non-Answer Detection ────────────────────────────────────────────

const NON_ANSWER_EXACT = new Set([
  'hello', 'hi', 'hey', 'hii', 'hiii', 'yo', 'sup',
  'ok', 'okay', 'ok.', 'okay.',
  'thanks', 'thank you', 'thankyou', 'thx', 'ty',
  'test', 'testing', 'asdf', 'qwerty', 'aaa', 'bbb', 'abc', 'xyz',
  'yes', 'no', 'yeah', 'yep', 'nope', 'nah',
  'idk', 'idc', 'lol', 'lmao', 'bruh', 'hmm', 'hmmm',
  'i don\'t know', 'i dont know', 'no idea', 'not sure', 'no clue',
  'i have no idea', 'i am not sure', 'i\'m not sure',
  'pass', 'skip', 'next', 'nothing', 'none', 'n/a', 'na',
  'good question', 'interesting question', 'nice question',
  '...', '..', '.', '-', '--', '?', '??', '!', '!!',
]);

function normalize(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[.!?,;:]+$/g, '')   // strip trailing punctuation
    .replace(/\s+/g, ' ')          // collapse whitespace
    .trim();
}

export function isClearlyNonAnswer(answer: string): boolean {
  if (!answer || !answer.trim()) return true;

  const norm = normalize(answer);
  if (!norm) return true;

  // Exact match against known filler
  if (NON_ANSWER_EXACT.has(norm)) return true;

  // Very short + no technical substance (fewer than 3 words, under 15 chars)
  const words = norm.split(' ').filter(w => w.length > 0);
  if (words.length <= 2 && norm.length < 15) {
    // Allow short but technical answers like "O(n)" or "TCP/IP"
    const hasTechnicalChars = /[(){}[\]\/\\<>=+*^|&~#@$%0-9]/.test(norm);
    if (!hasTechnicalChars) return true;
  }

  // All same character repeated
  if (/^(.)\1*$/.test(norm.replace(/\s/g, ''))) return true;

  return false;
}

// ─── LLM Output Validation ──────────────────────────────────────────

function clampInt(val: unknown, min: number, max: number): number {
  const n = Number(val);
  if (isNaN(n)) return 0;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function toBool(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') return val.toLowerCase() === 'true';
  return false;
}

function toStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter(v => typeof v === 'string');
}

export function validateEvaluationResponse(raw: unknown): EvaluationDimensions {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Evaluation response is not an object');
  }

  const obj = raw as Record<string, unknown>;

  return {
    meaningful_attempt: toBool(obj.meaningful_attempt),
    topic_relevant: toBool(obj.topic_relevant),
    directly_answers: toBool(obj.directly_answers),
    topic_relevance: clampInt(obj.topic_relevance, 0, 2),
    technical_correctness: clampInt(obj.technical_correctness, 0, 4),
    completeness: clampInt(obj.completeness, 0, 2),
    explanation: clampInt(obj.explanation, 0, 1),
    clarity: clampInt(obj.clarity, 0, 1),
    required_concepts_covered: toStringArray(obj.required_concepts_covered),
    required_concepts_missing: toStringArray(obj.required_concepts_missing),
    technical_misconceptions: toStringArray(obj.technical_misconceptions),
    evidence: typeof obj.evidence === 'string' ? obj.evidence : '',
    strengths: toStringArray(obj.strengths),
    weaknesses: toStringArray(obj.weaknesses),
  };
}

// ─── Deterministic Score Calculation ────────────────────────────────

export function calculateFinalScore(
  evaluation: EvaluationDimensions,
  answer: string,
  rubric?: QuestionRubric,
  questionText?: string,
): number {
  // Hard zero: deterministic non-answer
  if (isClearlyNonAnswer(answer)) return 0;

  // Hard zero: LLM classified as not meaningful or not relevant
  if (!evaluation.meaningful_attempt) return 0;
  if (!evaluation.topic_relevant) return 0;

  // Base score from 5 dimensions
  let score =
    evaluation.topic_relevance +
    evaluation.technical_correctness +
    evaluation.completeness +
    evaluation.explanation +
    evaluation.clarity;

  // ─── Score Caps ────────────────────────────────────────────────

  // Cap A: Major technical misconception → max 4
  if (evaluation.technical_misconceptions.length > 0) {
    score = Math.min(score, 4);
  }

  // Cap B: Missing major required concepts → max 7
  if (rubric && rubric.required.length > 0) {
    const missingCount = evaluation.required_concepts_missing.length;
    const totalRequired = rubric.required.length;
    const coverageRatio = (totalRequired - missingCount) / totalRequired;

    if (coverageRatio < 0.5) {
      // Missing more than half of required concepts → max 5
      score = Math.min(score, 5);
    } else if (missingCount > 0) {
      // Missing some required concepts → max 7
      score = Math.min(score, 7);
    }
  }

  // Cap C: No explanation when question asks for it → max 4
  if (questionText) {
    const qLower = questionText.toLowerCase();
    const asksForExplanation = /\bexplain\b|\bdescribe\b|\bwalk.*through\b|\bhow does\b|\bwhy\b/.test(qLower);
    if (asksForExplanation && evaluation.explanation === 0) {
      score = Math.min(score, 4);
    }
  }

  // Cap D: Shallow — only lists/mentions concepts without explanation → max 5
  // Detected when: explanation=0, completeness>0, topic_relevance>0
  if (evaluation.explanation === 0 && evaluation.completeness > 0 && evaluation.topic_relevance > 0) {
    score = Math.min(score, 5);
  }

  // Cap E: Not directly answering → max 3
  if (!evaluation.directly_answers) {
    score = Math.min(score, 3);
  }

  return Math.max(0, Math.min(10, Math.round(score)));
}

// ─── Build Non-Answer Response ───────────────────────────────────────

export function buildNonAnswerResponse() {
  return {
    score: 0,
    reasoning_summary: 'No meaningful answer was provided.',
    strengths: [] as string[],
    weaknesses: ['No attempt to answer the question'],
    evaluation: {
      meaningful_attempt: false,
      topic_relevant: false,
      directly_answers: false,
      topic_relevance: 0,
      technical_correctness: 0,
      completeness: 0,
      explanation: 0,
      clarity: 0,
      required_concepts_covered: [],
      required_concepts_missing: [],
      technical_misconceptions: [],
      evidence: 'The candidate did not provide a meaningful response.',
      strengths: [],
      weaknesses: ['No attempt to answer the question'],
    } as EvaluationDimensions,
  };
}
