import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

/**
 * TODO (Phase 1 - Core Logic #3a): Implement JWT signing.
 *
 * Purpose:
 *   Signs a JWT representing an authenticated user session using HS256,
 *   the secret from `env.jwtSecret`, and the lifetime from `env.jwtExpiresIn`.
 *
 * Docs:
 *   https://github.com/auth0/node-jsonwebtoken#jwtsignpayload-secretorprivatekey-options-callback
 *
 * @param {{ userId: string }} payload
 *   Plain object containing the authenticated user's ID (`userId`).
 *   Validate that `payload` is an object with a non-empty string `userId`.
 * @returns {string}
 *   The signed compact JWT string (`header.payload.signature`).
 *   Side effects: None.
 *
 * Test cases / assertions to write:
 *   1. Returns a 3-segment dot-separated JWT string when given `{ userId: "507f1f77bcf86cd799439011" }`.
 *   2. Decoding the returned token with `verifyAuthToken(token)` yields the same `userId`,
 *      plus standard numeric `iat` and `exp` claims where `exp > iat`.
 *   3. Throws an Error if `payload` is missing or `payload.userId` is not a non-empty string.
 */
export function signAuthToken(payload) {
  // TODO: Replace this stub with your jsonwebtoken implementation.
  // Hint: jwt.sign({ userId: payload.userId }, env.jwtSecret, {
  //   expiresIn: env.jwtExpiresIn,
  //   algorithm: "HS256",
  // });
  void jwt;
  void env;
  void payload;
  throw new Error("TODO: implement signAuthToken(payload)");
}

/**
 * TODO (Phase 1 - Core Logic #3b): Implement JWT verification.
 *
 * Purpose:
 *   Verifies a JWT's signature and expiration using `env.jwtSecret` while
 *   explicitly restricting accepted algorithms to `["HS256"]` to prevent
 *   algorithm-confusion attacks.
 *
 * Docs:
 *   https://github.com/auth0/node-jsonwebtoken#jwtverifytoken-secretorpublickey-options-callback
 *
 * @param {string} token
 *   Raw JWT string extracted from the auth cookie.
 * @returns {{ userId: string, iat: number, exp: number }}
 *   The verified decoded payload object.
 *   Throws if the token is missing/not a string, malformed, signed with the
 *   wrong secret or algorithm, or expired (`TokenExpiredError`, `JsonWebTokenError`, `NotBeforeError`).
 *   Side effects: None.
 *
 * Test cases / assertions to write:
 *   1. Returns `{ userId, iat, exp }` matching the payload originally signed by `signAuthToken`.
 *   2. Throws `JsonWebTokenError` for a tampered token or a token signed with a different secret.
 *   3. Throws `TokenExpiredError` for an already-expired token (e.g., signed with `expiresIn: -1`).
 *   4. Rejects a token signed with an algorithm other than `HS256` (e.g., `none` or `HS384`).
 *   5. Throws an Error when `token` is empty or not a string.
 */
export function verifyAuthToken(token) {
  // TODO: Replace this stub with your jsonwebtoken implementation.
  // Hint: jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"] });
  void jwt;
  void env;
  void token;
  throw new Error("TODO: implement verifyAuthToken(token)");
}

/**
 * TODO (Phase 1 - Core Logic #4): Implement Express auth middleware.
 *
 * Purpose:
 *   Protects private routes by reading the JWT from the `httpOnly` cookie
 *   named `env.cookieName`, verifying it via `verifyAuthToken`, attaching
 *   `req.userId`, and forwarding control to `next()`. Responds cleanly with
 *   HTTP 401 JSON whenever the cookie is absent, invalid, or expired.
 *
 * Docs:
 *   https://github.com/expressjs/cookie-parser
 *   https://expressjs.com/en/guide/writing-middleware.html
 *
 * @param {import("express").Request} req
 *   Express request object (expects `req.cookies` populated by `cookie-parser`).
 * @param {import("express").Response} res
 *   Express response object.
 * @param {import("express").NextFunction} next
 *   Express next middleware callback.
 * @returns {void}
 *   Side effects:
 *     - On valid token: sets `req.userId = decoded.userId` (string) and calls `next()`.
 *     - On missing/invalid/expired token: sends `401` JSON (e.g., `{ error: "Unauthorized" }`
 *       or `{ error: "Session expired" }`) and does NOT call `next()`.
 *
 * Test cases / assertions to write:
 *   1. Missing cookie -> responds with status `401` and JSON `{ error: ... }`; `next` is not called.
 *   2. Malformed or wrong-secret cookie -> responds with status `401`; `next` is not called.
 *   3. Expired JWT cookie -> responds with status `401`; `next` is not called.
 *   4. Valid JWT cookie whose payload lacks a string `userId` -> responds with status `401`; `next` is not called.
 *   5. Valid JWT cookie -> sets `req.userId` to the token's `userId` and calls `next()` once with no arguments.
 */
export function requireAuth(req, res, next) {
  // TODO: Replace this stub with your middleware implementation.
  // Steps:
  //   1. Read `const token = req.cookies?.[env.cookieName];`
  //   2. If `!token`, return `res.status(401).json({ error: "Authentication required" });`
  //   3. Inside try/catch, call `const decoded = verifyAuthToken(token);`
  //   4. Verify `typeof decoded?.userId === "string" && decoded.userId.length > 0`
  //   5. Attach `req.userId = decoded.userId;` and call `return next();`
  //   6. In catch, return `res.status(401).json({ error: "Invalid or expired session" });`
  void env;
  void req;
  void res;
  void next;
  throw new Error("TODO: implement requireAuth(req, res, next)");
}
