import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";

const CACHE_KEY_ITEMS = "cellar_items_cache";
const CACHE_KEY_PENDING = "cellar_pending_adjustments";
const CACHE_KEY_PREVIOUS_LOGIN = "cellar_previously_logged_in";

class AuthError extends Error {}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function upsertItemInList(list, updated) {
  const next = [...list];
  const index = next.findIndex((item) => item.id === updated.id);
  if (index >= 0) {
    next[index] = updated;
  } else {
    next.push(updated);
  }
  next.sort((a, b) => a.name.localeCompare(b.name));
  return next;
}

function applyLocalDelta(list, id, delta) {
  return list.map((item) => {
    if (item.id !== id) return item;
    return { ...item, count: Math.max(0, item.count + delta) };
  });
}

async function api(path, options = {}) {
  const init = {
    method: options.method || "GET",
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  };
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
  }

  let response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new Error("Network unavailable.");
  }

  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) {
    throw new AuthError("Authentication required.");
  }
  if (!response.ok) {
    throw new Error(payload.error || "Request failed.");
  }
  return payload;
}

function ItemRow({ item, onAdjust, onRemove }) {
  return (
    <li className="item">
      <div className="item-button">
        <span className="item-name">{item.name}</span>
      </div>
      <div>
        <button
          className="delta"
          type="button"
          onClick={() => onRemove(item.id)}
        >
          rem
        </button>
        <button
          className="delta"
          type="button"
          onClick={() => onAdjust(item.id, -1)}
          aria-label={`Decrease ${item.name}`}
        >
          -
        </button>
        <span className="count">{item.count}</span>
        <button
          className="delta"
          type="button"
          onClick={() => onAdjust(item.id, 1)}
          aria-label={`Increase ${item.name}`}
        >
          +
        </button>
      </div>
    </li>
  );
}

