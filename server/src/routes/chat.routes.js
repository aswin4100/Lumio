import { Router } from "express";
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
import {
  MAX_PROMPT_LENGTH,
  validateChatPayload,
} from "../utils/validation.js";
import { logger } from "../utils/logger.js";

const router = Router();

export { MAX_PROMPT_LENGTH };

async function maybeRefreshConversationSummary({
  conversation,
  userId,
  allCompleted,
}) {
  try {
    const summarizedUpTo = conversation.summarizedUpToMessageId
      ? conversation.summarizedUpToMessageId.toString()
      : null;

    const summarizedIdx = summarizedUpTo
      ? allCompleted.findIndex((msg) => msg._id.toString() === summarizedUpTo)
      : -1;
    const summarizedCount = summarizedIdx >= 0 ? summarizedIdx + 1 : 0;

    const needsSummary = shouldRefreshSummary({
      messageCount: allCompleted.length,
      summarizedCount,
      maxMessages: env.contextWindowMessages,
      triggerThreshold: env.contextSummaryTriggerMessages,
    });

    if (!needsSummary) {
      return conversation;
    }

    const overflowEnd = allCompleted.length - env.contextWindowMessages;
    const overflow = allCompleted.slice(summarizedCount, overflowEnd);
    if (overflow.length === 0) {
      return conversation;
    }

    const updatedSummary = await summarizeMessages({
      existingSummary: conversation.summary ?? "",
      messagesToSummarize: overflow,
      timeoutMs: env.geminiTimeoutMs,
    });

    if (!updatedSummary) {
      return conversation;
    }

    const refreshed = await Conversation.findOneAndUpdate(
      { _id: conversation._id, userId },
      {
        $set: {
          summary: updatedSummary,
          summarizedUpToMessageId: overflow[overflow.length - 1]._id,
        },
      },
      { returnDocument: "after" }
    );

    return refreshed ?? conversation;
  } catch (err) {
    logger.warn("Rolling summary refresh failed (non-fatal)", {
      conversationId: conversation._id.toString(),
      userId,
      err,
    });
    return conversation;
  }
}

/**
 * Executes a single non-streaming user -> assistant turn inside an owned
 * conversation with bounded context, token usage tracking, and safe failure persistence.
 *
 * @param {{ userId: string, conversationId: string, prompt: string }} params
 */
export async function handleChatTurn({ userId, conversationId, prompt }) {
  const conversation = await Conversation.findOne({
    _id: conversationId,
    userId,
  });
  if (!conversation) {
    return null;
  }

  const history = await Message.find({
    conversationId: conversation._id,
    userId,
    status: "completed",
  }).sort({ createdAt: 1, _id: 1 });

  const userMessage = await Message.create({
    conversationId: conversation._id,
    userId,
    role: "user",
    content: prompt,
    status: "completed",
  });

  const modelContext = buildModelContext({
    conversation,
    messages: history,
    maxMessages: env.contextWindowMessages,
    currentPrompt: prompt,
    currentUserMessageId: userMessage._id.toString(),
    baseSystemInstruction: env.contextSystemPrompt,
  });

  const baseContextMeta = {
    windowSize: env.contextWindowMessages,
    includedMessageCount: modelContext.includedMessageCount,
    totalCompletedCount: modelContext.totalCompletedCount,
    isWindowed: modelContext.isWindowed,
    hasSummary: modelContext.hasSummary,
  };

  try {
    const reply = await generateAssistantReply({
      prompt,
      contents: modelContext.contents,
      systemInstruction: modelContext.systemInstruction,
      timeoutMs: env.geminiTimeoutMs,
    });

    const createdAssistant = await Message.create({
      conversationId: conversation._id,
      userId,
      role: "assistant",
      content: reply.text,
      status: "completed",
    });

    const usage = normalizeUsageMetadata(reply.rawUsage);
    const tracked = await recordTurnTokenUsage({
      userId,
      conversationId: conversation._id,
      assistantMessageId: createdAssistant._id,
      usage,
    });

    let updatedConversation =
      (await Conversation.findOneAndUpdate(
        { _id: conversation._id, userId },
        { $set: { lastMessageAt: new Date() } },
        { returnDocument: "after" }
      )) ??
      tracked.conversation ??
      conversation;

    const finalAssistant = tracked.assistantMessage ?? createdAssistant;
    const allCompleted = [...history, userMessage, finalAssistant];
    updatedConversation = await maybeRefreshConversationSummary({
      conversation: updatedConversation,
      userId,
      allCompleted,
    });

    return {
      ok: true,
      userMessage,
      assistantMessage: finalAssistant,
      conversation: updatedConversation,
      user: tracked.user ?? null,
      contextMeta: {
        ...baseContextMeta,
        hasSummary: Boolean(updatedConversation?.summary?.trim()),
      },
    };
  } catch (err) {
    logger.error("Non-streaming chat turn failed", {
      conversationId,
      userId,
      err,
    });

    const classified = classifyGeminiError(err);
    const failedAssistant = await Message.create({
      conversationId: conversation._id,
      userId,
      role: "assistant",
      content: classified.message,
      status: "failed",
    });

    const updatedConversation =
      (await Conversation.findOneAndUpdate(
        { _id: conversation._id, userId },
        { $set: { lastMessageAt: new Date() } },
        { returnDocument: "after" }
      )) ?? conversation;

    return {
      ok: false,
      error: classified,
      userMessage,
      assistantMessage: failedAssistant,
      conversation: updatedConversation,
      contextMeta: baseContextMeta,
    };
  }
}

