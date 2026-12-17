import { GoogleGenAI, ApiError } from "@google/genai";
import { env } from "../config/env.js";

let cachedClient = null;

/**
 * Typed error thrown when required Gemini configuration (e.g., GEMINI_API_KEY)
 * is missing at request time.
 */
export class GeminiConfigError extends Error {
  constructor(message = "Gemini service is not configured") {
    super(message);
    this.name = "GeminiConfigError";
    this.code = "GEMINI_NOT_CONFIGURED";
  }
}

/**
 * Lazily initializes and returns the shared @google/genai client.
 * Never hardcodes credentials; reads env.geminiApiKey from .env.
 * Official docs: https://github.com/googleapis/js-genai
 */
export function getGeminiClient() {
  if (!env.geminiApiKey) {
    throw new GeminiConfigError("GEMINI_API_KEY is not configured");
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey: env.geminiApiKey });
  }
  return cachedClient;
}

/**
 * Maps stored MongoDB Message documents ({ role, content, status }) into the
 * multi-turn Content[] array expected by @google/genai.
 * Note: Gemini uses role "model" rather than "assistant".
 * Official docs: https://ai.google.dev/gemini-api/docs/text-generation
 */
export function formatHistoryForGemini(history = []) {
  if (!Array.isArray(history)) return [];

  return history
    .filter((msg) => {
      if (!msg || typeof msg.content !== "string" || !msg.content.trim()) {
        return false;
      }
      if (msg.status && msg.status !== "completed") {
        return false;
      }
      return msg.role === "user" || msg.role === "assistant";
    })
    .map((msg) => ({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.content }],
    }));
}

const NETWORK_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

function resolveRequestContents({ prompt, history = [], contents }) {
  if (Array.isArray(contents) && contents.length > 0) {
    return contents;
  }

  if (typeof prompt !== "string" || prompt.trim().length === 0) {
    throw new Error("Prompt must be a non-empty string");
  }

  const trimmedPrompt = prompt.trim();
  const formatted = formatHistoryForGemini(history);
  const last = formatted[formatted.length - 1];

  if (last && last.role === "user") {
    last.parts.push({ text: trimmedPrompt });
  } else {
    formatted.push({ role: "user", parts: [{ text: trimmedPrompt }] });
  }

  return formatted;
}

function createAbortError(message = "Request aborted", name = "AbortError") {
  const err = new Error(message);
  err.name = name;
  return err;
}

/**
 * Generates a non-streaming assistant reply via `@google/genai` with timeout
 * enforcement via `AbortController`.
 *
 * @param {{
 *   prompt?: string,
 *   history?: Array<{ role: "user" | "assistant" | "system", content: string, status?: string }>,
 *   contents?: Array<{ role: "user" | "model", parts: Array<{ text: string }> }>,
 *   systemInstruction?: string,
 *   timeoutMs?: number
 * }} params
 * @returns {Promise<{ text: string, rawUsage: object | null }>}
 */
