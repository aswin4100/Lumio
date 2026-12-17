import { Router } from "express";
import mongoose from "mongoose";
import {
  Conversation,
  serializeConversation,
} from "../models/Conversation.js";
import { Message, serializeMessage } from "../models/Message.js";
import { serializeUser } from "../models/User.js";
import { env } from "../config/env.js";
import {
  classifyGeminiError,
  generateAssistantReply,
  streamAssistantReply,
} from "../services/gemini.service.js";
import {
  normalizeUsageMetadata,
  recordTurnTokenUsage,
} from "../utils/tokens.js";
import {
  buildModelContext,
  shouldRefreshSummary,
  summarizeMessages,
} from "../services/context.service.js";

const router = Router();

export const MAX_PROMPT_LENGTH = 16000;

/**
 * TODO (Phase 3 - Core Logic #3): Implement non-streaming chat turn orchestration.
 *
 * Purpose:
 *   Executes a single non-streaming user -> assistant turn inside an owned
 *   conversation:
 *     1. Verifies the conversation exists AND belongs to `userId`.
 *     2. Loads prior completed messages in chronological order and builds
 *        bounded context via `buildModelContext({ conversation, messages: history,
 *        maxMessages: env.contextWindowMessages, currentPrompt: prompt,
 *        baseSystemInstruction: env.contextSystemPrompt })` (Phase 5).
 *     3. Persists the incoming `"user"` message (`status: "completed"`).
 *     4. Calls `generateAssistantReply({ prompt, contents: modelContext.contents,
 *        systemInstruction: modelContext.systemInstruction, timeoutMs: env.geminiTimeoutMs })`.
 *     5. On success: persists the `"assistant"` message (`status: "completed"`),
 *        normalizes `reply.rawUsage` via `normalizeUsageMetadata()`, atomically
 *        persists token usage via `recordTurnTokenUsage()`, updates
 *        `conversation.lastMessageAt`, optionally refreshes `conversation.summary`
 *        & `conversation.summarizedUpToMessageId` inside a non-fatal try/catch
 *        when `shouldRefreshSummary(...)` is `true`, and returns
 *        `{ ok: true, userMessage, assistantMessage, conversation, user, contextMeta }`.
 *     6. On Gemini failure: classifies the error via `classifyGeminiError(err)`,
 *        persists an `"assistant"` message with `status: "failed"` and the safe
 *        error message (never raw SDK errors/stack traces), updates
 *        `conversation.lastMessageAt` (does NOT increment token counters or
 *        mutate `conversation.summary`), and returns
 *        `{ ok: false, error, userMessage, assistantMessage, conversation, contextMeta }`.
 *
 * Docs:
 *   - Mongoose queries & updates: https://mongoosejs.com/docs/queries.html
 *   - Mongoose 9 `returnDocument: "after"`: https://mongoosejs.com/docs/migrating_to_9.html
 *
 * @param {{ userId: string, conversationId: string, prompt: string }} params
 *   - `userId`: Authenticated user's ObjectId hex string (from `req.userId`).
 *   - `conversationId`: Validated target Conversation ObjectId hex string.
 *   - `prompt`: Trimmed, non-empty user prompt string.
 * @returns {Promise<
 *   | null
 *   | {
 *       ok: true,
 *       userMessage: import("mongoose").Document,
 *       assistantMessage: import("mongoose").Document,
 *       conversation: import("mongoose").Document,
 *       user: import("mongoose").Document | null,
 *       contextMeta?: {
 *         windowSize: number,
 *         includedMessageCount: number,
 *         totalCompletedCount: number,
 *         isWindowed: boolean,
 *         hasSummary: boolean
 *       }
 *     }
 *   | {
 *       ok: false,
 *       error: { status: number, code: string, message: string, retryable: boolean },
 *       userMessage: import("mongoose").Document,
 *       assistantMessage: import("mongoose").Document,
 *       conversation: import("mongoose").Document,
 *       contextMeta?: {
 *         windowSize: number,
 *         includedMessageCount: number,
 *         totalCompletedCount: number,
 *         isWindowed: boolean,
 *         hasSummary: boolean
 *       }
 *     }
 * >}
 *   - Returns `null` if the conversation does not exist or is owned by another user.
 *   - Otherwise returns the persisted `userMessage`, `assistantMessage`, updated
 *     `conversation`, updated `user` (on completed turns), and (on failure) the
 *     classified safe `error` object.
 *   Side effects:
 *     - Inserts 2 `Message` documents (`"user"` and `"assistant"`).
 *     - On completed turns, records `tokenCount` and atomically increments
 *       `Conversation.totalTokens` and `User.tokenUsage`.
 *     - Updates `Conversation.lastMessageAt`.
 *     - Performs one outbound Gemini generation request.
 *
 * Test cases / assertions to write:
 *   1. Returns `null` and creates NO messages when `conversationId` does not exist
 *      or belongs to another user.
 *   2. Happy path: persists `"user"` (`status: "completed"`) and `"assistant"`
 *      (`status: "completed"`, `content` matching Gemini reply, `tokenCount` populated),
 *      atomically increments `conversation.totalTokens` and `user.tokenUsage`, updates
 *      `conversation.lastMessageAt`, and returns `{ ok: true, userMessage, assistantMessage, conversation, user }`.
 *   3. Passes prior `"completed"` messages in chronological order as `history`
 *      to `generateAssistantReply` (excluding the newly created user prompt from
 *      `history` so it isn't duplicated, and excluding `"failed"` messages).
 *   4. Timeout / upstream error path: still persists the `"user"` message, saves
 *      an `"assistant"` message with `status: "failed"` and `classified.message`,
 *      updates `lastMessageAt`, leaves token totals unchanged, and returns
 *      `{ ok: false, error: classified, userMessage, assistantMessage, conversation }`.
 *   5. Never leaks raw SDK errors, API keys, or stack traces into the persisted
 *      failed assistant message or the returned `error.message`.
 */
