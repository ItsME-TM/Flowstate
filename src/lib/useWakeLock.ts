"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

// Keeps the screen on (Screen Wake Lock API) while `active` is true. The browser drops the lock
// whenever the page is hidden, so it is asked for again each time the page comes back.
// On iPhone this works from iOS 16.4 in Safari, and from the Home Screen app on iOS 18.4 or later.

const PREF_KEY = "flowstate_kickboxing_keep_screen_on_v1";

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
}

interface WakeLockLike {
  request: (type: "screen") => Promise<WakeLockSentinelLike>;
}

function wakeLockApi(): WakeLockLike | null {
  if (typeof navigator === "undefined") return null;
  const api = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
  return api && typeof api.request === "function" ? api : null;
}

/** Whether this browser can keep the screen on. */
export function wakeLockSupported(): boolean {
  return wakeLockApi() !== null;
}

const prefListeners = new Set<() => void>();

function readPref(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribePref(listener: () => void) {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

/** The person's Keep screen on choice for Kickboxing, saved on this device (off until turned on). */
export function useKeepScreenOnPref(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribePref, readPref, () => false);
  const update = useCallback((next: boolean) => {
    try {
      localStorage.setItem(PREF_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
    prefListeners.forEach((listener) => listener());
  }, []);
  return [on, update];
}

const noSubscribe = () => () => {};

/** Whether this browser can keep the screen on (false while rendering on the server). */
export function useWakeLockSupported(): boolean {
  return useSyncExternalStore(noSubscribe, wakeLockSupported, () => false);
}

/** Holds the screen on while `active`; returns whether a lock is held right now. */
export function useWakeLock(active: boolean): boolean {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    const api = wakeLockApi();
    if (!active || !api) return;
    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (document.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
      try {
        const lock = await api.request("screen");
        if (cancelled) {
          void lock.release().catch(() => {});
          return;
        }
        sentinel = lock;
        setHeld(true);
        lock.addEventListener("release", () => setHeld(false));
      } catch {
        // Refused (low battery mode, or not allowed here): the screen dims as usual.
        setHeld(false);
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (sentinel && !sentinel.released) void sentinel.release().catch(() => {});
      setHeld(false);
    };
  }, [active]);

  return held && active;
}
