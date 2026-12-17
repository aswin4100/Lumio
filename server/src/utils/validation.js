import mongoose from "mongoose";

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_NAME_LENGTH = 80;
export const MAX_EMAIL_LENGTH = 254;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_BYTES = 72;
export const MAX_CONVERSATION_TITLE_LENGTH = 120;
export const MAX_PROMPT_LENGTH = 16000;

/**
 * Validates that an ID string is a strict 24-character hex MongoDB ObjectId.
 * Official docs: https://mongoosejs.com/docs/api/mongoose.html#Mongoose.prototype.isObjectIdOrHexString()
 */
export function validateObjectId(id, fieldLabel = "ID") {
  if (typeof id !== "string" || !mongoose.isObjectIdOrHexString(id)) {
    return { ok: false, error: `Invalid ${fieldLabel}` };
  }
  return { ok: true, value: id };
}

/**
 * Validates an optional or required conversation title string.
 */
export function validateConversationTitle(rawTitle, { required = false } = {}) {
  if (rawTitle === undefined) {
    if (required) {
      return { ok: false, error: "Title is required" };
    }
    return { ok: true, value: undefined };
  }

  if (typeof rawTitle !== "string") {
    return { ok: false, error: "Title must be a string" };
  }

  const trimmed = rawTitle.trim();
  if (required && trimmed.length === 0) {
    return { ok: false, error: "Title is required" };
  }
  if (trimmed.length > MAX_CONVERSATION_TITLE_LENGTH) {
    return {
      ok: false,
      error: `Title must be ${MAX_CONVERSATION_TITLE_LENGTH} characters or fewer`,
    };
  }

  return { ok: true, value: trimmed.length > 0 ? trimmed : undefined };
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Validates the JSON body of `POST /api/chat` and `POST /api/chat/stream`
 * without mutating `body`.
 *
 * @param {unknown} body
 * @returns {
 *   | { ok: true, value: { conversationId: string, prompt: string } }
 *   | { ok: false, error: string }
 * }
 */
export function validateChatPayload(body) {
  if (!isPlainObject(body)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }

  const { conversationId, prompt } = body;

  if (
    typeof conversationId !== "string" ||
    !mongoose.isObjectIdOrHexString(conversationId)
  ) {
    return { ok: false, error: "Valid conversationId is required" };
  }

  if (typeof prompt !== "string") {
    return { ok: false, error: "Prompt must be a string" };
  }

  const trimmedPrompt = prompt.trim();
  if (trimmedPrompt.length === 0) {
    return { ok: false, error: "Prompt is required" };
  }

  if (trimmedPrompt.length > MAX_PROMPT_LENGTH) {
    return {
      ok: false,
      error: `Prompt must be ${MAX_PROMPT_LENGTH} characters or fewer`,
    };
  }

  return {
    ok: true,
    value: {
      conversationId,
      prompt: trimmedPrompt,
    },
  };
}

/**
 * Validates the JSON body of `POST /api/auth/register` (`"register"`) and
 * `POST /api/auth/login` (`"login"`) without mutating `body`.
 *
 * @param {"register" | "login"} mode
 * @param {unknown} body
 * @returns {
 *   | { ok: true, value: { name?: string, email: string, password: string } }
 *   | { ok: false, error: string }
 * }
 */
export function validateAuthPayload(mode, body) {
  if (mode !== "register" && mode !== "login") {
    return { ok: false, error: "Invalid auth validation mode" };
  }

  if (!isPlainObject(body)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }

  const { name, email, password } = body;

  if (typeof email !== "string" || typeof password !== "string") {
    return { ok: false, error: "Email and password must be strings" };
  }

  const normalizedEmail = email.trim().toLowerCase();

  if (mode === "register") {
    if (typeof name !== "string") {
      return { ok: false, error: "Name is required" };
    }

    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      return { ok: false, error: "Name is required" };
    }
    if (trimmedName.length > MAX_NAME_LENGTH) {
      return {
        ok: false,
        error: `Name must be ${MAX_NAME_LENGTH} characters or fewer`,
      };
    }

    if (
      normalizedEmail.length === 0 ||
      normalizedEmail.length > MAX_EMAIL_LENGTH ||
      !EMAIL_REGEX.test(normalizedEmail)
    ) {
      return { ok: false, error: "A valid email address is required" };
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      return {
        ok: false,
        error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      };
    }

    if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
      return {
        ok: false,
        error: `Password must be ${MAX_PASSWORD_BYTES} bytes or fewer`,
      };
    }

    return {
      ok: true,
      value: {
        name: trimmedName,
        email: normalizedEmail,
        password,
      },
    };
  }

  if (
    normalizedEmail.length === 0 ||
    normalizedEmail.length > MAX_EMAIL_LENGTH
  ) {
    return { ok: false, error: "Email and password are required" };
  }

  if (password.length === 0) {
    return { ok: false, error: "Email and password are required" };
  }

  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    return {
      ok: false,
      error: `Password must be ${MAX_PASSWORD_BYTES} bytes or fewer`,
    };
  }

  return {
    ok: true,
    value: {
      email: normalizedEmail,
      password,
    },
  };
}
