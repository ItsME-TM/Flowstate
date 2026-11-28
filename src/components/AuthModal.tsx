"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Cloud, Loader2, X } from "lucide-react";
import { useFlowState } from "@/context/FlowStateContext";
import { IOS_EASE, SPRING_SHEET, SPRING_BOUNCE } from "@/lib/animations";
import { useVisualViewportStyle, scrollFocusedIntoView } from "@/lib/useVisualViewport";
import { cn } from "@/lib/utils";

const SKIP_KEY = "flowstate_skip_auth_v1";

export function AuthModal() {
  const { cloudConfigured, authReady, user, authOpen, setAuthOpen, signIn, signUp } = useFlowState();

  // Remember "Continue offline" so the prompt doesn't nag on every launch
  const [dismissed, setDismissed] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(SKIP_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const open = cloudConfigured && authReady && !user && (authOpen || !dismissed);
  const vvStyle = useVisualViewportStyle(open);

  const close = () => {
    setAuthOpen(false);
    setDismissed(true);
    try {
      localStorage.setItem(SKIP_KEY, "1");
    } catch {
      /* ignore */
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !email.trim() || password.length < 6) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    const res = mode === "signin" ? await signIn(email, password) : await signUp(email, password);
    setBusy(false);
    if (!res.ok) {
      setError(res.message || "Something went wrong");
      return;
    }
    if (res.message) {
      setInfo(res.message);
      setMode("signin");
      return;
    }
    setAuthOpen(false);
  };

  const field =
    "w-full bg-neutral-950/70 border border-neutral-800 rounded-2xl px-4 py-3 text-base text-white placeholder-neutral-500 outline-none focus:border-red-500 transition-colors select-text";

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="auth-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3, ease: IOS_EASE }}
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:pt-0"
          style={vvStyle}
        >
          <motion.form
            onSubmit={submit}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={SPRING_SHEET}
            className="w-full max-w-sm flex flex-col rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 shadow-2xl max-h-full overflow-hidden"
          >
            <div
              onFocusCapture={scrollFocusedIntoView}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6"
            >
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-red-500/15 text-red-400 flex items-center justify-center flex-shrink-0">
                    <Cloud className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-white truncate">
                      {mode === "signin" ? "Sign in to sync" : "Create your account"}
                    </h2>
                    <p className="text-xs text-neutral-400">Keep your tasks on every device.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={close}
                  className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 flex-shrink-0"
                  aria-label="Continue offline"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className={field}
                />
                <input
                  type="password"
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (min 6 characters)"
                  className={field}
                />
              </div>

              {error && <p className="mt-3 text-xs text-red-400">{error}</p>}
              {info && <p className="mt-3 text-xs text-emerald-400">{info}</p>}

              <motion.button
                type="submit"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_BOUNCE}
                disabled={busy || !email.trim() || password.length < 6}
                className="mt-4 w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 disabled:opacity-50 text-white text-sm font-bold shadow-xl shadow-red-500/30 flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{mode === "signin" ? "Sign in" : "Create account"}</span>
              </motion.button>

              <div className="mt-4 flex flex-col items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMode(mode === "signin" ? "signup" : "signin");
                    setError(null);
                    setInfo(null);
                  }}
                  className="text-neutral-300 hover:text-white font-semibold"
                >
                  {mode === "signin" ? "New here? Create an account" : "Already have an account? Sign in"}
                </button>
                <button
                  type="button"
                  onClick={close}
                  className={cn("text-neutral-500 hover:text-neutral-300")}
                >
                  Continue offline (this device only)
                </button>
              </div>
            </div>
            <div className="h-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] flex-shrink-0" />
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
