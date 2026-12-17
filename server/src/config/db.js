import mongoose from "mongoose";
import { env } from "./env.js";
import { logger } from "../utils/logger.js";

/**
 * Connects to MongoDB Atlas using Mongoose.
 * Note: Legacy v5 options (useNewUrlParser, useUnifiedTopology, etc.) are
 * removed in modern Mongoose and must not be passed.
 * Official docs: https://mongoosejs.com/docs/connections.html
 */
export async function connectDB() {
  const connection = await mongoose.connect(env.mongodbUri);
  logger.info("MongoDB connected", {
    host: connection.connection.host,
    database: connection.connection.name,
  });
  return connection;
}
