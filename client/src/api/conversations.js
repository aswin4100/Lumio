const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000"
).replace(/\/+$/, "");

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    // Required so the browser includes the httpOnly auth cookie on API requests.
    credentials: "include",
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const headerRetry = Number.parseInt(
      response.headers.get("Retry-After") || "",
      10
    );
    const retryAfterSeconds = Number.isFinite(data?.retryAfterSeconds)
      ? data.retryAfterSeconds
      : Number.isFinite(headerRetry) && headerRetry > 0
        ? headerRetry
        : null;

    let message =
      data?.error || `Request failed with status ${response.status}`;
    if (response.status === 429 && retryAfterSeconds) {
      message = `${message} (try again in ~${retryAfterSeconds}s)`;
    }

    const err = new Error(message);
    err.status = response.status;
    err.code = data?.code ?? null;
    err.retryAfterSeconds = retryAfterSeconds;
    throw err;
  }

  return data;
}

export async function fetchConversations() {
  const data = await request("/api/conversations", { method: "GET" });
  return data.conversations ?? [];
}

export async function createConversation(title) {
  const payload =
    typeof title === "string" && title.trim().length > 0
      ? { title: title.trim() }
      : {};
  const data = await request("/api/conversations", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return data.conversation;
}

export async function renameConversation(conversationId, title) {
  const data = await request(`/api/conversations/${conversationId}`, {
    method: "PATCH",
    body: JSON.stringify({ title }),
  });
  return data.conversation;
}

export async function deleteConversation(conversationId) {
  return request(`/api/conversations/${conversationId}`, {
    method: "DELETE",
  });
}

export async function fetchConversationMessages(conversationId) {
  const data = await request(`/api/conversations/${conversationId}/messages`, {
    method: "GET",
  });
  return data.messages ?? [];
}
