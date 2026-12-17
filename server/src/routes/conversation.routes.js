import { Router } from "express";
import mongoose from "mongoose";
import {
  Conversation,
  serializeConversation,
} from "../models/Conversation.js";
import { Message, serializeMessage } from "../models/Message.js";

const router = Router();

export const DEFAULT_CONVERSATION_TITLE = "New Conversation";
export const MAX_TITLE_LENGTH = 120;

/**
 * TODO (Phase 2 - Core Logic #1): Implement conversation creation for a user.
 *
 * Purpose:
 *   Creates and persists a new `Conversation` document owned by `userId`,
 *   normalizing the optional `title` (trimming whitespace and falling back to
 *   `DEFAULT_CONVERSATION_TITLE` when omitted or blank) and initializing
 *   `lastMessageAt` to the current timestamp.
 *
 * Docs:
 *   https://mongoosejs.com/docs/api/model.html#Model.create()
 *
 * @param {{ userId: string, title?: string }} params
 *   - `userId`: Authenticated user's ObjectId hex string (required).
 *   - `title`: Optional raw title string from the client.
 * @returns {Promise<import("mongoose").Document>}
 *   Resolves to the newly created `Conversation` Mongoose document.
 *   Side effects: Inserts one document into the `conversations` collection.
 *
 * Test cases / assertions to write:
 *   1. Creates a conversation with `userId` set to the caller and `title` trimmed
 *      (e.g., `"  Project Ideas  "` -> `"Project Ideas"`).
 *   2. Falls back to `"New Conversation"` when `title` is `undefined`, `""`, or `"   "`.
 *   3. Initializes `summary` to `""`, `summarizedUpToMessageId` to `null`,
 *      `totalTokens` to `0`, and `lastMessageAt` to a valid `Date`.
 *   4. Rejects if `userId` is missing or invalid.
 */
export async function createConversationForUser({ userId, title }) {
  // TODO: Replace this stub with your Mongoose implementation.
  // Hint:
  //   const safeTitle =
  //     typeof title === "string" && title.trim().length > 0
  //       ? title.trim()
  //       : DEFAULT_CONVERSATION_TITLE;
  //   return Conversation.create({
  //     userId,
  //     title: safeTitle,
  //     lastMessageAt: new Date(),
  //   });
  void Conversation;
  void DEFAULT_CONVERSATION_TITLE;
  void userId;
  void title;
  throw new Error("TODO: implement createConversationForUser({ userId, title })");
}

/**
 * TODO (Phase 2 - Core Logic #2): Implement user-scoped conversation listing.
 *
 * Purpose:
 *   Fetches only conversations belonging to `userId`, sorted by most recent
 *   activity (`lastMessageAt` descending, with `updatedAt` and `createdAt`
 *   descending as tie-breakers).
 *
 * Docs:
 *   https://mongoosejs.com/docs/api/model.html#Model.find()
 *   https://mongoosejs.com/docs/api/query.html#Query.prototype.sort()
 *
 * @param {string} userId
 *   Authenticated user's ObjectId hex string.
 * @returns {Promise<Array<import("mongoose").Document>>}
 *   Resolves to an array of `Conversation` documents belonging solely to `userId`.
 *   Returns `[]` if the user has no conversations.
 *   Side effects: None (read-only query).
 *
 * Test cases / assertions to write:
 *   1. Returns `[]` for a user with no conversations.
 *   2. Returns ONLY conversations owned by `userId` and excludes conversations
 *      owned by a second user.
 *   3. Orders results by `lastMessageAt` descending (most recent first),
 *      falling back to `updatedAt`/`createdAt` descending when timestamps tie.
 */
export async function listUserConversations(userId) {
  // TODO: Replace this stub with your Mongoose implementation.
  // Hint:
  //   return Conversation.find({ userId }).sort({
  //     lastMessageAt: -1,
  //     updatedAt: -1,
  //     createdAt: -1,
  //   });
  void Conversation;
  void userId;
  throw new Error("TODO: implement listUserConversations(userId)");
}

