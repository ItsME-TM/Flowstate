"use client";

import { useEffect } from "react";

/**
 * iOS "Add to Home Screen" apps sometimes report a layout viewport that is shorter than the
 * screen (leaving a black/grey bar at the bottom until the user pulls the page down and iOS
 * recalculates). This hook measures the real height and publishes it as the CSS variable
 * `--app-h`, which the app shell uses for its height. It is a no-op outside iOS.
 */
export function useStandaloneViewportFix() {
  useEffect(() => {
    const root = document.documentElement;

    const apply = () => {
      // Always follow the true visible viewport height so the bottom never overflows off-screen
      const height = window.innerHeight;
      root.style.setProperty("--app-h", height + "px");
    };

    const settle = () => {
      apply();
      // Re-measure once iOS has finished its own relayout (keyboard closing, rotation, resume)
      [120, 400, 1000].forEach((ms) => window.setTimeout(apply, ms));
    };

    // iOS pans the viewport when the keyboard opens and may leave it shifted afterwards, which shows
    // as a black bar at the bottom until the user drags the page. Snap it back.
    const unpan = () => {
      const active = document.activeElement;
      // While the user is typing, the keyboard legitimately pans the viewport: leave it alone
      if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) {
        apply();
        return;
      }
      const vv = window.visualViewport;
      if (window.scrollY !== 0 || window.scrollX !== 0 || (vv && Math.abs(vv.offsetTop) > 0.5)) {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      }
      apply();
    };

    const onFocusOut = () => {
      [100, 350, 700].forEach((ms) => window.setTimeout(unpan, ms));
    };

    settle();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", unpan);
    vv?.addEventListener("scroll", unpan);
    window.addEventListener("touchend", unpan, { passive: true });
    window.addEventListener("scroll", unpan, { passive: true });
    window.addEventListener("resize", apply);
    window.addEventListener("orientationchange", settle);
    window.addEventListener("pageshow", settle);
    document.addEventListener("visibilitychange", settle);
    document.addEventListener("focusout", onFocusOut);

    return () => {
      vv?.removeEventListener("resize", unpan);
      vv?.removeEventListener("scroll", unpan);
      window.removeEventListener("touchend", unpan);
      window.removeEventListener("scroll", unpan);
      window.removeEventListener("resize", apply);
      window.removeEventListener("orientationchange", settle);
      window.removeEventListener("pageshow", settle);
      document.removeEventListener("visibilitychange", settle);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
}
