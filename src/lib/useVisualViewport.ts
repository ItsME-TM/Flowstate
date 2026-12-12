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
    // Scroll only the sheet's own scroll container. Element.scrollIntoView() would also pan the
    // page viewport on iOS, which leaves a gap at the bottom of the home-screen app.
    let parent: HTMLElement | null = el.parentElement;
    while (parent) {
      const oy = getComputedStyle(parent).overflowY;
      if ((oy === "auto" || oy === "scroll") && parent.scrollHeight > parent.clientHeight) break;
      parent = parent.parentElement;
    }
    if (!parent) return;
    const box = parent.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top < box.top + 8 || r.bottom > box.bottom - 8) {
      parent.scrollTo({
        top: parent.scrollTop + (r.top - box.top) - box.height / 3,
        behavior: "smooth",
      });
    }
  }, 300);
}

/**
 * Whether a sheet should focus its first field on open. Only on devices with a real
 * keyboard and mouse: on phones, focusing on open pops the on-screen keyboard (and iOS
 * AutoFill bar) over the sheet before the user has even seen it.
 */
export function shouldAutoFocus(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}
