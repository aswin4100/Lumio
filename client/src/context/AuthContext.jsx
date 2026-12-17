import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000"
).replace(/\/+$/, "");

const AuthContext = createContext(null);

async function apiRequest(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    // Required so the browser stores and sends httpOnly cookies across origins.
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

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const clearError = useCallback(() => setError(null), []);

  const updateUser = useCallback((nextUser) => {
    if (nextUser) {
      setUser(nextUser);
    }
  }, []);

  const handleUnauthorized = useCallback((message = null) => {
    setUser(null);
    setLoading(false);
    setError(message);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest("/api/auth/me", { method: "GET" });
      setUser(data.user ?? null);
      setError(null);
      return data.user ?? null;
    } catch (err) {
      setUser(null);
      // 401 simply means the visitor is not signed in yet.
      if (err.status !== 401) {
        setError(err.message);
      } else {
        setError(null);
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await apiRequest("/api/auth/me", { method: "GET" });
        if (!active) return;
        setUser(data.user ?? null);
        setError(null);
      } catch (err) {
        if (!active) return;
        setUser(null);
        // 401 simply means the visitor is not signed in yet; do not loop or show an error.
        if (err.status !== 401) {
          setError(err.message);
        } else {
          setError(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const register = useCallback(async ({ name, email, password }) => {
    setSubmitting(true);
    setError(null);
    try {
      const data = await apiRequest("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ name, email, password }),
      });
      setUser(data.user);
      return data.user;
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      setSubmitting(false);
    }
  }, []);

  const login = useCallback(async ({ email, password }) => {
    setSubmitting(true);
    setError(null);
    try {
      const data = await apiRequest("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setUser(data.user);
      return data.user;
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      setSubmitting(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
    } catch (err) {
      if (err.status !== 401) {
        setError(err.message);
      }
    } finally {
      setUser(null);
      setSubmitting(false);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        submitting,
        error,
        clearError,
        updateUser,
        handleUnauthorized,
        refreshUser,
        register,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}
