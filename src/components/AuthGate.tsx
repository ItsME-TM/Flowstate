"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Cloud, Eye, EyeOff, Flame, KeyRound, Loader2, Lock, LogOut, Mail, CheckSquare, WifiOff } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { SPRING_BOUNCE, IOS_EASE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import { shake } from "@/lib/effects";
import { MIN_PASSWORD_LENGTH, checkNewPassword } from "@/lib/authLinks";

type Mode = "signin" | "signup";

/**
 * Wraps the whole app. A saved session signs the user straight in (auto-login); otherwise the
 * sign-in screen is shown before any page. "Continue offline" works until the app is closed.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { cloudConfigured, authReady, user, sessionLive, offlineMode, passwordRecovery } = useAuth();

  if (!cloudConfigured) return <>{children}</>;
  if (!authReady) return <AuthSplash />;
  // A "reset your password" link signed them in: they pick a new password before anything else.
  if (passwordRecovery && user && sessionLive) return <NewPasswordScreen email={user.email ?? ""} />;
  if (!user && !offlineMode) return <AuthScreen />;
  // A different account (e.g. signed in from another tab) gets a fresh app, never the previous one's state.
  return <React.Fragment key={user?.id ?? "offline"}>{children}</React.Fragment>;
}

/**
 * While the saved session is read. Only a spinner on the intro's background, the same as AccessSplash,
 * so the launch intro (SplashScreen) is the one splash screen people see.
 */
