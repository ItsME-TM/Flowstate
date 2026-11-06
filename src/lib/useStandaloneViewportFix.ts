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
    const isIOS = "standalone" in navigator; // only iOS Safari defines navigator.standalone

    const apply = () => {
      const inner = window.innerHeight;
      let height = inner;

      if (isIOS) {
        const isStandalone =
          (navigator as Navigator & { standalone?: boolean }).standalone === true ||
          window.matchMedia("(display-mode: standalone)").matches;
        const portrait = window.innerHeight >= window.innerWidth;
        const longSide = Math.max(window.screen.width, window.screen.height);
        const shortSide = Math.min(window.screen.width, window.screen.height);
        const target = portrait ? longSide : shortSide;
        // Only ever grow to the real screen height, and only by a plausible amount
        if (isStandalone && target > inner && target - inner < 160) {
          height = target;
        }
      }
      root.style.setProperty("--app-h", height + "px");
    };

    const settle = () => {
      apply();
      // Re-measure once iOS has finished its own relayout (keyboard closing, rotation, resume)
      [120, 400, 1000].forEach((ms) => window.setTimeout(apply, ms));
    };

    const onFocusOut = () => {
      window.setTimeout(() => {
        window.scrollTo(0, 0);
        apply();
      }, 150);
    };

    settle();
    window.addEventListener("resize", apply);
    window.addEventListener("orientationchange", settle);
    window.addEventListener("pageshow", settle);
    document.addEventListener("visibilitychange", settle);
    document.addEventListener("focusout", onFocusOut);

    return () => {
      window.removeEventListener("resize", apply);
      window.removeEventListener("orientationchange", settle);
      window.removeEventListener("pageshow", settle);
      document.removeEventListener("visibilitychange", settle);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
}
