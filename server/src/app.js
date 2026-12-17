import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import mongoose from "mongoose";
import { env, isOriginAllowed } from "./config/env.js";
import authRoutes from "./routes/auth.routes.js";
import conversationRoutes from "./routes/conversation.routes.js";
import chatRoutes from "./routes/chat.routes.js";
import { requireAuth } from "./middleware/auth.js";
import {
  authLimiter,
  chatLimiter,
  generalApiLimiter,
} from "./middleware/rateLimit.js";
import { logger, requestLogger } from "./utils/logger.js";

const DB_READY_STATES = Object.freeze({
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
});

const app = express();

// Configure reverse-proxy trust before middleware/routes so req.secure and req.ip
// work accurately behind Render's TLS-terminating proxy.
// Official docs: https://expressjs.com/en/guide/behind-proxies.html
app.set("trust proxy", env.trustProxyHops > 0 ? env.trustProxyHops : 1);

// Security headers (crossOriginResourcePolicy: "cross-origin" keeps API responses readable by the Vite frontend).
// Official docs: https://helmetjs.github.io/
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

// Strict CORS allowlist with credentials (callback(null, false) omits CORS headers cleanly on disallowed origins).
// Official docs: https://expressjs.com/en/resources/middleware/cors.html
app.use(
  cors({
    origin(origin, callback) {
      try {
        callback(null, isOriginAllowed(origin, env.clientOrigins));
      } catch (err) {
        callback(err);
      }
    },
    credentials: true,
    exposedHeaders: ["Retry-After", "RateLimit", "RateLimit-Policy"],
  })
);
app.use(express.json({ limit: env.jsonBodyLimit }));
app.use(cookieParser());
app.use(requestLogger);

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    uptimeSeconds: Math.floor(process.uptime()),
    db: DB_READY_STATES[mongoose.connection.readyState] ?? "unknown",
  });
});

app.use("/api", generalApiLimiter);
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/conversations", requireAuth, conversationRoutes);
app.use("/api/chat", requireAuth, chatLimiter, chatRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: "Route not found" });
});

app.use((err, req, res, _next) => {
  if (err?.type === "entity.too.large") {
    logger.warn("Payload too large", {
      method: req.method,
      path: req.originalUrl,
      limit: env.jsonBodyLimit,
    });
    return res.status(413).json({
      error: `Request payload exceeds maximum allowed size (${env.jsonBodyLimit})`,
    });
  }

  if (err?.type === "entity.parse.failed" || (err instanceof SyntaxError && err?.status === 400)) {
    logger.warn("Malformed JSON payload", {
      method: req.method,
      path: req.originalUrl,
    });
    return res.status(400).json({ error: "Malformed JSON request body" });
  }

  const status = Number.isInteger(err?.status) ? err.status : 500;
  logger.error("Unhandled request error", {
    status,
    method: req.method,
    path: req.originalUrl,
    userId: req.userId ?? null,
    err,
  });

  const message =
    status < 500 || !env.isProduction
      ? err?.message || "Internal server error"
      : "Internal server error";

  return res.status(status).json({ error: message });
});

export default app;
