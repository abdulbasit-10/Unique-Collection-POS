"use client";

import { useEffect, useRef, useState } from "react";
import { refreshActiveSession } from "./actions";
import { Text } from "../presentation/language";

export function IdleLock({ seconds }: { seconds: number }) {
  const [locked, setLocked] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let disposed = false;
    let refreshing = false;
    let lastAttempt = 0;
    let expiresAt = Date.now() + seconds * 1000;
    const refreshInterval = Math.min(20_000, seconds * 250);

    function lock() {
      disposed = true;
      setLocked(true);
    }

    function check() {
      if (!disposed && Date.now() >= expiresAt) lock();
    }

    function activity(event?: Event) {
      check();
      if (disposed || refreshing || document.hidden || event?.isTrusted === false || Date.now() - lastAttempt < refreshInterval) return;
      lastAttempt = Date.now();
      refreshing = true;
      void refreshActiveSession().then((deadline) => {
        if (disposed) return;
        if (deadline === null) lock();
        else expiresAt = lastAttempt + seconds * 1000;
      }).catch(check).finally(() => { refreshing = false; });
    }

    const events = ["pointerdown", "keydown", "input", "wheel"];
    const timer = window.setInterval(check, 1000);
    for (const name of events) window.addEventListener(name, activity, { passive: true });
    document.addEventListener("visibilitychange", check);
    activity();
    return () => {
      disposed = true;
      clearInterval(timer);
      for (const name of events) window.removeEventListener(name, activity);
      document.removeEventListener("visibilitychange", check);
    };
  }, [seconds]);

  useEffect(() => {
    if (locked && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [locked]);

  return locked ? <dialog ref={dialog} className="idle-lock no-print" aria-labelledby="idle-lock-heading" onCancel={(event) => event.preventDefault()}>
    <h2 id="idle-lock-heading"><Text>Counter locked</Text></h2>
    <p><Text>Sign in to continue using this counter.</Text></p>
    <a className="primary" href="/sign-in"><Text>Sign in</Text></a>
  </dialog> : null;
}
