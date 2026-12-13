"use client";

import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Renders children into document.body. Sheets opened from inside a tab view must be
 * portalled: the tab wrapper is an animated (transformed) element, which traps a
 * `fixed z-50` overlay in its own stacking context, so the bottom nav (z-30) and the
 * + button would paint over the sheet's action buttons.
 */
const subscribe = () => () => {};

export function Portal({ children }: { children: ReactNode }) {
  // false during SSR / hydration, true on the client: no document.body before that.
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  if (!mounted) return null;
  return createPortal(children, document.body);
}
