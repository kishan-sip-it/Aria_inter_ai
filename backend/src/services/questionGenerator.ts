import { chatCompletion } from './llmService';
import { CandidateQuestion, Difficulty, JobRole, Question } from '../types';

export interface QuestionGenerationContext {
  jobRole: JobRole;
  jobDescription?: string;
  seniority?: string;
  experienceYears?: number;
  interviewType?: string;
  interviewDifficulty: Difficulty;
  totalQuestions: number;
  questionNumber: number;
  previousQuestions: Array<{ text: string; topic?: string; score?: number }>;
  topicsCovered: string[];
  skillsCovered: string[];
  candidatePerformance?: {
    recentScores: number[];
    averageScore: number;
    lastScore?: number;
    weaknesses?: string[];
  };
  currentAnswerContext?: {
    lastQuestionText?: string;
    lastAnswerText?: string;
    lastScore?: number;
  };
}

export interface GeneratedQuestionBatch {
  questions: CandidateQuestion[];
  skillsDerived?: Array<{ name: string; importance: string; topics: string[] }>;
}

/**
 * Builds the system prompt for dynamic question generation.
 */
function buildGenerationSystemPrompt(): string {
  return `You are an expert technical interviewer.
You must respond ONLY with a valid JSON object. The JSON object must have a "questions" key containing an array of 3 distinct candidate technical interview questions.

CRITICAL INSTRUCTIONS:
- You are formulating interview questions, NOT writing solutions or code files.
- DO NOT output python, javascript, or code scripts.
- Your entire output MUST be a single parseable JSON object starting with '{' and ending with '}'.
- Do not repeat or paraphrase previously asked questions under ANY circumstances.
- Do not ask questions outside the role's relevant domain unless the job description specifically requires them.
- Infer relevant skills, topics, and technologies dynamically from the job role and job description.
- Prefer practical, technically meaningful questions, architecture/scenario questions, and debugging over surface trivia.
- Adapt question difficulty to candidate seniority and previous performance.
- EVERY question MUST include a question-specific evaluation rubric containing:
   - "requiredConcepts": array of strings (concepts the candidate must cover).
   - "optionalConcepts": array of strings (advanced details).
   - "majorMisconceptions": array of strings (common mistakes).

JSON SCHEMA:
{
  "questions": [
    {
      "text": "Interview question string",
      "type": "conceptual",
      "topic": "Core topic name",
      "skill": "Skill area",
      "difficulty": "intermediate",
      "intent": "What this tests",
      "rubric": {
        "requiredConcepts": ["concept1", "concept2"],
        "optionalConcepts": ["advanced1"],
        "majorMisconceptions": ["misconception1"]
      }
    }
  ]
}`;
}

/**
 * Builds the runtime user prompt injecting interview context.
 */
function buildGenerationUserPrompt(ctx: QuestionGenerationContext): string {
  const parts: string[] = [];

  parts.push(`JOB ROLE: ${ctx.jobRole}`);
  if (ctx.jobDescription && ctx.jobDescription.trim()) {
    parts.push(`JOB DESCRIPTION: ${ctx.jobDescription.trim()}`);
  }
  parts.push(`SENIORITY / TARGET LEVEL: ${ctx.seniority || ctx.interviewDifficulty}`);
  parts.push(`INTERVIEW DIFFICULTY: ${ctx.interviewDifficulty}`);
  parts.push(`INTERVIEW PROGRESS: Question ${ctx.questionNumber} of ${ctx.totalQuestions}`);

  if (ctx.topicsCovered.length > 0) {
    parts.push(`TOPICS ALREADY COVERED: ${ctx.topicsCovered.join(', ')}`);
  }
  if (ctx.skillsCovered.length > 0) {
    parts.push(`SKILLS ALREADY TESTED: ${ctx.skillsCovered.join(', ')}`);
  }

  if (ctx.previousQuestions.length > 0) {
    parts.push(`PREVIOUS QUESTIONS ASKED (DO NOT REPEAT OR PARAPHRASE ANY OF THESE):`);
    ctx.previousQuestions.slice(-10).forEach((q, idx) => {
      parts.push(`  ${idx + 1}. "${q.text}" (Topic: ${q.topic || 'General'}, Score: ${q.score ?? 'N/A'}/10)`);
    });
  }

  if (ctx.candidatePerformance) {
    parts.push(`RECENT CANDIDATE PERFORMANCE:`);
    parts.push(`  Average Score: ${ctx.candidatePerformance.averageScore.toFixed(1)}/10`);
    if (ctx.candidatePerformance.lastScore !== undefined) {
      parts.push(`  Last Score: ${ctx.candidatePerformance.lastScore}/10`);
    }
    if (ctx.candidatePerformance.weaknesses && ctx.candidatePerformance.weaknesses.length > 0) {
      parts.push(`  Recent Weaknesses: ${ctx.candidatePerformance.weaknesses.slice(0, 3).join('; ')}`);
    }
  }

  parts.push(`\nGenerate 3 candidate questions for question #${ctx.questionNumber} with rubrics. Return ONLY the JSON object. Do not output python code or conversational text.`);

  return parts.join('\n');
}

/**
 * Calls Groq to generate a batch of candidate questions for the given context.
 * Performs safe retry on JSON parsing failures, but does NOT fall back to static questions.
 */
export async function generateCandidateQuestions(
  ctx: QuestionGenerationContext,
  maxAttempts = 3
): Promise<CandidateQuestion[]> {
  const systemPrompt = buildGenerationSystemPrompt();
  const userPrompt = buildGenerationUserPrompt(ctx);

  const messages = [
    { role: 'system' as const, content: systemPrompt },
    { role: 'user' as const, content: userPrompt },
  ];

  let lastErrorMessage = 'Unknown error';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const raw = await chatCompletion(messages, true, 0.7);

      let clean = raw.trim();
      // Strip markdown fences of any language tag
      clean = clean.replace(/```[a-zA-Z0-9_-]*\s*/g, '').replace(/```\s*/g, '').trim();

      const startIdx = clean.indexOf('{');
      const endIdx = clean.lastIndexOf('}');
      if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
        clean = clean.substring(startIdx, endIdx + 1);
      } else {
        throw new Error('No valid JSON object delimiters found in model output');
      }

      const parsed = JSON.parse(clean);
      const list = Array.isArray(parsed.questions) ? parsed.questions : Array.isArray(parsed) ? parsed : [];

      if (list.length > 0) {
        return list;
      }
      throw new Error('Groq returned empty questions array');
    } catch (err: any) {
      // No AI key: retrying cannot help, so fail fast with the friendly message.
      if (err?.category === 'ai_disabled') throw err;
      lastErrorMessage = err?.devMessage || err?.userMessage || err?.message || String(err);
      console.warn(`[QuestionGenerator] Attempt ${attempt}/${maxAttempts} failed:`, lastErrorMessage);
      if (attempt < maxAttempts) {
        await new Promise(r => setTimeout(r, 1200));
      }
    }
  }

  // Explicit failure: DO NOT fall back to hardcoded question bank
  throw new Error(`Dynamic question generation failed via Groq: ${lastErrorMessage}`);
}
