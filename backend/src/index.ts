import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import interviewRoutes from "./routes/interviews";
import { isAIEnabled } from "./services/llmService";
import { dbPing } from "./db";

dotenv.config({ path: path.join(__dirname, "../.env") });
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;
const NODE_ENV = process.env.NODE_ENV || "development";

app.use(
  cors({
    origin: [
      "http://localhost:5173",
      "http://localhost:3000",
      "http://127.0.0.1:5173",
    ],
    credentials: true,
  }),
);

app.use(express.json({ limit: "10mb" }));

// Health check
app.get("/api/health", async (_req, res) => {
  let storage = "unavailable";
  try {
    storage = await dbPing();
  } catch (err) {
    console.error("Storage health check failed:", err);
  }
  res.status(storage === "unavailable" ? 503 : 200).json({
    status: storage === "unavailable" ? "degraded" : "ok",
    environment: NODE_ENV,
    timestamp: new Date().toISOString(),
    apiKeyConfigured: isAIEnabled(),
    aiEnabled: isAIEnabled(),
    storage,
  });
});

app.use("/api/interviews", interviewRoutes);

// Global error handler
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    console.error("Unhandled error:", err);
    if (res.headersSent) {
      next(err);
      return;
    }
    res.status(500).json({
      error: "Internal server error",
      ...(NODE_ENV === "development" ? { details: err.message } : {}),
    });
  },
);

// On Vercel the app is served by api/index.ts, so it must not listen on a port.
if (process.env.NODE_ENV !== "test" && !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(
      `🚀 AI Interview Backend running on http://localhost:${PORT} [${NODE_ENV}]`,
    );
    console.log(
      `📊 Groq API Key: ${
        process.env.GROQ_API_KEY
          ? "✓ Configured"
          : "✗ NOT SET — add GROQ_API_KEY to backend/.env"
      }`,
    );
  });
}

export default app;
