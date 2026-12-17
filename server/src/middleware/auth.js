import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

/**
 * Signs a JWT representing an authenticated user session using HS256,
 * the secret from `env.jwtSecret`, and the lifetime from `env.jwtExpiresIn`.
 *
 * @param {{ userId: string }} payload
 * @returns {string}
 */
export function signAuthToken(payload) {
  if (
    !payload ||
    typeof payload !== "object" ||
    typeof payload.userId !== "string" ||
    payload.userId.trim().length === 0
  ) {
    throw new Error("signAuthToken requires a payload with a non-empty string userId");
  }

  return jwt.sign({ userId: payload.userId.trim() }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
    algorithm: "HS256",
  });
}

/**
 * Verifies a JWT's signature and expiration using `env.jwtSecret` while
 * explicitly restricting accepted algorithms to `["HS256"]`.
 *
 * @param {string} token
 * @returns {{ userId: string, iat: number, exp: number }}
 */
export function verifyAuthToken(token) {
  if (typeof token !== "string" || token.trim().length === 0) {
    throw new Error("Auth token must be a non-empty string");
  }

  const decoded = jwt.verify(token, env.jwtSecret, {
    algorithms: ["HS256"],
  });

  if (!decoded || typeof decoded !== "object") {
    throw new Error("Invalid auth token payload");
  }

  return decoded;
}

/**
 * Express middleware that reads the JWT from the `httpOnly` cookie named
 * `env.cookieName`, verifies it via `verifyAuthToken`, attaches `req.userId`,
 * and responds cleanly with HTTP 401 JSON when missing, invalid, or expired.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {void}
 */
export function requireAuth(req, res, next) {
  const token = req.cookies?.[env.cookieName];
  if (typeof token !== "string" || token.trim().length === 0) {
    return res.status(401).json({ error: "Authentication required" });
  }

  try {
    const decoded = verifyAuthToken(token);
    if (typeof decoded?.userId !== "string" || decoded.userId.trim().length === 0) {
      return res.status(401).json({ error: "Invalid authentication token" });
    }

    req.userId = decoded.userId.trim();
    return next();
  } catch (err) {
    const message =
      err?.name === "TokenExpiredError"
        ? "Session expired"
        : "Invalid or expired session";
    return res.status(401).json({ error: message });
  }
}
