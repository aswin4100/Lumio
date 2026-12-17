// Must stay first so test env vars are populated before env.js loads.
import "./helpers/testEnv.js";

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

import { formatLogEntry, REDACTED_VALUE } from "../src/utils/logger.js";
import { normalizeUsageMetadata } from "../src/utils/tokens.js";
import {
  buildModelContext,
  selectRecentMessages,
  shouldRefreshSummary,
} from "../src/services/context.service.js";
import {
  validateAuthPayload,
  validateChatPayload,
  MAX_PROMPT_LENGTH,
} from "../src/utils/validation.js";
import { env, isOriginAllowed } from "../src/config/env.js";
import { resolveRateLimitKey } from "../src/middleware/rateLimit.js";
import {
  classifyGeminiError,
  GeminiConfigError,
} from "../src/services/gemini.service.js";
import { hashPassword, verifyPassword } from "../src/routes/auth.routes.js";
import {
  requireAuth,
  signAuthToken,
  verifyAuthToken,
} from "../src/middleware/auth.js";
import { writeSseEvent } from "../src/routes/chat.routes.js";

describe("Phase 1 — Password hashing, JWT & requireAuth", () => {
  it("hashes and verifies passwords safely with unique salts", async () => {
    const hash1 = await hashPassword("SuperSecret123!");
    const hash2 = await hashPassword("SuperSecret123!");

    assert.notEqual(hash1, "SuperSecret123!");
    assert.match(hash1, /^\$2[aby]\$/);
    assert.notEqual(hash1, hash2);

    assert.equal(await verifyPassword("SuperSecret123!", hash1), true);
    assert.equal(await verifyPassword("WrongPassword!", hash1), false);
    assert.equal(await verifyPassword("", hash1), false);
    assert.equal(await verifyPassword("SuperSecret123!", null), false);

    await assert.rejects(() => hashPassword(""));
    await assert.rejects(() => hashPassword(null));
  });

  it("signs and verifies HS256 JWTs and rejects invalid/expired/wrong-alg tokens", () => {
    const userId = "507f1f77bcf86cd799439011";
    const token = signAuthToken({ userId });
    assert.equal(token.split(".").length, 3);

    const decoded = verifyAuthToken(token);
    assert.equal(decoded.userId, userId);
    assert.equal(typeof decoded.iat, "number");
    assert.equal(typeof decoded.exp, "number");
    assert.ok(decoded.exp > decoded.iat);

    assert.throws(() => signAuthToken({}));
    assert.throws(() => verifyAuthToken(""));
    assert.throws(() => verifyAuthToken(`${token}tampered`));

    const expired = jwt.sign({ userId }, env.jwtSecret, {
      expiresIn: -10,
      algorithm: "HS256",
    });
    assert.throws(() => verifyAuthToken(expired), { name: "TokenExpiredError" });

    const wrongAlg = jwt.sign({ userId }, env.jwtSecret, {
      expiresIn: "1h",
      algorithm: "HS384",
    });
    assert.throws(() => verifyAuthToken(wrongAlg));
  });

  it("requireAuth returns 401 on missing/invalid cookies and attaches req.userId on valid cookies", () => {
    const createMockRes = () => {
      const res = {
        statusCode: 200,
        body: null,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(payload) {
          this.body = payload;
          return this;
        },
      };
      return res;
    };

    let nextCalls = 0;
    const missingRes = createMockRes();
    requireAuth({ cookies: {} }, missingRes, () => {
      nextCalls += 1;
    });
    assert.equal(missingRes.statusCode, 401);
    assert.equal(nextCalls, 0);

    const badRes = createMockRes();
    requireAuth({ cookies: { [env.cookieName]: "not-a-jwt" } }, badRes, () => {
      nextCalls += 1;
    });
    assert.equal(badRes.statusCode, 401);
    assert.equal(nextCalls, 0);

    const userId = "507f1f77bcf86cd799439011";
    const token = signAuthToken({ userId });
    const req = { cookies: { [env.cookieName]: token } };
    const okRes = createMockRes();
    requireAuth(req, okRes, () => {
      nextCalls += 1;
    });
    assert.equal(nextCalls, 1);
    assert.equal(req.userId, userId);
  });
});

