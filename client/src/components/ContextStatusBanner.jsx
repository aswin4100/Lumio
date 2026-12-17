import { useState } from "react";

const styles = {
  banner: {
    padding: "8px 12px",
    borderRadius: "8px",
    border: "1px solid #cbd5e1",
    backgroundColor: "#f1f5f9",
    color: "#334155",
    fontSize: "12px",
    maxWidth: "760px",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  row: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
  },
  badges: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
  },
  pill: {
    display: "inline-block",
    padding: "2px 8px",
    borderRadius: "999px",
    backgroundColor: "#e2e8f0",
    color: "#0f172a",
    fontWeight: 600,
    fontSize: "11px",
  },
  toggleBtn: {
    padding: "3px 8px",
    borderRadius: "6px",
    border: "1px solid #cbd5e1",
    backgroundColor: "#ffffff",
    color: "#0f172a",
    fontSize: "11px",
    cursor: "pointer",
  },
  summaryBox: {
    padding: "8px 10px",
    borderRadius: "6px",
    backgroundColor: "#ffffff",
    border: "1px solid #e2e8f0",
    whiteSpace: "pre-wrap",
    lineHeight: 1.45,
    color: "#1e293b",
  },
};

export default function ContextStatusBanner({ conversation, contextMeta }) {
  const [expanded, setExpanded] = useState(false);

  const summaryText =
    typeof conversation?.summary === "string"
      ? conversation.summary.trim()
      : "";
  const hasSummary = summaryText.length > 0;
  const isWindowed = Boolean(contextMeta?.isWindowed);

  if (!hasSummary && !isWindowed) {
    return null;
  }

  return (
    <section aria-label="Context window status" style={styles.banner}>
      <div style={styles.row}>
        <div style={styles.badges}>
          {hasSummary && <span style={styles.pill}>Summary active</span>}
          {isWindowed && (
            <span>
              Context windowed: using recent{" "}
              <strong>{contextMeta.includedMessageCount}</strong> of{" "}
              <strong>{contextMeta.totalCompletedCount}</strong> prior messages
              {hasSummary ? " + rolling summary" : ""}.
            </span>
          )}
          {!isWindowed && hasSummary && (
            <span>
              Older turns in this conversation have been folded into a rolling
              summary.
            </span>
          )}
        </div>

        {hasSummary && (
          <button
            type="button"
            style={styles.toggleBtn}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? "Hide summary" : "View summary"}
          </button>
        )}
      </div>

      {hasSummary && expanded && (
        <div style={styles.summaryBox}>{summaryText}</div>
      )}
    </section>
  );
}
