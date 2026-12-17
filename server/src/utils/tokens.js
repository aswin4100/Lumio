import { Conversation } from "../models/Conversation.js";
import { Message } from "../models/Message.js";
import { User } from "../models/User.js";

function toNonNegativeInt(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

/**
 * Safely extracts and normalizes `@google/genai` `usageMetadata` into
 * `{ prompt, completion, total }` non-negative integers.
 *
 * - `prompt`: `promptTokenCount + toolUsePromptTokenCount`
 * - `completion`: `candidatesTokenCount + thoughtsTokenCount`
 * - `total`: valid `totalTokenCount`, falling back to `prompt + completion`
 *
 * @param {object | null | undefined} rawUsage
 * @returns {{ prompt: number, completion: number, total: number }}
 */
export function normalizeUsageMetadata(rawUsage) {
  if (!rawUsage || typeof rawUsage !== "object" || Array.isArray(rawUsage)) {
    return { prompt: 0, completion: 0, total: 0 };
  }

  const prompt =
    toNonNegativeInt(rawUsage.promptTokenCount) +
    toNonNegativeInt(rawUsage.toolUsePromptTokenCount);

  const completion =
    toNonNegativeInt(rawUsage.candidatesTokenCount) +
    toNonNegativeInt(rawUsage.thoughtsTokenCount);

  const hasValidTotal =
    typeof rawUsage.totalTokenCount === "number" &&
    Number.isFinite(rawUsage.totalTokenCount) &&
    rawUsage.totalTokenCount >= 0;

  const total = hasValidTotal
    ? Math.floor(rawUsage.totalTokenCount)
    : prompt + completion;

  return { prompt, completion, total };
}

/**
 * Persists `tokenCount` on the completed assistant message and atomically
 * increments `Conversation.totalTokens` and `User.tokenUsage` using `$inc`.
 *
 * @param {{
 *   userId: string | import("mongoose").Types.ObjectId,
 *   conversationId: string | import("mongoose").Types.ObjectId,
 *   assistantMessageId: string | import("mongoose").Types.ObjectId,
 *   usage: { prompt: number, completion: number, total: number }
 * }} params
 * @returns {Promise<{
 *   assistantMessage: import("mongoose").Document | null,
 *   conversation: import("mongoose").Document | null,
 *   user: import("mongoose").Document | null
 * }>}
 */
export async function recordTurnTokenUsage({
  userId,
  conversationId,
  assistantMessageId,
  usage,
}) {
  const safeUsage = {
    prompt: toNonNegativeInt(usage?.prompt),
    completion: toNonNegativeInt(usage?.completion),
    total: toNonNegativeInt(usage?.total),
  };

  const [assistantMessage, conversation, user] = await Promise.all([
    Message.findOneAndUpdate(
      { _id: assistantMessageId, conversationId, userId },
      { $set: { tokenCount: safeUsage } },
      { returnDocument: "after" }
    ),
    Conversation.findOneAndUpdate(
      { _id: conversationId, userId },
      { $inc: { totalTokens: safeUsage.total } },
      { returnDocument: "after" }
    ),
    User.findOneAndUpdate(
      { _id: userId },
      {
        $inc: {
          "tokenUsage.promptTokens": safeUsage.prompt,
          "tokenUsage.completionTokens": safeUsage.completion,
          "tokenUsage.totalTokens": safeUsage.total,
        },
      },
      { returnDocument: "after" }
    ),
  ]);

  return { assistantMessage, conversation, user };
}
