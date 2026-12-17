import { env } from "../config/env.js";
import { generateAssistantReply } from "./gemini.service.js";

/**
 * Converts a chronological list of stored messages into a valid @google/genai
 * `contents` array (`{ role: "user" | "model", parts: [{ text }] }`):
 *   - Maps `"assistant"` -> `"model"` and skips `"system"`, non-completed, or blank entries.
 *   - Drops any leading dangling `"model"` turns (which can occur after slicing a window).
 *   - Coalesces adjacent turns with the same role (e.g., if a prior assistant reply failed)
 *     so Gemini does not reject consecutive same-role turns with 400 InvalidArgument.
 *
 * Official docs: https://ai.google.dev/gemini-api/docs/text-generation
 */
export function toGeminiContents(messages = []) {
  if (!Array.isArray(messages)) return [];

  const normalized = [];

  for (const msg of messages) {
    if (!msg || typeof msg.content !== "string") continue;
    const text = msg.content.trim();
    if (!text) continue;
    if (msg.status && msg.status !== "completed") continue;
    if (msg.role !== "user" && msg.role !== "assistant") continue;

    const geminiRole = msg.role === "assistant" ? "model" : "user";

    // Avoid starting a multi-turn contents array with a dangling "model" turn.
    if (normalized.length === 0 && geminiRole === "model") {
      continue;
    }

    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === geminiRole) {
      prev.parts.push({ text });
    } else {
      normalized.push({ role: geminiRole, parts: [{ text }] });
    }
  }

  return normalized;
}

/**
 * Generates an updated rolling summary from an optional existing summary plus
 * older messages that have fallen outside the active sliding window.
 * Intended to be invoked non-fatally after a completed chat turn when
 * `shouldRefreshSummary(...)` returns `true`.
 */
export async function summarizeMessages({
  existingSummary = "",
  messagesToSummarize = [],
  timeoutMs = env.geminiTimeoutMs,
}) {
  if (!Array.isArray(messagesToSummarize) || messagesToSummarize.length === 0) {
    return typeof existingSummary === "string" ? existingSummary.trim() : "";
  }

  const transcript = messagesToSummarize
    .filter(
      (msg) =>
        msg &&
        (msg.role === "user" || msg.role === "assistant") &&
        typeof msg.content === "string" &&
        msg.content.trim().length > 0 &&
        (!msg.status || msg.status === "completed")
    )
    .map((msg) => `${msg.role.toUpperCase()}: ${msg.content.trim()}`)
    .join("\n");

  if (!transcript) {
    return typeof existingSummary === "string" ? existingSummary.trim() : "";
  }

  const summaryPrompt = existingSummary.trim()
    ? `Update the existing conversation summary below with the newer messages. Preserve key facts, user preferences, names, and unresolved questions concisely (max 150 words).\n\nExisting summary:\n${existingSummary.trim()}\n\nNewer messages:\n${transcript}`
    : `Summarize the conversation below concisely (max 150 words), preserving key facts, user preferences, names, and unresolved questions.\n\nMessages:\n${transcript}`;

  const { text } = await generateAssistantReply({
    prompt: summaryPrompt,
    history: [],
    systemInstruction:
      "You produce concise, factual rolling conversation summaries. Output only the summary text.",
    timeoutMs,
  });

  return text;
}

/**
 * TODO (Phase 5 - Core Logic #1): Implement bounded recent-message selection.
 *
 * Purpose:
 *   Returns the most recent `maxMessages` valid, completed `"user"` / `"assistant"`
 *   messages in chronological (oldest-to-newest) order without mutating the input
 *   array. Safely handles `maxMessages <= 0`, non-array/empty inputs, and
 *   malformed or non-completed (`"failed"` / `"aborted"`) messages.
 *
 * @param {Array<{ role?: string, content?: string, status?: string }>} messages
 *   Chronological array of stored messages (oldest first).
 * @param {number} maxMessages
 *   Maximum number of recent messages to keep.
 * @returns {Array<{ role: "user" | "assistant", content: string, status?: string }>}
 *   A new array containing at most `maxMessages` valid recent messages in
 *   chronological order. Returns `[]` if `messages` is empty/invalid or
 *   `maxMessages <= 0` / non-finite.
 *   Side effects: None (must NOT mutate `messages`).
 *
 * Test cases / assertions to write:
 *   1. Returns `[]` when `messages` is `[]`, `null`, `undefined`, or `maxMessages <= 0`.
 *   2. Returns all valid messages unchanged in chronological order when `valid.length <= maxMessages`.
 *   3. When given 10 messages and `maxMessages = 4`, returns the last 4 in chronological order
 *      (messages[6..9]) and leaves the original array untouched.
 *   4. Filters out messages with `status: "failed"` or `"aborted"`, `role: "system"`,
 *      empty/whitespace-only `content`, or null entries BEFORE slicing so failed turns
 *      do not consume window slots.
 */
