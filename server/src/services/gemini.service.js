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

/**
 * TODO (Phase 3 - Core Logic #1): Implement non-streaming Gemini reply generation.
 *
 * Purpose:
 *   Sends the conversation history + current user prompt to Gemini via the
 *   official `@google/genai` SDK (`ai.models.generateContent`) with a strict
 *   timeout enforced via `AbortController` / `config.abortSignal`, extracts
 *   the assistant's text reply cleanly, and returns `{ text, rawUsage }`
 *   (full token accounting is deferred to Phase 4).
 *
 * Docs:
 *   - SDK & generateContent: https://github.com/googleapis/js-genai
 *   - Models list: https://ai.google.dev/gemini-api/docs/models
 *   - Text generation & multi-turn contents: https://ai.google.dev/gemini-api/docs/text-generation
 *
 * @param {{
 *   prompt?: string,
 *   history?: Array<{ role: "user" | "assistant" | "system", content: string, status?: string }>,
 *   contents?: Array<{ role: "user" | "model", parts: Array<{ text: string }> }>,
 *   systemInstruction?: string,
 *   timeoutMs?: number
 * }} params
 *   - `prompt`: Non-empty user prompt string (required when pre-built `contents` is not provided).
 *   - `history`: Optional chronological array of prior messages (used when `contents` is omitted).
 *   - `contents`: Optional pre-built, bounded Gemini `Content[]` array from `buildModelContext()` (Phase 5).
 *     When provided and non-empty, passed directly to `ai.models.generateContent`.
 *   - `systemInstruction`: Optional system instruction string passed in `config.systemInstruction`.
 *   - `timeoutMs`: Request timeout in milliseconds (defaults to `env.geminiTimeoutMs`).
 * @returns {Promise<{ text: string, rawUsage: object | null }>}
 *   Resolves to:
 *     - `text`: Trimmed non-empty assistant reply string extracted from `response.text`.
 *     - `rawUsage`: `response.usageMetadata ?? null` (raw SDK usage object for Phase 4).
 *   Throws:
 *     - `GeminiConfigError` if `GEMINI_API_KEY` is missing.
 *     - Timeout/abort error (`AbortError` / `TimeoutError`) if `timeoutMs` elapses.
 *     - `ApiError` or network error if the upstream Gemini call fails.
 *     - An Error if the model returns an empty/blank text response.
 *   Side effects: Makes one outbound HTTPS request to the Gemini API; must always
 *   clear any timeout timer in a `finally` block to avoid leaking timers.
 *
 * Test cases / assertions to write:
 *   1. Throws an Error when `prompt` is empty or not a string.
 *   2. Calls `ai.models.generateContent` with `model: env.geminiModel`, formatted
 *      multi-turn `contents` ending with `{ role: "user", parts: [{ text: prompt }] }`,
 *      optional `config.systemInstruction`, and `config.abortSignal`.
 *   3. Returns `{ text, rawUsage }` where `text` is trimmed `response.text` and
 *      `rawUsage` is `response.usageMetadata ?? null`.
 *   4. Throws an Error if the SDK resolves with empty/undefined `response.text`.
 *   5. Aborts the in-flight request when `timeoutMs` expires and clears the timer
 *      in `finally` on both success and failure.
 */
export async function generateAssistantReply({
  prompt,
  history = [],
  contents,
  systemInstruction,
  timeoutMs = env.geminiTimeoutMs,
}) {
  // TODO: Replace this stub with your @google/genai implementation.
  // Hint:
  //   1. Determine request contents:
  //      - If `Array.isArray(contents) && contents.length > 0`, use `contents` directly (Phase 5 bounded context).
  //      - Otherwise validate `typeof prompt === "string" && prompt.trim().length > 0` and build
  //        `[...formatHistoryForGemini(history), { role: "user", parts: [{ text: prompt.trim() }] }]`.
  //   2. Get client via `const ai = getGeminiClient();`.
  //   3. Create `const controller = new AbortController();` and a `setTimeout(() => controller.abort(new Error("Request timed out")), timeoutMs)`.
  //   4. Inside try/finally (always `clearTimeout(timer)`):
  //      const config = { abortSignal: controller.signal };
  //      if (systemInstruction) config.systemInstruction = systemInstruction;
  //      const response = await ai.models.generateContent({
  //        model: env.geminiModel,
  //        contents: requestContents,
  //        config,
  //      });
  //   5. Extract `const text = typeof response.text === "string" ? response.text.trim() : "";`
  //      If `!text`, throw a descriptive Error (e.g., empty model response).
  //   6. Return `{ text, rawUsage: response.usageMetadata ?? null }`.
  void getGeminiClient;
  void formatHistoryForGemini;
  void env;
  void prompt;
  void history;
  void contents;
  void systemInstruction;
  void timeoutMs;
  throw new Error(
    "TODO: implement generateAssistantReply({ prompt, history, contents, systemInstruction, timeoutMs })"
  );
}

