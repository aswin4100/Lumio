import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  createConversation,
  deleteConversation,
  fetchConversationMessages,
  fetchConversations,
  renameConversation,
} from "../api/conversations.js";
import { streamChatMessage } from "../api/chat.js";
import MessageComposer from "./MessageComposer.jsx";
import TokenUsageSummary from "./TokenUsageSummary.jsx";
import ContextStatusBanner from "./ContextStatusBanner.jsx";

const styles = {
  shell: {
    fontFamily: "system-ui, -apple-system, sans-serif",
    display: "flex",
    minHeight: "100vh",
    backgroundColor: "#f8fafc",
    color: "#0f172a",
  },
  sidebar: {
    width: "300px",
    borderRight: "1px solid #e2e8f0",
    backgroundColor: "#ffffff",
    padding: "16px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    boxSizing: "border-box",
  },
  userBar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "8px",
    paddingBottom: "12px",
    borderBottom: "1px solid #e2e8f0",
  },
  userMeta: {
    overflow: "hidden",
  },
  userName: {
    fontWeight: 600,
    fontSize: "14px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  userEmail: {
    fontSize: "12px",
    color: "#64748b",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  createForm: {
    display: "flex",
    gap: "6px",
  },
  input: {
    flex: 1,
    padding: "7px 9px",
    borderRadius: "6px",
    border: "1px solid #cbd5e1",
    fontSize: "13px",
    minWidth: 0,
  },
  primaryBtn: {
    padding: "7px 10px",
    borderRadius: "6px",
    border: "none",
    backgroundColor: "#2563eb",
    color: "#ffffff",
    fontWeight: 600,
    fontSize: "13px",
    cursor: "pointer",
  },
  secondaryBtn: {
    padding: "6px 9px",
    borderRadius: "6px",
    border: "1px solid #cbd5e1",
    backgroundColor: "#ffffff",
    color: "#0f172a",
    fontSize: "12px",
    cursor: "pointer",
  },
  dangerBtn: {
    padding: "6px 9px",
    borderRadius: "6px",
    border: "1px solid #fecaca",
    backgroundColor: "#fef2f2",
    color: "#991b1b",
    fontSize: "12px",
    cursor: "pointer",
  },
  list: {
    listStyle: "none",
    padding: 0,
    margin: 0,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    overflowY: "auto",
    flex: 1,
  },
  listItem: (active) => ({
    padding: "10px",
    borderRadius: "8px",
    border: active ? "1px solid #2563eb" : "1px solid #e2e8f0",
    backgroundColor: active ? "#eff6ff" : "#ffffff",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  }),
  itemTitleBtn: {
    background: "none",
    border: "none",
    padding: 0,
    textAlign: "left",
    fontWeight: 600,
    fontSize: "14px",
    color: "#0f172a",
    cursor: "pointer",
    wordBreak: "break-word",
  },
  itemActions: {
    display: "flex",
    gap: "6px",
  },
  main: {
    flex: 1,
    padding: "24px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    boxSizing: "border-box",
  },
  mainHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottom: "1px solid #e2e8f0",
    paddingBottom: "12px",
  },
  errorBox: {
    padding: "10px 12px",
    borderRadius: "6px",
    backgroundColor: "#fef2f2",
    border: "1px solid #fecaca",
    color: "#991b1b",
    fontSize: "13px",
  },
  messagesList: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    maxWidth: "760px",
  },
  messageCard: (role, status) => ({
    padding: "12px 14px",
    borderRadius: "8px",
    border:
      status === "failed"
        ? "1px solid #fecaca"
        : status === "aborted"
          ? "1px solid #fde68a"
          : "1px solid #e2e8f0",
    backgroundColor:
      status === "failed"
        ? "#fef2f2"
        : status === "aborted"
          ? "#fffbeb"
          : role === "user"
            ? "#eff6ff"
            : "#ffffff",
  }),
  messageMeta: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: "12px",
    color: "#64748b",
    marginBottom: "6px",
  },
  messageTokens: {
    marginTop: "8px",
    fontSize: "11px",
    color: "#64748b",
  },
  conversationMeta: {
    fontSize: "11px",
    color: "#64748b",
  },
  rateLimitBox: {
    padding: "10px 12px",
    borderRadius: "6px",
    backgroundColor: "#fffbeb",
    border: "1px solid #fde68a",
    color: "#92400e",
    fontSize: "13px",
    maxWidth: "760px",
  },
  muted: {
    color: "#64748b",
    fontSize: "14px",
  },
};

