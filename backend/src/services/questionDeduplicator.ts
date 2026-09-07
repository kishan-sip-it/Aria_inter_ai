import crypto from 'crypto';
import { Question } from '../types';

// Common English question stop words to filter out when assessing core question semantics
const STOP_WORDS = new Set([
  'what', 'is', 'are', 'was', 'were', 'the', 'a', 'an', 'and', 'or', 'of', 'in',
  'on', 'at', 'to', 'for', 'with', 'about', 'by', 'from', 'how', 'does', 'do',
  'did', 'can', 'you', 'explain', 'describe', 'tell', 'me', 'please', 'briefly',
  'walk', 'through', 'give', 'example', 'examples', 'work', 'works', 'difference',
  'between', 'when', 'would', 'why', 'use', 'using', 'used', 'understand',
]);

/**
 * Normalizes question text by trimming, converting to lowercase,
 * removing punctuation, and collapsing multiple whitespace characters.
 */
export function normalizeQuestion(text: string): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?"'’`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Produces a deterministic SHA-256 hash of the normalized question text.
 */
export function hashQuestion(text: string): string {
  const norm = normalizeQuestion(text);
  return crypto.createHash('sha256').update(norm).digest('hex');
}

/**
 * Extracts meaningful content tokens (filtering out stop words and short tokens).
 */
export function extractContentTokens(text: string): string[] {
  const norm = normalizeQuestion(text);
  return norm
    .split(' ')
    .map(w => w.trim())
    .filter(w => w.length > 1 && !STOP_WORDS.has(w));
}

/**
 * Extracts character or word bigrams for granular similarity check.
 */
export function extractWordBigrams(tokens: string[]): string[] {
  if (tokens.length < 2) return tokens;
  const bigrams: string[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    bigrams.push(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return bigrams;
}

/**
 * Calculates Jaccard similarity between two token sets.
 * J(A, B) = |A ∩ B| / |A ∪ B|
 */
export function calculateJaccardSimilarity(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 && tokensB.length === 0) return 1.0;
  if (tokensA.length === 0 || tokensB.length === 0) return 0.0;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);

  let intersectionCount = 0;
  for (const token of setA) {
    if (setB.has(token)) intersectionCount++;
  }

  const unionCount = setA.size + setB.size - intersectionCount;
  return unionCount === 0 ? 0 : intersectionCount / unionCount;
}

/**
 * Calculates Dice coefficient for bigrams:
 * Dice = 2 * |A ∩ B| / (|A| + |B|)
 */
export function calculateDiceSimilarity(itemsA: string[], itemsB: string[]): number {
  if (itemsA.length === 0 && itemsB.length === 0) return 1.0;
  if (itemsA.length === 0 || itemsB.length === 0) return 0.0;

  const setB = new Set(itemsB);
  let intersectionCount = 0;
  for (const item of itemsA) {
    if (setB.has(item)) intersectionCount++;
  }

  return (2 * intersectionCount) / (itemsA.length + itemsB.length);
}

export interface DuplicateCheckResult {
  isDuplicate: boolean;
  type?: 'exact' | 'semantic';
  reason?: string;
  matchedQuestion?: string;
  similarityScore?: number;
}

/**
 * Thresholds for semantic similarity:
 * - JACCARD_THRESHOLD: 0.60 (overlap of core content keywords)
 * - DICE_THRESHOLD: 0.65 (overlap of consecutive phrase bigrams)
 */
export const JACCARD_SIMILARITY_THRESHOLD = 0.60;
export const DICE_SIMILARITY_THRESHOLD = 0.65;

/**
 * Checks whether a candidate question is an exact or semantic duplicate
 * of any question in the provided history.
 */
export function checkDuplicate(
  candidateText: string,
  askedQuestions: Question[],
  jaccardThreshold = JACCARD_SIMILARITY_THRESHOLD,
  diceThreshold = DICE_SIMILARITY_THRESHOLD
): DuplicateCheckResult {
  const normCandidate = normalizeQuestion(candidateText);
  const candidateHash = hashQuestion(candidateText);
  const candidateTokens = extractContentTokens(candidateText);
  const candidateBigrams = extractWordBigrams(candidateTokens);

  if (!normCandidate) {
    return { isDuplicate: true, type: 'exact', reason: 'Empty candidate question' };
  }

  for (const asked of askedQuestions) {
    const askedNorm = asked.normalizedText || normalizeQuestion(asked.text);
    const askedHash = asked.hash || hashQuestion(asked.text);

    // 1. Exact string / hash match
    if (normCandidate === askedNorm || candidateHash === askedHash) {
      return {
        isDuplicate: true,
        type: 'exact',
        reason: 'Identical normalized question text or hash',
        matchedQuestion: asked.text,
        similarityScore: 1.0,
      };
    }

    // 2. Semantic lexical similarity match
    const askedTokens = extractContentTokens(asked.text);
    const askedBigrams = extractWordBigrams(askedTokens);

    const jaccard = calculateJaccardSimilarity(candidateTokens, askedTokens);
    const dice = calculateDiceSimilarity(candidateBigrams, askedBigrams);

    if (jaccard >= jaccardThreshold || dice >= diceThreshold) {
      return {
        isDuplicate: true,
        type: 'semantic',
        reason: `Semantic similarity exceeds threshold (Jaccard: ${jaccard.toFixed(2)} >= ${jaccardThreshold}, Dice: ${dice.toFixed(2)} >= ${diceThreshold})`,
        matchedQuestion: asked.text,
        similarityScore: Math.max(jaccard, dice),
      };
    }
  }

  return { isDuplicate: false };
}
