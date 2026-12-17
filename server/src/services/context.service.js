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

function isEligibleContextMessage(msg) {
  return (
    Boolean(msg) &&
    (msg.role === "user" || msg.role === "assistant") &&
    typeof msg.content === "string" &&
    msg.content.trim().length > 0 &&
    (!msg.status || msg.status === "completed")
  );
}

/**
 * Returns the most recent `maxMessages` valid, completed `"user"` / `"assistant"`
 * messages in chronological order without mutating the input array.
 *
 * @param {Array<{ role?: string, content?: string, status?: string }>} messages
 * @param {number} maxMessages
 * @returns {Array<{ role: "user" | "assistant", content: string, status?: string }>}
 */
export function selectRecentMessages(messages, maxMessages) {
  if (
    !Array.isArray(messages) ||
    typeof maxMessages !== "number" ||
    !Number.isFinite(maxMessages) ||
    maxMessages <= 0
  ) {
    return [];
  }

  const valid = messages.filter(isEligibleContextMessage);
  const limit = Math.floor(maxMessages);
  return valid.slice(-limit);
}

/**
 * Combines base system instructions, optional `conversation.summary`, bounded
 * recent history (deduplicating any trailing copy of `currentPrompt`), and the
 * current prompt into a Gemini-ready payload.
 *
 * @param {{
 *   conversation?: { summary?: string } | null,
 *   messages?: Array<{ _id?: unknown, id?: string, role?: string, content?: string, status?: string }>,
 *   maxMessages?: number,
 *   currentPrompt: string,
 *   currentUserMessageId?: string,
 *   baseSystemInstruction?: string
 * }} params
 */
export function buildModelContext({
  conversation,
  messages = [],
  maxMessages = env.contextWindowMessages,
  currentPrompt,
  currentUserMessageId,
  baseSystemInstruction = env.contextSystemPrompt,
}) {
  if (typeof currentPrompt !== "string" || currentPrompt.trim().length === 0) {
    throw new Error("currentPrompt must be a non-empty string");
  }

  const trimmedPrompt = currentPrompt.trim();
  const normalizedCurrentId =
    currentUserMessageId !== undefined && currentUserMessageId !== null
      ? String(currentUserMessageId)
      : null;

  const eligible = Array.isArray(messages)
    ? messages.filter((msg) => {
        if (!isEligibleContextMessage(msg)) return false;
        if (normalizedCurrentId) {
          const msgId = msg._id?.toString?.() ?? msg.id ?? null;
          if (msgId && String(msgId) === normalizedCurrentId) {
            return false;
          }
        }
        return true;
      })
    : [];

  // Deduplicate if the caller passed a history array that already ends with the
  // just-saved current prompt without supplying `currentUserMessageId`.
  if (
    !normalizedCurrentId &&
    eligible.length > 0 &&
    eligible[eligible.length - 1].role === "user" &&
    eligible[eligible.length - 1].content.trim() === trimmedPrompt
  ) {
    eligible.pop();
  }

  const totalCompletedCount = eligible.length;
  const recent = selectRecentMessages(eligible, maxMessages);
  const contents = toGeminiContents(recent);

  const lastContent = contents[contents.length - 1];
  if (lastContent && lastContent.role === "user") {
    lastContent.parts.push({ text: trimmedPrompt });
  } else {
    contents.push({ role: "user", parts: [{ text: trimmedPrompt }] });
  }

  const base =
    typeof baseSystemInstruction === "string" ? baseSystemInstruction.trim() : "";
  const summaryText =
    typeof conversation?.summary === "string" ? conversation.summary.trim() : "";
  const hasSummary = summaryText.length > 0;

  const systemInstruction = hasSummary
    ? [
        base,
        `Conversation summary of earlier turns:\n${summaryText}`,
      ]
        .filter(Boolean)
        .join("\n\n")
    : base;

  return {
    systemInstruction,
    contents,
    includedMessageCount: recent.length,
    totalCompletedCount,
    isWindowed: totalCompletedCount > recent.length,
    hasSummary,
  };
}

/**
 * Deterministically decides whether enough older completed messages have fallen
 * outside the active sliding window to warrant updating `conversation.summary`.
 *
 * @param {{
 *   messageCount: number,
 *   summarizedCount?: number,
 *   maxMessages: number,
 *   triggerThreshold: number
 * }} params
 * @returns {boolean}
 */
export function shouldRefreshSummary({
  messageCount,
  summarizedCount = 0,
  maxMessages,
  triggerThreshold,
}) {
  if (
    !Number.isFinite(messageCount) ||
    !Number.isFinite(summarizedCount) ||
    !Number.isFinite(maxMessages) ||
    !Number.isFinite(triggerThreshold)
  ) {
    return false;
  }

  if (triggerThreshold <= 0 || maxMessages <= 0 || messageCount <= 0) {
    return false;
  }

  if (messageCount <= maxMessages || messageCount < triggerThreshold) {
    return false;
  }

  const overflowCount = Math.floor(messageCount) - Math.floor(maxMessages);
  const alreadySummarized = Math.max(0, Math.floor(summarizedCount));

  return overflowCount > alreadySummarized;
}
