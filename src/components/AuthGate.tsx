"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Cloud, Flame, Loader2, Lock, Mail, CheckSquare, WifiOff } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { SPRING_BOUNCE, IOS_EASE } from "@/lib/animations";
import { cn } from "@/lib/utils";

type Mode = "signin" | "signup";

/**
 * Wraps the whole app. A saved session signs the user straight in (auto-login); otherwise the
 * sign-in screen is shown before any page. "Continue offline" works until the app is closed.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { cloudConfigured, authReady, user, offlineMode } = useAuth();

  if (!cloudConfigured) return <>{children}</>;
  if (!authReady) return <AuthSplash />;
  if (!user && !offlineMode) return <AuthScreen />;
  // A different account (e.g. signed in from another tab) gets a fresh app, never the previous one's state.
  return <React.Fragment key={user?.id ?? "offline"}>{children}</React.Fragment>;
}

function AuthSplash() {
  return (
    <div className="fixed inset-0 bg-neutral-950 flex flex-col items-center justify-center gap-3">
      <BrandMark />
      <Loader2 className="w-4 h-4 text-neutral-500 animate-spin" aria-label="Loading your account" />
    </div>
  );
}

function BrandMark() {
  return (
    <div className="flex items-center gap-2">
      <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-red-500 to-rose-600 flex items-center justify-center shadow-xl shadow-red-500/30">
        <CheckSquare className="w-5 h-5 text-white stroke-[2.4]" />
      </div>
      <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500 via-orange-500 to-red-600 flex items-center justify-center shadow-xl shadow-amber-500/25">
        <Flame className="w-5 h-5 text-white fill-current" />
      </div>
    </div>
  );
}

function AuthScreen() {
  const { signIn, signUp, sendPasswordReset, continueOffline, lastEmail } = useAuth();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Pre-fill the last account used on this device.
  useEffect(() => {
    if (!lastEmail) return;
    const frame = window.requestAnimationFrame(() => setEmail((current) => current || lastEmail));
    return () => window.cancelAnimationFrame(frame);
  }, [lastEmail]);

  const canSubmit = !busy && email.trim().length > 3 && password.length >= 6;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    const result = mode === "signin" ? await signIn(email, password) : await signUp(email, password);
    setBusy(false);
    if (!result.ok) {
      setError(result.message || "Something went wrong");
      return;
    }
    if (result.message) {
      setInfo(result.message);
      setMode("signin");
    }
  };

  const forgotPassword = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    const result = await sendPasswordReset(email);
    setBusy(false);
    if (result.ok) setInfo(result.message ?? null);
    else setError(result.message ?? "Could not send the reset link");
  };

  const field =
    "w-full bg-neutral-950/70 border border-neutral-800 rounded-2xl pl-11 pr-4 py-3.5 text-base text-white placeholder-neutral-500 outline-none focus:border-red-500 transition-colors select-text";

  return (
    <div className="fixed inset-0 bg-neutral-950 text-white overflow-y-auto overscroll-y-contain">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(228,67,50,0.16),transparent_60%)]" />
      <div className="relative min-h-full flex flex-col items-center justify-center px-5 pt-[calc(env(safe-area-inset-top,0px)+2rem)] pb-[calc(env(safe-area-inset-bottom,0px)+2rem)]">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: IOS_EASE }}
          className="w-full max-w-sm"
        >
          <div className="flex flex-col items-center text-center mb-7">
            <BrandMark />
            <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
              {mode === "signin" ? "Welcome back" : "Create your account"}
            </h1>
            <p className="mt-1 text-sm text-neutral-400">
              Tasks, focus and training, synced on every device.
            </p>
          </div>

          <form
            onSubmit={submit}
            className="p-5 rounded-3xl bg-neutral-900/80 border border-neutral-800 shadow-2xl space-y-3"
          >
            <div className="flex p-1 rounded-2xl bg-neutral-950/70 border border-neutral-800">
              {(["signin", "signup"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setMode(option);
                    setError(null);
                    setInfo(null);
                  }}
                  className={cn(
                    "flex-1 py-2 rounded-xl text-xs font-bold transition-colors",
                    mode === option ? "bg-neutral-800 text-white" : "text-neutral-400 hover:text-neutral-200"
                  )}
                >
                  {option === "signin" ? "Sign in" : "Sign up"}
                </button>
              ))}
            </div>

            <label className="relative block">
              <span className="sr-only">Email</span>
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Email"
                className={field}
              />
            </label>
            <label className="relative block">
              <span className="sr-only">Password</span>
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
              <input
                type="password"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Password (min 6 characters)"
                className={field}
              />
            </label>

            {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
            {info && <p className="text-xs text-emerald-400" role="status">{info}</p>}

            <motion.button
              type="submit"
              whileTap={{ scale: 0.97 }}
              transition={SPRING_BOUNCE}
              disabled={!canSubmit}
              className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 disabled:opacity-50 text-white text-sm font-bold shadow-xl shadow-red-500/30 flex items-center justify-center gap-2"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
              <span>{mode === "signin" ? "Sign in" : "Create account"}</span>
            </motion.button>

            {mode === "signin" && (
              <button
                type="button"
                onClick={() => void forgotPassword()}
                disabled={busy}
                className="w-full text-center text-xs text-neutral-400 hover:text-white"
              >
                Forgot password?
              </button>
            )}
          </form>

          <p className="mt-4 text-center text-[11px] text-neutral-500">
            You stay signed in on this device until you sign out.
          </p>

          <button
            type="button"
            onClick={continueOffline}
            className="mt-5 mx-auto flex items-center gap-1.5 text-xs text-neutral-500 hover:text-neutral-300"
          >
            <WifiOff className="w-3.5 h-3.5" />
            <span>Continue offline for now (this device only)</span>
          </button>
        </motion.div>
      </div>
    </div>
  );
}
