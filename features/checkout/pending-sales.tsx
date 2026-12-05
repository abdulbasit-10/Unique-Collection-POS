"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const changes = "uc-pos-pending-changed";

export function pendingKey(scope: string) {
  return `${changes}/${scope}`;
}

export function stagePending(scope: string, id: string, body: string) {
  try {
    localStorage.setItem(`${pendingKey(scope)}/${id}`, body);
    window.dispatchEvent(new Event(changes));
    return true;
  } catch {
    return false;
  }
}

export function clearPending(scope: string, id: string) {
  try {
    localStorage.removeItem(`${pendingKey(scope)}/${id}`);
    window.dispatchEvent(new Event(changes));
  } catch {
    // A replay is safe if browser storage cannot remove a confirmed request.
  }
}

function pendingEntries(scope: string) {
  const prefix = `${pendingKey(scope)}/`;
  return Object.keys(localStorage).filter((key) => key.startsWith(prefix))
    .map((key) => ({ id: key.slice(prefix.length), body: localStorage.getItem(key) }));
}

export function PendingSales({ scope, onRecovered }: { scope: string; onRecovered: (receipt: string) => void }) {
  const [count, setCount] = useState(0);
  const [error, setError] = useState("");
  const running = useRef(false);
  const onRecoveredRef = useRef(onRecovered);
  useEffect(() => { onRecoveredRef.current = onRecovered; }, [onRecovered]);

  const replay = useCallback(async () => {
    if (running.current || !navigator.onLine) return;
    running.current = true;
    setError("");
    try {
      for (const entry of pendingEntries(scope)) {
        if (!entry.body) continue;
        const response = await fetch("/api/sales", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: entry.body,
        });
        const result = await response.json();
        if (response.ok && typeof result.receiptNumber === "string") {
          clearPending(scope, entry.id);
          onRecoveredRef.current(result.receiptNumber);
        } else {
          setError(result.error ?? "A payment could not be confirmed.");
          break;
        }
      }
    } catch {
      setError("Could not reconnect. Try again when the counter is online.");
    } finally {
      running.current = false;
    }
  }, [scope]);

  useEffect(() => {
    function update() {
      try {
        setCount(pendingEntries(scope).length);
      } catch {
        setCount(0);
      }
    }
    update();
    const reconnect = () => { void replay(); };
    window.addEventListener("online", reconnect);
    window.addEventListener("storage", update);
    window.addEventListener(changes, update);
    return () => {
      window.removeEventListener("online", reconnect);
      window.removeEventListener("storage", update);
      window.removeEventListener(changes, update);
    };
  }, [scope, replay]);

  if (!count) return null;
  return <div className="notice">
    <p>{count} {count === 1 ? "payment awaiting confirmation" : "payments awaiting confirmation"}.</p>
    {error && <p role="alert">{error}</p>}
    <button type="button" className="secondary" onClick={() => void replay()}>Retry pending payments</button>
  </div>;
}

