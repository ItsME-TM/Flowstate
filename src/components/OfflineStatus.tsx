"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CloudUpload, WifiOff } from "lucide-react";
import { useOnline } from "@/lib/useOnline";

type Shown = "hidden" | "offline-full" | "offline" | "back";

/**
 * A small pill at the top while the phone has no connection. It first says what that means
 * ("changes stay on this phone and sync later"), then shrinks to "Offline" so it doesn't cover the
 * screen. Tapping it shows the full line again. When the connection comes back it says so briefly.
 */
export function OfflineStatus() {
  const online = useOnline();
  const [shown, setShown] = useState<Shown>("hidden");
  const wasOffline = useRef(false);

  useEffect(() => {
    let timer: number | undefined;
    const frame = window.requestAnimationFrame(() => {
      if (!online) {
        wasOffline.current = true;
        setShown("offline-full");
        timer = window.setTimeout(() => setShown("offline"), 4000);
        return;
      }
      if (!wasOffline.current) return;
      wasOffline.current = false;
      setShown("back");
      timer = window.setTimeout(() => setShown("hidden"), 2500);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (timer) window.clearTimeout(timer);
    };
  }, [online]);

  const expand = () => {
    if (shown !== "offline") return;
    setShown("offline-full");
    window.setTimeout(() => setShown((s) => (s === "offline-full" ? "offline" : s)), 4000);
  };

  return (
    <AnimatePresence>
      {shown !== "hidden" && (
        <motion.div
          key="offline-status"
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.2 }}
          className="fixed top-[calc(env(safe-area-inset-top,0px)+0.35rem)] left-1/2 -translate-x-1/2 z-[70] pointer-events-none"
          role="status"
          aria-live="polite"
        >
          <button
            type="button"
            onClick={expand}
            className={
              "pointer-events-auto flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold shadow-lg backdrop-blur-md " +
              (shown === "back"
                ? "border-emerald-500/30 bg-emerald-950/85 text-emerald-300"
                : "border-amber-500/30 bg-neutral-900/90 text-amber-300")
            }
          >
            {shown === "back" ? (
              <>
                <CloudUpload className="w-3.5 h-3.5" />
                Back online, syncing
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5" />
                {shown === "offline-full" ? "Offline · changes stay on this phone and sync later" : "Offline"}
              </>
            )}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