export async function handleChatTurn({ userId, conversationId, prompt }) {
  // TODO: Replace this stub with your chat turn implementation.
  // Hint:
  //   1. const conversation = await Conversation.findOne({ _id: conversationId, userId });
  //      if (!conversation) return null;
  //   2. const history = await Message.find({
  //        conversationId: conversation._id,
  //        userId,
  //        status: "completed",
  //      }).sort({ createdAt: 1, _id: 1 });
  //   3. const userMessage = await Message.create({
  //        conversationId: conversation._id,
  //        userId,
  //        role: "user",
  //        content: prompt,
  //        status: "completed",
  //      });
  //   4. Build bounded context (Phase 5):
  //      const modelContext = buildModelContext({
  //        conversation,
  //        messages: history,
  //        maxMessages: env.contextWindowMessages,
  //        currentPrompt: prompt,
  //        currentUserMessageId: userMessage._id.toString(),
  //        baseSystemInstruction: env.contextSystemPrompt,
  //      });
  //   5. Try calling `generateAssistantReply({ prompt, contents: modelContext.contents, systemInstruction: modelContext.systemInstruction, timeoutMs: env.geminiTimeoutMs })`:
  //      - On success:
  //        a. Create assistant Message (`status: "completed"`, `content: reply.text`).
  //        b. Normalize usage: `const usage = normalizeUsageMetadata(reply.rawUsage);`
  //        c. Atomically persist usage:
  //           `const tracked = await recordTurnTokenUsage({ userId, conversationId: conversation._id, assistantMessageId: assistantMessage._id, usage });`
  //        d. Update `lastMessageAt` on the conversation.
  //        e. Optional rolling summary refresh (non-fatal try/catch):
  //           Compute `allCompleted = [...history, userMessage, assistantMessage]` and
  //           `summarizedCount` (index + 1 of `conversation.summarizedUpToMessageId` in `allCompleted`, or `0`).
  //           If `shouldRefreshSummary({ messageCount: allCompleted.length, summarizedCount, maxMessages: env.contextWindowMessages, triggerThreshold: env.contextSummaryTriggerMessages })`,
  //           slice the overflow `allCompleted.slice(summarizedCount, allCompleted.length - env.contextWindowMessages)`,
  //           call `summarizeMessages({ existingSummary: conversation.summary, messagesToSummarize: overflow })`,
  //           and persist `summary` + `summarizedUpToMessageId` on the conversation.
  //        f. Return `{ ok: true, userMessage, assistantMessage, conversation, user, contextMeta }`.
  //      - On catch (err): log server-side (`console.error(...)`), classify via
  //        `const error = classifyGeminiError(err);`, create assistant Message
  //        (`status: "failed"`, `content: error.message`), update `conversation.lastMessageAt`,
  //        return `{ ok: false, error, userMessage, assistantMessage, conversation, contextMeta }`.
  void Conversation;
  void Message;
  void env;
  void generateAssistantReply;
  void classifyGeminiError;
  void normalizeUsageMetadata;
  void recordTurnTokenUsage;
  void buildModelContext;
  void shouldRefreshSummary;
  void summarizeMessages;
  void userId;
  void conversationId;
  void prompt;
  throw new Error(
    "TODO: implement handleChatTurn({ userId, conversationId, prompt })"
  );
}