/**
 * POST /api/chat
 * Validates input, delegates turn execution to handleChatTurn(), and returns
 * serialized messages + conversation (or a safe classified error on failure).
 */
router.post("/", async (req, res, next) => {
  try {
    const validation = validateChatPayload(req.body);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    const { conversationId, prompt } = validation.value;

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
 * Safely formats and writes a single SSE frame (`event: <name>\ndata: <JSON>\n\n`)
 * to an open Express response stream without throwing if already closed.
 *
 * @param {import("express").Response} res
 * @param {string} eventName
 * @param {unknown} payload
 * @returns {boolean}
 */
export function writeSseEvent(res, eventName, payload) {
  if (!res || res.writableEnded || res.destroyed) {
    return false;
  }

  const safeEvent =
    typeof eventName === "string"
      ? eventName.replace(/[\r\n]/g, "").trim()
      : "";
  if (!safeEvent) {
    return false;
  }

  try {
    res.write(`event: ${safeEvent}\ndata: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Handles a streaming chat turn over Server-Sent Events (`POST /api/chat/stream`),
 * tracking client disconnects via `res.on("close")` (`!res.writableEnded`) and
 * persisting `"completed"`, `"aborted"`, or `"failed"` assistant messages cleanly.
 *
 * @param {{
 *   userId: string,
 *   conversationId: string,
 *   prompt: string,
 *   req: import("express").Request,
 *   res: import("express").Response
 * }} params
 * @returns {Promise<void>}
 */
export async function handleStreamingChatTurn({
  userId,
  conversationId,
  prompt,
  req,
  res,
}) {
  void req;

  const conversation = await Conversation.findOne({
    _id: conversationId,
    userId,
  });
  if (!conversation) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }

  const history = await Message.find({
    conversationId: conversation._id,
    userId,
    status: "completed",
  }).sort({ createdAt: 1, _id: 1 });

  const userMessage = await Message.create({
    conversationId: conversation._id,
    userId,
    role: "user",
    content: prompt,
    status: "completed",
  });

  const modelContext = buildModelContext({
    conversation,
    messages: history,
    maxMessages: env.contextWindowMessages,
    currentPrompt: prompt,
    currentUserMessageId: userMessage._id.toString(),
    baseSystemInstruction: env.contextSystemPrompt,
  });

  const baseContextMeta = {
    windowSize: env.contextWindowMessages,
    includedMessageCount: modelContext.includedMessageCount,
    totalCompletedCount: modelContext.totalCompletedCount,
    isWindowed: modelContext.isWindowed,
    hasSummary: modelContext.hasSummary,
  };

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  writeSseEvent(res, "meta", {
    userMessage: serializeMessage(userMessage),
    contextMeta: baseContextMeta,
  });

  const abortController = new AbortController();
  let clientDisconnected = false;
  let partialText = "";

  const onClose = () => {
    if (!res.writableEnded) {
      clientDisconnected = true;
      const disconnectErr = new Error("Client disconnected");
      disconnectErr.name = "AbortError";
      abortController.abort(disconnectErr);
    }
  };

  res.on("close", onClose);

  try {
    const reply = await streamAssistantReply({
      prompt,
      contents: modelContext.contents,
      systemInstruction: modelContext.systemInstruction,
      timeoutMs: env.geminiTimeoutMs,
      signal: abortController.signal,
      onChunk: (delta) => {
        partialText += delta;
        writeSseEvent(res, "chunk", { delta });
      },
    });

    const createdAssistant = await Message.create({
      conversationId: conversation._id,
      userId,
      role: "assistant",
      content: reply.text,
      status: "completed",
    });

    const usage = normalizeUsageMetadata(reply.rawUsage);
    const tracked = await recordTurnTokenUsage({
      userId,
      conversationId: conversation._id,
      assistantMessageId: createdAssistant._id,
      usage,
    });

    let updatedConversation =
      (await Conversation.findOneAndUpdate(
        { _id: conversation._id, userId },
        { $set: { lastMessageAt: new Date() } },
        { returnDocument: "after" }
      )) ??
      tracked.conversation ??
      conversation;

    const finalAssistant = tracked.assistantMessage ?? createdAssistant;
    const allCompleted = [...history, userMessage, finalAssistant];
    updatedConversation = await maybeRefreshConversationSummary({
      conversation: updatedConversation,
      userId,
      allCompleted,
    });

    writeSseEvent(res, "done", {
      userMessage: serializeMessage(userMessage),
      assistantMessage: serializeMessage(finalAssistant),
      conversation: serializeConversation(updatedConversation),
      user: tracked.user ? serializeUser(tracked.user) : null,
      contextMeta: {
        ...baseContextMeta,
        hasSummary: Boolean(updatedConversation?.summary?.trim()),
      },
    });
  } catch (err) {
    if (clientDisconnected || abortController.signal.aborted) {
      await Message.create({
        conversationId: conversation._id,
        userId,
        role: "assistant",
        content: partialText.trim() || "[Response stopped]",
        status: "aborted",
      });

      await Conversation.findOneAndUpdate(
        { _id: conversation._id, userId },
        { $set: { lastMessageAt: new Date() } },
        { returnDocument: "after" }
      );
      return;
    }

    logger.error("Streaming chat turn failed", {
      conversationId,
      userId,
      err,
    });

    const classified = classifyGeminiError(err);
    const failedAssistant = await Message.create({
      conversationId: conversation._id,
      userId,
      role: "assistant",
      content: classified.message,
      status: "failed",
    });

    const updatedConversation =
      (await Conversation.findOneAndUpdate(
        { _id: conversation._id, userId },
        { $set: { lastMessageAt: new Date() } },
        { returnDocument: "after" }
      )) ?? conversation;

    writeSseEvent(res, "error", {
      error: classified.message,
      code: classified.code,
      retryable: classified.retryable,
      userMessage: serializeMessage(userMessage),
      assistantMessage: serializeMessage(failedAssistant),
      conversation: serializeConversation(updatedConversation),
    });
  } finally {
    res.off("close", onClose);
    if (!res.writableEnded && !res.destroyed) {
      res.end();
    }
  }
}

/**
 * POST /api/chat/stream
 * Validates input as standard JSON before delegating to handleStreamingChatTurn()
 * for Server-Sent Events streaming.
 */
router.post("/stream", async (req, res, next) => {
  try {
    const validation = validateChatPayload(req.body);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    const { conversationId, prompt } = validation.value;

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
