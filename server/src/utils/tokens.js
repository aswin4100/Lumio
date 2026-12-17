import { Conversation } from "../models/Conversation.js";
import { Message } from "../models/Message.js";
import { User } from "../models/User.js";

/**
 * TODO (Phase 4 - Core Logic #1): Implement Gemini usage metadata normalization.
 *
 * Purpose:
 *   Safely extracts and normalizes raw token usage metadata returned by
 *   `@google/genai` (`response.usageMetadata`, a `GenerateContentResponseUsageMetadata`
 *   object) into `{ prompt, completion, total }` non-negative integers.
 *
 * Field mapping rules (per official @google/genai docs):
 *   - `prompt`: non-negative int(`promptTokenCount`) + non-negative int(`toolUsePromptTokenCount`)
 *     (Note: `cachedContentTokenCount` is already included in `promptTokenCount`, so do NOT double-count it.)
 *   - `completion`: non-negative int(`candidatesTokenCount`) + non-negative int(`thoughtsTokenCount`)
 *   - `total`: non-negative int(`totalTokenCount`) when explicitly present and valid,
 *     otherwise fall back to `prompt + completion`.
 *   - Any missing, `null`, `undefined`, non-finite (`NaN`/`Infinity`), negative,
 *     or non-numeric values default safely to `0`.
 *
 * Docs:
 *   - Gemini API tokens: https://ai.google.dev/gemini-api/docs/tokens
 *   - @google/genai JS SDK: https://github.com/googleapis/js-genai
 *
 * @param {object | null | undefined} rawUsage
 *   Raw `response.usageMetadata` object from `@google/genai` (or null/undefined).
 * @returns {{ prompt: number, completion: number, total: number }}
 *   Normalized non-negative integer token counts.
 *   Defaults to `{ prompt: 0, completion: 0, total: 0 }` if `rawUsage` is absent
 *   or not a plain object.
 *   Side effects: None (pure function).
 *
 * Test cases / assertions to write:
 *   1. `normalizeUsageMetadata(null)` / `undefined` / `"{}"` -> `{ prompt: 0, completion: 0, total: 0 }`.
 *   2. Standard response `{ promptTokenCount: 120, candidatesTokenCount: 45, totalTokenCount: 165 }`
 *      -> `{ prompt: 120, completion: 45, total: 165 }`.
 *   3. Thinking + tool-use response `{ promptTokenCount: 100, toolUsePromptTokenCount: 20, candidatesTokenCount: 30, thoughtsTokenCount: 50, totalTokenCount: 200 }`
 *      -> `{ prompt: 120, completion: 80, total: 200 }`.
 *   4. Partial metadata without `totalTokenCount` `{ promptTokenCount: 40, candidatesTokenCount: 15 }`
 *      -> falls back to `total: 55` (`{ prompt: 40, completion: 15, total: 55 }`).
 *   5. Negative, floating-point, or `NaN` values (e.g., `{ promptTokenCount: -5, candidatesTokenCount: NaN, totalTokenCount: Infinity }`)
 *      -> clamped safely to non-negative integers (`{ prompt: 0, completion: 0, total: 0 }`).
 */
export function normalizeUsageMetadata(rawUsage) {
  // TODO: Replace this stub with your normalization implementation.
  // Hint:
  //   Define a small helper `toNonNegativeInt(value)` that returns
  //   `Number.isFinite(value) && value > 0 ? Math.floor(value) : 0`.
  //   Check `if (!rawUsage || typeof rawUsage !== "object") return { prompt: 0, completion: 0, total: 0 };`
  //   Compute `prompt`, `completion`, and `total` (using rawUsage.totalTokenCount
  //   only when `Number.isFinite(rawUsage.totalTokenCount) && rawUsage.totalTokenCount >= 0`,
  //   otherwise `prompt + completion`).
  void rawUsage;
  throw new Error("TODO: implement normalizeUsageMetadata(rawUsage)");
}