describe("Phase 8 — Structured logger & secret redaction", () => {
  it("formatLogEntry redacts sensitive keys recursively without mutating meta", () => {
    const meta = {
      safe: "ok",
      password: "raw-password",
      passwordHash: "$2b$12$hash",
      token: "jwt-token-value",
      geminiApiKey: "AIza-fake-key",
      jwtSecret: "super-secret",
      mongodbUri: "mongodb+srv://user:pass@cluster.mongodb.net/db",
      headers: {
        authorization: "Bearer secret-token",
        cookie: "auth_token=abc",
        "x-request-id": "req-123",
      },
    };

    const raw = formatLogEntry({ level: "info", message: "Auth check", meta });
    const parsed = JSON.parse(raw);

    assert.equal(typeof parsed.timestamp, "string");
    assert.equal(parsed.level, "info");
    assert.equal(parsed.message, "Auth check");
    assert.equal(parsed.meta.safe, "ok");
    assert.equal(parsed.meta.password, REDACTED_VALUE);
    assert.equal(parsed.meta.passwordHash, REDACTED_VALUE);
    assert.equal(parsed.meta.token, REDACTED_VALUE);
    assert.equal(parsed.meta.geminiApiKey, REDACTED_VALUE);
    assert.equal(parsed.meta.jwtSecret, REDACTED_VALUE);
    assert.equal(parsed.meta.mongodbUri, REDACTED_VALUE);
    assert.equal(parsed.meta.headers.authorization, REDACTED_VALUE);
    assert.equal(parsed.meta.headers.cookie, REDACTED_VALUE);
    assert.equal(parsed.meta.headers["x-request-id"], "req-123");

    // Original meta object must not be mutated.
    assert.equal(meta.password, "raw-password");
    assert.equal(meta.headers.authorization, "Bearer secret-token");
  });

  it("formatLogEntry serializes Error instances and handles circular references", () => {
    const err = new Error("Database timeout");
    err.code = "ETIMEDOUT";
    const circular = { label: "loop" };
    circular.self = circular;

    const raw = formatLogEntry({
      level: "error",
      message: "Failure occurred",
      meta: { err, circular },
    });
    const parsed = JSON.parse(raw);

    assert.equal(parsed.level, "error");
    assert.equal(parsed.meta.err.name, "Error");
    assert.equal(parsed.meta.err.message, "Database timeout");
    assert.equal(parsed.meta.err.code, "ETIMEDOUT");
    assert.equal(parsed.meta.circular.label, "loop");
    assert.equal(parsed.meta.circular.self, "[Circular]");

    const minimal = JSON.parse(
      formatLogEntry({ level: "info", message: "No meta" })
    );
    assert.equal(minimal.message, "No meta");
    assert.equal("meta" in minimal, false);
  });
});

describe("Phase 4 — Token usage normalization", () => {
  it("normalizeUsageMetadata handles standard, thinking, partial, and malformed inputs", () => {
    assert.deepStrictEqual(normalizeUsageMetadata(null), {
      prompt: 0,
      completion: 0,
      total: 0,
    });
    assert.deepStrictEqual(normalizeUsageMetadata(undefined), {
      prompt: 0,
      completion: 0,
      total: 0,
    });
    assert.deepStrictEqual(normalizeUsageMetadata("not-an-object"), {
      prompt: 0,
      completion: 0,
      total: 0,
    });

    assert.deepStrictEqual(
      normalizeUsageMetadata({
        promptTokenCount: 120,
        candidatesTokenCount: 45,
        totalTokenCount: 165,
      }),
      { prompt: 120, completion: 45, total: 165 }
    );

    assert.deepStrictEqual(
      normalizeUsageMetadata({
        promptTokenCount: 100,
        toolUsePromptTokenCount: 20,
        cachedContentTokenCount: 50, // already part of promptTokenCount
        candidatesTokenCount: 30,
        thoughtsTokenCount: 50,
        totalTokenCount: 200,
      }),
      { prompt: 120, completion: 80, total: 200 }
    );

    assert.deepStrictEqual(
      normalizeUsageMetadata({
        promptTokenCount: 40,
        candidatesTokenCount: 15,
      }),
      { prompt: 40, completion: 15, total: 55 }
    );

    assert.deepStrictEqual(
      normalizeUsageMetadata({
        promptTokenCount: -5,
        candidatesTokenCount: Number.NaN,
        thoughtsTokenCount: 4.9,
        totalTokenCount: Number.POSITIVE_INFINITY,
      }),
      { prompt: 0, completion: 4, total: 4 }
    );
  });
});

