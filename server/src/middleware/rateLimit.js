import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { env } from "../config/env.js";

/**
 * Deterministically builds a per-caller rate-limit key:
 * - Authenticated requests -> `user:${req.userId}`
 * - Unauthenticated requests -> `ip:${ipKeyGenerator(rawIp)}` (IPv6 /56 normalized)
 * - Missing/invalid fields -> `"ip:unknown"` without throwing
 *
 * @param {import("express").Request | null | undefined} req
 * @returns {string}
 */
export function resolveRateLimitKey(req) {
  if (typeof req?.userId === "string" && req.userId.trim().length > 0) {
    return `user:${req.userId.trim()}`;
  }

  const rawIp =
    typeof req?.ip === "string" && req.ip.trim().length > 0
      ? req.ip.trim()
      : typeof req?.socket?.remoteAddress === "string" &&
          req.socket.remoteAddress.trim().length > 0
        ? req.socket.remoteAddress.trim()
        : "";

  if (!rawIp) {
    return "ip:unknown";
  }

  try {
    return `ip:${ipKeyGenerator(rawIp)}`;
  } catch {
    return "ip:unknown";
  }
}

function createRateLimitHandler(message) {
  return (req, res, _next, options) => {
    const resetTime = req.rateLimit?.resetTime;
    let retryAfterSeconds = Math.ceil(options.windowMs / 1000);
    if (resetTime instanceof Date) {
      const diffSec = Math.ceil((resetTime.getTime() - Date.now()) / 1000);
      if (diffSec > 0) {
        retryAfterSeconds = diffSec;
      }
    }

    if (!res.getHeader("Retry-After")) {
      res.setHeader("Retry-After", String(retryAfterSeconds));
    }

    return res.status(options.statusCode || 429).json({
      error: message,
      code: "RATE_LIMITED",
      retryAfterSeconds,
    });
  };
}

function createLimiter({ windowMs, limit, message, skip }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => resolveRateLimitKey(req),
    handler: createRateLimitHandler(message),
    ...(skip ? { skip } : {}),
  });
}

/**
 * General API limiter mounted on /api (skips /api/health).
 */
export const generalApiLimiter = createLimiter({
  windowMs: env.rateLimit.general.windowMs,
  limit: env.rateLimit.general.max,
  message: "Too many requests. Please slow down and try again shortly.",
  skip: (req) => req.path === "/health",
});

/**
 * Auth limiter mounted on /api/auth to protect login/register from brute force.
 * Skips GET /me so normal session checks on page reload do not burn login quota.
 */
export const authLimiter = createLimiter({
  windowMs: env.rateLimit.auth.windowMs,
  limit: env.rateLimit.auth.max,
  message: "Too many authentication attempts. Please wait and try again.",
  skip: (req) => req.method === "GET" && req.path === "/me",
});

/**
 * Per-user chat limiter mounted AFTER requireAuth on /api/chat (covers both
 * POST /api/chat and POST /api/chat/stream).
 */
export const chatLimiter = createLimiter({
  windowMs: env.rateLimit.chat.windowMs,
  limit: env.rateLimit.chat.max,
  message: "You are sending messages too quickly. Please wait a moment and try again.",
});
