import "dotenv/config";

function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function parsePositiveInt(rawValue, fallback, name) {
  if (rawValue === undefined || rawValue.trim() === "") {
    return fallback;
  }
  const parsed = Number.parseInt(rawValue, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Environment variable ${name} must be a positive integer`);
  }
  return parsed;
}

function parseNonNegativeInt(rawValue, fallback, name) {
  if (rawValue === undefined || rawValue.trim() === "") {
    return fallback;
  }
  const parsed = Number.parseInt(rawValue, 10);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(
      `Environment variable ${name} must be a non-negative integer`
    );
  }
  return parsed;
}

function parseBoolean(rawValue, fallback, name) {
  if (rawValue === undefined || rawValue.trim() === "") {
    return fallback;
  }
  const normalized = rawValue.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  throw new Error(`Environment variable ${name} must be "true" or "false"`);
}

function parseSameSite(rawValue, fallback) {
  const normalized = (rawValue?.trim() || fallback).toLowerCase();
  if (!["lax", "strict", "none"].includes(normalized)) {
    throw new Error(
      'Environment variable COOKIE_SAME_SITE must be "lax", "strict", or "none"'
    );
  }
  return normalized;
}

const nodeEnv = process.env.NODE_ENV?.trim() || "development";
const isProduction = nodeEnv === "production";
const clientOrigin = requireEnv("CLIENT_ORIGIN");

if (clientOrigin === "*") {
  throw new Error(
    'CLIENT_ORIGIN cannot be "*" when CORS credentials are enabled'
  );
}

const cookieSameSite = parseSameSite(
  process.env.COOKIE_SAME_SITE,
  isProduction ? "none" : "lax"
);
const cookieSecure = parseBoolean(
  process.env.COOKIE_SECURE,
  isProduction,
  "COOKIE_SECURE"
);

if (cookieSameSite === "none" && !cookieSecure) {
  throw new Error(
    'Invalid cookie config: COOKIE_SAME_SITE="none" requires COOKIE_SECURE="true"'
  );
}

export const env = Object.freeze({
  nodeEnv,
  isProduction,
  port: parsePositiveInt(process.env.PORT, 5000, "PORT"),
  mongodbUri: requireEnv("MONGODB_URI"),
  jwtSecret: requireEnv("JWT_SECRET"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN?.trim() || "7d",
  cookieName: process.env.COOKIE_NAME?.trim() || "auth_token",
  cookieMaxAgeMs: parsePositiveInt(
    process.env.COOKIE_MAX_AGE_MS,
    7 * 24 * 60 * 60 * 1000,
    "COOKIE_MAX_AGE_MS"
  ),
  cookieSameSite,
  cookieSecure,
  bcryptSaltRounds: parsePositiveInt(
    process.env.BCRYPT_SALT_ROUNDS,
    12,
    "BCRYPT_SALT_ROUNDS"
  ),
  clientOrigin,
  // Read lazily (validated in getGeminiClient()) so auth/conversation routes and
  // tests can run even before a Gemini API key is configured.
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
  geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
  geminiTimeoutMs: parsePositiveInt(
    process.env.GEMINI_TIMEOUT_MS,
    25000,
    "GEMINI_TIMEOUT_MS"
  ),
  contextWindowMessages: parsePositiveInt(
    process.env.CONTEXT_WINDOW_MESSAGES,
    12,
    "CONTEXT_WINDOW_MESSAGES"
  ),
  contextSummaryTriggerMessages: parseNonNegativeInt(
    process.env.CONTEXT_SUMMARY_TRIGGER_MESSAGES,
    0,
    "CONTEXT_SUMMARY_TRIGGER_MESSAGES"
  ),
  contextSystemPrompt:
    process.env.CONTEXT_SYSTEM_PROMPT?.trim() ||
    "You are a helpful, concise AI assistant.",
});

/**
 * Shared cookie attributes used when setting the auth cookie.
 * Official Express docs: https://expressjs.com/en/5x/api.html#res.cookie
 */
export function getAuthCookieOptions() {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: "/",
    maxAge: env.cookieMaxAgeMs,
  };
}

/**
 * Matching structural cookie attributes for res.clearCookie().
 * In Express 5, maxAge and expires are ignored by res.clearCookie(),
 * while path/domain/sameSite/secure must match what was used in res.cookie().
 * Official Express docs: https://expressjs.com/en/5x/api.html#res.clearCookie
 */
export function getClearCookieOptions() {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: "/",
  };
}