export async function generateAssistantReply({
  prompt,
  history = [],
  contents,
  systemInstruction,
  timeoutMs = env.geminiTimeoutMs,
}) {
  const requestContents = resolveRequestContents({ prompt, history, contents });
  const ai = getGeminiClient();

  const effectiveTimeoutMs =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : env.geminiTimeoutMs;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(createAbortError("Gemini request timed out", "TimeoutError"));
  }, effectiveTimeoutMs);

  try {
    const config = { abortSignal: controller.signal };
    if (typeof systemInstruction === "string" && systemInstruction.trim()) {
      config.systemInstruction = systemInstruction.trim();
    }

    const response = await ai.models.generateContent({
      model: env.geminiModel,
      contents: requestContents,
      config,
    });

    const text = typeof response?.text === "string" ? response.text.trim() : "";
    if (!text) {
      throw new Error("Model returned an empty response");
    }

    return {
      text,
      rawUsage: response?.usageMetadata ?? null,
    };
  } catch (err) {
    if (timedOut) {
      throw createAbortError("Gemini request timed out", "TimeoutError");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Streams an assistant reply via `@google/genai`'s `generateContentStream`
 * while enforcing both `timeoutMs` and an optional external `AbortSignal`.
 *
 * @param {{
 *   prompt?: string,
 *   history?: Array<{ role: "user" | "assistant" | "system", content: string, status?: string }>,
 *   contents?: Array<{ role: "user" | "model", parts: Array<{ text: string }> }>,
 *   systemInstruction?: string,
 *   timeoutMs?: number,
 *   signal?: AbortSignal,
 *   onChunk?: (deltaText: string) => void
 * }} params
 * @returns {Promise<{ text: string, rawUsage: object | null }>}
 */
export async function streamAssistantReply({
  prompt,
  history = [],
  contents,
  systemInstruction,
  timeoutMs = env.geminiTimeoutMs,
  signal,
  onChunk,
}) {
  const requestContents = resolveRequestContents({ prompt, history, contents });
  const ai = getGeminiClient();

  if (signal?.aborted) {
    throw createAbortError("Stream aborted by client", "AbortError");
  }

  const effectiveTimeoutMs =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : env.geminiTimeoutMs;

  const controller = new AbortController();
  let timedOut = false;
  let abortedByCaller = false;

  const onExternalAbort = () => {
    abortedByCaller = true;
    controller.abort(createAbortError("Stream aborted by client", "AbortError"));
  };

  if (signal) {
    signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(createAbortError("Gemini stream timed out", "TimeoutError"));
  }, effectiveTimeoutMs);

  try {
    const config = { abortSignal: controller.signal };
    if (typeof systemInstruction === "string" && systemInstruction.trim()) {
      config.systemInstruction = systemInstruction.trim();
    }

    const stream = await ai.models.generateContentStream({
      model: env.geminiModel,
      contents: requestContents,
      config,
    });

    let fullText = "";
    let rawUsage = null;

    for await (const chunk of stream) {
      if (chunk?.usageMetadata) {
        rawUsage = chunk.usageMetadata;
      }
      if (typeof chunk?.text === "string" && chunk.text.length > 0) {
        fullText += chunk.text;
        onChunk?.(chunk.text);
      }
    }

    if (!fullText.trim()) {
      throw new Error("Model returned an empty response");
    }

    return {
      text: fullText,
      rawUsage,
    };
  } catch (err) {
    if (abortedByCaller || signal?.aborted) {
      throw createAbortError("Stream aborted by client", "AbortError");
    }
    if (timedOut) {
      throw createAbortError("Gemini stream timed out", "TimeoutError");
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

/**
 * Maps any error thrown during Gemini generation into a safe HTTP status code
 * and user-facing message without exposing API keys, raw SDK text, or stack traces.
 *
 * @param {unknown} err
 * @returns {{ status: number, code: string, message: string, retryable: boolean }}
 */
export function classifyGeminiError(err) {
  if (err instanceof GeminiConfigError || err?.name === "GeminiConfigError") {
    return {
      status: 500,
      code: "AI_CONFIG_ERROR",
      message: "AI service is not configured. Please contact support.",
      retryable: false,
    };
  }

  if (
    err?.name === "AbortError" ||
    err?.name === "TimeoutError" ||
    err?.code === "UND_ERR_HEADERS_TIMEOUT" ||
    err?.code === "UND_ERR_BODY_TIMEOUT"
  ) {
    return {
      status: 504,
      code: "AI_TIMEOUT",
      message: "The AI response timed out. Please try again.",
      retryable: true,
    };
  }

  const upstreamStatus =
    err instanceof ApiError
      ? err.status
      : Number.isInteger(err?.status)
        ? err.status
        : null;

  if (upstreamStatus === 429) {
    return {
      status: 429,
      code: "AI_RATE_LIMITED",
      message:
        "The AI service is currently rate-limited. Please wait a moment and try again.",
      retryable: true,
    };
  }

  if (upstreamStatus === 401 || upstreamStatus === 403) {
    return {
      status: 500,
      code: "AI_CONFIG_ERROR",
      message: "AI service authentication failed. Please contact support.",
      retryable: false,
    };
  }

  if (upstreamStatus === 400) {
    return {
      status: 400,
      code: "AI_BAD_REQUEST",
      message: "Your request could not be processed by the AI service.",
      retryable: false,
    };
  }

  if (upstreamStatus === 404) {
    return {
      status: 502,
      code: "AI_MODEL_UNAVAILABLE",
      message: "The configured AI model is currently unavailable.",
      retryable: false,
    };
  }

  if (upstreamStatus !== null && upstreamStatus >= 500 && upstreamStatus <= 599) {
    return {
      status: 503,
      code: "AI_UPSTREAM_UNAVAILABLE",
      message:
        "The AI service is temporarily unavailable. Please try again shortly.",
      retryable: true,
    };
  }

  const errorCode = err?.code || err?.cause?.code;
  if (err?.name === "TypeError" || NETWORK_ERROR_CODES.has(errorCode)) {
    return {
      status: 502,
      code: "AI_UPSTREAM_UNAVAILABLE",
      message: "Unable to reach the AI service. Please try again shortly.",
      retryable: true,
    };
  }

  return {
    status: 500,
    code: "AI_GENERATION_FAILED",
    message: "Failed to generate an AI response. Please try again.",
    retryable: false,
  };
}