export function selectRecentMessages(messages, maxMessages) {
  // TODO: Replace this stub with your sliding-window selection logic.
  // Hint:
  //   1. If `!Array.isArray(messages)` or `!Number.isFinite(maxMessages)` or `maxMessages <= 0`, return `[]`.
  //   2. Filter to valid messages (`role === "user" || role === "assistant"`, non-empty string `content`,
  //      and `!msg.status || msg.status === "completed"`).
  //   3. Return `valid.slice(-Math.floor(maxMessages))`.
  void messages;
  void maxMessages;
  throw new Error("TODO: implement selectRecentMessages(messages, maxMessages)");
}

/**
 * TODO (Phase 5 - Core Logic #2): Implement bounded model context assembly.
 *
 * Purpose:
 *   Builds the complete, bounded payload ready for `generateAssistantReply()` by:
 *     1. Combining an optional `baseSystemInstruction` with `conversation.summary`
 *        (when non-empty) into a single `systemInstruction` string for Gemini's
 *        `config.systemInstruction`.
 *     2. Filtering out any duplicate of the just-saved `currentPrompt` if it is
 *        already at the tail of `messages` (e.g., if `messages` was queried after
 *        persisting `userMessage`).
 *     3. Selecting the most recent `maxMessages` prior messages via
 *        `selectRecentMessages(...)`.
 *     4. Formatting selected history via `toGeminiContents(...)` and appending
 *        `currentPrompt` as the final `{ role: "user", parts: [{ text }] }` turn
 *        (merging cleanly if the last history entry also had `role: "user"`).
 *
 * Docs:
 *   - `@google/genai` multi-turn contents & systemInstruction:
 *     https://ai.google.dev/gemini-api/docs/text-generation
 *   - `@google/genai` token counting (optional reference):
 *     https://ai.google.dev/gemini-api/docs/tokens
 *
 * @param {{
 *   conversation?: { summary?: string } | null,
 *   messages?: Array<{ _id?: unknown, id?: string, role?: string, content?: string, status?: string }>,
 *   maxMessages?: number,
 *   currentPrompt: string,
 *   currentUserMessageId?: string,
 *   baseSystemInstruction?: string
 * }} params
 *   - `conversation`: Owned Conversation document/object (reads `conversation.summary`).
 *   - `messages`: Chronological prior messages loaded from MongoDB.
 *   - `maxMessages`: Sliding window limit (defaults to `env.contextWindowMessages`).
 *   - `currentPrompt`: Trimmed non-empty user prompt for the current turn.
 *   - `currentUserMessageId`: Optional ID of the just-saved user message to deduplicate cleanly.
 *   - `baseSystemInstruction`: Optional base persona/instruction (defaults to `env.contextSystemPrompt`).
 * @returns {{
 *   systemInstruction: string,
 *   contents: Array<{ role: "user" | "model", parts: Array<{ text: string }> }>,
 *   includedMessageCount: number,
 *   totalCompletedCount: number,
 *   isWindowed: boolean,
 *   hasSummary: boolean
 * }}
 *   Structured model payload and lightweight metadata:
 *     - `systemInstruction`: Base instruction, plus rolling summary section when present.
 *     - `contents`: Valid alternating Gemini `Content[]` ending with the current user turn.
 *     - `includedMessageCount`: Number of prior history messages kept in the window.
 *     - `totalCompletedCount`: Total eligible prior completed messages before slicing.
 *     - `isWindowed`: `true` if `totalCompletedCount > includedMessageCount`.
 *     - `hasSummary`: `true` if `conversation?.summary?.trim()` is non-empty.
 *   Side effects: None (pure function).
 *
 * Test cases / assertions to write:
 *   1. Empty history + no summary -> `contents` has 1 `"user"` item with `currentPrompt`,
 *      `hasSummary: false`, `isWindowed: false`, `includedMessageCount: 0`.
 *   2. Existing `conversation.summary` -> `hasSummary: true` and `systemInstruction`
 *      includes both `baseSystemInstruction` and the trimmed summary text.
 *   3. Deduplication: when `messages` already ends with the just-saved user message
 *      (matching `currentUserMessageId` or identical trailing user prompt), `currentPrompt`
 *      is NOT sent twice in `contents`.
 *   4. Windowing: with 20 completed prior messages and `maxMessages = 12`,
 *      `includedMessageCount === 12`, `totalCompletedCount === 20`, `isWindowed === true`.
 *   5. Consecutive user turns (e.g., prior assistant reply failed) do not produce
 *      two adjacent `role: "user"` entries in `contents`.
 */
