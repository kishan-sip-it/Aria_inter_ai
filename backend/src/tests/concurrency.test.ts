process.env.NODE_ENV = 'test';

import assert from 'assert';
import http from 'http';
import app from '../index';
import { activeSessionLocks } from '../routes/interviews';
import { createSession } from '../services/sessionRepository';

function makeRequest(
  port: number,
  method: string,
  path: string,
  data?: unknown
): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const payload = data ? JSON.stringify(data) : '';
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve({ statusCode: res.statusCode || 0, body }));
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runConcurrencyTest() {
  console.log('🧪 Testing In-Process Concurrency Lock & Duplicate Submission Prevention...\n');

  // Start in-process server on an ephemeral port (0)
  const server = app.listen(0);
  const address = server.address() as { port: number };
  const port = address.port;
  console.log('  Ephemeral test server listening on port:', port);

  // 1. Create a session
  const session = await createSession('Software Engineer', 'beginner');
  console.log('  Created test session:', session.id);

  // 2. Simulate an active evaluation in-flight for this session
  activeSessionLocks.add(session.id);
  console.log('  Simulated active lock for session:', session.id);

  // 3. Attempt a submission while lock is active
  const answerPayload = {
    answer: 'Concurrent test answer during active evaluation',
    timedOut: false,
    isFollowUp: false,
    questionText: session.questions[0].text,
  };

  const resBlocked = await makeRequest(port, 'POST', `/api/interviews/${session.id}/answer`, answerPayload);
  console.log('  Blocked submission response status:', resBlocked.statusCode);
  console.log('  Blocked submission response body:', resBlocked.body.trim());

  assert.strictEqual(resBlocked.statusCode, 409, 'Expected submission to be rejected with 409 Conflict');
  assert.ok(
    resBlocked.body.includes('An evaluation is already in progress'),
    'Expected conflict error message'
  );
  console.log('  ✓ Verified 409 Conflict correctly returned when submission attempted during active evaluation');

  // 4. Release lock (simulating evaluation completed)
  activeSessionLocks.delete(session.id);
  console.log('  Released lock for session:', session.id);

  server.close();
  console.log('\n🎉 IN-PROCESS CONCURRENCY & LOCK TEST PASSED SUCCESSFULLY!');
}

runConcurrencyTest().catch((err) => {
  console.error('Concurrency test failure:', err);
  process.exit(1);
});