function AuthSplash() {
  return (
    <div className="fixed inset-0 bg-neutral-950 flex items-center justify-center">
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
  const {
    signIn,
    signUp,
    sendPasswordReset,
    resendConfirmation,
    continueOffline,
    lastEmail,
    linkError,
    dismissLinkError,
  } = useAuth();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(linkError);
  const [info, setInfo] = useState<string | null>(null);
  // Offer to send the confirmation email again when sign-in says the email isn't confirmed yet.
  const [canResend, setCanResend] = useState(false);

  // An email link that didn't work (found while the app was loading) shows as the error.
  useEffect(() => {
    if (!linkError) return;
    const frame = window.requestAnimationFrame(() => setError(linkError));
    return () => window.cancelAnimationFrame(frame);
  }, [linkError]);

  // Pre-fill the last account used on this device.
  useEffect(() => {
    if (!lastEmail) return;
    const frame = window.requestAnimationFrame(() => setEmail((current) => current || lastEmail));
    return () => window.cancelAnimationFrame(frame);
  }, [lastEmail]);

  // Existing accounts may have older 6-character passwords; new ones need MIN_PASSWORD_LENGTH.
  const canSubmit =
    !busy &&
    email.trim().length > 3 &&
    (mode === "signin" ? password.length >= 6 : password.length >= MIN_PASSWORD_LENGTH && repeat.length > 0);

  // Error state shake: the form gives a quick shake when sign-in is refused.
  const formRef = useRef<HTMLFormElement>(null);
  const fail = (message: string) => {
    setError(message);
    shake(formRef.current);
  };

  const clearMessages = () => {
    setError(null);
    setInfo(null);
    setCanResend(false);
    dismissLinkError();
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    clearMessages();
    if (mode === "signup") {
      const problem = checkNewPassword(password, repeat);
      if (problem) {
        fail(problem);
        return;
      }
    }
    setBusy(true);
    const result = mode === "signin" ? await signIn(email, password) : await signUp(email, password);
    setBusy(false);
    if (!result.ok) {
      fail(result.message || "Something went wrong");
      setCanResend(mode === "signin" && /confirm your email/i.test(result.message ?? ""));
      return;
    }
    if (result.message) {
      setInfo(result.message);
      setMode("signin");
      setPassword("");
      setRepeat("");
    }
  };

  const forgotPassword = async () => {
    clearMessages();
    setBusy(true);
    const result = await sendPasswordReset(email);
    setBusy(false);
    if (result.ok) setInfo(result.message ?? null);
    else fail(result.message ?? "Could not send the reset link");
  };

  const resend = async () => {
    clearMessages();
    setBusy(true);
    const result = await resendConfirmation(email);
    setBusy(false);
    if (result.ok) setInfo(result.message ?? null);
    else fail(result.message ?? "Could not send the email");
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
            ref={formRef}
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
                    setRepeat("");
                    clearMessages();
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
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={mode === "signin" ? "Password" : `Password (at least ${MIN_PASSWORD_LENGTH} characters)`}
                className={cn(field, "pr-12")}
              />
              <ShowPasswordButton shown={showPassword} onToggle={() => setShowPassword((value) => !value)} />
            </label>
            {mode === "signup" && (
              <label className="relative block">
                <span className="sr-only">Repeat password</span>
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={repeat}
                  onChange={(event) => setRepeat(event.target.value)}
                  placeholder="Repeat password"
                  className={field}
                />
              </label>
            )}

            {error && (
              <motion.p
                key={error}
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: IOS_EASE }}
                className="text-xs text-red-400"
                role="alert"
              >
                {error}
              </motion.p>
            )}
            {info && <p className="text-xs text-emerald-400" role="status">{info}</p>}
            {canResend && (
              <button
                type="button"
                onClick={() => void resend()}
                disabled={busy}
                className="text-xs font-semibold text-white underline underline-offset-2"
              >
                Send the confirmation email again
              </button>
            )}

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
            {mode === "signin"
              ? "You stay signed in on this device until you sign out."
              : "We'll email you a link to confirm your account."}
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

function ShowPasswordButton({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={shown ? "Hide password" : "Show password"}
      aria-pressed={shown}
      className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center text-neutral-500 hover:text-white"
    >
      {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </button>
  );
}

/** After a "reset your password" link: pick a new password, then go into the app. */
function NewPasswordScreen({ email }: { email: string }) {
  const { updatePassword, signOut } = useAuth();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fail = (message: string) => {
    setError(message);
    shake(formRef.current);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const problem = checkNewPassword(password, repeat);
    if (problem) {
      fail(problem);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await updatePassword(password);
    setBusy(false);
    // On success the context leaves recovery mode and the app opens.
    if (!result.ok) fail(result.message ?? "Could not change the password");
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
            <h1 className="mt-4 text-2xl font-extrabold tracking-tight">Set a new password</h1>
            <p className="mt-1 text-sm text-neutral-400 break-all">{email}</p>
          </div>

          <form
            ref={formRef}
            onSubmit={submit}
            className="p-5 rounded-3xl bg-neutral-900/80 border border-neutral-800 shadow-2xl space-y-3"
          >
            {/* Lets password managers save the new password against the right account. */}
            <input type="email" autoComplete="username" value={email} readOnly hidden />
            <label className="relative block">
              <span className="sr-only">New password</span>
              <KeyRound className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                autoFocus
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={`New password (at least ${MIN_PASSWORD_LENGTH} characters)`}
                className={cn(field, "pr-12")}
              />
              <ShowPasswordButton shown={showPassword} onToggle={() => setShowPassword((value) => !value)} />
            </label>
            <label className="relative block">
              <span className="sr-only">Repeat new password</span>
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={repeat}
                onChange={(event) => setRepeat(event.target.value)}
                placeholder="Repeat new password"
                className={field}
              />
            </label>

            {error && (
              <motion.p
                key={error}
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: IOS_EASE }}
                className="text-xs text-red-400"
                role="alert"
              >
                {error}
              </motion.p>
            )}

            <motion.button
              type="submit"
              whileTap={{ scale: 0.97 }}
              transition={SPRING_BOUNCE}
              disabled={busy || password.length === 0 || repeat.length === 0}
              className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 disabled:opacity-50 text-white text-sm font-bold shadow-xl shadow-red-500/30 flex items-center justify-center gap-2"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              <span>Save new password</span>
            </motion.button>
          </form>

          <p className="mt-4 text-center text-[11px] text-neutral-500">
            Any other phone or computer signed in to this account will be signed out.
          </p>

          <button
            type="button"
            onClick={() => void signOut()}
            disabled={busy}
            className="mt-5 mx-auto flex items-center gap-1.5 text-xs text-neutral-500 hover:text-neutral-300"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cancel and sign out</span>
          </button>
        </motion.div>
      </div>
    </div>
  );
}