function App() {
  const [view, setView] = useState("loading");
  const [online, setOnline] = useState(navigator.onLine);
  const [authenticated, setAuthenticated] = useState(false);
  const [items, setItems] = useState(() => loadJson(CACHE_KEY_ITEMS, []));
  const [pendingAdjustments, setPendingAdjustments] = useState(() =>
    loadJson(CACHE_KEY_PENDING, []),
  );
  const [syncingPending, setSyncingPending] = useState(false);
  const [removingAll, setRemovingAll] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [appError, setAppError] = useState("");
  const [password, setPassword] = useState("");
  const [newItemName, setNewItemName] = useState("");

  const onlineRef = useRef(online);
  const authenticatedRef = useRef(authenticated);
  const pendingRef = useRef(pendingAdjustments);
  const flushingRef = useRef(false);

  useEffect(() => {
    onlineRef.current = online;
  }, [online]);

  useEffect(() => {
    authenticatedRef.current = authenticated;
  }, [authenticated]);

  const updateItems = useCallback((updater) => {
    setItems((previous) => {
      const next = typeof updater === "function" ? updater(previous) : updater;
      saveJson(CACHE_KEY_ITEMS, next);
      return next;
    });
  }, []);

  const updatePending = useCallback((updater) => {
    setPendingAdjustments((previous) => {
      const next = typeof updater === "function" ? updater(previous) : updater;
      pendingRef.current = next;
      saveJson(CACHE_KEY_PENDING, next);
      return next;
    });
  }, []);

  const setSessionExpired = useCallback(() => {
    setAuthenticated(false);
    setView("login");
    setLoginError("Session expired. Enter password again.");
  }, []);

  const checkSession = useCallback(async () => {
    try {
      const data = await api("/api/session");
      return Boolean(data.authenticated);
    } catch {
      return false;
    }
  }, []);

  const loadItemsFromServer = useCallback(async () => {
    const data = await api("/api/items");
    updateItems(Array.isArray(data.items) ? data.items : []);
  }, [updateItems]);

  const flushPending = useCallback(async () => {
    if (flushingRef.current) return;
    if (!authenticatedRef.current || !onlineRef.current) return;
    if (pendingRef.current.length === 0) return;

    flushingRef.current = true;
    setSyncingPending(true);
    try {
      while (
        authenticatedRef.current &&
        onlineRef.current &&
        pendingRef.current.length > 0
      ) {
        const operation = pendingRef.current[0];
        const result = await api(`/api/items/${operation.id}/adjust`, {
          method: "POST",
          body: { delta: operation.delta },
        });
        updateItems((previous) => upsertItemInList(previous, result.item));
        updatePending((previous) => previous.slice(1));
      }
      if (authenticatedRef.current && onlineRef.current) {
        await loadItemsFromServer();
      }
    } catch (err) {
      if (err instanceof AuthError) {
        setSessionExpired();
      }
    } finally {
      flushingRef.current = false;
      setSyncingPending(false);
    }
  }, [loadItemsFromServer, setSessionExpired, updateItems, updatePending]);

  const changeCount = useCallback(
    async (id, delta) => {
      setAppError("");
      updateItems((previous) => applyLocalDelta(previous, id, delta));

      if (!authenticatedRef.current) {
        setAppError("Please sign in.");
        return;
      }

      const enqueue = () => {
        updatePending((previous) => [...previous, { id, delta }]);
      };

      if (!onlineRef.current) {
        enqueue();
        return;
      }

      try {
        const result = await api(`/api/items/${id}/adjust`, {
          method: "POST",
          body: { delta },
        });
        updateItems((previous) => upsertItemInList(previous, result.item));
      } catch (err) {
        if (err instanceof AuthError) {
          setSessionExpired();
          return;
        }
        enqueue();
      }
    },
    [setSessionExpired, updateItems, updatePending],
  );

  const syncStatus = useMemo(() => {
    const pendingCount = pendingAdjustments.length;
    if (!online) {
      return `Offline mode. ${pendingCount} pending change(s).`;
    }
    if (pendingCount > 0 || syncingPending) {
      return `Online. Syncing ${pendingCount} pending change(s)...`;
    }
    return "All changes synced.";
  }, [online, pendingAdjustments.length, syncingPending]);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    pendingRef.current = pendingAdjustments;
  }, [pendingAdjustments]);

  useEffect(() => {
    if (authenticated && online && pendingAdjustments.length > 0) {
      flushPending();
    }
  }, [authenticated, flushPending, online, pendingAdjustments.length]);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/service-worker.js").catch(() => {});
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      if (onlineRef.current) {
        const hasSession = await checkSession();
        if (cancelled) return;
        if (hasSession) {
          setAuthenticated(true);
          setView("app");
          try {
            await loadItemsFromServer();
          } catch {
            // Keep cached data when API fetch fails.
          }
          await flushPending();
          return;
        }
      } else if (localStorage.getItem(CACHE_KEY_PREVIOUS_LOGIN) === "1") {
        setAuthenticated(true);
        setView("app");
        setAppError(
          "Offline mode. You can adjust existing counts; new items need a connection.",
        );
        return;
      }

      setAuthenticated(false);
      setView("login");
    }

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [checkSession, flushPending, loadItemsFromServer]);

  const handleLogin = useCallback(
    async (event) => {
      event.preventDefault();
      setLoginError("");
      try {
        await api("/api/login", { method: "POST", body: { password } });
        localStorage.setItem(CACHE_KEY_PREVIOUS_LOGIN, "1");
        setAuthenticated(true);
        setPassword("");
        setView("app");
        setAppError("");
        await loadItemsFromServer();
        await flushPending();
      } catch (err) {
        setLoginError(err.message || "Sign in failed.");
      }
    },
    [flushPending, loadItemsFromServer, password],
  );

  const handleAddItem = useCallback(
    async (event) => {
      event.preventDefault();
      setAppError("");
      const trimmed = newItemName.trim();
      if (!trimmed) return;
      if (!onlineRef.current) {
        setAppError("Adding items requires an internet connection.");
        return;
      }
      try {
        const result = await api("/api/items", {
          method: "POST",
          body: { name: trimmed },
        });
        updateItems((previous) => upsertItemInList(previous, result.item));
        setNewItemName("");
      } catch (err) {
        if (err instanceof AuthError) {
          setSessionExpired();
          return;
        }
        setAppError(err.message || "Could not add item.");
      }
    },
    [newItemName, setSessionExpired, updateItems],
  );

  const handleRemoveItem = useCallback(
    async (id) => {
      setAppError("");

      if (!onlineRef.current) {
        setAppError("Removing item requires an internet connection.");
        return;
      }

      const confirmed = window.confirm("Remove this item?");
      if (!confirmed) return;

      try {
        await api(`/api/items/${id}`, { method: "DELETE" });

        updateItems((previous) => previous.filter((item) => item.id !== id));

        updatePending((previous) => previous.filter((op) => op.id !== id));
      } catch (err) {
        if (err instanceof AuthError) {
          setSessionExpired();
          return;
        }
        setAppError(err.message || "Could not remove item.");
      }
    },
    [setSessionExpired, updateItems, updatePending],
  );
  const handleRemoveAll = useCallback(async () => {
    setAppError("");
    if (items.length === 0) return;
    if (!onlineRef.current) {
      setAppError("Removing all items requires an internet connection.");
      return;
    }
    const confirmed = window.confirm("Remove all items from your cellar list?");
    if (!confirmed) return;

    setRemovingAll(true);
    try {
      await api("/api/items", { method: "DELETE" });
      updateItems([]);
      updatePending([]);
    } catch (err) {
      if (err instanceof AuthError) {
        setSessionExpired();
        return;
      }
      setAppError(err.message || "Could not remove all items.");
    } finally {
      setRemovingAll(false);
    }
  }, [items.length, setSessionExpired, updateItems, updatePending]);

  const handleLogout = useCallback(async () => {
    try {
      await api("/api/logout", { method: "POST" });
    } catch {
      // Ignore logout errors and clear local view anyway.
    }
    setAuthenticated(false);
    setView("login");
    setLoginError("");
    setAppError("");
  }, []);

  if (view === "loading") {
    return (
      <main className="page">
        <h1>Cellar Supplies</h1>
        <section className="card">
          <p className="muted">Loading...</p>
        </section>
      </main>
    );
  }

  return (
    <main className="page">
      <h1>Cellar Supplies</h1>

      {view === "login" ? (
        <section className="card">
          <h2>Unlock</h2>
          <p className="muted">Enter your single app password.</p>
          <form
            className="login-form"
            onSubmit={handleLogin}
            autoComplete="off"
          >
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <button type="submit">Sign in</button>
          </form>
          {loginError ? (
            <p className="error" role="alert">
              {loginError}
            </p>
          ) : null}
        </section>
      ) : (
        <section className="card">
          <header className="toolbar">
            <p className="muted">{syncStatus}</p>
            <button className="ghost" type="button" onClick={handleLogout}>
              Sign out
            </button>
          </header>

          <form className="add-form" onSubmit={handleAddItem}>
            <label htmlFor="item-name">Add new item</label>
            <div className="row">
              <input
                id="item-name"
                name="name"
                placeholder="Canned beans"
                maxLength={120}
                value={newItemName}
                onChange={(event) => setNewItemName(event.target.value)}
                required
              />
              <button type="submit">Add</button>
            </div>
          </form>

          <div className="actions-row">
            <button
              className="ghost danger"
              type="button"
              onClick={handleRemoveAll}
              disabled={removingAll || items.length === 0}
            >
              {removingAll ? "Removing..." : "Remove all"}
            </button>
          </div>

          {appError ? (
            <p className="error" role="alert">
              {appError}
            </p>
          ) : null}

          {items.length === 0 ? (
            <p className="muted">No supplies yet. Add your first item above.</p>
          ) : (
            <ul className="items-list">
              {items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  onAdjust={changeCount}
                  onRemove={handleRemoveItem}
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
