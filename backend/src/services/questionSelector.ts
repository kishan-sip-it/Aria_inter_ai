import { v4 as uuidv4 } from 'uuid';
import { CandidateQuestion, Question, QuestionRubric } from '../types';
import { validateCandidateQuestion } from './questionValidator';
import { checkDuplicate, normalizeQuestion, hashQuestion } from './questionDeduplicator';
import { QuestionGenerationContext } from './questionGenerator';

export interface SelectionResult {
  selectedQuestion: Question;
  acceptedCandidatesCount: number;
  rejectedCandidatesCount: number;
  rejectionReasons: string[];
}

/**
 * Selects the optimal candidate question from a batch of generated candidates.
 * 1. Validates schema and rubric
 * 2. Enforces exact and semantic deduplication against previously asked questions
 * 3. Evaluates topic diversity, skill coverage, and candidate performance progression
 */
export function selectBestQuestion(
  candidates: CandidateQuestion[],
  ctx: QuestionGenerationContext,
  askedQuestions: Question[]
): SelectionResult {
  const validCandidates: CandidateQuestion[] = [];
  const rejectionReasons: string[] = [];

  for (const raw of candidates) {
    // 1. Validation
    const val = validateCandidateQuestion(raw);
    if (!val.valid || !val.sanitized) {
      rejectionReasons.push(`Validation failed: ${val.errors.join(', ')}`);
      continue;
    }

    const candidate = val.sanitized;

    // 2. Exact & Semantic Deduplication
    const dup = checkDuplicate(candidate.text, askedQuestions);
    if (dup.isDuplicate) {
      rejectionReasons.push(`Duplicate rejected (${dup.type}): ${dup.reason} -> "${dup.matchedQuestion || candidate.text}"`);
      continue;
    }

    validCandidates.push(candidate);
  }

  if (validCandidates.length === 0) {
    throw new Error(`All candidate questions were rejected: ${rejectionReasons.join(' | ')}`);
  }

  // 3. Scoring candidates for best selection
  let bestCandidate = validCandidates[0];
  let highestScore = -Infinity;

  const topicsCoveredSet = new Set(ctx.topicsCovered.map(t => t.toLowerCase().trim()));
  const skillsCoveredSet = new Set(ctx.skillsCovered.map(s => s.toLowerCase().trim()));

  for (const candidate of validCandidates) {
    let score = 0;

    // Topic novelty: reward topics not yet covered (+10)
    const candTopic = candidate.topic.toLowerCase().trim();
    if (!topicsCoveredSet.has(candTopic)) {
      score += 10;
    }

    // Skill diversity: reward skills not yet covered (+5)
    const candSkill = candidate.skill.toLowerCase().trim();
    if (!skillsCoveredSet.has(candSkill)) {
      score += 5;
    }

    // Performance adaptation
    const perf = ctx.candidatePerformance;
    if (perf) {
      if (perf.averageScore >= 7 && (candidate.difficulty === 'expert' || candidate.difficulty === 'intermediate')) {
        score += 3; // encourage deeper questions for strong performance
      } else if (perf.averageScore < 4 && candidate.difficulty === 'beginner') {
        score += 3; // encourage foundational questions if candidate struggled
      }
    }

    if (score > highestScore) {
      highestScore = score;
      bestCandidate = candidate;
    }
  }

  const rubric: QuestionRubric = {
    required: bestCandidate.rubric.requiredConcepts,
    optional: bestCandidate.rubric.optionalConcepts || [],
    requiredConcepts: bestCandidate.rubric.requiredConcepts,
    optionalConcepts: bestCandidate.rubric.optionalConcepts || [],
    majorMisconceptions: bestCandidate.rubric.majorMisconceptions || [],
  };

  const selectedQuestion: Question = {
    id: uuidv4(),
    text: bestCandidate.text,
    order: ctx.questionNumber,
    topic: bestCandidate.topic,
    skill: bestCandidate.skill,
    difficulty: bestCandidate.difficulty,
    type: bestCandidate.type,
    intent: bestCandidate.intent,
    rubric,
    normalizedText: normalizeQuestion(bestCandidate.text),
    hash: hashQuestion(bestCandidate.text),
    askedAt: new Date().toISOString(),
  };

  return {
    selectedQuestion,
    acceptedCandidatesCount: validCandidates.length,
    rejectedCandidatesCount: rejectionReasons.length,
    rejectionReasons,
  };
}