/**
 * POST /api/chat
 * Validates input, delegates turn execution to handleChatTurn(), and returns
 * serialized messages + conversation (or a safe classified error on failure).
 */
router.post("/", async (req, res, next) => {
  try {
    const conversationId = req.body?.conversationId;
    if (
      typeof conversationId !== "string" ||
      !mongoose.isObjectIdOrHexString(conversationId)
    ) {
      return res.status(400).json({ error: "Valid conversationId is required" });
    }

    const prompt =
      typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt) {
      return res.status(400).json({ error: "Prompt is required" });
    }
    if (prompt.length > MAX_PROMPT_LENGTH) {
      return res.status(400).json({
        error: `Prompt must be ${MAX_PROMPT_LENGTH} characters or fewer`,
      });
    }

    const result = await handleChatTurn({
      userId: req.userId,
      conversationId,
      prompt,
    });

    if (!result) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    const serializedPayload = {
      userMessage: result.userMessage
        ? serializeMessage(result.userMessage)
        : null,
      assistantMessage: result.assistantMessage
        ? serializeMessage(result.assistantMessage)
        : null,
      conversation: result.conversation
        ? serializeConversation(result.conversation)
        : null,
      user: result.user ? serializeUser(result.user) : null,
      contextMeta: result.contextMeta ?? null,
    };

    if (!result.ok) {
      const status =
        Number.isInteger(result.error?.status) &&
        result.error.status >= 400 &&
        result.error.status <= 599
          ? result.error.status
          : 500;

      return res.status(status).json({
        error: result.error?.message || "Failed to generate assistant reply",
        code: result.error?.code || "AI_GENERATION_FAILED",
        retryable: Boolean(result.error?.retryable),
        ...serializedPayload,
      });
    }

    return res.status(201).json(serializedPayload);
  } catch (err) {
    return next(err);
  }
});

/**
 * TODO (Phase 6 - Core Logic #2): Implement safe Server-Sent Events frame writer.
 *
 * Purpose:
 *   Formats a single SSE frame (`event: <eventName>\ndata: <JSON>\n\n`) and
 *   writes it to an open Express response stream without throwing if the client
 *   socket has already closed or ended.
 *
 * Docs:
 *   - MDN Server-Sent Events format:
 *     https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events#event_stream_format
 *   - Node.js `http.ServerResponse` (`res.writableEnded`, `res.destroyed`, `res.write`):
 *     https://nodejs.org/api/http.html#class-httpserverresponse
 *
 * @param {import("express").Response} res
 *   Express response object configured for `text/event-stream`.
 * @param {string} eventName
 *   SSE event type name (e.g., `"meta"`, `"chunk"`, `"done"`, `"error"`).
 *   Must not contain newlines.
 * @param {unknown} payload
 *   JSON-serializable event payload object.
 * @returns {boolean}
 *   Returns `true` if the frame was written to `res`, or `false` if `res` was
 *   already ended/destroyed (or if writing failed because the socket closed).
 *   Side effects: Writes one UTF-8 SSE frame to the HTTP response stream when open.
 *
 * Test cases / assertions to write:
 *   1. Writes exact string `event: chunk\ndata: {"delta":"Hello"}\n\n` to a mock
 *      open `res` and returns `true`.
 *   2. Returns `false` and does NOT call `res.write` when `res.writableEnded === true`
 *      or `res.destroyed === true`.
 *   3. Sanitizes/validates `eventName` (no `\r`/`\n` header injection) and safely
 *      handles `res.write` throwing (returning `false` instead of crashing the server).
 */
