import axios from "axios";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { createInterview, checkHealth } from "../api";
import { JobRole, Difficulty } from "../types";
import {
  Code2,
  Layers,
  Server,
  Brain,
  Cpu,
  GitBranch,
  Database,
  Check,
  ChevronRight,
  Zap,
  Shield,
  Clock,
  BarChart3,
  AlertCircle,
} from "lucide-react";

const JOB_ROLES: { role: JobRole; icon: React.ReactNode; desc: string }[] = [
  {
    role: "Full-Stack Developer",
    icon: <Layers size={22} />,
    desc: "Frontend + Backend + APIs",
  },
  {
    role: "Frontend Developer",
    icon: <Code2 size={22} />,
    desc: "React, CSS, Browser APIs",
  },
  {
    role: "Backend Developer",
    icon: <Server size={22} />,
    desc: "APIs, Databases, Architecture",
  },
  {
    role: "AI/ML Engineer",
    icon: <Brain size={22} />,
    desc: "Models, Training, LLMs",
  },
  {
    role: "Software Engineer",
    icon: <Cpu size={22} />,
    desc: "Algorithms, DS, System Design",
  },
  {
    role: "DevOps Engineer",
    icon: <GitBranch size={22} />,
    desc: "CI/CD, K8s, Infrastructure",
  },
  {
    role: "Data Engineer",
    icon: <Database size={22} />,
    desc: "Pipelines, Warehouses, Spark",
  },
];

const DIFFICULTIES: {
  value: Difficulty;
  label: string;
  desc: string;
  color: string;
}[] = [
  {
    value: "beginner",
    label: "Beginner",
    desc: "Foundational concepts",
    color: "var(--green)",
  },
  {
    value: "intermediate",
    label: "Intermediate",
    desc: "Production-level depth",
    color: "var(--orange)",
  },
  {
    value: "expert",
    label: "Expert",
    desc: "System design + mastery",
    color: "var(--red)",
  },
];

