import { useState } from "react";
import { useAuth } from "./context/AuthContext.jsx";
import ConversationWorkspace from "./components/ConversationWorkspace.jsx";

const styles = {
  page: {
    fontFamily: "system-ui, -apple-system, sans-serif",
    maxWidth: "420px",
    margin: "64px auto",
    padding: "24px",
    border: "1px solid #e2e8f0",
    borderRadius: "10px",
  },
  tabs: {
    display: "flex",
    gap: "8px",
    marginBottom: "16px",
  },
  tabButton: (active) => ({
    flex: 1,
    padding: "8px 12px",
    cursor: "pointer",
    borderRadius: "6px",
    border: "1px solid #cbd5e1",
    backgroundColor: active ? "#0f172a" : "#ffffff",
    color: active ? "#ffffff" : "#0f172a",
    fontWeight: 600,
  }),
  field: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    marginBottom: "12px",
  },
  input: {
    padding: "8px 10px",
    borderRadius: "6px",
    border: "1px solid #cbd5e1",
    fontSize: "14px",
  },
  primaryButton: {
    width: "100%",
    padding: "10px 14px",
    borderRadius: "6px",
    border: "none",
    backgroundColor: "#2563eb",
    color: "#ffffff",
    fontWeight: 600,
    cursor: "pointer",
  },
  secondaryButton: {
    padding: "8px 12px",
    borderRadius: "6px",
    border: "1px solid #cbd5e1",
    backgroundColor: "#ffffff",
    cursor: "pointer",
  },
  errorBox: {
    marginBottom: "12px",
    padding: "10px 12px",
    borderRadius: "6px",
    backgroundColor: "#fef2f2",
    border: "1px solid #fecaca",
    color: "#991b1b",
    fontSize: "14px",
  },
  actions: {
    display: "flex",
    gap: "8px",
    marginTop: "16px",
  },
};

export default function App() {
  const {
    user,
    loading,
    submitting,
    error,
    clearError,
    register,
    login,
  } = useAuth();

  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  function switchMode(nextMode) {
    setMode(nextMode);
    clearError();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      if (mode === "register") {
        await register({ name, email, password });
      } else {
        await login({ email, password });
      }
      setPassword("");
    } catch {
      // Error state is already handled in AuthContext.
    }
  }

  if (loading) {
    return (
      <main style={styles.page}>
        <p>Checking session...</p>
      </main>
    );
  }

  if (user) {
    return <ConversationWorkspace />;
  }

  return (
    <main style={styles.page}>
      <h1 style={{ marginTop: 0 }}>AI Chat — Auth</h1>

      <div style={styles.tabs}>
        <button
          type="button"
          style={styles.tabButton(mode === "login")}
          onClick={() => switchMode("login")}
        >
          Login
        </button>
        <button
          type="button"
          style={styles.tabButton(mode === "register")}
          onClick={() => switchMode("register")}
        >
          Register
        </button>
      </div>

      {error && (
        <div role="alert" style={styles.errorBox}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {mode === "register" && (
          <label style={styles.field}>
            <span>Name</span>
            <input
              style={styles.input}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
            />
          </label>
        )}

        <label style={styles.field}>
          <span>Email</span>
          <input
            style={styles.input}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </label>

        <label style={styles.field}>
          <span>Password</span>
          <input
            style={styles.input}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={
              mode === "register" ? "new-password" : "current-password"
            }
            minLength={8}
            required
          />
        </label>

        <button type="submit" style={styles.primaryButton} disabled={submitting}>
          {submitting
            ? "Please wait..."
            : mode === "register"
              ? "Create Account"
              : "Sign In"}
        </button>
      </form>
    </main>
  );
}