export function writeSseEvent(res, eventName, payload) {
  // TODO: Replace this stub with your safe SSE writer implementation.
  // Hint:
  //   1. If `!res || res.writableEnded || res.destroyed` return `false`.
  //   2. Sanitize/validate `eventName` (single-line non-empty string).
  //   3. Format: `const frame = \`event: \${eventName}\ndata: \${JSON.stringify(payload)}\n\n\`;`
  //   4. Inside try/catch: `res.write(frame); return true;` (in catch: return `false`).
  void res;
  void eventName;
  void payload;
  throw new Error("TODO: implement writeSseEvent(res, eventName, payload)");
}

/**
 * TODO (Phase 6 - Core Logic #3): Implement SSE streaming chat turn orchestration.
 *
 * Purpose:
 *   Handles a full streaming chat turn over Server-Sent Events (`POST /api/chat/stream`):
 *     1. Verifies conversation ownership (`Conversation.findOne({ _id: conversationId, userId })`).
 *        If missing or not owned, responds with HTTP `404` JSON BEFORE setting SSE headers.
 *     2. Loads prior completed messages in chronological order, persists the `"user"`
 *        message (`status: "completed"`), and builds bounded context via Phase 5's
 *        `buildModelContext(...)`.
 *     3. Sets SSE response headers:
 *          - `Content-Type: text/event-stream; charset=utf-8`
 *          - `Cache-Control: no-cache, no-transform`
 *          - `Connection: keep-alive`
 *          - `X-Accel-Buffering: no`
 *        and calls `res.flushHeaders?.()` so the client receives headers immediately.
 *     4. Emits an initial `meta` SSE event: `{ userMessage, contextMeta }`.
 *     5. Creates an `AbortController` and listens for client disconnect using
 *        **`res.on("close", ...)`** (checking `!res.writableEnded`).
 *        IMPORTANT Node 18+/20+ POST gotcha: Do NOT rely on `req.on("close")` alone
 *        after `express.json()` parses the POST body, because `req`'s readable stream
 *        closes as soon as the request body finishes reading—not when the client disconnects!
 *     6. Calls `streamAssistantReply({ prompt, contents, systemInstruction, timeoutMs: env.geminiTimeoutMs, signal: abortController.signal, onChunk })`,
 *        tracking partial text locally and calling `writeSseEvent(res, "chunk", { delta })`
 *        for each streamed piece.
 *     7. Finalization:
 *        - On success: persists `"assistant"` message (`status: "completed"`),
 *          normalizes & records token usage via `normalizeUsageMetadata` +
 *          `recordTurnTokenUsage`, updates `conversation.lastMessageAt`, optionally
 *          runs non-fatal rolling summary refresh (`shouldRefreshSummary` +
 *          `summarizeMessages`), emits `done` SSE event with serialized
 *          `{ userMessage, assistantMessage, conversation, user, contextMeta }`,
 *          and ends `res`.
 *        - On client disconnect / abort (`clientDisconnected` / `abortController.signal.aborted`):
 *          persists `"assistant"` message with `status: "aborted"` and partial
 *          text (or `"[Response stopped]"` if nothing was streamed yet), updates
 *          `conversation.lastMessageAt`, does NOT record token usage, and ends `res`
 *          cleanly without writing to a closed socket.
 *        - On Gemini timeout or upstream error: classifies via `classifyGeminiError(err)`,
 *          persists `"assistant"` message with `status: "failed"` and safe
 *          `error.message`, updates `conversation.lastMessageAt`, emits `error`
 *          SSE event with `{ error, code, retryable, userMessage, assistantMessage, conversation }`,
 *          and ends `res`.
 *     8. Always removes the `res` `"close"` listener in `finally`.
 *
 * Docs:
 *   - `@google/genai` streaming: https://ai.google.dev/gemini-api/docs/text-generation#streaming
 *   - Express `res.flushHeaders`: https://expressjs.com/en/5x/api.html
 *   - MDN SSE: https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events
 *
 * @param {{
 *   userId: string,
 *   conversationId: string,
 *   prompt: string,
 *   req: import("express").Request,
 *   res: import("express").Response
 * }} params
 * @returns {Promise<void>}
 *   Side effects:
 *     - Writes SSE headers and `meta` / `chunk` / `done` or `error` events to `res`, then calls `res.end()`.
 *     - Inserts `"user"` and `"assistant"` `Message` documents (`"completed"`, `"aborted"`, or `"failed"`).
 *     - Updates `Conversation.lastMessageAt` (and on completed turns: `tokenCount`, `Conversation.totalTokens`, `User.tokenUsage`, and optional rolling summary).
 *
 * Test cases / assertions to write:
 *   1. Missing or unowned conversation -> sends `404` JSON without setting `text/event-stream`
 *      headers and creates zero messages.
 *   2. Happy path -> sets SSE headers, emits `meta`, emits 1+ `chunk` events, persists
 *      `"completed"` assistant message with `tokenCount`, increments `Conversation.totalTokens`
 *      and `User.tokenUsage`, emits `done` with serialized payloads, and ends `res`.
 *   3. Client disconnect mid-stream (`res` emits `"close"` before `res.writableEnded`) ->
 *      aborts `AbortController`, persists `"assistant"` with `status: "aborted"` and any
 *      partial text, does NOT increment token counts, and does NOT throw writing to a closed socket.
 *   4. Timeout / upstream error -> persists `"assistant"` with `status: "failed"` and safe
 *      classified message, emits `error` SSE event with no raw SDK text/stack traces, and ends `res`.
 */