/**
 * TODO (Phase 4 - Core Logic #2): Implement atomic per-turn token usage persistence.
 *
 * Purpose:
 *   Records normalized token usage for a completed assistant turn by:
 *     1. Setting `tokenCount: { prompt, completion, total }` on the assistant `Message`.
 *     2. Atomically incrementing `Conversation.totalTokens` using MongoDB `$inc`.
 *     3. Atomically incrementing `User.tokenUsage.promptTokens`,
 *        `User.tokenUsage.completionTokens`, and `User.tokenUsage.totalTokens`
 *        using MongoDB `$inc`.
 *   Using `$inc` ensures concurrent chat turns for the same user or conversation
 *   never overwrite or lose each other's token counts.
 *
 * Docs:
 *   - MongoDB `$inc` operator: https://www.mongodb.com/docs/manual/reference/operator/update/inc/
 *   - Mongoose 9 `findOneAndUpdate` (`returnDocument: "after"`): https://mongoosejs.com/docs/migrating_to_9.html
 *
 * @param {{
 *   userId: string | import("mongoose").Types.ObjectId,
 *   conversationId: string | import("mongoose").Types.ObjectId,
 *   assistantMessageId: string | import("mongoose").Types.ObjectId,
 *   usage: { prompt: number, completion: number, total: number }
 * }} params
 *   - `userId`: Owner User ID.
 *   - `conversationId`: Target Conversation ID.
 *   - `assistantMessageId`: Persisted completed assistant Message ID.
 *   - `usage`: Normalized `{ prompt, completion, total }` non-negative integers.
 * @returns {Promise<{
 *   assistantMessage: import("mongoose").Document | null,
 *   conversation: import("mongoose").Document | null,
 *   user: import("mongoose").Document | null
 * }>}
 *   Resolves to the updated `assistantMessage`, `conversation`, and `user` documents.
 *   Side effects:
 *     - Updates `tokenCount` on the target `Message`.
 *     - Atomically increments `Conversation.totalTokens` by `usage.total`.
 *     - Atomically increments `User.tokenUsage.{promptTokens,completionTokens,totalTokens}`.
 *
 * Test cases / assertions to write:
 *   1. Updates `assistantMessage.tokenCount` to `{ prompt, completion, total }`.
 *   2. Increments `conversation.totalTokens` by `usage.total` across multiple turns
 *      (e.g., turn 1 total=100 + turn 2 total=250 -> `conversation.totalTokens === 350`).
 *   3. Increments `user.tokenUsage` cumulatively across multiple conversations and turns
 *      (`promptTokens`, `completionTokens`, `totalTokens`).
 *   4. Two concurrent `Promise.all([recordTurnTokenUsage(...), recordTurnTokenUsage(...)])`
 *      calls on the same user/conversation add both deltas cleanly with zero lost updates.
 *   5. Works cleanly on a pre-existing `User` document that didn't initially have `tokenUsage`
 *      stored in MongoDB (`$inc` initializes missing numeric fields from `0`).
 *   6. Handles `{ prompt: 0, completion: 0, total: 0 }` cleanly without throwing or corrupting counts.
 */
export async function recordTurnTokenUsage({
  userId,
  conversationId,
  assistantMessageId,
  usage,
}) {
  // TODO: Replace this stub with your Mongoose atomic $inc implementation.
  // Hint:
  //   const safeUsage = {
  //     prompt: Number.isFinite(usage?.prompt) && usage.prompt > 0 ? Math.floor(usage.prompt) : 0,
  //     completion: Number.isFinite(usage?.completion) && usage.completion > 0 ? Math.floor(usage.completion) : 0,
  //     total: Number.isFinite(usage?.total) && usage.total > 0 ? Math.floor(usage.total) : 0,
  //   };
  //   const [assistantMessage, conversation, user] = await Promise.all([
  //     Message.findOneAndUpdate(
  //       { _id: assistantMessageId, conversationId, userId },
  //       { $set: { tokenCount: safeUsage } },
  //       { returnDocument: "after" }
  //     ),
  //     Conversation.findOneAndUpdate(
  //       { _id: conversationId, userId },
  //       { $inc: { totalTokens: safeUsage.total } },
  //       { returnDocument: "after" }
  //     ),
  //     User.findOneAndUpdate(
  //       { _id: userId },
  //       {
  //         $inc: {
  //           "tokenUsage.promptTokens": safeUsage.prompt,
  //           "tokenUsage.completionTokens": safeUsage.completion,
  //           "tokenUsage.totalTokens": safeUsage.total,
  //         },
  //       },
  //       { returnDocument: "after" }
  //     ),
  //   ]);
  //   return { assistantMessage, conversation, user };
  void Conversation;
  void Message;
  void User;
  void userId;
  void conversationId;
  void assistantMessageId;
  void usage;
  throw new Error(
    "TODO: implement recordTurnTokenUsage({ userId, conversationId, assistantMessageId, usage })"
  );
}
