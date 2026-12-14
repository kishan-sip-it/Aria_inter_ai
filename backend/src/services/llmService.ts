import OpenAI from "openai";
import {
  APIError,
  APIConnectionTimeoutError,
  APIConnectionError,
} from "openai/error";
import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.join(__dirname, "../../.env") });
dotenv.config();

export type LLMErrorCategory =
  | "ai_disabled"
  | "quota_exceeded"
  | "rate_limit"
  | "auth_error"
  | "provider_error"
  | "timeout"
  | "malformed_output"
  | "network_error"
  | "unknown";

export interface ClassifiedLLMError {
  category: LLMErrorCategory;
  statusCode: number;
  providerCode?: string;
  requestId?: string;
  retryable: boolean;
  userMessage: string;
  devMessage: string;
}

let client: OpenAI | null = null;

export const AI_DISABLED_MESSAGE =
  "AI is switched off on this demo. Starting an interview and scoring answers need AI, so they are unavailable right now. Everything else still works.";

/** True when an AI provider key is configured. */
export function isAIEnabled(): boolean {
  const apiKey = process.env.GROQ_API_KEY;
  return !!apiKey && apiKey !== "GROQ_API_KEY" && apiKey !== "your_groq_api_key_here";
}

export function aiDisabledError(): ClassifiedLLMError {
  return {
    category: "ai_disabled",
    statusCode: 503,
    providerCode: "ai_disabled",
    retryable: false,
    userMessage: AI_DISABLED_MESSAGE,
    devMessage: "GROQ_API_KEY is not configured; AI calls are disabled.",
  };
}

function isClassified(err: unknown): err is ClassifiedLLMError {
  return (
    typeof err === "object" &&
    err !== null &&
    typeof (err as ClassifiedLLMError).category === "string" &&
    typeof (err as ClassifiedLLMError).userMessage === "string"
  );
}

export function getLLMClient(): OpenAI {
  if (!client) {
    const apiKey = process.env.GROQ_API_KEY;
    if (!isAIEnabled() || !apiKey) {
      throw aiDisabledError();
    }
    client = new OpenAI({
      apiKey,
      baseURL: "https://api.groq.com/openai/v1",
    });
  }
  return client;
}

export function resetLLMClient(): void {
  client = null;
}

export function classifyLLMError(err: unknown): ClassifiedLLMError {
  if (!isAIEnabled()) return aiDisabledError();
  if (isClassified(err) && err.category === "ai_disabled") return err;

  let status = 500;
  let code: string | undefined = undefined;
  let type: string | undefined = undefined;
  let requestId: string | undefined = undefined;
  const rawMessage = err instanceof Error ? err.message : String(err);

  if (err instanceof APIError) {
    status = typeof err.status === "number" ? err.status : 500;
    code = err.code ?? undefined;
    type = err.type ?? undefined;
    requestId = err.request_id ?? undefined;
  } else if (typeof err === "object" && err !== null) {
    const obj = err as Record<string, unknown>;
    if (typeof obj.status === "number") status = obj.status;
    if (typeof obj.code === "string") code = obj.code;
    if (typeof obj.type === "string") type = obj.type;
    if (typeof obj.request_id === "string") requestId = obj.request_id;
  }

  const lowerMsg = rawMessage.toLowerCase();

  // 1. Quota / Billing / Credits exhausted
  const isQuota =
    code === "insufficient_quota" ||
    type === "insufficient_quota" ||
    lowerMsg.includes("insufficient_quota") ||
    lowerMsg.includes("quota") ||
    lowerMsg.includes("billing") ||
    lowerMsg.includes("credits") ||
    lowerMsg.includes("exceeded your current quota");

  if (status === 429 && isQuota) {
    return {
      category: "quota_exceeded",
      statusCode: 429,
      providerCode: code || "insufficient_quota",
      requestId,
      retryable: false,
      userMessage:
        "AI service is currently unavailable because the configured API quota/credits are exhausted. You can continue reviewing the current question, but another AI request cannot be made until the API limit is restored.",
      devMessage: `OpenAI quota exhausted: code=${code || "insufficient_quota"} status=429`,
    };
  }

  // 2. Temporary Rate Limit
  if (status === 429) {
    return {
      category: "rate_limit",
      statusCode: 429,
      providerCode: code || "rate_limit_exceeded",
      requestId,
      retryable: true,
      userMessage:
        "AI service rate limit exceeded. Please wait a moment before trying again.",
      devMessage: `OpenAI rate limit hit: code=${code || "rate_limit_exceeded"} status=429`,
    };
  }

  // 3. Auth / Configuration
  if (
    status === 401 ||
    status === 403 ||
    lowerMsg.includes("api_key") ||
    lowerMsg.includes("unauthorized") ||
    lowerMsg.includes("authentication") ||
    lowerMsg.includes("invalid api key")
  ) {
    return {
      category: "auth_error",
      statusCode: status || 401,
      providerCode: code || "auth_failure",
      requestId,
      retryable: false,
      userMessage:
        "AI service configuration or authentication error. Please verify the OPENAI_API_KEY in backend/.env.",
      devMessage: `OpenAI auth failed: status=${status} code=${code}`,
    };
  }

  // 4. Timeouts
  if (
    code === "ETIMEDOUT" ||
    code === "ECONNABORTED" ||
    err instanceof APIConnectionTimeoutError ||
    lowerMsg.includes("timeout") ||
    lowerMsg.includes("timed out")
  ) {
    return {
      category: "timeout",
      statusCode: 504,
      providerCode: code || "timeout",
      requestId,
      retryable: true,
      userMessage:
        "AI request timed out while waiting for a response. Please check your connection and try again.",
      devMessage: `OpenAI timeout: code=${code}`,
    };
  }

  // 5. Connection / Network errors
  if (
    err instanceof APIConnectionError ||
    code === "ECONNRESET" ||
    code === "ENOTFOUND"
  ) {
    return {
      category: "network_error",
      statusCode: 503,
      providerCode: code || "connection_error",
      requestId,
      retryable: true,
      userMessage:
        "Could not connect to the AI provider. Please check network connectivity and try again.",
      devMessage: `OpenAI connection failed: code=${code}`,
    };
  }

  // 6. Provider 5xx errors
  if (status >= 500) {
    return {
      category: "provider_error",
      statusCode: status,
      providerCode: code || `http_${status}`,
      requestId,
      retryable: true,
      userMessage:
        "The AI provider encountered a temporary service error. Please try submitting again.",
      devMessage: `OpenAI 5xx provider error: status=${status} code=${code}`,
    };
  }

  // 7. Generic fallback
  return {
    category: "unknown",
    statusCode: status || 500,
    providerCode: code,
    requestId,
    retryable: true,
    userMessage:
      "An unexpected error occurred during AI evaluation. Please try again.",
    devMessage: `Unexpected LLM error: ${rawMessage}`,
  };
}