/**
 * TODO (Phase 2 - Core Logic #3): Implement ownership-checked conversation rename.
 *
 * Purpose:
 *   Updates a conversation's `title` ONLY when the conversation exists AND
 *   is owned by `userId`. Returns `null` when missing or owned by another user
 *   so callers cannot distinguish or mutate another user's records.
 *
 * Docs:
 *   https://mongoosejs.com/docs/api/model.html#Model.findOneAndUpdate()
 *   Mongoose 9 note: Use `{ returnDocument: "after", runValidators: true }`
 *   instead of the deprecated `{ new: true }` option.
 *   https://mongoosejs.com/docs/migrating_to_9.html
 *
 * @param {{ conversationId: string, userId: string, title: string }} params
 *   - `conversationId`: Target conversation ObjectId hex string.
 *   - `userId`: Authenticated user's ObjectId hex string.
 *   - `title`: Non-empty trimmed new title string.
 * @returns {Promise<import("mongoose").Document | null>}
 *   Resolves to the updated `Conversation` document, or `null` if no matching
 *   conversation owned by `userId` exists.
 *   Side effects: Updates `title` (and `updatedAt`) on the matched document.
 *
 * Test cases / assertions to write:
 *   1. Updates and returns the conversation with the new trimmed `title` when
 *      owned by `userId`.
 *   2. Returns `null` and does NOT modify the database when `conversationId`
 *      belongs to a different user.
 *   3. Returns `null` when `conversationId` is a valid ObjectId that does not exist.
 *   4. Rejects with a Mongoose ValidationError if `title` violates schema rules
 *      (e.g., empty or > 120 chars) because `runValidators: true` is enabled.
 */
export async function renameConversationForUser({
  conversationId,
  userId,
  title,
}) {
  // TODO: Replace this stub with your Mongoose implementation.
  // Hint:
  //   return Conversation.findOneAndUpdate(
  //     { _id: conversationId, userId },
  //     { $set: { title: title.trim() } },
  //     { returnDocument: "after", runValidators: true }
  //   );
  void Conversation;
  void conversationId;
  void userId;
  void title;
  throw new Error(
    "TODO: implement renameConversationForUser({ conversationId, userId, title })"
  );
}

/**
 * TODO (Phase 2 - Core Logic #4): Implement ownership-checked cascade delete.
 *
 * Purpose:
 *   Verifies that `conversationId` exists and is owned by `userId`, deletes the
 *   conversation, and deletes all `Message` documents belonging to that
 *   conversation. Must NEVER delete messages if ownership verification fails.
 *
 * Docs:
 *   https://mongoosejs.com/docs/api/model.html#Model.findOneAndDelete()
 *   https://mongoosejs.com/docs/api/model.html#Model.deleteMany()
 *
 * @param {{ conversationId: string, userId: string }} params
 *   - `conversationId`: Target conversation ObjectId hex string.
 *   - `userId`: Authenticated user's ObjectId hex string.
 * @returns {Promise<{ conversation: import("mongoose").Document, deletedMessagesCount: number } | null>}
 *   Resolves to `{ conversation, deletedMessagesCount }` when owned and deleted,
 *   or `null` if the conversation does not exist or belongs to another user.
 *   Side effects: Deletes the `Conversation` document and all matching `Message` documents.
 *
 * Test cases / assertions to write:
 *   1. When owned by `userId`, deletes the conversation AND all its messages,
 *      returning `{ conversation, deletedMessagesCount }` matching the count removed.
 *   2. Does NOT delete messages belonging to other conversations of the same user.
 *   3. When owned by another user, returns `null` and leaves both that
 *      conversation and its messages completely untouched.
 *   4. When `conversationId` does not exist, returns `null`.
 */
export async function deleteConversationAndMessages({
  conversationId,
  userId,
}) {
  // TODO: Replace this stub with your Mongoose implementation.
  // Hint:
  //   const conversation = await Conversation.findOneAndDelete({
  //     _id: conversationId,
  //     userId,
  //   });
  //   if (!conversation) return null;
  //   const { deletedCount } = await Message.deleteMany({
  //     conversationId: conversation._id,
  //     userId,
  //   });
  //   return { conversation, deletedMessagesCount: deletedCount ?? 0 };
  void Conversation;
  void Message;
  void conversationId;
  void userId;
  throw new Error(
    "TODO: implement deleteConversationAndMessages({ conversationId, userId })"
  );
}

