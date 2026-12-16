"use client";

import { useEffect } from "react";

/**
 * Registers public/sw.js so the installed app opens without a connection (production builds only:
 * in development a cached page would hide code changes). Then hands the worker the build files this
 * page already loaded, since those arrived before the worker could save them.
 */
export function useServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

    let cancelled = false;
    const register = async () => {
      try {
        await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        const registration = await navigator.serviceWorker.ready;
        if (cancelled) return;
        const urls = performance
          .getEntriesByType("resource")
          .map((entry) => entry.name)
          .filter((name) => {
            try {
              const url = new URL(name);
              return url.origin === window.location.origin && url.pathname.startsWith("/_next/static/");
            } catch {
              return false;
            }
          });
        registration.active?.postMessage({ type: "CACHE_URLS", urls });
      } catch (error) {
        console.error("Offline support could not start:", error);
      }
    };

    if (document.readyState === "complete") void register();
    else window.addEventListener("load", () => void register(), { once: true });
    return () => {
      cancelled = true;
    };
  }, []);
}
