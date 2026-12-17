import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import authRoutes from "./routes/auth.routes.js";
import conversationRoutes from "./routes/conversation.routes.js";
import chatRoutes from "./routes/chat.routes.js";
import { requireAuth } from "./middleware/auth.js";

const app = express();

// Trust the first reverse proxy in production so req.secure reflects HTTPS termination.
// Official docs: https://expressjs.com/en/guide/behind-proxies.html
if (env.isProduction) {
  app.set("trust proxy", 1);
}

app.use(
  cors({
    origin: env.clientOrigin,
    credentials: true,
  })
);
app.use(express.json({ limit: "64kb" }));
app.use(cookieParser());

app.get("/api/health", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

app.use("/api/auth", authRoutes);
app.use("/api/conversations", requireAuth, conversationRoutes);
app.use("/api/chat", requireAuth, chatRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: "Route not found" });
});

app.use((err, _req, res, _next) => {
  console.error(err);

  const status = Number.isInteger(err?.status) ? err.status : 500;
  const message =
    status < 500 || !env.isProduction
      ? err?.message || "Internal server error"
      : "Internal server error";

  res.status(status).json({ error: message });
});

export default app;
