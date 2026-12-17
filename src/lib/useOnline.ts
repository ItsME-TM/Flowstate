"use client";

import { useSyncExternalStore } from "react";

// Whether the phone has a connection, from the browser's online/offline events.
// The server render assumes online; the real value arrives on the first client render.

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export function isOnlineNow(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, isOnlineNow, () => true);
}

/**
 * A number that goes up each time the connection comes back or the app returns to the front,
 * so sync effects that failed offline can try again.
 */
export function useReconnectTick(): number {
  return useSyncExternalStore(subscribeTick, readTick, () => 0);
}

let reconnectTick = 0;
const tickListeners = new Set<() => void>();
let tickWired = false;

function bump() {
  reconnectTick += 1;
  tickListeners.forEach((listener) => listener());
}

function wireTick() {
  if (tickWired || typeof window === "undefined") return;
  tickWired = true;
  window.addEventListener("online", bump);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && isOnlineNow()) bump();
  });
}

function subscribeTick(listener: () => void) {
  wireTick();
  tickListeners.add(listener);
  return () => {
    tickListeners.delete(listener);
  };
}

function readTick() {
  return reconnectTick;
}