export default function ConversationWorkspace() {
  const {
    user,
    loading: authLoading,
    logout,
    updateUser,
    handleUnauthorized,
    submitting: authSubmitting,
  } = useAuth();

  const [conversations, setConversations] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState(null);

  const [newTitle, setNewTitle] = useState("");
  const [busyAction, setBusyAction] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState("");

  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messagesError, setMessagesError] = useState(null);

  const [sendingMessage, setSendingMessage] = useState(false);
  const [streamingState, setStreamingState] = useState(null);
  const [chatError, setChatError] = useState(null);
  const [rateLimitSecondsLeft, setRateLimitSecondsLeft] = useState(0);
  const [contextMetaByConversation, setContextMetaByConversation] = useState(
    {}
  );
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const streamAbortRef = useRef(null);
  const loadedUserIdRef = useRef(null);

  const expireSession = useCallback(() => {
    streamAbortRef.current?.abort();
    loadedUserIdRef.current = null;
    setConversations([]);
    setSelectedId(null);
    setMessages([]);
    setStreamingState(null);
    handleUnauthorized(
      "Your session expired or was not authenticated. Please sign in again."
    );
  }, [handleUnauthorized]);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (rateLimitSecondsLeft <= 0) return undefined;
    const timer = setInterval(() => {
      setRateLimitSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [rateLimitSecondsLeft]);

  const loadConversations = useCallback(async () => {
    if (authLoading || !user?.id) {
      return;
    }

    setLoadingList(true);
    setListError(null);
    try {
      const items = await fetchConversations();
      setConversations(items);
      setSelectedId((prev) => {
        if (prev && items.some((c) => c.id === prev)) return prev;
        return items[0]?.id ?? null;
      });
    } catch (err) {
      if (err?.status === 401) {
        expireSession();
        return;
      }
      setListError(err.message);
    } finally {
      setLoadingList(false);
    }
  }, [authLoading, user?.id, expireSession]);

  useEffect(() => {
    if (authLoading || !user?.id) {
      return;
    }
    // Guard against duplicate fetches or retry loops for the same authenticated user.
    if (loadedUserIdRef.current === user.id) {
      return;
    }
    loadedUserIdRef.current = user.id;
    loadConversations();
  }, [authLoading, user?.id, loadConversations]);

  const loadMessages = useCallback(
    async (conversationId) => {
      if (authLoading || !user?.id || !conversationId) {
        setMessages([]);
        setMessagesError(null);
        return;
      }

      setLoadingMessages(true);
      setMessagesError(null);
      try {
        const items = await fetchConversationMessages(conversationId);
        setMessages(items);
      } catch (err) {
        if (err?.status === 401) {
          expireSession();
          return;
        }
        setMessages([]);
        setMessagesError(err.message);
      } finally {
        setLoadingMessages(false);
      }
    },
    [authLoading, user?.id, expireSession]
  );

  useEffect(() => {
    let cancelled = false;
    setChatError(null);

    async function run() {
      if (authLoading || !user?.id || !selectedId) {
        setMessages([]);
        setMessagesError(null);
        return;
      }

      setLoadingMessages(true);
      setMessagesError(null);
      try {
        const items = await fetchConversationMessages(selectedId);
        if (!cancelled) {
          setMessages(items);
        }
      } catch (err) {
        if (!cancelled) {
          if (err?.status === 401) {
            expireSession();
            return;
          }
          setMessages([]);
          setMessagesError(err.message);
        }
      } finally {
        if (!cancelled) {
          setLoadingMessages(false);
        }
      }
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user?.id, selectedId, expireSession]);

  async function handleCreate(event) {
    event.preventDefault();
    if (!user?.id) return;
    setBusyAction(true);
    setListError(null);
    try {
      const created = await createConversation(newTitle);
      setConversations((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setNewTitle("");
    } catch (err) {
      if (err?.status === 401) {
        expireSession();
        return;
      }
      setListError(err.message);
    } finally {
      setBusyAction(false);
    }
  }

  function startEditing(conversation) {
    setEditingId(conversation.id);
    setEditingTitle(conversation.title);
    setListError(null);
  }

  function cancelEditing() {
    setEditingId(null);
    setEditingTitle("");
  }

  async function handleRename(event, conversationId) {
    event.preventDefault();
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      setListError("Title cannot be empty");
      return;
    }

    setBusyAction(true);
    setListError(null);
    try {
      const updated = await renameConversation(conversationId, trimmed);
      setConversations((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setEditingId(null);
      setEditingTitle("");
    } catch (err) {
      if (err?.status === 401) {
        expireSession();
        return;
      }
      setListError(err.message);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDelete(conversationId) {
    if (streamingState?.conversationId === conversationId) {
      streamAbortRef.current?.abort();
    }
    setBusyAction(true);
    setListError(null);
    try {
      await deleteConversation(conversationId);
      setConversations((prev) => {
        const remaining = prev.filter((item) => item.id !== conversationId);
        if (selectedId === conversationId) {
          setSelectedId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      if (editingId === conversationId) {
        cancelEditing();
      }
    } catch (err) {
      if (err?.status === 401) {
        expireSession();
        return;
      }
      setListError(err.message);
    } finally {
      setBusyAction(false);
    }
  }

  function applyPersistedTurn({
    targetConversationId,
    userMessage,
    assistantMessage,
    conversation,
  }) {
    const incoming = [userMessage, assistantMessage].filter(Boolean);
    if (incoming.length > 0 && selectedIdRef.current === targetConversationId) {
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const nextItems = incoming.filter((m) => !existingIds.has(m.id));
        return nextItems.length > 0 ? [...prev, ...nextItems] : prev;
      });
    }

    if (conversation) {
      setConversations((prev) => {
        const others = prev.filter((item) => item.id !== conversation.id);
        return [conversation, ...others];
      });
    }
  }

  function handleStopStreaming() {
    streamAbortRef.current?.abort();
  }

  async function handleSendMessage(prompt) {
    const targetConversationId = selectedIdRef.current;
    if (!targetConversationId) return false;

    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;

    let userMessagePersisted = false;

    setSendingMessage(true);
    setChatError(null);
    setStreamingState({ conversationId: targetConversationId, text: "" });

    try {
      await streamChatMessage({
        conversationId: targetConversationId,
        prompt,
        signal: controller.signal,
        onEvent: ({ event, data }) => {
          if (event === "meta") {
            if (data?.userMessage) {
              userMessagePersisted = true;
              applyPersistedTurn({
                targetConversationId,
                userMessage: data.userMessage,
              });
            }
            if (data?.contextMeta) {
              setContextMetaByConversation((prev) => ({
                ...prev,
                [targetConversationId]: data.contextMeta,
              }));
            }
            return;
          }

          if (event === "chunk") {
            if (typeof data?.delta === "string" && data.delta.length > 0) {
              setStreamingState((prev) =>
                prev && prev.conversationId === targetConversationId
                  ? { ...prev, text: prev.text + data.delta }
                  : prev
              );
            }
            return;
          }

          if (event === "done") {
            setStreamingState((prev) =>
              prev?.conversationId === targetConversationId ? null : prev
            );
            if (data?.userMessage) {
              userMessagePersisted = true;
            }
            applyPersistedTurn({
              targetConversationId,
              userMessage: data?.userMessage,
              assistantMessage: data?.assistantMessage,
              conversation: data?.conversation,
            });
            if (data?.user) {
              updateUser(data.user);
            }
            if (data?.contextMeta) {
              setContextMetaByConversation((prev) => ({
                ...prev,
                [targetConversationId]: data.contextMeta,
              }));
            }
            return;
          }

          if (event === "error") {
            setStreamingState((prev) =>
              prev?.conversationId === targetConversationId ? null : prev
            );
            if (selectedIdRef.current === targetConversationId) {
              setChatError(data?.error || "Streaming response failed");
            }
            if (data?.userMessage) {
              userMessagePersisted = true;
            }
            applyPersistedTurn({
              targetConversationId,
              userMessage: data?.userMessage,
              assistantMessage: data?.assistantMessage,
              conversation: data?.conversation,
            });
          }
        },
      });
      return true;
    } catch (err) {
      if (err?.status === 401) {
        expireSession();
        return false;
      }

      if (err?.name === "AbortError") {
        // Reload persisted messages so any server-recorded "aborted" turn appears cleanly.
        if (user?.id && selectedIdRef.current === targetConversationId) {
          loadMessages(targetConversationId);
        }
        return userMessagePersisted;
      }

      if (err?.status === 429) {
        setRateLimitSecondsLeft(err.retryAfterSeconds ?? 15);
      }

      if (selectedIdRef.current === targetConversationId) {
        setChatError(err.message);
      }
      return userMessagePersisted;
    } finally {
      if (streamAbortRef.current === controller) {
        streamAbortRef.current = null;
      }
      setStreamingState((prev) =>
        prev?.conversationId === targetConversationId ? null : prev
      );
      setSendingMessage(false);
    }
  }

  const selectedConversation =
    conversations.find((item) => item.id === selectedId) ?? null;

  return (
    <div style={styles.shell}>
      <aside style={styles.sidebar}>
        <div style={styles.userBar}>
          <div style={styles.userMeta}>
            <div style={styles.userName}>{user.name}</div>
            <div style={styles.userEmail}>{user.email}</div>
          </div>
          <button
            type="button"
            style={styles.secondaryBtn}
            disabled={authSubmitting}
            onClick={() => logout()}
          >
            Log out
          </button>
        </div>

        <TokenUsageSummary
          userTokenUsage={user?.tokenUsage}
          conversationTotalTokens={
            selectedConversation ? (selectedConversation.totalTokens ?? 0) : null
          }
        />

        <form style={styles.createForm} onSubmit={handleCreate}>
          <input
            style={styles.input}
            type="text"
            placeholder="New conversation title (optional)"
            value={newTitle}
            maxLength={120}
            onChange={(e) => setNewTitle(e.target.value)}
            disabled={busyAction}
          />
          <button
            type="submit"
            style={styles.primaryBtn}
            disabled={busyAction}
          >
            + New
          </button>
        </form>

        {listError && (
          <div role="alert" style={styles.errorBox}>
            {listError}
          </div>
        )}

        {loadingList ? (
          <p style={styles.muted}>Loading conversations...</p>
        ) : conversations.length === 0 ? (
          <p style={styles.muted}>No conversations yet. Create one above.</p>
        ) : (
          <ul style={styles.list}>
            {conversations.map((conversation) => {
              const isSelected = conversation.id === selectedId;
              const isEditing = conversation.id === editingId;

              return (
                <li key={conversation.id} style={styles.listItem(isSelected)}>
                  {isEditing ? (
                    <form
                      onSubmit={(e) => handleRename(e, conversation.id)}
                      style={{ display: "flex", flexDirection: "column", gap: "6px" }}
                    >
                      <input
                        style={styles.input}
                        type="text"
                        value={editingTitle}
                        maxLength={120}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        autoFocus
                        required
                      />
                      <div style={styles.itemActions}>
                        <button
                          type="submit"
                          style={styles.primaryBtn}
                          disabled={busyAction}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          style={styles.secondaryBtn}
                          disabled={busyAction}
                          onClick={cancelEditing}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        style={styles.itemTitleBtn}
                        onClick={() => setSelectedId(conversation.id)}
                      >
                        {conversation.title}
                      </button>
                      <div style={styles.conversationMeta}>
                        {(conversation.totalTokens ?? 0).toLocaleString()} tokens
                        {conversation.summary?.trim() ? " · summarized" : ""}
                      </div>
                      <div style={styles.itemActions}>
                        <button
                          type="button"
                          style={styles.secondaryBtn}
                          disabled={busyAction}
                          onClick={() => startEditing(conversation)}
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          style={styles.dangerBtn}
                          disabled={busyAction}
                          onClick={() => handleDelete(conversation.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <main style={styles.main}>
        {selectedConversation ? (
          <>
            <header style={styles.mainHeader}>
              <div>
                <h1 style={{ margin: 0, fontSize: "20px" }}>
                  {selectedConversation.title}
                </h1>
                <div style={styles.muted}>
                  Conversation ID: <code>{selectedConversation.id}</code> ·{" "}
                  {(selectedConversation.totalTokens ?? 0).toLocaleString()}{" "}
                  tokens
                </div>
              </div>
              <button
                type="button"
                style={styles.secondaryBtn}
                disabled={loadingMessages}
                onClick={() => loadMessages(selectedConversation.id)}
              >
                Refresh Messages
              </button>
            </header>

            <ContextStatusBanner
              key={selectedConversation.id}
              conversation={selectedConversation}
              contextMeta={
                contextMetaByConversation[selectedConversation.id] ?? null
              }
            />

            {messagesError && (
              <div role="alert" style={styles.errorBox}>
                {messagesError}
              </div>
            )}

            {rateLimitSecondsLeft > 0 && (
              <div role="status" style={styles.rateLimitBox}>
                Rate limit reached. You can send another message in{" "}
                <strong>{rateLimitSecondsLeft}s</strong>.
              </div>
            )}

            {chatError && (
              <div role="alert" style={styles.errorBox}>
                {chatError}
              </div>
            )}

            {loadingMessages ? (
              <p style={styles.muted}>Loading messages...</p>
            ) : messages.length === 0 &&
              streamingState?.conversationId !== selectedConversation.id ? (
              <p style={styles.muted}>
                No messages in this conversation yet. Send a prompt below to
                start chatting.
              </p>
            ) : (
              <div style={styles.messagesList}>
                {messages.map((message) => (
                  <article
                    key={message.id}
                    style={styles.messageCard(message.role, message.status)}
                  >
                    <div style={styles.messageMeta}>
                      <strong>{message.role}</strong>
                      <span>
                        {message.status !== "completed"
                          ? `[${message.status}] `
                          : ""}
                        {message.createdAt
                          ? new Date(message.createdAt).toLocaleString()
                          : ""}
                      </span>
                    </div>
                    <div style={{ whiteSpace: "pre-wrap" }}>
                      {message.content}
                    </div>
                    {message.tokenCount?.total > 0 && (
                      <div style={styles.messageTokens}>
                        Tokens: prompt{" "}
                        {(message.tokenCount.prompt ?? 0).toLocaleString()} ·
                        completion{" "}
                        {(message.tokenCount.completion ?? 0).toLocaleString()}{" "}
                        · total{" "}
                        {(message.tokenCount.total ?? 0).toLocaleString()}
                      </div>
                    )}
                  </article>
                ))}

                {streamingState?.conversationId === selectedConversation.id && (
                  <article style={styles.messageCard("assistant", "completed")}>
                    <div style={styles.messageMeta}>
                      <strong>assistant</strong>
                      <span>[streaming...]</span>
                    </div>
                    <div style={{ whiteSpace: "pre-wrap" }}>
                      {streamingState.text || "Thinking..."}
                    </div>
                  </article>
                )}
              </div>
            )}

            <MessageComposer
              onSend={handleSendMessage}
              onStop={handleStopStreaming}
              disabled={
                sendingMessage || loadingMessages || rateLimitSecondsLeft > 0
              }
              streaming={sendingMessage}
            />
          </>
        ) : (
          <p style={styles.muted}>
            Select a conversation from the sidebar or create a new one to view
            its message history.
          </p>
        )}
      </main>
    </div>
  );
}