export function logLLMError(errorInfo: ClassifiedLLMError): void {
  // Never log API key or sensitive secrets
  console.error("[AI Provider Failure]", {
    category: errorInfo.category,
    status: errorInfo.statusCode,
    code: errorInfo.providerCode || "N/A",
    requestId: errorInfo.requestId || "N/A",
    retryable: errorInfo.retryable,
    devMessage: errorInfo.devMessage,
    timestamp: new Date().toISOString(),
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function streamChatCompletion(
  messages: Array<{ role: "user" | "assistant" | "system"; content: string }>,
  onChunk: (chunk: string) => void,
  onDone: (fullText: string) => void,
  onError: (errInfo: ClassifiedLLMError) => void,
  temperature = 0.1,
): Promise<void> {
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
  const MAX_TRANSIENT_RETRIES = 1;

  for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
    try {
      const openai = getLLMClient();
      const stream = await openai.chat.completions.create({
        model,
        messages,
        stream: true,
        temperature,
        max_tokens: 1024,
      });

      let fullText = "";
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content || "";
        if (delta) {
          fullText += delta;
          onChunk(delta);
        }
      }
      onDone(fullText);
      return;
    } catch (err: unknown) {
      const classified = classifyLLMError(err);
      logLLMError(classified);

      // Only attempt controlled retry on transient rate limit, NOT on quota exhaustion, auth errors, etc.
      const canRetry =
        attempt < MAX_TRANSIENT_RETRIES &&
        classified.category === "rate_limit" &&
        classified.retryable;

      if (canRetry) {
        const backoffMs = (attempt + 1) * 1500;
        console.warn(
          `[AI Provider] Transient rate limit hit. Backing off ${backoffMs}ms (attempt ${attempt + 1}/${MAX_TRANSIENT_RETRIES})...`,
        );
        await sleep(backoffMs);
        continue;
      }

      onError(classified);
      return;
    }
  }
}

export async function chatCompletion(
  messages: Array<{ role: "user" | "assistant" | "system"; content: string }>,
  jsonMode = false,
  temperature = 0.7,
): Promise<string> {
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
  try {
    const openai = getLLMClient();
    const response = await openai.chat.completions.create({
      model,
      messages,
      temperature,
      max_tokens: 1500,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
    });
    return response.choices[0]?.message?.content || "";
  } catch (err: unknown) {
    const classified = classifyLLMError(err);
    logLLMError(classified);
    throw classified;
  }
}
