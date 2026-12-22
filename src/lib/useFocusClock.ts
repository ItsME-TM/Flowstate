"use client";

import { useEffect, useState } from "react";
import type { FocusSessionState } from "@/types/flowstate";
import { liveSession, msToNextSecond } from "@/lib/focusTimer";

/**
 * The focus session with its numbers for right now, updated once a second. Only the component that
 * shows the countdown uses this, so the rest of the app doesn't redraw with it.
 */
export function useFocusClock(session: FocusSessionState | null): FocusSessionState | null {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!session) return;
    let timer: number | undefined;
    const tick = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      const wait = msToNextSecond(session, current);
      if (wait !== null) timer = window.setTimeout(tick, wait + 5);
    };
    const frame = window.requestAnimationFrame(tick);
    // Back from a locked screen: show the right time at once.
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [session]);

  return session ? liveSession(session, now) : null;
}
