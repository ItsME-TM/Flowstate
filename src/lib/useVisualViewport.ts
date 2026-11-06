"use client";

import { useEffect, useState } from "react";
import type { CSSProperties, FocusEvent } from "react";

/**
 * Keeps a fixed overlay inside the *visible* viewport. On iOS Safari the on-screen
 * keyboard overlays the page without resizing it, so bottom-anchored sheets end up
 * hidden under it. Returns an inline style (top/height) to spread on the overlay,
 * or undefined when the visual viewport API is unavailable / inactive.
 */
export function useVisualViewportStyle(active: boolean): CSSProperties | undefined {
  const [vv, setVv] = useState<{ top: number; height: number } | null>(null);

  useEffect(() => {
    if (!active) return;
    const viewport = window.visualViewport;
    if (!viewport) return;

    const update = () => setVv({ top: viewport.offsetTop, height: viewport.height });
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      setVv(null);
    };
  }, [active]);

  if (!active || !vv) return undefined;
  return { top: vv.top, height: vv.height, bottom: "auto" };
}

/** onFocusCapture handler: scroll a focused field into view once the keyboard is up. */
export function scrollFocusedIntoView(e: FocusEvent<HTMLElement>) {
  const el = e.target as HTMLElement;
  if (!["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
  window.setTimeout(() => {
    el.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, 300);
}
