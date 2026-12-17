import { useState } from "react";

const styles = {
  form: {
    display: "flex",
    gap: "8px",
    alignItems: "flex-end",
    borderTop: "1px solid #e2e8f0",
    paddingTop: "12px",
    maxWidth: "760px",
  },
  textarea: {
    flex: 1,
    padding: "10px 12px",
    borderRadius: "8px",
    border: "1px solid #cbd5e1",
    fontFamily: "inherit",
    fontSize: "14px",
    resize: "vertical",
    minHeight: "48px",
    maxHeight: "180px",
    boxSizing: "border-box",
  },
  sendBtn: (disabled) => ({
    padding: "10px 16px",
    borderRadius: "8px",
    border: "none",
    backgroundColor: disabled ? "#94a3b8" : "#2563eb",
    color: "#ffffff",
    fontWeight: 600,
    fontSize: "14px",
    cursor: disabled ? "not-allowed" : "pointer",
    whiteSpace: "nowrap",
  }),
  stopBtn: {
    padding: "10px 16px",
    borderRadius: "8px",
    border: "1px solid #fecaca",
    backgroundColor: "#fef2f2",
    color: "#991b1b",
    fontWeight: 600,
    fontSize: "14px",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
};

export default function MessageComposer({
  onSend,
  onStop,
  disabled = false,
  streaming = false,
}) {
  const [prompt, setPrompt] = useState("");

  async function submitPrompt() {
    const trimmed = prompt.trim();
    if (!trimmed || disabled) return;

    const shouldClear = await onSend(trimmed);
    if (shouldClear) {
      setPrompt("");
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    submitPrompt();
  }

  function handleKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitPrompt();
    }
  }

  const isSubmitDisabled = disabled || prompt.trim().length === 0;

  return (
    <form style={styles.form} onSubmit={handleSubmit}>
      <textarea
        style={styles.textarea}
        rows={2}
        placeholder="Type a message... (Enter to send, Shift+Enter for new line)"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
      />
      {streaming && onStop ? (
        <button type="button" style={styles.stopBtn} onClick={onStop}>
          Stop
        </button>
      ) : (
        <button
          type="submit"
          style={styles.sendBtn(isSubmitDisabled)}
          disabled={isSubmitDisabled}
        >
          {disabled ? "Sending..." : "Send"}
        </button>
      )}
    </form>
  );
}