describe("Phase 5 — Context window management", () => {
  it("selectRecentMessages filters non-completed turns and slices without mutating input", () => {
    const messages = [
      { role: "system", content: "ignored", status: "completed" },
      { role: "user", content: "m1", status: "completed" },
      { role: "assistant", content: "m2", status: "failed" },
      { role: "assistant", content: "m3", status: "completed" },
      { role: "user", content: "m4", status: "aborted" },
      { role: "user", content: "m5", status: "completed" },
      { role: "assistant", content: "m6", status: "completed" },
    ];
    const snapshot = [...messages];

    const selected = selectRecentMessages(messages, 2);
    assert.deepStrictEqual(
      selected.map((m) => m.content),
      ["m5", "m6"]
    );
    assert.deepStrictEqual(messages, snapshot);

    assert.deepStrictEqual(selectRecentMessages(messages, 0), []);
    assert.deepStrictEqual(selectRecentMessages(messages, -3), []);
    assert.deepStrictEqual(selectRecentMessages([], 5), []);
    assert.deepStrictEqual(selectRecentMessages(null, 5), []);
  });

  it("buildModelContext combines summary, deduplicates currentPrompt, and windows history", () => {
    const history = [
      { _id: "1", role: "user", content: "Old 1", status: "completed" },
      { _id: "2", role: "assistant", content: "Old 2", status: "completed" },
      { _id: "3", role: "user", content: "Mid 1", status: "completed" },
      { _id: "4", role: "assistant", content: "Mid 2", status: "completed" },
      { _id: "5", role: "user", content: "Recent 1", status: "completed" },
      { _id: "6", role: "assistant", content: "Recent 2", status: "completed" },
      { _id: "7", role: "user", content: "Current question?", status: "completed" },
    ];

    const ctx = buildModelContext({
      conversation: { summary: "User likes Saturn." },
      messages: history,
      maxMessages: 4,
      currentPrompt: "Current question?",
      currentUserMessageId: "7",
      baseSystemInstruction: "Be helpful.",
    });

    assert.equal(ctx.hasSummary, true);
    assert.equal(ctx.isWindowed, true);
    assert.equal(ctx.includedMessageCount, 4);
    assert.equal(ctx.totalCompletedCount, 6);
    assert.match(ctx.systemInstruction, /Be helpful\./);
    assert.match(ctx.systemInstruction, /User likes Saturn\./);

    // Ensure "assistant" mapped to "model" and current prompt appears only once at end.
    assert.equal(ctx.contents.some((c) => c.role === "assistant"), false);
    assert.equal(ctx.contents.some((c) => c.role === "model"), true);
    const last = ctx.contents[ctx.contents.length - 1];
    assert.equal(last.role, "user");
    assert.deepStrictEqual(last.parts, [{ text: "Current question?" }]);

    const occurrences = ctx.contents.filter((c) =>
      c.parts.some((p) => p.text === "Current question?")
    ).length;
    assert.equal(occurrences, 1);
  });

  it("shouldRefreshSummary respects triggerThreshold = 0 and overflow math", () => {
    assert.equal(
      shouldRefreshSummary({
        messageCount: 100,
        summarizedCount: 0,
        maxMessages: 12,
        triggerThreshold: 0,
      }),
      false
    );
    assert.equal(
      shouldRefreshSummary({
        messageCount: 10,
        summarizedCount: 0,
        maxMessages: 12,
        triggerThreshold: 14,
      }),
      false
    );
    assert.equal(
      shouldRefreshSummary({
        messageCount: 16,
        summarizedCount: 0,
        maxMessages: 12,
        triggerThreshold: 14,
      }),
      true
    );
    assert.equal(
      shouldRefreshSummary({
        messageCount: 16,
        summarizedCount: 4,
        maxMessages: 12,
        triggerThreshold: 14,
      }),
      false
    );
    assert.equal(
      shouldRefreshSummary({
        messageCount: Number.NaN,
        summarizedCount: 0,
        maxMessages: 12,
        triggerThreshold: 14,
      }),
      false
    );
  });
});

describe("Phase 6 — SSE frame writer", () => {
  it("writeSseEvent formats SSE frames safely and handles closed streams", () => {
    const writes = [];
    const openRes = {
      writableEnded: false,
      destroyed: false,
      write(chunk) {
        writes.push(chunk);
      },
    };

    assert.equal(writeSseEvent(openRes, "chunk", { delta: "Hello" }), true);
    assert.deepStrictEqual(writes, ['event: chunk\ndata: {"delta":"Hello"}\n\n']);

    const closedRes = {
      writableEnded: true,
      destroyed: false,
      write() {
        throw new Error("Should not write");
      },
    };
    assert.equal(writeSseEvent(closedRes, "chunk", { delta: "x" }), false);
  });
});