export default function HomePage() {
  const navigate = useNavigate();
  const [role, setRole] = useState<JobRole | null>(null);
  const [customRole, setCustomRole] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [apiOk, setApiOk] = useState<boolean | null>(null);

  useEffect(() => {
    checkHealth()
      .then((h) => setApiOk(h.apiKeyConfigured))
      .catch(() => setApiOk(false));
  }, []);

  async function handleStart() {
    const selectedRole = customRole.trim() || role;
    if (!selectedRole || !difficulty) {
      setError("Please select or enter a job role and difficulty.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const session = await createInterview(
        selectedRole as JobRole,
        difficulty,
        jobDescription.trim() || undefined
      );
      navigate(`/interview/${session.id}`);
    } catch (e: unknown) {
      const serverMessage = axios.isAxiosError(e)
        ? (e.response?.data as { error?: string } | undefined)?.error
        : undefined;
      setError(
        serverMessage ||
          (e instanceof Error
            ? e.message
            : "Failed to create interview. Is the backend running?"),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{ maxWidth: "900px", margin: "0 auto", padding: "2rem 1.5rem" }}
    >
      {/* Hero */}
      <div className="home-hero animate-fade">
        <h1 className="home-title">Practice Like It's Real</h1>
        <p className="home-subtitle">
          Aria is your AI technical interviewer — adaptive, rigorous, and
          honest. Get scored, get feedback, and level up your interview game.
        </p>
        <div className="feature-chips">
          <span className="feature-chip">
            <Zap size={12} style={{ display: "inline", marginRight: 4 }} />
            Adaptive AI
          </span>
          <span className="feature-chip">
            <Clock size={12} style={{ display: "inline", marginRight: 4 }} />
            Timed Questions
          </span>
          <span className="feature-chip">
            <BarChart3
              size={12}
              style={{ display: "inline", marginRight: 4 }}
            />
            Detailed Scoring
          </span>
          <span className="feature-chip">
            <Shield size={12} style={{ display: "inline", marginRight: 4 }} />
            PDF Transcript
          </span>
        </div>
      </div>

      {/* API Key warning */}
      {apiOk === false && (
        <div className="alert alert-warning animate-fade mb-3">
          <AlertCircle size={18} />
          <span>
            AI is switched off on this demo, so new interviews cannot start
            right now. To turn it on, set <code>GROQ_API_KEY</code> for the
            backend.
          </span>
        </div>
      )}

      {error && (
        <div className="alert alert-error animate-fade mb-3">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      <div
        style={{ display: "grid", gap: "2rem", gridTemplateColumns: "1fr 1fr" }}
      >
        {/* Role selector */}
        <div className="animate-fade" style={{ animationDelay: "0.1s" }}>
          <p className="section-label">Select Role</p>
          <div className="selector-grid">
            {JOB_ROLES.map(({ role: r, icon, desc }) => (
              <div
                key={r}
                className={`selector-card ${role === r ? "selected" : ""}`}
                onClick={() => setRole(r)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && setRole(r)}
              >
                <div
                  className="selector-icon"
                  style={{
                    color: role === r ? "var(--brand-light)" : "var(--text-2)",
                  }}
                >
                  {icon}
                </div>
                <div className="selector-info">
                  <div className="selector-name">{r}</div>
                  <div className="selector-desc">{desc}</div>
                </div>
                {role === r && (
                  <div className="selector-check">
                    <Check size={13} color="white" />
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Custom Role Input */}
          <div style={{ marginTop: '1.25rem' }}>
            <label className="text-xs text-muted font-semibold" style={{ display: 'block', marginBottom: '0.4rem' }}>
              Or enter any custom job role:
            </label>
            <input
              type="text"
              placeholder="e.g. React Developer, Data Analyst, QA Engineer, Product Manager"
              value={customRole}
              onChange={(e) => {
                setCustomRole(e.target.value);
                if (e.target.value.trim()) {
                  setRole(null);
                }
              }}
              style={{
                background: 'var(--bg-card)',
                border: customRole ? '1px solid var(--brand)' : '1px solid var(--border)',
                borderRadius: '8px',
                padding: '0.65rem 0.85rem',
                color: 'var(--text)',
                width: '100%',
                boxSizing: 'border-box',
                outline: 'none',
              }}
            />
          </div>

          {/* Optional Job Description */}
          <div style={{ marginTop: '1rem' }}>
            <label className="text-xs text-muted font-semibold" style={{ display: 'block', marginBottom: '0.4rem' }}>
              Optional: Job Description (tailors questions to your job post):
            </label>
            <textarea
              rows={3}
              placeholder="Paste job description or specific key requirements here..."
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              style={{
                background: 'var(--bg-card)',
                border: jobDescription ? '1px solid var(--brand)' : '1px solid var(--border)',
                borderRadius: '8px',
                padding: '0.65rem 0.85rem',
                color: 'var(--text)',
                width: '100%',
                boxSizing: 'border-box',
                resize: 'vertical',
                fontSize: '0.85rem',
                outline: 'none',
              }}
            />
          </div>
        </div>

        {/* Right column */}
        <div
          className="animate-fade"
          style={{
            animationDelay: "0.2s",
            display: "flex",
            flexDirection: "column",
            gap: "1.5rem",
          }}
        >
          {/* Difficulty */}
          <div>
            <p className="section-label">Difficulty</p>
            <div className="diff-grid" style={{ flexDirection: "column" }}>
              {DIFFICULTIES.map(({ value, label, desc, color }) => (
                <div
                  key={value}
                  className={`diff-chip ${difficulty === value ? `selected-${value}` : ""}`}
                  onClick={() => setDifficulty(value)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && setDifficulty(value)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "1rem",
                    textAlign: "left",
                  }}
                >
                  <div
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: "50%",
                      background: color,
                      flexShrink: 0,
                      boxShadow:
                        difficulty === value ? `0 0 8px ${color}` : "none",
                      transition: "box-shadow 0.2s",
                    }}
                  />
                  <div>
                    <div
                      className="diff-label"
                      style={{
                        color: difficulty === value ? color : "var(--text)",
                      }}
                    >
                      {label}
                    </div>
                    <div className="diff-desc">{desc}</div>
                  </div>
                  {difficulty === value && (
                    <Check size={14} style={{ marginLeft: "auto", color }} />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Summary card */}
          <div className="card" style={{ flex: 1 }}>
            <p className="section-label">Session Details</p>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "0.75rem",
              }}
            >
              {[
                { label: "Questions", value: "6 technical questions" },
                { label: "Timer", value: "2 min per question" },
                { label: "AI Model", value: "GPT-4o (streaming)" },
                { label: "Scoring", value: "Per-question (0–10)" },
                { label: "Output", value: "PDF Transcript + Scorecard" },
              ].map(({ label, value }) => (
                <div
                  key={label}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span className="text-sm text-muted">{label}</span>
                  <span
                    className="text-sm font-semibold"
                    style={{ color: "var(--text)" }}
                  >
                    {value}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* CTA */}
          <button
            className="btn btn-primary btn-lg w-full"
            disabled={(!role && !customRole.trim()) || !difficulty || loading}
            onClick={handleStart}
          >
            {loading ? (
              <>
                <div
                  className="spinner"
                  style={{ width: 20, height: 20, borderWidth: 2 }}
                />{" "}
                Starting Interview...
              </>
            ) : (
              <>
                Start Interview <ChevronRight size={20} />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
