import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getInterview, submitAnswerStreamV2 } from '../api';
import { InterviewSession, AnswerResponse, AnswerError, LLMErrorCategory } from '../types';
import Timer from '../components/Timer';
import {
  Send,
  AlertCircle,
  MessageSquare,
  ChevronRight,
  Mic,
  Clock,
  Target,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  Home,
  ShieldAlert,
} from 'lucide-react';

const TIMER_SECONDS = 120;

type Phase = 'loading' | 'questioning' | 'evaluating' | 'evaluated' | 'finished' | 'error';

interface EvalResult {
  action: AnswerResponse['action'];
  message: string;
  score: number;
  reasoning_summary: string;
  strengths: string[];
  weaknesses: string[];
  next_question: string;
  currentQuestionIndex: number;
  scorecard?: AnswerResponse['scorecard'];
}

function getCategoryBadge(category: LLMErrorCategory): { label: string; bg: string; color: string } {
  switch (category) {
    case 'quota_exceeded':
      return { label: 'API Quota / Credits Exhausted', bg: 'rgba(239, 68, 68, 0.15)', color: '#EF4444' };
    case 'rate_limit':
      return { label: 'Rate Limit Exceeded', bg: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B' };
    case 'auth_error':
      return { label: 'Authentication Error', bg: 'rgba(239, 68, 68, 0.15)', color: '#EF4444' };
    case 'provider_error':
      return { label: 'Provider Service Error', bg: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B' };
    case 'timeout':
      return { label: 'Network Timeout', bg: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B' };
    case 'malformed_output':
      return { label: 'AI Validation Error', bg: 'rgba(108, 99, 255, 0.15)', color: '#8B85FF' };
    case 'conflict':
      return { label: 'Request In Progress', bg: 'rgba(108, 99, 255, 0.15)', color: '#8B85FF' };
    case 'network_error':
      return { label: 'Network Error', bg: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B' };
    default:
      return { label: 'Evaluation Error', bg: 'rgba(239, 68, 68, 0.15)', color: '#EF4444' };
  }
}

export default function InterviewPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [session, setSession] = useState<InterviewSession | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [answer, setAnswer] = useState('');
  const [streamedText, setStreamedText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [evalResult, setEvalResult] = useState<EvalResult | null>(null);
  const [generalError, setGeneralError] = useState('');
  const [submissionError, setSubmissionError] = useState<AnswerError | null>(null);
  const [timerSeconds, setTimerSeconds] = useState(TIMER_SECONDS);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [currentQuestion, setCurrentQuestion] = useState('');
  const [isFollowUp, setIsFollowUp] = useState(false);
  const [questionDisplayIndex, setQuestionDisplayIndex] = useState(0);

  const abortRef = useRef<(() => void) | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Concurrency & retry locks
  const isSubmittingRef = useRef(false);
  const timeoutTriggeredRef = useRef(false);

  // Load session
  useEffect(() => {
    if (!id) return;
    getInterview(id)
      .then((s) => {
        setSession(s);
        const q = s.questions[s.currentQuestionIndex]?.text || '';
        setCurrentQuestion(q);
        setQuestionDisplayIndex(s.currentQuestionIndex);
        setPhase('questioning');
        setTimerRunning(true);
      })
      .catch(() => {
        setGeneralError('Failed to load interview session.');
        setPhase('error');
      });
  }, [id]);

  const resetTimer = useCallback(() => {
    setTimerSeconds(TIMER_SECONDS);
    setTimedOut(false);
    timeoutTriggeredRef.current = false;
    setTimerRunning(true);
  }, []);

  const handleTimeout = useCallback(() => {
    // Only fire if currently questioning and not already submitting or timed out
    if (phase !== 'questioning' || isSubmittingRef.current || timeoutTriggeredRef.current) return;
    timeoutTriggeredRef.current = true;
    setTimerRunning(false);
    setTimedOut(true);
    // Auto-submit empty answer on timeout
    handleSubmit('', true);
  }, [phase]);

  function handleTimerTick(remaining: number) {
    setTimerSeconds(remaining);
  }

  async function handleSubmit(overrideAnswer?: string, isTimeout = false) {
    // Concurrency lock: prevent duplicate submission requests
    if (isSubmittingRef.current || isStreaming) return;

    const ans = overrideAnswer !== undefined ? overrideAnswer : answer;
    if (!id || !currentQuestion) return;

    if (!ans.trim() && !isTimeout) {
      setSubmissionError({
        category: 'unknown',
        message: 'Please type your answer before submitting.',
        retryable: true,
      });
      return;
    }

    isSubmittingRef.current = true;
    setTimerRunning(false);
    setSubmissionError(null);
    setGeneralError('');
    setPhase('evaluating');
    setIsStreaming(true);
    setStreamedText('');

    abortRef.current = submitAnswerStreamV2(
      id,
      {
        answer: ans,
        timedOut: isTimeout,
        isFollowUp,
        questionText: currentQuestion,
      },
      (_chunk) => {
        // SSE chunks are received
      },
      (result) => {
        isSubmittingRef.current = false;
        setIsStreaming(false);
        setStreamedText(result.message);
        setEvalResult(result);
        setPhase('evaluated');
      },
      (err: AnswerError) => {
        isSubmittingRef.current = false;
        setIsStreaming(false);
        setSubmissionError(err);
        setPhase('questioning');
        // CRITICAL: Keep timer stopped during error state. Do NOT auto-retry or restart countdown.
        setTimerRunning(false);
      }
    );
  }

  function handleExplicitRetry() {
    if (isSubmittingRef.current || isStreaming) return;
    setSubmissionError(null);
    handleSubmit(undefined, timedOut);
  }

  function handleNext() {
    if (!evalResult || !session) return;

    if (evalResult.action === 'finish' || evalResult.scorecard) {
      navigate(`/scorecard/${id}`);
      return;
    }

    if (evalResult.action === 'follow_up') {
      setCurrentQuestion(evalResult.next_question);
      setIsFollowUp(true);
    } else {
      // next_question
      const newIdx = evalResult.currentQuestionIndex;
      const totalQ = session.totalQuestions || 6;
      if (newIdx >= totalQ) {
        navigate(`/scorecard/${id}`);
        return;
      }
      const nextQText = evalResult.next_question || session.questions[newIdx]?.text || '';
      setCurrentQuestion(nextQText);
      setQuestionDisplayIndex(newIdx);
      setIsFollowUp(false);

      if (evalResult.next_question) {
        setSession((prev) => {
          if (!prev) return prev;
          const exists = prev.questions.some((q) => q.text === evalResult.next_question);
          if (exists) return { ...prev, currentQuestionIndex: newIdx };
          return {
            ...prev,
            questions: [
              ...prev.questions,
              {
                id: String(prev.questions.length + 1),
                text: evalResult.next_question,
                order: prev.questions.length + 1,
              },
            ],
            currentQuestionIndex: newIdx,
          };
        });
      }
    }

    setAnswer('');
    setEvalResult(null);
    setStreamedText('');
    setSubmissionError(null);
    setPhase('questioning');
    resetTimer();
    setTimeout(() => textareaRef.current?.focus(), 100);
  }

  if (phase === 'loading') {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '60vh',
          flexDirection: 'column',
          gap: '1rem',
        }}
      >
        <div className="spinner" style={{ width: 40, height: 40, borderWidth: 4 }} />
        <p className="text-muted">Preparing your interview...</p>
      </div>
    );
  }

  if (phase === 'error') {
    return (
      <div style={{ maxWidth: 600, margin: '4rem auto', padding: '2rem' }}>
        <div className="alert alert-error">
          <AlertCircle size={20} />
          <span>{generalError || 'Something went wrong loading the interview.'}</span>
        </div>
        <button className="btn btn-secondary mt-3" onClick={() => navigate('/')}>
          ← Back to Home
        </button>
      </div>
    );
  }

  const totalQ = session?.totalQuestions || session?.questions.length || 6;
  const currentQNum = questionDisplayIndex + 1;
  const progress = (questionDisplayIndex / totalQ) * 100;

  const scoreClass = (s: number) => (s >= 7 ? 'score-high' : s >= 4 ? 'score-mid' : 'score-low');

  return (
    <div style={{ maxWidth: '900px', margin: '0 auto', padding: '1.5rem' }}>
      {/* Progress header */}
      <div className="card animate-fade" style={{ marginBottom: '1.5rem', padding: '1.25rem 1.5rem' }}>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <div
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: 'var(--green)',
                boxShadow: '0 0 8px var(--green)',
                animation: 'pulse 2s infinite',
              }}
            />
            <span className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              {session?.role}
            </span>
            <span className="text-xs text-muted">•</span>
            <span
              className="text-xs"
              style={{
                color:
                  session?.difficulty === 'expert'
                    ? 'var(--red)'
                    : session?.difficulty === 'intermediate'
                    ? 'var(--orange)'
                    : 'var(--green)',
                fontWeight: 600,
                textTransform: 'capitalize',
              }}
            >
              {session?.difficulty}
            </span>
          </div>
          <span className="text-sm text-muted">
            Q{currentQNum} / {totalQ}
          </span>
        </div>
        <div className="progress-bar-track">
          <div className="progress-bar-fill" style={{ width: `${progress}%` }} />
        </div>
      </div>

      {/* Structured Inline Error State */}
      {submissionError && (
        <div
          className="alert animate-fade mb-3"
          style={{
            background: 'var(--bg-card)',
            border: `1px solid ${getCategoryBadge(submissionError.category).color}40`,
            borderLeft: `4px solid ${getCategoryBadge(submissionError.category).color}`,
            borderRadius: 'var(--radius)',
            padding: '1.25rem',
          }}
        >
          <div style={{ display: 'flex', gap: '0.85rem', width: '100%', alignItems: 'flex-start' }}>
            <ShieldAlert size={22} color={getCategoryBadge(submissionError.category).color} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text)' }}>
                  AI Evaluation Unavailable
                </span>
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    padding: '0.2rem 0.6rem',
                    borderRadius: '100px',
                    background: getCategoryBadge(submissionError.category).bg,
                    color: getCategoryBadge(submissionError.category).color,
                  }}
                >
                  {getCategoryBadge(submissionError.category).label}
                </span>
              </div>

              <p style={{ margin: '0.5rem 0 0.85rem', fontSize: '0.88rem', lineHeight: 1.6, color: 'var(--text-2)' }}>
                {submissionError.message}
              </p>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                {submissionError.retryable ? (
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={isStreaming || isSubmittingRef.current}
                    onClick={handleExplicitRetry}
                    style={{ borderColor: 'var(--border-brand)' }}
                  >
                    <RefreshCw size={14} className={isStreaming ? 'animate-spin' : ''} />
                    Retry Submission
                  </button>
                ) : (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-3)' }}>
                    Automatic retries disabled for billing/quota protection.
                  </span>
                )}
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSubmissionError(null)}
                >
                  Dismiss
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => navigate('/')}
                  style={{ marginLeft: 'auto' }}
                >
                  <Home size={14} /> Home
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main interview panel */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '1.5rem', alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Aria avatar + current question */}
          <div className="interviewer-message animate-fade">
            <div className="flex items-start gap-3">
              <div className="interviewer-avatar">A</div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <span className="font-semibold" style={{ color: 'var(--brand-light)', fontSize: '0.9rem' }}>
                    Aria
                  </span>
                  <span className="text-xs text-muted">Technical Interviewer</span>
                  {isFollowUp && (
                    <span className="followup-badge">
                      <Target size={10} /> Follow-up
                    </span>
                  )}
                </div>
                <div className="question-number">
                  {isFollowUp ? 'Follow-up Question' : `Question ${currentQNum} of ${totalQ}`}
                </div>
                <p className="question-text">{currentQuestion}</p>
              </div>
            </div>
          </div>

          {/* Streamed AI response (evaluating state) */}
          {(phase === 'evaluating' || phase === 'evaluated') && (
            <div className="interviewer-message animate-fade" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-start gap-3">
                <div className="interviewer-avatar">A</div>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
                    <span className="font-semibold" style={{ color: 'var(--brand-light)', fontSize: '0.9rem' }}>
                      Aria
                    </span>
                    {isStreaming && <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />}
                  </div>
                  {isStreaming ? (
                    <div
                      className="text-muted animate-pulse"
                      style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                    >
                      <Mic size={14} />
                      <span className="text-sm">Evaluating your answer...</span>
                    </div>
                  ) : (
                    <p style={{ fontSize: '0.95rem', lineHeight: 1.7, color: 'var(--text)' }}>
                      {streamedText}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Evaluation result */}
          {phase === 'evaluated' && evalResult && (
            <div className="eval-card animate-fade">
              <div className="flex items-center justify-between mb-2">
                <span className="section-label" style={{ margin: 0 }}>
                  Evaluation
                </span>
                <span className={`score-badge ${scoreClass(evalResult.score)}`}>
                  {evalResult.score} / 10
                </span>
              </div>

              {evalResult.reasoning_summary && (
                <p className="text-sm text-muted" style={{ marginBottom: '0.75rem', lineHeight: 1.6 }}>
                  {evalResult.reasoning_summary}
                </p>
              )}

              {evalResult.strengths.length > 0 && (
                <div className="mb-1">
                  <div className="flex items-center gap-1 mb-1">
                    <TrendingUp size={13} color="var(--green)" />
                    <span className="text-xs font-semibold text-green">Strengths</span>
                  </div>
                  <div className="tag-list">
                    {evalResult.strengths.map((s, i) => (
                      <span key={i} className="tag tag-green">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {evalResult.weaknesses.length > 0 && (
                <div className="mt-2">
                  <div className="flex items-center gap-1 mb-1">
                    <TrendingDown size={13} color="var(--orange)" />
                    <span className="text-xs font-semibold text-orange">Areas to Improve</span>
                  </div>
                  <div className="tag-list">
                    {evalResult.weaknesses.map((w, i) => (
                      <span key={i} className="tag tag-orange">
                        {w}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-3">
                <button className="btn btn-primary w-full" onClick={handleNext}>
                  {evalResult.action === 'finish' || evalResult.scorecard ? (
                    'View Scorecard →'
                  ) : evalResult.action === 'follow_up' ? (
                    <>
                      <Target size={16} /> Answer Follow-up
                    </>
                  ) : (
                    <>
                      Next Question <ChevronRight size={16} />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Answer input */}
          {phase === 'questioning' && (
            <div className="animate-fade" style={{ animationDelay: '0.15s' }}>
              {timedOut && (
                <div className="alert alert-warning mb-2">
                  <Clock size={16} />
                  <span>Time's up for this question. You may review your answer or submit.</span>
                </div>
              )}
              <textarea
                ref={textareaRef}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Type your answer here... Be as detailed as you'd like. Explain your thinking."
                rows={6}
                disabled={isStreaming || isSubmittingRef.current}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    handleSubmit();
                  }
                }}
                autoFocus
              />
              <div className="flex items-center justify-between mt-2">
                <span className="text-xs text-muted">
                  <MessageSquare size={12} style={{ display: 'inline', marginRight: 4 }} />
                  {answer.length} chars · Ctrl+Enter to submit
                </span>
                <button
                  className="btn btn-primary"
                  disabled={
                    phase !== 'questioning' ||
                    isStreaming ||
                    isSubmittingRef.current ||
                    (submissionError !== null && !submissionError.retryable)
                  }
                  onClick={() => handleSubmit()}
                >
                  <Send size={16} /> Submit Answer
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Timer sidebar */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '1rem',
            paddingTop: '0.5rem',
          }}
        >
          <Timer
            seconds={timerSeconds}
            totalSeconds={TIMER_SECONDS}
            isRunning={timerRunning && phase === 'questioning' && !submissionError}
            onTimeout={handleTimeout}
            onTick={handleTimerTick}
          />
          <div style={{ textAlign: 'center' }}>
            <div className="text-xs text-muted">Attempt</div>
            <div className="text-sm font-bold" style={{ color: 'var(--brand-light)' }}>
              #{session?.attemptNumber || 1}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