/**
 * TODO (Phase 2 - Core Logic #5): Implement ownership-checked message history fetch.
 *
 * Purpose:
 *   Verifies that `conversationId` exists and belongs to `userId`, then fetches
 *   all `Message` documents for that conversation in chronological order
 *   (`createdAt` ascending, with `_id` ascending as a deterministic tie-breaker).
 *
 * Docs:
 *   https://mongoosejs.com/docs/api/model.html#Model.exists()
 *   https://mongoosejs.com/docs/api/model.html#Model.find()
 *
 * @param {{ conversationId: string, userId: string }} params
 *   - `conversationId`: Target conversation ObjectId hex string.
 *   - `userId`: Authenticated user's ObjectId hex string.
 * @returns {Promise<Array<import("mongoose").Document> | null>}
 *   - Resolves to `null` if the conversation does not exist OR belongs to another user.
 *   - Resolves to an array of `Message` documents (possibly `[]` if empty) in
 *     chronological order when the conversation belongs to `userId`.
 *   Side effects: None (read-only queries).
 *
 * Test cases / assertions to write:
 *   1. Returns `[]` for an owned conversation that has no messages yet.
 *   2. Returns messages sorted oldest-to-newest (`createdAt` ascending).
 *   3. Excludes messages from other conversations.
 *   4. Returns `null` (NOT `[]`) when the conversation does not exist or is owned
 *      by a different user so the route responds with HTTP 404.
 */
export async function getConversationMessagesForUser({
  conversationId,
  userId,
}) {
  // TODO: Replace this stub with your Mongoose implementation.
  // Hint:
  //   const ownsConversation = await Conversation.exists({
  //     _id: conversationId,
  //     userId,
  //   });
  //   if (!ownsConversation) return null;
  //   return Message.find({ conversationId, userId }).sort({
  //     createdAt: 1,
  //     _id: 1,
  //   });
  void Conversation;
  void Message;
  void conversationId;
  void userId;
  throw new Error(
    "TODO: implement getConversationMessagesForUser({ conversationId, userId })"
  );
}

/**
 * Validates that a route `:id` parameter is a 24-character hex ObjectId string.
 * Official docs: https://mongoosejs.com/docs/api/mongoose.html#Mongoose.prototype.isObjectIdOrHexString()
 */
function isValidIdParam(id) {
  return typeof id === "string" && mongoose.isObjectIdOrHexString(id);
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
    const rawTitle = req.body?.title;
    if (rawTitle !== undefined && typeof rawTitle !== "string") {
      return res.status(400).json({ error: "Title must be a string" });
    }

    const trimmedTitle =
      typeof rawTitle === "string" ? rawTitle.trim() : undefined;
    if (trimmedTitle && trimmedTitle.length > MAX_TITLE_LENGTH) {
      return res.status(400).json({
        error: `Title must be ${MAX_TITLE_LENGTH} characters or fewer`,
      });
    }

    const conversation = await createConversationForUser({
      userId: req.userId,
      title: trimmedTitle,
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
    const { id } = req.params;
    if (!isValidIdParam(id)) {
      return res.status(400).json({ error: "Invalid conversation ID" });
    }

    const title =
      typeof req.body?.title === "string" ? req.body.title.trim() : "";
    if (!title) {
      return res.status(400).json({ error: "Title is required" });
    }
    if (title.length > MAX_TITLE_LENGTH) {
      return res.status(400).json({
        error: `Title must be ${MAX_TITLE_LENGTH} characters or fewer`,
      });
    }

    const updated = await renameConversationForUser({
      conversationId: id,
      userId: req.userId,
      title,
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
    const { id } = req.params;
    if (!isValidIdParam(id)) {
      return res.status(400).json({ error: "Invalid conversation ID" });
    }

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
    const { id } = req.params;
    if (!isValidIdParam(id)) {
      return res.status(400).json({ error: "Invalid conversation ID" });
    }

    const messages = await getConversationMessagesForUser({
      conversationId: id,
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
