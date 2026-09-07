import axios from 'axios';
import { InterviewSession, Scorecard, AttemptSummary, JobRole, Difficulty } from './types';

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
});

export async function createInterview(role: JobRole, difficulty: Difficulty, jobDescription?: string): Promise<InterviewSession> {
  const res = await api.post('/interviews', { role, difficulty, jobDescription });
  return res.data;
}

export async function getInterview(id: string): Promise<InterviewSession> {
  const res = await api.get(`/interviews/${id}`);
  return res.data;
}

export async function getScorecard(id: string): Promise<Scorecard> {
  const res = await api.get(`/interviews/${id}/scorecard`);
  return res.data;
}

export async function retryInterview(id: string): Promise<InterviewSession> {
  const res = await api.post(`/interviews/${id}/retry`);
  return res.data;
}

export async function getAttempts(id: string): Promise<AttemptSummary[]> {
  const res = await api.get(`/interviews/${id}/attempts`);
  return res.data;
}

export function checkHealth(): Promise<{ status: string; apiKeyConfigured: boolean }> {
  return api.get('/health').then(r => r.data);
}

/**
 * Stream an answer submission over SSE.
 * Returns an AbortController to cancel the stream.
 */
export function submitAnswerStream(
  sessionId: string,
  payload: {
    answer: string;
    timedOut: boolean;
    isFollowUp: boolean;
    questionText: string;
  },
  onChunk: (text: string) => void,
  onDone: (result: import('./types').AnswerResponse) => void,
  onError: (message: string) => void
): () => void {
  const controller = new AbortController();

  fetch(`/api/interviews/${sessionId}/answer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: controller.signal,
  }).then(async (res) => {
    if (!res.ok) {
      const data = await res.json().catch(() => ({ error: 'Server error' }));
      onError(data.error || `Server error: ${res.status}`);
      return;
    }
    if (!res.body) { onError('No response body'); return; }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('event: ')) continue;
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (!data) continue;
          try {
            const parsed = JSON.parse(data);
            // Check which event this is from the previous line
            if (parsed.text !== undefined) {
              onChunk(parsed.text);
            } else if (parsed.action !== undefined) {
              onDone(parsed as import('./types').AnswerResponse);
            } else if (parsed.message !== undefined && parsed.action === undefined) {
              onError(parsed.message);
            }
          } catch {
            // ignore parse errors for partial chunks
          }
        }
      }
    }
  }).catch((err: Error) => {
    if (err.name !== 'AbortError') {
      onError(err.message || 'Network error');
    }
  });

  return () => controller.abort();
}

/**
 * Better SSE parser that tracks event types and structured errors
 */
export function submitAnswerStreamV2(
  sessionId: string,
  payload: {
    answer: string;
    timedOut: boolean;
    isFollowUp: boolean;
    questionText: string;
  },
  onChunk: (text: string) => void,
  onDone: (result: import('./types').AnswerResponse) => void,
  onError: (error: import('./types').AnswerError) => void
): () => void {
  const controller = new AbortController();

  fetch(`/api/interviews/${sessionId}/answer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: controller.signal,
  })
    .then(async (res) => {
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: `Server error: ${res.status}` }));
        onError({
          category: data.category || (res.status === 429 ? 'rate_limit' : res.status === 409 ? 'conflict' : 'unknown'),
          message: data.error || data.message || `Server error: ${res.status}`,
          retryable: data.retryable ?? (res.status !== 409 && res.status !== 401 && res.status !== 403),
          status: res.status,
        });
        return;
      }
      if (!res.body) {
        onError({
          category: 'unknown',
          message: 'No response body received from server.',
          retryable: true,
        });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        // Parse SSE events
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const part of parts) {
          const lines = part.split('\n');
          let eventType = '';
          let dataStr = '';

          for (const line of lines) {
            if (line.startsWith('event: ')) eventType = line.slice(7).trim();
            if (line.startsWith('data: ')) dataStr = line.slice(6).trim();
          }

          if (!dataStr) continue;
          try {
            const parsed = JSON.parse(dataStr);
            if (eventType === 'chunk') {
              onChunk(parsed.text || '');
            } else if (eventType === 'done') {
              onDone(parsed as import('./types').AnswerResponse);
            } else if (eventType === 'error') {
              onError({
                category: parsed.category || 'unknown',
                message: parsed.message || 'Unknown error during AI evaluation.',
                retryable: parsed.retryable ?? false,
                status: parsed.status,
              });
            }
          } catch {
            // skip malformed partial chunk
          }
        }
      }
    })
    .catch((err: Error) => {
      if (err.name !== 'AbortError') {
        onError({
          category: 'network_error',
          message: err.message || 'Network connection failed.',
          retryable: true,
        });
      }
    });

  return () => controller.abort();
}
