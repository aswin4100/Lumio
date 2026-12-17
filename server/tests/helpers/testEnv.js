import crypto from "node:crypto";

// Must be imported BEFORE any ../src/* modules so src/config/env.js reads
// safe ephemeral test defaults without requiring hardcoded secrets in code.
process.env.NODE_ENV = "test";

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
}
if (!process.env.CLIENT_ORIGIN) {
  process.env.CLIENT_ORIGIN = "http://localhost:5173";
}
if (!process.env.MONGODB_URI) {
  process.env.MONGODB_URI =
    process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27017/ai_chat_test";
}
if (!process.env.COOKIE_SECURE) {
  process.env.COOKIE_SECURE = "false";
}
if (!process.env.COOKIE_SAME_SITE) {
  process.env.COOKIE_SAME_SITE = "lax";
}
if (!process.env.BCRYPT_SALT_ROUNDS) {
  process.env.BCRYPT_SALT_ROUNDS = "4";
}
// Keep GEMINI_API_KEY empty during automated tests so dotenv never loads a real
// key from server/.env and tests stay deterministic with zero outbound API spend.
process.env.GEMINI_API_KEY = "";