export function buildModelContext({
  conversation,
  messages = [],
  maxMessages = env.contextWindowMessages,
  currentPrompt,
  currentUserMessageId,
  baseSystemInstruction = env.contextSystemPrompt,
}) {
  // TODO: Replace this stub with your model context builder.
  // Hint:
  //   1. Validate `typeof currentPrompt === "string" && currentPrompt.trim().length > 0`.
  //   2. Exclude the just-saved user message if `currentUserMessageId` matches an item's
  //      `_id`/`id` (or if the final item is a `"user"` message with identical trimmed content).
  //   3. Count eligible prior completed messages (`totalCompletedCount`), then slice with
  //      `const recent = selectRecentMessages(priorMessages, maxMessages);`.
  //   4. Convert `recent` using `const contents = toGeminiContents(recent);` and append
  //      `currentPrompt.trim()` cleanly (coalescing into `parts` if the last item is `"user"`).
  //   5. Assemble `systemInstruction` from `baseSystemInstruction` + trimmed `conversation?.summary`.
  //   6. Return `{ systemInstruction, contents, includedMessageCount: recent.length, totalCompletedCount, isWindowed: totalCompletedCount > recent.length, hasSummary }`.
  void env;
  void toGeminiContents;
  void selectRecentMessages;
  void conversation;
  void messages;
  void maxMessages;
  void currentPrompt;
  void currentUserMessageId;
  void baseSystemInstruction;
  throw new Error(
    "TODO: implement buildModelContext({ conversation, messages, maxMessages, currentPrompt })"
  );
}

/**
 * TODO (Phase 5 - Core Logic #3): Implement rolling-summary refresh decision predicate.
 *
 * Purpose:
 *   Deterministically decides whether enough older completed messages have fallen
 *   outside the active sliding window to warrant refreshing `conversation.summary`.
 *   Keeping this logic pure and threshold-driven allows pure sliding-window mode
 *   by default (`triggerThreshold = 0`) and predictable unit testing when enabled.
 *
 * @param {{
 *   messageCount: number,
 *   summarizedCount?: number,
 *   maxMessages: number,
 *   triggerThreshold: number
 * }} params
 *   - `messageCount`: Total completed `"user"`/`"assistant"` messages in the conversation.
 *   - `summarizedCount`: Number of oldest completed messages already folded into
 *     `conversation.summary` (defaults to `0`).
 *   - `maxMessages`: Active sliding-window size (`env.contextWindowMessages`).
 *   - `triggerThreshold`: Configured trigger threshold (`env.contextSummaryTriggerMessages`).
 *     A value `<= 0` disables rolling summaries completely.
 * @returns {boolean}
 *   `true` if summarization is enabled (`triggerThreshold > 0`), `messageCount > maxMessages`,
 *   AND the unsummarized overflow (`overflowCount - summarizedCount`, where
 *   `overflowCount = messageCount - maxMessages`) meets or exceeds the refresh criteria;
 *   otherwise `false`.
 *   Side effects: None (pure function).
 *
 * Test cases / assertions to write:
 *   1. Returns `false` whenever `triggerThreshold <= 0` (even when `messageCount` is very large).
 *   2. Returns `false` when `messageCount <= maxMessages` (all messages already fit in the window).
 *   3. Returns `false` when `messageCount < triggerThreshold` (thread hasn't reached threshold yet).
 *   4. Returns `true` when `triggerThreshold > 0`, `messageCount >= triggerThreshold`,
 *      `messageCount > maxMessages`, and there are unsummarized overflow messages
 *      (`messageCount - maxMessages > summarizedCount`).
 *   5. Returns `false` when all overflow messages are already summarized
 *      (`summarizedCount >= messageCount - maxMessages`) or when inputs are negative/NaN.
 */
export function shouldRefreshSummary({
  messageCount,
  summarizedCount = 0,
  maxMessages,
  triggerThreshold,
}) {
  // TODO: Replace this stub with your summary refresh predicate.
  // Hint:
  //   1. Guard numeric inputs (`Number.isFinite(...)`); if `triggerThreshold <= 0` or `maxMessages <= 0`, return `false`.
  //   2. If `messageCount <= maxMessages` or `messageCount < triggerThreshold`, return `false`.
  //   3. Compute `const overflowCount = messageCount - maxMessages;`
  //      and `const unsummarizedOverflow = overflowCount - Math.max(0, summarizedCount);`
  //   4. Return `unsummarizedOverflow > 0` (or `unsummarizedOverflow >= Math.max(1, triggerThreshold - maxMessages)`
  //      if you prefer batching refreshes—document whichever threshold rule you assert in your tests!).
  void messageCount;
  void summarizedCount;
  void maxMessages;
  void triggerThreshold;
  throw new Error(
    "TODO: implement shouldRefreshSummary({ messageCount, summarizedCount, maxMessages, triggerThreshold })"
  );
}