describe("Phase 3 & Phase 7 — Validation, CORS, rate-limit keys & Gemini error classification", () => {
  it("validateAuthPayload and validateChatPayload reject bad types/NoSQL operators and trim safely", () => {
    const badLogin = validateAuthPayload("login", {
      email: { $ne: null },
      password: "Password123!",
    });
    assert.equal(badLogin.ok, false);

    const longEmojiPassword = "😀".repeat(20); // 80 UTF-8 bytes > 72
    const badRegister = validateAuthPayload("register", {
      name: "Ada",
      email: "ada@example.com",
      password: longEmojiPassword,
    });
    assert.equal(badRegister.ok, false);

    const rawRegBody = {
      name: "  Ada Lovelace  ",
      email: "  ADA@Example.COM ",
      password: "Password123!",
    };
    const okRegister = validateAuthPayload("register", rawRegBody);
    assert.deepStrictEqual(okRegister, {
      ok: true,
      value: {
        name: "Ada Lovelace",
        email: "ada@example.com",
        password: "Password123!",
      },
    });
    assert.equal(rawRegBody.email, "  ADA@Example.COM ");

    // 12-char non-hex string must be rejected by strict ObjectId check.
    assert.equal(
      validateChatPayload({ conversationId: "123456789012", prompt: "Hi" }).ok,
      false
    );
    assert.equal(
      validateChatPayload({
        conversationId: "507f1f77bcf86cd799439011",
        prompt: "a".repeat(MAX_PROMPT_LENGTH + 1),
      }).ok,
      false
    );

    const rawChatBody = {
      conversationId: "507f1f77bcf86cd799439011",
      prompt: "  Hello Gemini  ",
    };
    const okChat = validateChatPayload(rawChatBody);
    assert.deepStrictEqual(okChat, {
      ok: true,
      value: {
        conversationId: "507f1f77bcf86cd799439011",
        prompt: "Hello Gemini",
      },
    });
    assert.equal(rawChatBody.prompt, "  Hello Gemini  ");
  });

  it("isOriginAllowed enforces exact origin allowlist and blocks spoofs", () => {
    const allowed = ["http://localhost:5173", "https://app.example.com"];

    assert.equal(isOriginAllowed(undefined, allowed), true);
    assert.equal(isOriginAllowed("http://localhost:5173", allowed), true);
    assert.equal(isOriginAllowed("http://localhost:5173/", allowed), true);
    assert.equal(isOriginAllowed("https://app.example.com", allowed), true);
    assert.equal(isOriginAllowed("http://localhost:5173.evil.com", allowed), false);
    assert.equal(isOriginAllowed("https://evil.example.com", allowed), false);
    assert.equal(isOriginAllowed("null", allowed), false);
    assert.equal(isOriginAllowed("*", allowed), false);
    assert.equal(isOriginAllowed("http://localhost:5173", []), false);
  });

  it("resolveRateLimitKey prefers userId and normalizes IPv6 subnets safely", () => {
    assert.equal(
      resolveRateLimitKey({ userId: "507f1f77bcf86cd799439011", ip: "1.2.3.4" }),
      "user:507f1f77bcf86cd799439011"
    );
    assert.equal(
      resolveRateLimitKey({ userId: "   ", ip: "203.0.113.5" }),
      "ip:203.0.113.5"
    );

    const v6a = resolveRateLimitKey({ ip: "2001:db8:abcd:0001::1" });
    const v6b = resolveRateLimitKey({ ip: "2001:db8:abcd:00ff::9" });
    assert.equal(v6a, v6b);
    assert.ok(v6a.startsWith("ip:"));

    assert.equal(resolveRateLimitKey({}), "ip:unknown");
    assert.equal(resolveRateLimitKey(null), "ip:unknown");
  });

  it("classifyGeminiError maps timeout/429/config errors safely without leaking secrets", () => {
    const timeoutErr = Object.assign(new Error("aborted"), {
      name: "TimeoutError",
    });
    const timeoutResult = classifyGeminiError(timeoutErr);
    assert.equal(timeoutResult.status, 504);
    assert.equal(timeoutResult.retryable, true);

    const rateResult = classifyGeminiError({ status: 429, message: "quota" });
    assert.equal(rateResult.status, 429);
    assert.equal(rateResult.retryable, true);

    const configResult = classifyGeminiError(
      new GeminiConfigError("GEMINI_API_KEY=AIzaSecretValue")
    );
    assert.equal(configResult.status, 500);
    assert.equal(configResult.code, "AI_CONFIG_ERROR");
    assert.equal(configResult.retryable, false);
    assert.equal(configResult.message.includes("AIzaSecretValue"), false);
    assert.equal(configResult.message.includes("GEMINI_API_KEY"), false);

    const upstreamResult = classifyGeminiError({ status: 503 });
    assert.equal(upstreamResult.status, 503);
    assert.equal(upstreamResult.retryable, true);

    const unknownResult = classifyGeminiError(
      new Error("internal-stack-secret-leak")
    );
    assert.equal(unknownResult.status, 500);
    assert.equal(unknownResult.message.includes("internal-stack-secret-leak"), false);
  });
});
