# Aria — AI Interview Simulator

A production-grade AI technical interview simulator built with React + Node.js + GPT-4o.

## Quick Start

### 1. Set your OpenAI API Key

```bash
# backend/.env
OPENAI_API_KEY=sk-your-key-here
```

### 2. Start Backend

```bash
cd backend
npm install
npm run dev
# → http://localhost:3001
```

### 3. Start Frontend

```bash
cd frontend
npm install
npm run dev
# → http://localhost:5173
```

## Features

- **7 Job Roles**: Full-Stack, Frontend, Backend, AI/ML, Software Engineer, DevOps, Data Engineering
- **3 Difficulty Levels**: Beginner, Intermediate, Expert
- **Adaptive AI Interviewer (Aria)**: Follow-up questions based on answer quality
- **2-minute countdown timer** per question with graceful timeout handling
- **Per-question scoring 0–10** with strengths/weaknesses
- **End-of-session scorecard** with overall score and interviewer summary
- **PDF transcript download** — professionally formatted report
- **Retry mode** — same question set, score comparison across attempts
- **Streaming responses** — real-time AI typing effect
- **Persistent sessions** — JSON file store (`data/interviews.json`)

## Architecture

```
frontend/ (React + Vite + TypeScript)
  src/
    pages/     — HomePage, InterviewPage, ScorecardPage
    components/ — Header, Timer
    api.ts     — SSE streaming client
    types.ts   — Shared types

backend/ (Node.js + Express + TypeScript)
  src/
    services/
      llmService.ts        — OpenAI streaming client
      interviewService.ts  — Questions, prompts, parsing
      sessionRepository.ts — CRUD over JSON store
      pdfService.ts        — PDF generation
    routes/
      interviews.ts        — REST + SSE endpoints
    db.ts    — JSON file persistence
    index.ts — Express app
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/interviews` | Create session |
| POST | `/api/interviews/:id/answer` | Submit answer (SSE streaming) |
| GET | `/api/interviews/:id` | Get session |
| GET | `/api/interviews/:id/scorecard` | Get/generate scorecard |
| GET | `/api/interviews/:id/transcript` | Full transcript JSON |
| GET | `/api/interviews/:id/pdf` | Download PDF report |
| POST | `/api/interviews/:id/retry` | Create retry session |
| GET | `/api/interviews/:id/attempts` | All attempts for comparison |
