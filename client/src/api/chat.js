const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000"
).replace(/\/+$/, "");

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
    const err = new Error(
      data?.error || `Request failed with status ${response.status}`
    );
    err.status = response.status;
    err.code = data?.code ?? null;
    err.retryable = Boolean(data?.retryable);
    err.userMessage = data?.userMessage ?? null;
    err.assistantMessage = data?.assistantMessage ?? null;
    err.conversation = data?.conversation ?? null;
    throw err;
  }

  return data;
}
