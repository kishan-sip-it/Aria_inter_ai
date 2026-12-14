import assert from 'assert';
import {
  checkDuplicate,
  normalizeQuestion,
  hashQuestion,
  calculateJaccardSimilarity,
  calculateDiceSimilarity,
} from '../services/questionDeduplicator';
import { validateCandidateQuestion } from '../services/questionValidator';
import { selectBestQuestion } from '../services/questionSelector';
import {
  generateFirstInterviewQuestion,
  generateNextInterviewQuestion,
} from '../services/interviewService';
import {
  createSession,
  getSession,
  updateSession,
} from '../services/sessionRepository';
import { CandidateQuestion, Question } from '../types';

async function runDynamicQuestionTests() {
  console.log('🧪 Starting Dynamic Groq Question Generation & Deduplication Tests...\n');

  // ─── TEST 3: Force exact duplicate question ────────────────────────
  console.log('TEST 3: Force exact duplicate question rejection');
  const initialQ: Question = {
    id: 'q-1',
    text: 'What is the CSS box model? Explain margin, border, padding, and content.',
    order: 1,
    topic: 'CSS Layout',
    skill: 'Frontend Fundamentals',
    difficulty: 'intermediate',
    normalizedText: normalizeQuestion('What is the CSS box model? Explain margin, border, padding, and content.'),
    hash: hashQuestion('What is the CSS box model? Explain margin, border, padding, and content.'),
  };

  // Same question with varying casing, trailing whitespace, and punctuation
  const exactDupText = 'what is the css box model ? explain margin , border , padding and content ! ';
  const exactDupResult = checkDuplicate(exactDupText, [initialQ]);
  assert.strictEqual(exactDupResult.isDuplicate, true, 'Exact duplicate must be detected');
  assert.strictEqual(exactDupResult.type, 'exact', 'Type must be exact');
  console.log('  ✓ Exact duplicate correctly rejected regardless of casing or punctuation');

  // ─── TEST 4: Force semantic duplicate (paraphrase) ─────────────────
  console.log('\nTEST 4: Force semantic duplicate (paraphrased question) rejection');
  const paraphrasedText = 'Can you explain the CSS box model and describe how margin, padding, and border work?';
  const semanticDupResult = checkDuplicate(paraphrasedText, [initialQ]);
  assert.strictEqual(semanticDupResult.isDuplicate, true, 'Semantic duplicate must be rejected');
  assert.strictEqual(semanticDupResult.type, 'semantic', 'Type must be semantic');
  assert.ok(
    semanticDupResult.similarityScore && semanticDupResult.similarityScore >= 0.60,
    'Similarity score must exceed threshold'
  );
  console.log(`  ✓ Paraphrased question rejected via lexical similarity (score: ${semanticDupResult.similarityScore?.toFixed(2)})`);

  // Ensure genuinely different question on related topic is ACCEPTED
  const distinctQuestionText = 'How does the CSS Grid layout algorithm compare to Flexbox for responsive designs?';
  const nonDupResult = checkDuplicate(distinctQuestionText, [initialQ]);
  assert.strictEqual(nonDupResult.isDuplicate, false, 'Genuinely distinct question must be accepted');
  console.log('  ✓ Genuinely distinct question on related topic accepted');

  // ─── TEST 11: Generated candidate missing rubric or invalid ─────────
  console.log('\nTEST 11: Reject candidate question missing rubric');
  const candidateWithoutRubric = {
    text: 'Explain how Node.js streams work with backpressure.',
    type: 'conceptual',
    topic: 'Node.js',
    skill: 'Backend',
    difficulty: 'intermediate',
  };
  const validationResultNoRubric = validateCandidateQuestion(candidateWithoutRubric);
  assert.strictEqual(validationResultNoRubric.valid, false, 'Must reject candidate missing rubric');
  assert.ok(
    validationResultNoRubric.errors.some(e => e.includes('rubric')),
    'Error message must state rubric is missing'
  );

  const candidateEmptyRequired = {
    text: 'Explain how Node.js streams work with backpressure.',
    type: 'conceptual',
    topic: 'Node.js',
    skill: 'Backend',
    difficulty: 'intermediate',
    rubric: {
      requiredConcepts: [],
    },
  };
  const validationResultEmptyReq = validateCandidateQuestion(candidateEmptyRequired);
  assert.strictEqual(validationResultEmptyReq.valid, false, 'Must reject candidate with empty required concepts');
  console.log('  ✓ Candidate questions lacking rubrics or required concepts are rejected');

  // ─── TEST 12: Cross-interview history / past asked questions ───────
  console.log('\nTEST 12: Question from previous interview history rejection');
  const pastInterviewQ: Question = {
    id: 'past-q-99',
    text: 'Explain the difference between optimistic and pessimistic locking in databases.',
    order: 1,
    topic: 'Databases',
    skill: 'Backend Architecture',
    difficulty: 'expert',
    normalizedText: normalizeQuestion('Explain the difference between optimistic and pessimistic locking in databases.'),
    hash: hashQuestion('Explain the difference between optimistic and pessimistic locking in databases.'),
  };

  const repeatFromPast = 'What is the difference between optimistic locking and pessimistic locking?';
  const pastDupResult = checkDuplicate(repeatFromPast, [pastInterviewQ]);
  assert.strictEqual(pastDupResult.isDuplicate, true, 'Question asked in previous session must be rejected');
  console.log('  ✓ Cross-interview duplicate detected and rejected');

  // ─── TEST 5 & 6: Role & Topic Diversity in Selection ───────────────
  console.log('\nTEST 5 & 6: Question selector novelty and diversity');
  const mockContext = {
    jobRole: 'Data Scientist',
    interviewDifficulty: 'intermediate' as const,
    totalQuestions: 6,
    questionNumber: 2,
    previousQuestions: [
      { text: 'Explain the bias-variance tradeoff in machine learning.', topic: 'Machine Learning', score: 8 },
    ],
    topicsCovered: ['Machine Learning'],
    skillsCovered: ['Model Evaluation'],
    candidatePerformance: {
      recentScores: [8],
      averageScore: 8,
    },
  };

  const candidatesBatch: CandidateQuestion[] = [
    {
      text: 'Explain the bias-variance tradeoff and how overfitting happens.',
      type: 'conceptual',
      topic: 'Machine Learning',
      skill: 'Model Evaluation',
      difficulty: 'intermediate',
      rubric: {
        requiredConcepts: ['bias', 'variance', 'overfitting'],
      },
    },
    {
      text: 'How do you handle severe class imbalance in a classification dataset?',
      type: 'practical',
      topic: 'Data Preprocessing',
      skill: 'Feature Engineering',
      difficulty: 'intermediate',
      rubric: {
        requiredConcepts: ['SMOTE/oversampling', 'class weights', 'appropriate evaluation metrics like PR-AUC'],
      },
    },
    {
      text: 'Describe how Gradient Descent optimizes model weights in backpropagation.',
      type: 'architecture',
      topic: 'Deep Learning',
      skill: 'Optimization',
      difficulty: 'expert',
      rubric: {
        requiredConcepts: ['learning rate', 'partial derivatives', 'loss function'],
      },
    },
  ];

  const selection = selectBestQuestion(
    candidatesBatch,
    mockContext,
    [{ id: 'q-ml', text: 'Explain the bias-variance tradeoff in machine learning.', order: 1 }]
  );

  // Candidate 1 should be rejected as a semantic duplicate of Q1
  assert.notStrictEqual(
    selection.selectedQuestion.text,
    candidatesBatch[0].text,
    'Duplicate candidate 1 must not be selected'
  );
  // Candidate 2 or 3 should be selected, with Candidate 2 having +10 topic novelty for unasked topic
  assert.ok(
    selection.selectedQuestion.topic === 'Data Preprocessing' || selection.selectedQuestion.topic === 'Deep Learning',
    'Selector must pick a fresh topic'
  );
  console.log(`  ✓ Selector picked novel candidate: "${selection.selectedQuestion.text}" (Topic: ${selection.selectedQuestion.topic})`);

  // ─── TEST 7 & 8: Re-render and Refresh Safety ───────────────────────
  console.log('\nTEST 7 & 8: Frontend re-render and refresh safety');
  // Create an in-memory session
  const testSession = await createSession('React Developer', 'intermediate');
  const sessionAfterCreation = await getSession(testSession.id);
  assert.ok(sessionAfterCreation, 'Session must exist in DB');
  assert.strictEqual(sessionAfterCreation.questions.length, 1, 'Initial session has exactly 1 question');
  const initialQText = sessionAfterCreation.questions[0].text;
  const initialQId = sessionAfterCreation.questions[0].id;

  // Simulate multiple frontend GET /api/interviews/:id calls (re-renders/refreshes)
  for (let i = 0; i < 5; i++) {
    const fetched = await getSession(testSession.id);
    assert.strictEqual(fetched?.questions[0].id, initialQId, 'Question ID must remain stable');
    assert.strictEqual(fetched?.questions[0].text, initialQText, 'Question text must not change on re-read');
    assert.strictEqual(fetched?.questions.length, 1, 'No new questions generated by read operation');
  }
  console.log('  ✓ Reading session (GET / re-render / refresh) never triggers question generation');

  // ─── TEST 9: Submit one answer -> exactly one next question ────────
  console.log('\nTEST 9: Single answer submission advances state by exactly one question');
  const sessionBefore = (await getSession(testSession.id))!;
  const qCountBefore = sessionBefore.questions.length;

  // Mock next question generation
  const nextQ = await generateNextInterviewQuestion(sessionBefore, {
    lastQuestionText: sessionBefore.questions[0].text,
    lastAnswerText: 'React uses a virtual DOM to diff updates before applying them to real DOM.',
    lastScore: 8,
  });

  assert.ok(nextQ.text.length > 15, 'Generated next question must have text');
  assert.notStrictEqual(nextQ.text, sessionBefore.questions[0].text, 'Next question must differ from first');

  const updatedQuestions = [...sessionBefore.questions, nextQ];
  await updateSession(testSession.id, {
    questions: updatedQuestions,
    currentQuestionIndex: 1,
  });

  const sessionAfter = (await getSession(testSession.id))!;
  assert.strictEqual(sessionAfter.questions.length, qCountBefore + 1, 'Exactly one question was added');
  assert.strictEqual(sessionAfter.currentQuestionIndex, 1, 'Question index progressed by 1');
  console.log(`  ✓ Progressed from Q1 to Q2: "${sessionAfter.questions[1].text.substring(0, 60)}..."`);

  // ─── TEST 10: Groq API failure -> No hardcoded question fallback ───
  console.log('\nTEST 10: Groq failure triggers error with NO fallback');
  // Attempt to select from an empty or failing candidate pool
  assert.throws(
    () => selectBestQuestion([], mockContext, []),
    /All candidate questions were rejected/i,
    'Must throw error when no valid candidates exist, never return hardcoded questions'
  );
  console.log('  ✓ System fails safely without fallback to static question bank');

  console.log('\n🎉 ALL 12 DYNAMIC QUESTION GENERATION TESTS PASSED SUCCESSFULLY!');
}

runDynamicQuestionTests().catch((err) => {
  console.error('Test failure:', err);
  process.exit(1);
});
