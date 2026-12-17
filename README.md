# AI Chat App (MERN + Gemini Streaming)

Full-stack AI chat application built with **React 19 (Vite 8)**, **Node.js**, **Express 5**, **MongoDB Atlas (Mongoose 9)**, and the official **`@google/genai`** SDK.

## Features
- **Authentication & Sessions:** `bcryptjs` password hashing and HS256 JWTs stored in `httpOnly` cookies (`SameSite` / `Secure` configurable for local HTTP dev and cross-domain HTTPS production).
- **Conversations & Messages:** User-scoped conversations with strict `{ _id, userId }` ownership checks (`404` across users), chronological message history, and cascade deletes.
- **Gemini Chat & SSE Streaming:** Non-streaming (`POST /api/chat`) and Server-Sent Events streaming (`POST /api/chat/stream`) with `AbortController` timeouts, client-disconnect handling (`res.on("close")` with `!res.writableEnded`), and `"completed" | "aborted" | "failed"` message states.
- **Token Usage Tracking:** Normalized `usageMetadata` (including `thoughtsTokenCount` in `completion` and `toolUsePromptTokenCount` in `prompt`) persisted per assistant message with atomic MongoDB `$inc` counters on `Conversation.totalTokens` and `User.tokenUsage`.
- **Context Window Management:** Configurable sliding window (`CONTEXT_WINDOW_MESSAGES`) with Gemini role normalization (`"assistant"` -> `"model"`), plus optional non-fatal rolling conversation summaries (`CONTEXT_SUMMARY_TRIGGER_MESSAGES`).
- **Security & Rate Limiting:** `helmet` security headers, strict dynamic `CORS` allowlist, centralized non-mutating request validators, `express.json` body limits, and per-user / IPv6-normalized (`ipKeyGenerator`) rate limiting (`express-rate-limit` v8).
- **Observability & Automated Tests:** Structured single-line JSON logging with recursive secret redaction and a zero-dependency `node:test` + `node:assert/strict` suite.

---

## Architecture Diagram

```mermaid
flowchart LR
    subgraph Client["Frontend (Vercel — React 19 + Vite 8)"]
        UI["AuthContext + ConversationWorkspace\n(SSE ReadableStream, Stop, Token Counter)"]
    end

    subgraph Server["Backend (Render — Node.js + Express 5)"]
        MW["Helmet + Strict CORS + Cookie Parser\n+ Request Logger + Rate Limiters"]
        Routes["/api/health\n/api/auth/*\n/api/conversations/*\n/api/chat & /api/chat/stream"]
        Services["context.service (Window & Summary)\ngemini.service (@google/genai)\ntokens.js (Atomic $inc)"]
    end

    DB[("MongoDB Atlas\nUsers, Conversations, Messages")]
    Gemini["Google Gemini API\ngenerateContent / generateContentStream"]

    UI -- "HTTPS + httpOnly Cookie\n(credentials: include)" --> MW
    MW --> Routes
    Routes --> Services
    Services -- "Mongoose 9" --> DB
    Services -- "HTTPS + AbortSignal" --> Gemini
```

---

