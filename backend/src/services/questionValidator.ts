import { CandidateQuestion, Difficulty, QuestionRubric } from '../types';

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  sanitized?: CandidateQuestion;
}

const VALID_DIFFICULTIES = new Set<Difficulty>(['beginner', 'intermediate', 'expert']);
const VALID_TYPES = new Set([
  'conceptual',
  'practical',
  'debugging',
  'scenario',
  'architecture',
  'tradeoff',
  'behavioral',
  'implementation',
  'system_design',
]);

/**
 * Validates that a generated candidate question conforms to schema,
 * contains substantive content, and includes a well-formed evaluation rubric.
 */
export function validateCandidateQuestion(raw: unknown): ValidationResult {
  const errors: string[] = [];

  if (typeof raw !== 'object' || raw === null) {
    return { valid: false, errors: ['Candidate question is not an object'] };
  }

  const obj = raw as Record<string, unknown>;

  // 1. Question text validation
  const text = typeof obj.text === 'string' ? obj.text.trim() : '';
  if (!text) {
    errors.push('Question text is required and cannot be empty');
  } else if (text.length < 15) {
    errors.push(`Question text is too short (${text.length} chars, min 15 chars)`);
  } else if (text.length > 600) {
    errors.push(`Question text is too long (${text.length} chars, max 600 chars)`);
  }

  // 2. Topic and Skill
  const topic = typeof obj.topic === 'string' ? obj.topic.trim() : '';
  if (!topic) errors.push('Topic is required');

  const skill = typeof obj.skill === 'string' ? obj.skill.trim() : '';
  if (!skill) errors.push('Skill is required');

  // 3. Difficulty
  let difficulty = typeof obj.difficulty === 'string' ? (obj.difficulty.toLowerCase().trim() as Difficulty) : 'intermediate';
  if (!VALID_DIFFICULTIES.has(difficulty)) {
    difficulty = 'intermediate';
  }

  // 4. Type
  let type = typeof obj.type === 'string' ? obj.type.toLowerCase().trim() : 'conceptual';
  if (!VALID_TYPES.has(type)) {
    type = 'conceptual';
  }

  const intent = typeof obj.intent === 'string' ? obj.intent.trim() : undefined;

  // 5. Rubric validation (CRITICAL: Every question must have its rubric)
  const rubricObj = (obj.rubric && typeof obj.rubric === 'object') ? (obj.rubric as Record<string, unknown>) : null;
  if (!rubricObj) {
    errors.push('Question must include an evaluation rubric');
  }

  const requiredConceptsRaw = rubricObj?.requiredConcepts || rubricObj?.required;
  const optionalConceptsRaw = rubricObj?.optionalConcepts || rubricObj?.optional;
  const majorMisconceptionsRaw = rubricObj?.majorMisconceptions;

  const requiredConcepts = Array.isArray(requiredConceptsRaw)
    ? requiredConceptsRaw.map(c => String(c).trim()).filter(c => c.length > 0)
    : [];

  const optionalConcepts = Array.isArray(optionalConceptsRaw)
    ? optionalConceptsRaw.map(c => String(c).trim()).filter(c => c.length > 0)
    : [];

  const majorMisconceptions = Array.isArray(majorMisconceptionsRaw)
    ? majorMisconceptionsRaw.map(m => String(m).trim()).filter(m => m.length > 0)
    : [];

  if (requiredConcepts.length === 0) {
    errors.push('Rubric must specify at least one required concept');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const sanitized: CandidateQuestion = {
    text,
    type,
    topic,
    skill,
    difficulty,
    intent,
    rubric: {
      requiredConcepts,
      optionalConcepts,
      majorMisconceptions,
    },
  };

  return { valid: true, errors: [], sanitized };
}