/**
 * TODO (Phase 3 - Core Logic #2): Implement safe Gemini error classification.
 *
 * Purpose:
 *   Converts any error thrown by `generateAssistantReply` (timeout/abort,
 *   `@google/genai` `ApiError`, missing config, network failure, or unexpected
 *   runtime error) into a safe, user-facing HTTP status and message object
 *   without ever leaking API keys, raw SDK payloads, or stack traces.
 *
 * Docs:
 *   - `@google/genai` ApiError (`error instanceof ApiError`, `error.status`):
 *     https://github.com/googleapis/js-genai
 *   - Gemini API troubleshooting / status codes:
 *     https://ai.google.dev/gemini-api/docs/troubleshooting
 *
 * @param {unknown} err
 *   Any error caught from `generateAssistantReply()`.
 * @returns {{
 *   status: number,
 *   code: string,
 *   message: string,
 *   retryable: boolean
 * }}
 *   Safe error descriptor:
 *     - Timeout / AbortError / TimeoutError -> `{ status: 504, code: "AI_TIMEOUT", message: "...", retryable: true }`
 *     - Upstream 429 / RESOURCE_EXHAUSTED -> `{ status: 429, code: "AI_RATE_LIMITED", message: "...", retryable: true }`
 *     - Missing key (`GeminiConfigError`) or upstream 401/403 -> `{ status: 500, code: "AI_CONFIG_ERROR", message: "...", retryable: false }`
 *     - Upstream 400 (bad request / safety / invalid key) or 404 (bad model ID) ->
 *         safe `400` or `502` with generic message (never leak raw key/config internals)
 *     - Upstream 5xx (500/502/503/504) or network fetch failure (`TypeError`/socket error) ->
 *         `{ status: 502 | 503, code: "AI_UPSTREAM_UNAVAILABLE", message: "...", retryable: true }`
 *     - Fallback unknown error -> `{ status: 500, code: "AI_GENERATION_FAILED", message: "...", retryable: false }`
 *   Side effects: None (pure function).
 *
 * Test cases / assertions to write:
 *   1. `AbortError` / `TimeoutError` -> `status: 504`, `retryable: true`.
 *   2. `ApiError` (or error with `status: 429`) -> `status: 429`, `retryable: true`.
 *   3. `GeminiConfigError` or `status: 401` / `403` -> `status: 500`, `retryable: false`,
 *      and `message` does NOT contain `GEMINI_API_KEY` or raw secret text.
 *   4. Upstream `status: 503` or network `TypeError("fetch failed")` -> `status: 502` or `503`, `retryable: true`.
 *   5. Arbitrary unexpected Error with sensitive text in `err.message` -> returns generic
 *      safe `message` without echoing `err.message` or `err.stack`.
 */
export function classifyGeminiError(err) {
  // TODO: Replace this stub with your error classification logic.
  // Hint: Check in order:
  //   1. `err instanceof GeminiConfigError`
  //   2. `err?.name === "AbortError" || err?.name === "TimeoutError"`
  //   3. `const upstreamStatus = err instanceof ApiError ? err.status : err?.status;`
  //      - 429 -> 429 (retryable: true)
  //      - 401 / 403 -> 500 (config/auth error, retryable: false)
  //      - 400 / 404 -> 400 or 502 depending on cause (never echo raw SDK details)
  //      - 500..599 -> 503 or 502 (retryable: true)
  //   4. Network / fetch errors (e.g., `err?.name === "TypeError"` or `err?.code` like ECONNRESET/ETIMEDOUT/ENOTFOUND) -> 502 (retryable: true)
  //   5. Fallback -> 500 (retryable: false)
  void ApiError;
  void GeminiConfigError;
  void err;
  throw new Error("TODO: implement classifyGeminiError(err)");
}