## Prerequisites
- **Node.js `>=20.19.0`** (or `22.12+`) — required by Mongoose 9, Vite 8, Helmet 9, and stable `node:test`.
- **MongoDB Atlas** cluster (or local MongoDB instance for local dev/testing).
- **Google Gemini API Key** from [Google AI Studio](https://aistudio.google.com/).

---

## Environment Variables

> Never commit `.env` files or real secrets. Templates live in `server/.env.example` and `client/.env.example`.

### Backend (`server/.env`)
| Variable | Required | Default | Local Dev Example | Production (Render) Example | Purpose |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `NODE_ENV` | Yes | `development` | `development` | `production` | Controls error sanitization & secure defaults |
| `PORT` | Auto | `5000` | `5000` | *(injected by Render)* | Server binds to `0.0.0.0:$PORT` |
| `MONGODB_URI` | Yes | — | `mongodb+srv://...` | `mongodb+srv://...` | MongoDB Atlas connection string |
| `JWT_SECRET` | Yes | — | *(64+ hex chars)* | *(unique prod secret)* | HS256 JWT signing secret |
| `JWT_EXPIRES_IN` | No | `7d` | `7d` | `7d` | JWT lifetime |
| `COOKIE_NAME` | No | `auth_token` | `auth_token` | `auth_token` | `httpOnly` session cookie name |
| `COOKIE_MAX_AGE_MS` | No | `604800000` | `604800000` | `604800000` | Cookie max age in ms (7 days) |
| `COOKIE_SAME_SITE` | Yes | `lax` (dev) / `none` (prod) | `lax` | `none` | Must be `none` for cross-domain Vercel <-> Render cookies |
| `COOKIE_SECURE` | Yes | `false` (dev) / `true` (prod) | `false` | `true` | Must be `true` when `COOKIE_SAME_SITE=none` |
| `BCRYPT_SALT_ROUNDS` | No | `12` | `12` | `12` | `bcryptjs` hashing cost factor |
| `CLIENT_ORIGIN` | Yes | — | `http://localhost:5173` | `https://<your-app>.vercel.app` | Comma-separated CORS allowlist (cannot contain `*`) |
| `GEMINI_API_KEY` | Yes* | `""` | `<your-gemini-key>` | `<your-gemini-key>` | Validated lazily in `getGeminiClient()` |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | `gemini-3.5-flash-lite` | `gemini-3.5-flash-lite` | Model ID ([official list](https://ai.google.dev/gemini-api/docs/models)) |
| `GEMINI_TIMEOUT_MS` | No | `25000` | `25000` | `25000` | Per-request timeout in ms (under Node's 30s default `headersTimeout`) |
| `CONTEXT_WINDOW_MESSAGES` | No | `12` | `12` | `12` | Recent completed messages sent verbatim in `contents` |
| `CONTEXT_SUMMARY_TRIGGER_MESSAGES` | No | `0` | `0` | `0` *(or e.g. `20`)* | `0` = pure sliding window; `>0` enables rolling summary |
| `CONTEXT_SYSTEM_PROMPT` | No | `"You are a helpful, concise AI assistant."` | *(optional)* | *(optional)* | Base system instruction |
| `JSON_BODY_LIMIT` | No | `64kb` | `64kb` | `64kb` | Max JSON payload size accepted by `express.json()` |
| `TRUST_PROXY_HOPS` | No | `0` (dev) / `1` (prod) | `0` | `1` | Express `trust proxy` hop count behind Render's TLS proxy |
| `RATE_LIMIT_GENERAL_WINDOW_MS` | No | `900000` | `900000` | `900000` | General `/api` window (15 min) |
| `RATE_LIMIT_GENERAL_MAX` | No | `300` | `300` | `300` | General `/api` max requests per window |
| `RATE_LIMIT_AUTH_WINDOW_MS` | No | `900000` | `900000` | `900000` | `/api/auth` login/register window (15 min) |
| `RATE_LIMIT_AUTH_MAX` | No | `20` | `20` | `20` | `/api/auth` max attempts per window (skips `GET /me`) |
| `RATE_LIMIT_CHAT_WINDOW_MS` | No | `60000` | `60000` | `60000` | Per-user `/api/chat*` window (1 min) |
| `RATE_LIMIT_CHAT_MAX` | No | `20` | `20` | `20` | Per-user `/api/chat*` max requests per window |

### Frontend (`client/.env`)
| Variable | Required | Default | Local Dev Example | Production (Vercel) Example | Purpose |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | Yes | `http://localhost:5000` | `http://localhost:5000` | `https://<your-api>.onrender.com` | Backend origin (no trailing slash; baked in at build time) |

---

## API Overview

| Method & Path | Auth | Rate Limiter | Description |
| :--- | :---: | :--- | :--- |
| `GET /api/health` | Public | Skipped | Returns `{ status: "ok", uptimeSeconds, db }` |
| `POST /api/auth/register` | Public | `general` + `auth` | Registers user, hashes password, sets `httpOnly` cookie (`201`) |
| `POST /api/auth/login` | Public | `general` + `auth` | Verifies credentials, sets `httpOnly` cookie (`200`) |
| `POST /api/auth/logout` | Public | `general` + `auth` | Clears auth cookie with matching structural options (`200`) |
| `GET /api/auth/me` | Cookie | `general` | Returns current user + cumulative `tokenUsage` (`200`) |
| `GET /api/conversations` | Cookie | `general` | Lists caller's conversations ordered by `lastMessageAt` desc |
| `POST /api/conversations` | Cookie | `general` | Creates a new conversation owned by caller (`201`) |
| `PATCH /api/conversations/:id` | Cookie | `general` | Renames owned conversation (`404` if unowned/missing) |
| `DELETE /api/conversations/:id` | Cookie | `general` | Cascade-deletes owned conversation & its messages (`404` if unowned) |
| `GET /api/conversations/:id/messages` | Cookie | `general` | Fetches chronological messages for owned conversation (`404` if unowned) |
| `POST /api/chat` | Cookie | `general` + per-user `chat` | Non-streaming Gemini turn with context window & token tracking |
| `POST /api/chat/stream` | Cookie | `general` + per-user `chat` | SSE streaming Gemini turn (`meta`, `chunk`, `done`, `error`) |

---

## Local Setup & Testing

1. **Create local `.env` files** from the templates:
   - Copy `server/.env.example` -> `server/.env` and set `MONGODB_URI`, a strong `JWT_SECRET`, and `GEMINI_API_KEY`.
   - Copy `client/.env.example` -> `client/.env` (`VITE_API_BASE_URL=http://localhost:5000`).
2. **Install dependencies:**
   ```bash
   cd server && npm install
   cd ../client && npm install
   ```
3. **Run automated backend tests (`node:test`):**
   ```bash
   cd server
   npm test
   ```
   To also run the DB-backed integration suite in `server/tests/api.test.js` against a dedicated test database (never production):
   ```powershell
   cd server
   $env:TEST_MONGODB_URI="mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/ai_chat_test?retryWrites=true&w=majority"
   npm test
   Remove-Item Env:TEST_MONGODB_URI
   ```
4. **Verify frontend production build:**
   ```bash
   cd client && npm run build
   ```
5. **Run locally in two terminals:**
   - Backend: `cd server && npm run dev` (`http://localhost:5000`)
   - Frontend: `cd client && npm run dev` (`http://localhost:5173`)

---

## Cloud Deployment (Render + Vercel)

### 1. MongoDB Atlas
- Create a dedicated database user with read/write permissions limited to your app database.
- Under **Network Access**, allow connections from your Render service (for Render plans without static egress IPs, configure Atlas IP access per Render & Atlas guidance).

### 2. Backend on Render ([Docs](https://render.com/docs/deploy-node-express-app))
- Create a **Web Service** linked to your Git repository:
  - **Root Directory:** `server`
  - **Build Command:** `npm install`
  - **Start Command:** `npm start`
  - **Health Check Path:** `/api/health`
- Add all backend environment variables in Render -> **Environment**, including:
  - `NODE_ENV=production`
  - `TRUST_PROXY_HOPS=1`
  - `COOKIE_SAME_SITE=none`
  - `COOKIE_SECURE=true`
  - `CLIENT_ORIGIN=https://<your-vercel-domain>.vercel.app`
- Wait for the deploy to become Live, then verify `https://<your-render-service>.onrender.com/api/health` returns `200` with `"db": "connected"`.
- **Note on Render Free Tier:** Free instances spin down after ~15 minutes of inactivity (causing cold starts on the next request and dropping idle SSE connections).

### 3. Frontend on Vercel ([Docs](https://vercel.com/docs/frameworks/vite))
- Import the same Git repository in Vercel:
  - **Root Directory:** `client`
  - **Framework Preset:** `Vite`
  - **Build Command:** `npm run build`
  - **Output Directory:** `dist`
  - *(SPA rewrites are configured in `client/vercel.json`.)*
- Add environment variable in Vercel -> **Settings -> Environment Variables**:
  - `VITE_API_BASE_URL=https://<your-render-service>.onrender.com` *(no trailing slash)*
- Deploy, then confirm your final Vercel URL matches `CLIENT_ORIGIN` on Render (if you update `CLIENT_ORIGIN` on Render or `VITE_API_BASE_URL` on Vercel, trigger a redeploy for that service).

### 4. Production Smoke Checklist
- `GET https://<render-url>/api/health` returns `200`, `"db": "connected"`, `X-Content-Type-Options: nosniff`, and no `X-Powered-By`.
- Register/login on `https://<vercel-url>` sets an `HttpOnly; Secure; SameSite=None` cookie and stays signed in across hard reload.
- Creating, renaming, and deleting conversations works and stays isolated per user.
- Streaming chat (`POST /api/chat/stream`) renders chunks live, **Stop** records an `[aborted]` turn without adding tokens, and completed turns update both conversation and account token counters persistently.
