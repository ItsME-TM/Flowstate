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
    // The short-viewport bug is roughly the status-bar height; anything bigger is the keyboard, not the bug
    const MAX_VIEWPORT_GAP_PX = 160;

    const getFullScreenHeight = (innerHeight: number) => {
      if (!isIOS) return innerHeight;

      const isStandalone =
        (navigator as Navigator & { standalone?: boolean }).standalone === true ||
        window.matchMedia("(display-mode: standalone)").matches;
      if (!isStandalone) return innerHeight;

      const isPortrait = window.innerHeight >= window.innerWidth;
      const longSide = Math.max(window.screen.width, window.screen.height);
      const shortSide = Math.min(window.screen.width, window.screen.height);
      const screenHeight = isPortrait ? longSide : shortSide;

      const gap = screenHeight - innerHeight;
      if (gap > 0 && gap < MAX_VIEWPORT_GAP_PX) return screenHeight;
      return innerHeight;
    };

    const apply = () => {
      // iOS home-screen apps can report a viewport shorter than the screen, leaving a black strip
      // at the bottom. Grow the shell to the real screen height in that case.
      const height = getFullScreenHeight(window.innerHeight);
      root.style.setProperty("--app-h", height + "px");
      // Fixed elements anchor to the short viewport, so bottom-docked UI uses this to drop into the gap
      root.style.setProperty("--app-bottom-gap", height - window.innerHeight + "px");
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
