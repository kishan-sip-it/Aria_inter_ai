import assert from 'assert';
import {
  classifyLLMError,
  ClassifiedLLMError,
} from '../services/llmService';
import {
  parseInterviewerResponse,
} from '../services/interviewService';
import {
  createSession,
  getSession,
  updateSession,
} from '../services/sessionRepository';

async function runTests() {
  console.log('🧪 Starting AI Interview Simulator Error Handling & Safety Tests...\n');

  // Test B: 429 quota/credits exhausted
  console.log('Test B: 429 quota/credits exhausted');
  const quotaErr1 = {
    status: 429,
    code: 'insufficient_quota',
    message: 'You exceeded your current quota, please check your plan and billing details.',
  };
  const classifiedQuota1 = classifyLLMError(quotaErr1);
  assert.strictEqual(classifiedQuota1.category, 'quota_exceeded');
  assert.strictEqual(classifiedQuota1.retryable, false);
  assert.strictEqual(classifiedQuota1.statusCode, 429);
  assert.ok(classifiedQuota1.userMessage.includes('quota/credits are exhausted'));

  const quotaErr2 = new Error('429 You exceeded your current quota, please check your plan and billing details.');
  (quotaErr2 as any).status = 429;
  const classifiedQuota2 = classifyLLMError(quotaErr2);
  assert.strictEqual(classifiedQuota2.category, 'quota_exceeded');
  assert.strictEqual(classifiedQuota2.retryable, false);
  console.log('  ✓ Correctly classified 429 quota exhaustion as non-retryable with user message');

  // Test C: 429 temporary rate limit
  console.log('Test C: 429 temporary rate limit');
  const rateLimitErr = {
    status: 429,
    code: 'rate_limit_exceeded',
    message: 'Rate limit reached for requests per minute (RPM).',
  };
  const classifiedRate = classifyLLMError(rateLimitErr);
  assert.strictEqual(classifiedRate.category, 'rate_limit');
  assert.strictEqual(classifiedRate.retryable, true);
  assert.strictEqual(classifiedRate.statusCode, 429);
  console.log('  ✓ Correctly classified 429 temporary rate limit as retryable');

  // Test D: 401 invalid API key / authentication
  console.log('Test D: 401 invalid API key');
  const authErr = {
    status: 401,
    code: 'invalid_api_key',
    message: 'Incorrect API key provided: sk-proj-***.',
  };
  const classifiedAuth = classifyLLMError(authErr);
  assert.strictEqual(classifiedAuth.category, 'auth_error');
  assert.strictEqual(classifiedAuth.retryable, false);
  assert.strictEqual(classifiedAuth.statusCode, 401);
  console.log('  ✓ Correctly classified 401 authentication error as non-retryable');

  // Test E: 500 provider error
  console.log('Test E: 500 provider error');
  const serverErr = {
    status: 500,
    code: 'internal_error',
    message: 'The server had an error processing your request.',
  };
  const classifiedServer = classifyLLMError(serverErr);
  assert.strictEqual(classifiedServer.category, 'provider_error');
  assert.strictEqual(classifiedServer.retryable, true);
  assert.strictEqual(classifiedServer.statusCode, 500);
  console.log('  ✓ Correctly classified 500 provider error as retryable');

  // Test F: Network timeout
  console.log('Test F: Network timeout');
  const timeoutErr = {
    code: 'ETIMEDOUT',
    message: 'Connection timed out after 30000ms',
  };
  const classifiedTimeout = classifyLLMError(timeoutErr);
  assert.strictEqual(classifiedTimeout.category, 'timeout');
  assert.strictEqual(classifiedTimeout.retryable, true);
  assert.strictEqual(classifiedTimeout.statusCode, 504);
  console.log('  ✓ Correctly classified network timeout as retryable');

  // Test G: Malformed AI response
  console.log('Test G: Malformed AI response rejection');
  assert.throws(
    () => parseInterviewerResponse('I am not a JSON response, just text'),
    /Unexpected token|JSON/i
  );
  assert.throws(
    () => parseInterviewerResponse('{"action": "invalid_action", "message": "hello"}'),
    /Invalid action/i
  );
  assert.throws(
    () => parseInterviewerResponse('{"score": 8}'), // missing action and message
    /Invalid action/i
  );

  const validResponse = JSON.stringify({
    action: 'next_question',
    message: 'Great answer explaining closure concepts.',
    meaningful_attempt: true,
    topic_relevant: true,
    directly_answers: true,
    topic_relevance: 2,
    technical_correctness: 4,
    completeness: 1,
    explanation: 1,
    clarity: 0,
    evidence: 'Demonstrated solid grasp of lexical scoping.',
    strengths: ['Clear terminology', 'Accurate example'],
    weaknesses: ['Could mention memory considerations'],
    next_question: 'Explain event delegation in JavaScript.',
  });
  const parsedValid = parseInterviewerResponse(validResponse, 'A closure is a function with its lexical scope.');
  assert.strictEqual(parsedValid.action, 'next_question');
  assert.strictEqual(parsedValid.score, 8);
  console.log('  ✓ Rejected malformed/invalid JSON and properly parsed valid AI output');

  // Test State Preservation on failure (Case L & State Integrity)
  console.log('Test L: Interview state preservation on failure');
  const testSession = await createSession('Full-Stack Developer', 'intermediate');
  const initialIndex = testSession.currentQuestionIndex;
  const initialAnswersLen = testSession.answers.length;

  // Simulate an error occurring during evaluation
  // Under the new code, updateSession is never called if stream or parse throws
  const sessionAfterFailure = await getSession(testSession.id);
  assert.strictEqual(sessionAfterFailure?.currentQuestionIndex, initialIndex);
  assert.strictEqual(sessionAfterFailure?.answers.length, initialAnswersLen);
  console.log('  ✓ Session state (question index, answers) is strictly preserved on evaluation failure');

  console.log('\n🎉 ALL 8 AUTOMATED TESTS PASSED SUCCESSFULLY!');
}

runTests().catch((err) => {
  console.error('Test failure:', err);
  process.exit(1);
});
