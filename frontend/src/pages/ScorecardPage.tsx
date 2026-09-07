import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getScorecard, retryInterview, getAttempts } from '../api';
import { Scorecard, AttemptSummary } from '../types';
import {
  Download, RefreshCw, Home, TrendingUp, TrendingDown,
  CheckCircle, AlertCircle, Trophy, Target, ChevronDown, ChevronUp
} from 'lucide-react';

export default function ScorecardPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [scorecard, setScorecard] = useState<Scorecard | null>(null);
  const [attempts, setAttempts] = useState<AttemptSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [expandedQ, setExpandedQ] = useState<number | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      getScorecard(id),
      getAttempts(id).catch(() => []),
    ])
      .then(([sc, att]) => {
        setScorecard(sc);
        setAttempts(att);
      })
      .catch(e => setError(e.message || 'Failed to load scorecard'))
      .finally(() => setLoading(false));
  }, [id]);

  async function handleRetry() {
    if (!id) return;
    setRetrying(true);
    try {
      const newSession = await retryInterview(id);
      navigate(`/interview/${newSession.id}`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to create retry session');
    } finally {
      setRetrying(false);
    }
  }

  function handleDownloadPDF() {
    if (!id) return;
    setDownloading(true);
    const a = document.createElement('a');
    a.href = `/api/interviews/${id}/pdf`;
    a.download = `interview-report-${id.slice(0, 8)}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => setDownloading(false), 2000);
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', flexDirection: 'column', gap: '1rem' }}>
        <div className="spinner" style={{ width: 40, height: 40, borderWidth: 4 }} />
        <p className="text-muted">Generating your scorecard...</p>
      </div>
    );
  }

  if (error || !scorecard) {
    return (
      <div style={{ maxWidth: 600, margin: '4rem auto', padding: '2rem' }}>
        <div className="alert alert-error">
          <AlertCircle size={20} />
          <span>{error || 'Scorecard not available.'}</span>
        </div>
        <button className="btn btn-secondary mt-3" onClick={() => navigate('/')}>← Back to Home</button>
      </div>
    );
  }

  const { overallScore, totalQuestions, answeredQuestions, strengths, improvementAreas, summary, questionBreakdown, role, difficulty, completedAt, attemptNumber } = scorecard;

  const scoreColor = overallScore >= 7 ? 'var(--green)' : overallScore >= 4 ? 'var(--orange)' : 'var(--red)';
  const circumference = 2 * Math.PI * 60;
  const dashOffset = circumference * (1 - overallScore / 10);

  return (
    <div style={{ maxWidth: '860px', margin: '0 auto', padding: '2rem 1.5rem' }}>
      {/* Header */}
      <div className="flex items-center justify-between mb-4 animate-fade">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text)' }}>
            Interview Complete <Trophy size={20} style={{ display: 'inline', color: 'var(--orange)', marginLeft: 6 }} />
          </h1>
          <p className="text-sm text-muted mt-1">
            {role} · {difficulty.charAt(0).toUpperCase() + difficulty.slice(1)} ·
            Attempt #{attemptNumber} ·{' '}
            {new Date(completedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>
            <Home size={15} /> Home
          </button>
          <button className="btn btn-secondary btn-sm" onClick={handleDownloadPDF} disabled={downloading}>
            <Download size={15} /> {downloading ? 'Downloading...' : 'PDF'}
          </button>
          <button className="btn btn-primary btn-sm" onClick={handleRetry} disabled={retrying}>
            <RefreshCw size={15} /> {retrying ? 'Starting...' : 'Retry'}
          </button>
        </div>
      </div>

      {/* Score hero */}
      <div className="scorecard-hero animate-fade mb-4" style={{ animationDelay: '0.1s' }}>
        <div className="overall-score-ring">
          <svg width="160" height="160" viewBox="0 0 160 160">
            <circle fill="none" stroke="var(--bg-3)" strokeWidth="8" cx="80" cy="80" r="60" />
            <circle
              fill="none"
              stroke={scoreColor}
              strokeWidth="8"
              strokeLinecap="round"
              cx="80" cy="80" r="60"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 1.5s ease, stroke 0.5s' }}
            />
          </svg>
          <div className="overall-score-text">
            <span className="overall-score-num" style={{ color: scoreColor }}>
              {overallScore.toFixed(1)}
            </span>
            <span className="overall-score-denom">/ 10</span>
          </div>
        </div>

        <h2 className="font-bold" style={{ fontSize: '1.4rem', marginBottom: '0.5rem' }}>
          {overallScore >= 8 ? 'Outstanding Performance!' :
           overallScore >= 6 ? 'Solid Performance' :
           overallScore >= 4 ? 'Room for Growth' : 'Keep Practicing'}
        </h2>
        <p className="text-muted" style={{ maxWidth: '500px', margin: '0 auto', lineHeight: 1.7, fontSize: '0.95rem' }}>
          {summary}
        </p>

        <div style={{ display: 'flex', gap: '2rem', justifyContent: 'center', marginTop: '1.5rem', flexWrap: 'wrap' }}>
          {[
            { label: 'Questions', value: `${answeredQuestions}/${totalQuestions}` },
            { label: 'Avg Score', value: `${overallScore.toFixed(1)}/10` },
            { label: 'Attempt', value: `#${attemptNumber}` },
          ].map(({ label, value }) => (
            <div key={label} style={{ textAlign: 'center' }}>
              <div className="font-bold" style={{ fontSize: '1.3rem', color: 'var(--text)' }}>{value}</div>
              <div className="text-xs text-muted" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Strengths & Improvements */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.5rem' }}>
        <div className="card animate-fade" style={{ animationDelay: '0.2s' }}>
          <div className="flex items-center gap-2 mb-3">
            <TrendingUp size={16} color="var(--green)" />
            <span className="section-label" style={{ margin: 0, color: 'var(--green)' }}>Key Strengths</span>
          </div>
          {strengths.length > 0 ? (
            <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {strengths.map((s, i) => (
                <li key={i} className="flex items-start gap-2">
                  <CheckCircle size={14} color="var(--green)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <span className="text-sm" style={{ color: 'var(--text)', lineHeight: 1.5 }}>{s}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">No specific strengths identified.</p>}
        </div>

        <div className="card animate-fade" style={{ animationDelay: '0.25s' }}>
          <div className="flex items-center gap-2 mb-3">
            <TrendingDown size={16} color="var(--orange)" />
            <span className="section-label" style={{ margin: 0, color: 'var(--orange)' }}>Improvement Areas</span>
          </div>
          {improvementAreas.length > 0 ? (
            <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {improvementAreas.map((a, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Target size={14} color="var(--orange)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <span className="text-sm" style={{ color: 'var(--text)', lineHeight: 1.5 }}>{a}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">No specific areas identified.</p>}
        </div>
      </div>

      {/* Question breakdown */}
      <div className="animate-fade" style={{ animationDelay: '0.3s' }}>
        <p className="section-label mb-3">Question Breakdown</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {questionBreakdown.map((q, idx) => {
            const qColor = q.score >= 7 ? 'var(--green)' : q.score >= 4 ? 'var(--orange)' : 'var(--red)';
            const isExpanded = expandedQ === idx;
            return (
              <div key={idx} className="question-row" style={{ flexDirection: 'column', cursor: 'pointer' }}
                onClick={() => setExpandedQ(isExpanded ? null : idx)}>
                <div className="flex items-start gap-3 w-full">
                  <div className="q-num">{q.questionNumber}</div>
                  <div style={{ flex: 1 }}>
                    <p className="text-sm" style={{ fontWeight: 600, color: 'var(--text)', lineHeight: 1.5 }}>
                      {q.questionText}
                    </p>
                    {q.hasFollowUp && (
                      <span className="followup-badge" style={{ marginTop: '0.3rem', display: 'inline-flex' }}>
                        <Target size={9} /> Had follow-up
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span style={{
                      fontWeight: 700, fontSize: '1rem', color: qColor,
                      background: `${qColor}18`, padding: '0.2rem 0.6rem',
                      borderRadius: 100, border: `1px solid ${qColor}44`
                    }}>
                      {q.score}/10
                    </span>
                    {isExpanded ? <ChevronUp size={16} color="var(--text-3)" /> : <ChevronDown size={16} color="var(--text-3)" />}
                  </div>
                </div>

                {isExpanded && (
                  <div style={{ marginLeft: '44px', marginTop: '0.75rem', borderTop: '1px solid var(--border)', paddingTop: '0.75rem' }}>
                    {q.reasoning_summary && (
                      <p className="text-sm text-muted" style={{ marginBottom: '0.75rem', lineHeight: 1.6 }}>
                        {q.reasoning_summary}
                      </p>
                    )}
                    {q.strengths.length > 0 && (
                      <div className="mb-2">
                        <span className="text-xs font-semibold text-green">Strengths: </span>
                        <div className="tag-list">
                          {q.strengths.map((s, i) => <span key={i} className="tag tag-green">{s}</span>)}
                        </div>
                      </div>
                    )}
                    {q.weaknesses.length > 0 && (
                      <div>
                        <span className="text-xs font-semibold text-orange">Weaknesses: </span>
                        <div className="tag-list">
                          {q.weaknesses.map((w, i) => <span key={i} className="tag tag-orange">{w}</span>)}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Attempt comparison */}
      {attempts.length > 1 && (
        <div className="animate-fade mt-4" style={{ animationDelay: '0.4s' }}>
          <div className="divider" />
          <p className="section-label mb-3">Attempt Comparison</p>
          <div className="comparison-grid">
            {attempts.map(att => {
              const isCurrent = att.id === id;
              const attScore = att.scorecard?.overallScore;
              const attColor = attScore !== undefined
                ? attScore >= 7 ? 'var(--green)' : attScore >= 4 ? 'var(--orange)' : 'var(--red)'
                : 'var(--text-3)';
              return (
                <div key={att.id} className={`attempt-card ${isCurrent ? 'current-attempt' : ''}`}>
                  <div className="text-xs text-muted mb-1" style={{ textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                    Attempt #{att.attemptNumber} {isCurrent && '(current)'}
                  </div>
                  <div className="font-bold" style={{ fontSize: '2rem', color: attColor }}>
                    {attScore !== undefined ? attScore.toFixed(1) : '—'}
                  </div>
                  <div className="text-xs text-muted">/ 10</div>
                  <div className="text-xs text-muted mt-2" style={{ textTransform: 'capitalize' }}>
                    {att.status}
                  </div>
                  {att.scorecard && (
                    <div style={{ marginTop: '0.75rem' }}>
                      {att.id !== id && (
                        <button
                          className="btn btn-ghost btn-sm w-full"
                          onClick={() => navigate(`/scorecard/${att.id}`)}
                        >
                          View Report →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Action footer */}
      <div className="flex gap-3 mt-4 animate-fade" style={{ animationDelay: '0.45s', flexWrap: 'wrap' }}>
        <button className="btn btn-accent btn-lg" onClick={handleDownloadPDF} disabled={downloading}>
          <Download size={18} /> {downloading ? 'Generating PDF...' : 'Download PDF Report'}
        </button>
        <button className="btn btn-primary btn-lg" onClick={handleRetry} disabled={retrying}>
          <RefreshCw size={18} /> {retrying ? 'Starting...' : 'Retry Same Interview'}
        </button>
        <button className="btn btn-secondary btn-lg" onClick={() => navigate('/')}>
          <Home size={18} /> New Interview
        </button>
      </div>
    </div>
  );
}
