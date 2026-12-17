import { Router } from "express";
import {
  Conversation,
  serializeConversation,
} from "../models/Conversation.js";
import { Message, serializeMessage } from "../models/Message.js";
import {
  MAX_CONVERSATION_TITLE_LENGTH,
  validateConversationTitle,
  validateObjectId,
} from "../utils/validation.js";

const router = Router();

export const DEFAULT_CONVERSATION_TITLE = "New Conversation";
export const MAX_TITLE_LENGTH = MAX_CONVERSATION_TITLE_LENGTH;

/**
 * Creates and persists a new `Conversation` document owned by `userId`,
 * trimming `title` (falling back to `DEFAULT_CONVERSATION_TITLE`) and
 * initializing `lastMessageAt`.
 *
 * @param {{ userId: string, title?: string }} params
 * @returns {Promise<import("mongoose").Document>}
 */
export async function createConversationForUser({ userId, title }) {
  if (!userId) {
    throw new Error("userId is required to create a conversation");
  }

  const safeTitle =
    typeof title === "string" && title.trim().length > 0
      ? title.trim()
      : DEFAULT_CONVERSATION_TITLE;

  return Conversation.create({
    userId,
    title: safeTitle,
    lastMessageAt: new Date(),
  });
}

/**
 * Fetches only conversations owned by `userId`, sorted by recent activity
 * (`lastMessageAt` descending, falling back to `updatedAt` and `createdAt`).
 *
 * @param {string} userId
 * @returns {Promise<Array<import("mongoose").Document>>}
 */
export async function listUserConversations(userId) {
  return Conversation.find({ userId }).sort({
    lastMessageAt: -1,
    updatedAt: -1,
    createdAt: -1,
  });
}

/**
 * Updates `title` ONLY when the conversation exists AND matches `userId`.
 * Returns `null` if missing or owned by another user.
 *
 * @param {{ conversationId: string, userId: string, title: string }} params
 * @returns {Promise<import("mongoose").Document | null>}
 */
export async function renameConversationForUser({
  conversationId,
  userId,
  title,
}) {
  const nextTitle = typeof title === "string" ? title.trim() : title;
  return Conversation.findOneAndUpdate(
    { _id: conversationId, userId },
    { $set: { title: nextTitle } },
    { returnDocument: "after", runValidators: true }
  );
}

/**
 * Verifies ownership (`_id` + `userId`), deletes the conversation, and deletes
 * all associated `Message` documents. Returns `null` if missing or unowned.
 *
 * @param {{ conversationId: string, userId: string }} params
 * @returns {Promise<{ conversation: import("mongoose").Document, deletedMessagesCount: number } | null>}
 */
export async function deleteConversationAndMessages({
  conversationId,
  userId,
}) {
  const conversation = await Conversation.findOneAndDelete({
    _id: conversationId,
    userId,
  });
  if (!conversation) {
    return null;
  }

  const { deletedCount } = await Message.deleteMany({
    conversationId: conversation._id,
    userId,
  });

  return {
    conversation,
    deletedMessagesCount: deletedCount ?? 0,
  };
}

/**
 * Verifies the conversation belongs to `userId` before returning its messages
 * in chronological order (`createdAt` ascending). Returns `null` if missing
 * or owned by another user.
 *
 * @param {{ conversationId: string, userId: string }} params
 * @returns {Promise<Array<import("mongoose").Document> | null>}
 */
export async function getConversationMessagesForUser({
  conversationId,
  userId,
}) {
  const ownsConversation = await Conversation.exists({
    _id: conversationId,
    userId,
  });
  if (!ownsConversation) {
    return null;
  }

  return Message.find({ conversationId, userId }).sort({
    createdAt: 1,
    _id: 1,
  });
}

/**
 * GET /api/conversations
 * Lists all conversations owned by the authenticated user.
 */
router.get("/", async (req, res, next) => {
  try {
    const conversations = await listUserConversations(req.userId);
    return res.status(200).json({
      conversations: conversations.map(serializeConversation),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/conversations
 * Creates a new conversation owned by the authenticated user.
 */
router.post("/", async (req, res, next) => {
  try {
    const titleCheck = validateConversationTitle(req.body?.title, {
      required: false,
    });
    if (!titleCheck.ok) {
      return res.status(400).json({ error: titleCheck.error });
    }

    const conversation = await createConversationForUser({
      userId: req.userId,
      title: titleCheck.value,
    });

    return res.status(201).json({
      conversation: serializeConversation(conversation),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/conversations/:id
 * Renames a conversation owned by the authenticated user.
 */
router.patch("/:id", async (req, res, next) => {
  try {
    const idCheck = validateObjectId(req.params.id, "conversation ID");
    if (!idCheck.ok) {
      return res.status(400).json({ error: idCheck.error });
    }

    const titleCheck = validateConversationTitle(req.body?.title, {
      required: true,
    });
    if (!titleCheck.ok) {
      return res.status(400).json({ error: titleCheck.error });
    }

    const updated = await renameConversationForUser({
      conversationId: idCheck.value,
      userId: req.userId,
      title: titleCheck.value,
    });

    if (!updated) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    return res.status(200).json({
      conversation: serializeConversation(updated),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/conversations/:id
 * Deletes an owned conversation and all of its associated messages.
 */
router.delete("/:id", async (req, res, next) => {
  try {
    const idCheck = validateObjectId(req.params.id, "conversation ID");
    if (!idCheck.ok) {
      return res.status(400).json({ error: idCheck.error });
    }
    const id = idCheck.value;

    const result = await deleteConversationAndMessages({
      conversationId: id,
      userId: req.userId,
    });

    if (!result) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    const deletedId =
      result.conversation?._id?.toString?.() ??
      result._id?.toString?.() ??
      id;
    const deletedMessagesCount = result.deletedMessagesCount ?? 0;

    return res.status(200).json({
      deletedId,
      deletedMessagesCount,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/conversations/:id/messages
 * Returns chronological message history for an owned conversation.
 */
router.get("/:id/messages", async (req, res, next) => {
  try {
    const idCheck = validateObjectId(req.params.id, "conversation ID");
    if (!idCheck.ok) {
      return res.status(400).json({ error: idCheck.error });
    }

    const messages = await getConversationMessagesForUser({
      conversationId: idCheck.value,
      userId: req.userId,
    });

    if (messages === null) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    return res.status(200).json({
      messages: messages.map(serializeMessage),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
