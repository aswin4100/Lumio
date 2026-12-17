import mongoose from "mongoose";
import app from "./app.js";
import { connectDB } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";

let httpServer = null;

async function shutdown(signal) {
  logger.info("Shutdown signal received", { signal });

  try {
    if (httpServer) {
      await new Promise((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await mongoose.disconnect();
    logger.info("Server shut down cleanly", { signal });
    process.exit(0);
  } catch (err) {
    logger.error("Error during graceful shutdown", { signal, err });
    process.exit(1);
  }
}

async function startServer() {
  try {
    await connectDB();

    // Bind explicitly to 0.0.0.0 so cloud hosts like Render can route external traffic.
    // Official docs: https://render.com/docs/deploy-node-express-app
    httpServer = app.listen(env.port, "0.0.0.0", () => {
      logger.info("Server listening", {
        host: "0.0.0.0",
        port: env.port,
        nodeEnv: env.nodeEnv,
      });
    });

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  } catch (err) {
    logger.error("Failed to start server", { err });
    process.exit(1);
  }
}

startServer();
