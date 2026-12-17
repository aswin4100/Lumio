// Must stay first so test env vars are populated before app/env load.
import "./helpers/testEnv.js";

import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import app from "../src/app.js";
import { User } from "../src/models/User.js";
import { Conversation } from "../src/models/Conversation.js";
import { Message } from "../src/models/Message.js";

let server;
let baseUrl;

function extractCookieHeader(response) {
  const raw = response.headers.get("set-cookie");
  if (!raw) return "";
  return raw.split(";")[0];
}

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const address = server.address();
      baseUrl = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

describe("API smoke, auth protection, CORS & validation (no DB required)", () => {
  it("GET /api/health returns 200 with security headers and no X-Powered-By", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-powered-by"), null);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");

    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(typeof body.uptimeSeconds, "number");
    assert.equal(typeof body.db, "string");
  });

  it("protected routes return 401 when auth cookie is missing", async () => {
    const endpoints = [
      { method: "GET", path: "/api/auth/me" },
      { method: "GET", path: "/api/conversations" },
      {
        method: "POST",
        path: "/api/chat",
        body: JSON.stringify({
          conversationId: "507f1f77bcf86cd799439011",
          prompt: "Hello",
        }),
      },
      {
        method: "POST",
        path: "/api/chat/stream",
        body: JSON.stringify({
          conversationId: "507f1f77bcf86cd799439011",
          prompt: "Hello",
        }),
      },
    ];

    for (const ep of endpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { "Content-Type": "application/json" } : undefined,
        body: ep.body,
      });
      assert.equal(res.status, 401, `Expected 401 for ${ep.method} ${ep.path}`);
      const json = await res.json();
      assert.equal(typeof json.error, "string");
    }
  });

  it("strict CORS allows configured origin and omits headers for disallowed origins", async () => {
    const allowedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "http://localhost:5173" },
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(
      allowedRes.headers.get("access-control-allow-origin"),
      "http://localhost:5173"
    );
    assert.equal(
      allowedRes.headers.get("access-control-allow-credentials"),
      "true"
    );

    const blockedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "https://evil.example.com" },
    });
    assert.equal(blockedRes.status, 200);
    assert.equal(blockedRes.headers.get("access-control-allow-origin"), null);
  });

  it("malformed JSON and invalid auth payloads return clean 400 JSON", async () => {
    const malformedRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    });
    assert.equal(malformedRes.status, 400);
    const malformedBody = await malformedRes.json();
    assert.equal(typeof malformedBody.error, "string");

    const operatorRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: { $ne: null },
        password: "Password123!",
      }),
    });
    assert.equal(operatorRes.status, 400);
    const operatorBody = await operatorRes.json();
    assert.equal(typeof operatorBody.error, "string");
  });
});

describe(
  "DB-backed integration: auth sessions, conversation isolation & chat failure handling (set TEST_MONGODB_URI to enable)",
  { skip: !process.env.TEST_MONGODB_URI },
  () => {
    const createdUserIds = [];
    let cookieA = "";
    let cookieB = "";

    before(async () => {
      await mongoose.connect(process.env.TEST_MONGODB_URI);

      const runId = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

      const regA = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "User A",
          email: `user-a-${runId}@example.com`,
          password: "Password123!",
        }),
      });
      assert.equal(regA.status, 201);
      cookieA = extractCookieHeader(regA);
      const dataA = await regA.json();
      createdUserIds.push(dataA.user.id);

      const regB = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "User B",
          email: `user-b-${runId}@example.com`,
          password: "Password123!",
        }),
      });
      assert.equal(regB.status, 201);
      cookieB = extractCookieHeader(regB);
      const dataB = await regB.json();
      createdUserIds.push(dataB.user.id);
    });

    after(async () => {
      if (mongoose.connection.readyState === 1) {
        if (createdUserIds.length > 0) {
          await Promise.all([
            Message.deleteMany({ userId: { $in: createdUserIds } }),
            Conversation.deleteMany({ userId: { $in: createdUserIds } }),
            User.deleteMany({ _id: { $in: createdUserIds } }),
          ]);
        }
        await mongoose.disconnect();
      }
    });

    it("User B receives 404 when reading, renaming, deleting, or chatting in User A's conversation", async () => {
      const createRes = await fetch(`${baseUrl}/api/conversations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieA,
        },
        body: JSON.stringify({ title: "User A Private Thread" }),
      });
      assert.equal(createRes.status, 201);
      const { conversation } = await createRes.json();
      const convId = conversation.id;

      const getMsgsB = await fetch(
        `${baseUrl}/api/conversations/${convId}/messages`,
        { headers: { Cookie: cookieB } }
      );
      assert.equal(getMsgsB.status, 404);

      const renameB = await fetch(`${baseUrl}/api/conversations/${convId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieB,
        },
        body: JSON.stringify({ title: "Hijacked" }),
      });
      assert.equal(renameB.status, 404);

      const deleteB = await fetch(`${baseUrl}/api/conversations/${convId}`, {
        method: "DELETE",
        headers: { Cookie: cookieB },
      });
      assert.equal(deleteB.status, 404);

      const chatB = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieB,
        },
        body: JSON.stringify({ conversationId: convId, prompt: "Hi" }),
      });
      assert.equal(chatB.status, 404);

      const deleteA = await fetch(`${baseUrl}/api/conversations/${convId}`, {
        method: "DELETE",
        headers: { Cookie: cookieA },
      });
      assert.equal(deleteA.status, 200);
    });

    it("missing GEMINI_API_KEY returns safe 500 error and persists failed assistant message", async () => {
      const createRes = await fetch(`${baseUrl}/api/conversations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieA,
        },
        body: JSON.stringify({ title: "Chat Failure Handling Test" }),
      });
      assert.equal(createRes.status, 201);
      const { conversation } = await createRes.json();

      const chatRes = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieA,
        },
        body: JSON.stringify({
          conversationId: conversation.id,
          prompt: "Trigger config error",
        }),
      });
      assert.equal(chatRes.status, 500);

      const body = await chatRes.json();
      assert.equal(body.code, "AI_CONFIG_ERROR");
      assert.equal(body.error.includes("GEMINI_API_KEY"), false);
      assert.equal(body.userMessage.status, "completed");
      assert.equal(body.assistantMessage.status, "failed");
      assert.deepStrictEqual(body.assistantMessage.tokenCount, {
        prompt: 0,
        completion: 0,
        total: 0,
      });
    });
  }
);