export async function handleStreamingChatTurn({
  userId,
  conversationId,
  prompt,
  req,
  res,
}) {
  // TODO: Replace this stub with your streaming SSE turn implementation.
  // Hint:
  //   1. Check `const conversation = await Conversation.findOne({ _id: conversationId, userId });`
  //      if (!conversation) { res.status(404).json({ error: "Conversation not found" }); return; }
  //   2. Load prior completed history, create `userMessage`, and call `buildModelContext(...)`.
  //   3. Set SSE headers (`Content-Type`, `Cache-Control`, `Connection`, `X-Accel-Buffering`)
  //      and call `res.flushHeaders?.()`.
  //   4. Emit `writeSseEvent(res, "meta", { userMessage: serializeMessage(userMessage), contextMeta })`.
  //   5. Setup `const abortController = new AbortController(); let clientDisconnected = false;`
  //      Attach `const onClose = () => { if (!res.writableEnded) { clientDisconnected = true; abortController.abort(new Error("Client disconnected")); } };`
  //      `res.on("close", onClose);`
  //   6. Stream via `streamAssistantReply({ ..., signal: abortController.signal, onChunk: (delta) => { partialText += delta; writeSseEvent(res, "chunk", { delta }); } })`.
  //   7. Handle completed, aborted (`clientDisconnected`), and failed branches cleanly,
  //      removing `onClose` via `res.off("close", onClose)` and calling `if (!res.writableEnded) res.end()` in `finally`.
  void Conversation;
  void Message;
  void serializeConversation;
  void serializeMessage;
  void serializeUser;
  void env;
  void streamAssistantReply;
  void classifyGeminiError;
  void normalizeUsageMetadata;
  void recordTurnTokenUsage;
  void buildModelContext;
  void shouldRefreshSummary;
  void summarizeMessages;
  void writeSseEvent;
  void userId;
  void conversationId;
  void prompt;
  void req;
  void res;
  throw new Error(
    "TODO: implement handleStreamingChatTurn({ userId, conversationId, prompt, req, res })"
  );
}

/**
 * POST /api/chat/stream
 * Validates input as standard JSON before delegating to handleStreamingChatTurn()
 * for Server-Sent Events streaming.
 */
router.post("/stream", async (req, res, next) => {
  try {
    const conversationId = req.body?.conversationId;
    if (
      typeof conversationId !== "string" ||
      !mongoose.isObjectIdOrHexString(conversationId)
    ) {
      return res.status(400).json({ error: "Valid conversationId is required" });
    }

    const prompt =
      typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt) {
      return res.status(400).json({ error: "Prompt is required" });
    }
    if (prompt.length > MAX_PROMPT_LENGTH) {
      return res.status(400).json({
        error: `Prompt must be ${MAX_PROMPT_LENGTH} characters or fewer`,
      });
    }

    await handleStreamingChatTurn({
      userId: req.userId,
      conversationId,
      prompt,
      req,
      res,
    });
  } catch (err) {
    if (!res.headersSent) {
      return next(err);
    }

    console.error("Unhandled error during SSE chat stream:", err);
    if (!res.writableEnded && !res.destroyed) {
      try {
        writeSseEvent(res, "error", {
          error: "Streaming response failed unexpectedly",
          code: "STREAM_INTERNAL_ERROR",
          retryable: true,
        });
      } catch {
        // Ignore errors if writeSseEvent is still a stub or socket closed.
      }
      res.end();
    }
  }
});

export default router;
