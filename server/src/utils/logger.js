/**
 * Matches object property names that must NEVER be written to logs in plaintext.
 */
export const SENSITIVE_KEYS_REGEX =
  /pass(word)?|hash|token|secret|cookie|authorization|api[-_]?key|mongodb[-_]?uri|jwt/i;

export const REDACTED_VALUE = "[REDACTED]";

function sanitizeValue(value, activeStack = new Set()) {
  if (value === null || value === undefined) {
    return value;
  }

  const valueType = typeof value;
  if (valueType === "string" || valueType === "number" || valueType === "boolean") {
    return value;
  }
  if (valueType === "bigint") {
    return value.toString();
  }
  if (valueType === "function" || valueType === "symbol") {
    return `[${valueType}]`;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (activeStack.has(value)) {
    return "[Circular]";
  }

  activeStack.add(value);
  try {
    if (value instanceof Error) {
      const serializedError = {
        name: value.name || "Error",
        message: value.message || "",
      };
      if (value.code !== undefined) {
        serializedError.code = value.code;
      }
      if (value.status !== undefined) {
        serializedError.status = value.status;
      }
      return serializedError;
    }

    if (Array.isArray(value)) {
      return value.map((item) => sanitizeValue(item, activeStack));
    }

    const sanitizedObject = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEYS_REGEX.test(key)) {
        sanitizedObject[key] = REDACTED_VALUE;
      } else {
        sanitizedObject[key] = sanitizeValue(val, activeStack);
      }
    }
    return sanitizedObject;
  } finally {
    activeStack.delete(value);
  }
}

/**
 * Formats a structured single-line JSON log entry while recursively redacting
 * sensitive keys matching `SENSITIVE_KEYS_REGEX`, serializing `Error` instances
 * safely, and preventing circular-reference crashes without mutating `meta`.
 *
 * @param {{
 *   level?: "info" | "warn" | "error",
 *   message: string,
 *   meta?: Record<string, unknown>
 * }} params
 * @returns {string}
 */
export function formatLogEntry({ level = "info", message, meta } = {}) {
  const normalizedLevel =
    level === "error" || level === "warn" || level === "info" ? level : "info";

  const entry = {
    timestamp: new Date().toISOString(),
    level: normalizedLevel,
    message: String(message ?? ""),
  };

  if (meta !== undefined && meta !== null) {
    entry.meta = sanitizeValue(meta);
  }

  return JSON.stringify(entry);
}

function writeLog(level, message, meta) {
  const line = formatLogEntry({ level, message, meta });
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = Object.freeze({
  info(message, meta) {
    writeLog("info", message, meta);
  },
  warn(message, meta) {
    writeLog("warn", message, meta);
  },
  error(message, meta) {
    writeLog("error", message, meta);
  },
});

/**
 * Lightweight Express middleware emitting one structured log entry per completed
 * HTTP request (skipping noisy /api/health probes and never logging headers/bodies).
 */
export function requestLogger(req, res, next) {
  if (req.path === "/api/health") {
    return next();
  }

  const startedAt = Date.now();

  res.on("finish", () => {
    const durationMs = Date.now() - startedAt;
    const level =
      res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";

    logger[level]("HTTP request completed", {
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      durationMs,
      userId: req.userId ?? null,
    });
  });

  return next();
}
