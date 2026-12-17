import mongoose from "mongoose";
import { env } from "./env.js";

/**
 * Connects to MongoDB Atlas using Mongoose.
 * Note: Legacy v5 options (useNewUrlParser, useUnifiedTopology, etc.) are
 * removed in modern Mongoose and must not be passed.
 * Official docs: https://mongoosejs.com/docs/connections.html
 */
export async function connectDB() {
  const connection = await mongoose.connect(env.mongodbUri);
  console.log(
    `MongoDB connected: ${connection.connection.host}/${connection.connection.name}`
  );
  return connection;
}
