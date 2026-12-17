const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000"
).replace(/\/+$/, "");

function extractRetryAfterSeconds(response, data) {
  if (Number.isFinite(data?.retryAfterSeconds) && data.retryAfterSeconds > 0) {
    return Math.ceil(data.retryAfterSeconds);
  }
  const headerVal = Number.parseInt(
    response.headers.get("Retry-After") || "",
    10
  );
  return Number.isFinite(headerVal) && headerVal > 0 ? headerVal : null;
}

/**
 * Sends a single non-streaming chat prompt to POST /api/chat.
 * Uses credentials: "include" so the httpOnly auth cookie is sent.
 */
export async function sendChatMessage({ conversationId, prompt }) {
  const response = await fetch(`${API_BASE_URL}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    credentials: "include",
    body: JSON.stringify({ conversationId, prompt }),
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const retryAfterSeconds = extractRetryAfterSeconds(response, data);
    const err = new Error(
      data?.error || `Request failed with status ${response.status}`
    );
    err.status = response.status;
    err.code = data?.code ?? null;
    err.retryable = Boolean(data?.retryable || response.status === 429);
    err.retryAfterSeconds = retryAfterSeconds;
    err.userMessage = data?.userMessage ?? null;
    err.assistantMessage = data?.assistantMessage ?? null;
    err.conversation = data?.conversation ?? null;
    throw err;
  }

  return data;
}

/**
 * Parses complete Server-Sent Events frames separated by blank lines ("\n\n"),
 * returning `{ events, remaining }` so partial frames across stream chunks are
 * buffered cleanly.
 */
export function parseSseBuffer(rawBuffer) {
  const normalized = rawBuffer.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  const remaining = blocks.pop() ?? "";
  const events = [];

  for (const block of blocks) {
    if (!block.trim()) continue;

    let eventName = "message";
    const dataLines = [];

    for (const line of block.split("\n")) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice("event:".length).trim() || "message";
      } else if (line.startsWith("data:")) {
        const value = line.slice("data:".length);
        dataLines.push(value.startsWith(" ") ? value.slice(1) : value);
      }
    }

    if (dataLines.length === 0) continue;
    const rawData = dataLines.join("\n");
    let parsedData = rawData;
    try {
      parsedData = JSON.parse(rawData);
    } catch {
      parsedData = rawData;
    }

    events.push({ event: eventName, data: parsedData });
  }

  return { events, remaining };
}

/**
 * Consumes Server-Sent Events from POST /api/chat/stream via Fetch ReadableStream
 * + TextDecoder with `credentials: "include"` and optional AbortSignal.
 *
 * Emits `{ event, data }` callbacks for `"meta"`, `"chunk"`, `"done"`, and `"error"`.
 */
export async function streamChatMessage({
  conversationId,
  prompt,
  signal,
  onEvent,
}) {
  const response = await fetch(`${API_BASE_URL}/api/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    credentials: "include",
    signal,
    body: JSON.stringify({ conversationId, prompt }),
  });

  if (!response.ok) {
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    const retryAfterSeconds = extractRetryAfterSeconds(response, data);
    const err = new Error(
      data?.error || `Request failed with status ${response.status}`
    );
    err.status = response.status;
    err.code = data?.code ?? null;
    err.retryable = Boolean(data?.retryable || response.status === 429);
    err.retryAfterSeconds = retryAfterSeconds;
    throw err;
  }

  if (!response.body) {
    throw new Error("Streaming response body is unavailable");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        if (buffer.trim()) {
          const { events } = parseSseBuffer(`${buffer}\n\n`);
          for (const evt of events) {
            onEvent?.(evt);
          }
        }
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const { events, remaining } = parseSseBuffer(buffer);
      buffer = remaining;

      for (const evt of events) {
        onEvent?.(evt);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
