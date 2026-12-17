import { Router } from "express";
import mongoose from "mongoose";
import {
  Conversation,
  serializeConversation,
} from "../models/Conversation.js";
import { Message, serializeMessage } from "../models/Message.js";
import { env } from "../config/env.js";
import {
  classifyGeminiError,
  generateAssistantReply,
} from "../services/gemini.service.js";

const router = Router();

export const MAX_PROMPT_LENGTH = 16000;

/**
 * TODO (Phase 3 - Core Logic #3): Implement non-streaming chat turn orchestration.
 *
 * Purpose:
 *   Executes a single non-streaming user -> assistant turn inside an owned
 *   conversation:
 *     1. Verifies the conversation exists AND belongs to `userId`.
 *     2. Loads prior completed messages in chronological order as context
 *        (summarization & token budgeting arrive in Phase 4).
 *     3. Persists the incoming `"user"` message (`status: "completed"`).
 *     4. Calls `generateAssistantReply({ prompt, history, timeoutMs: env.geminiTimeoutMs })`.
 *     5. On success: persists the `"assistant"` message (`status: "completed"`),
 *        updates `conversation.lastMessageAt`, and returns `{ ok: true, ... }`.
 *     6. On Gemini failure: classifies the error via `classifyGeminiError(err)`,
 *        persists an `"assistant"` message with `status: "failed"` and the safe
 *        error message (never raw SDK errors/stack traces), updates
 *        `conversation.lastMessageAt`, and returns `{ ok: false, error, ... }`.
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
 *       conversation: import("mongoose").Document
 *     }
 *   | {
 *       ok: false,
 *       error: { status: number, code: string, message: string, retryable: boolean },
 *       userMessage: import("mongoose").Document,
 *       assistantMessage: import("mongoose").Document,
 *       conversation: import("mongoose").Document
 *     }
 * >}
 *   - Returns `null` if the conversation does not exist or is owned by another user.
 *   - Otherwise returns the persisted `userMessage`, `assistantMessage`, updated
 *     `conversation`, and (on failure) the classified safe `error` object.
 *   Side effects:
 *     - Inserts 2 `Message` documents (`"user"` and `"assistant"`).
 *     - Updates `Conversation.lastMessageAt`.
 *     - Performs one outbound Gemini generation request.
 *
 * Test cases / assertions to write:
 *   1. Returns `null` and creates NO messages when `conversationId` does not exist
 *      or belongs to another user.
 *   2. Happy path: persists `"user"` (`status: "completed"`) and `"assistant"`
 *      (`status: "completed"`, `content` matching Gemini reply), updates
 *      `conversation.lastMessageAt`, and returns `{ ok: true, userMessage, assistantMessage, conversation }`.
 *   3. Passes prior `"completed"` messages in chronological order as `history`
 *      to `generateAssistantReply` (excluding the newly created user prompt from
 *      `history` so it isn't duplicated, and excluding `"failed"` messages).
 *   4. Timeout / upstream error path: still persists the `"user"` message, saves
 *      an `"assistant"` message with `status: "failed"` and `classified.message`,
 *      updates `lastMessageAt`, and returns `{ ok: false, error: classified, userMessage, assistantMessage, conversation }`.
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
  //   4. Try calling `generateAssistantReply({ prompt, history, timeoutMs: env.geminiTimeoutMs })`:
  //      - On success: create assistant Message (`status: "completed"`, `content: reply.text`),
  //        update `conversation.lastMessageAt = new Date(); await conversation.save();`
  //        return `{ ok: true, userMessage, assistantMessage, conversation }`.
  //      - On catch (err): log server-side (`console.error(...)`), classify via
  //        `const error = classifyGeminiError(err);`, create assistant Message
  //        (`status: "failed"`, `content: error.message`), update `conversation.lastMessageAt`,
  //        return `{ ok: false, error, userMessage, assistantMessage, conversation }`.
  void Conversation;
  void Message;
  void env;
  void generateAssistantReply;
  void classifyGeminiError;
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
