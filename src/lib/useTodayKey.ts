"use client";

import { useSyncExternalStore } from "react";
import { getFormattedDate } from "@/lib/storage";

// Today's date (YYYY-MM-DD, this device's time), kept current while a screen stays open: it moves
// on at midnight and when the app comes back from the background (an iPhone Home Screen app can
// sit open for days).

function subscribe(onChange: () => void) {
  const timer = window.setInterval(onChange, 30_000);
  const onVisible = () => {
    if (document.visibilityState === "visible") onChange();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onChange);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onChange);
  };
}

export function useTodayKey(): string {
  return useSyncExternalStore(subscribe, () => getFormattedDate(0), () => getFormattedDate(0));
}
