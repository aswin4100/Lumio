const styles = {
  card: {
    padding: "10px 12px",
    borderRadius: "8px",
    border: "1px solid #e2e8f0",
    backgroundColor: "#f8fafc",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    fontSize: "12px",
  },
  sectionTitle: {
    fontWeight: 600,
    color: "#334155",
    textTransform: "uppercase",
    letterSpacing: "0.03em",
    fontSize: "11px",
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "6px",
  },
  stat: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  label: {
    color: "#64748b",
    fontSize: "11px",
  },
  value: {
    fontWeight: 600,
    color: "#0f172a",
    fontSize: "13px",
  },
  divider: {
    borderTop: "1px solid #e2e8f0",
    paddingTop: "8px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
};

function formatCount(value) {
  const num = Number.isFinite(value) && value >= 0 ? value : 0;
  return num.toLocaleString();
}

export default function TokenUsageSummary({
  userTokenUsage,
  conversationTotalTokens = null,
}) {
  const promptTokens = userTokenUsage?.promptTokens ?? 0;
  const completionTokens = userTokenUsage?.completionTokens ?? 0;
  const totalTokens = userTokenUsage?.totalTokens ?? 0;

  return (
    <section aria-label="Token usage summary" style={styles.card}>
      <div style={styles.sectionTitle}>Account Token Usage</div>
      <div style={styles.grid}>
        <div style={styles.stat}>
          <span style={styles.label}>Prompt</span>
          <span style={styles.value}>{formatCount(promptTokens)}</span>
        </div>
        <div style={styles.stat}>
          <span style={styles.label}>Completion</span>
          <span style={styles.value}>{formatCount(completionTokens)}</span>
        </div>
        <div style={styles.stat}>
          <span style={styles.label}>Total</span>
          <span style={styles.value}>{formatCount(totalTokens)}</span>
        </div>
      </div>

      {conversationTotalTokens !== null && (
        <div style={styles.divider}>
          <span style={styles.label}>Active Conversation</span>
          <span style={styles.value}>
            {formatCount(conversationTotalTokens)} tokens
          </span>
        </div>
      )}
    </section>
  );
}
