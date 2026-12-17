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

export default router;
