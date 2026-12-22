"use client";

import React, { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { MIN_PASSWORD_LENGTH, checkNewPassword } from "@/lib/authLinks";

const input =
  "w-full bg-neutral-950/70 border border-neutral-800 rounded-xl px-3 py-2.5 text-base text-white placeholder-neutral-500 outline-none focus:border-red-500 select-text";

/** Settings → Account: change the password of the signed-in account. */
export function ChangePassword({ email }: { email: string }) {
  const { updatePassword, sessionLive } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!open) {
    return (
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setDone(null);
          }}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-neutral-800/70 border border-neutral-700/80 hover:border-neutral-600 text-xs font-medium text-white transition-colors"
        >
          <KeyRound className="w-3.5 h-3.5" /> Change password
        </button>
        {done && (
          <p className="text-[11px] text-emerald-400 px-1" role="status">
            {done}
          </p>
        )}
      </div>
    );
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const problem = checkNewPassword(password, repeat);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await updatePassword(password);
    setBusy(false);
    if (!result.ok) {
      setError(result.message ?? "Could not change the password");
      return;
    }
    setPassword("");
    setRepeat("");
    setOpen(false);
    setDone(result.message ?? "Password changed.");
  };

  return (
    <form onSubmit={submit} className="space-y-2 p-3 rounded-xl bg-neutral-800/40 border border-neutral-700/60">
      {/* Lets password managers save the new password against the right account. */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <input
        type="password"
        autoComplete="new-password"
        autoFocus
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        placeholder={`New password (at least ${MIN_PASSWORD_LENGTH} characters)`}
        aria-label="New password"
        className={input}
      />
      <input
        type="password"
        autoComplete="new-password"
        value={repeat}
        onChange={(event) => setRepeat(event.target.value)}
        placeholder="Repeat new password"
        aria-label="Repeat new password"
        className={input}
      />
      {!sessionLive && (
        <p className="text-[11px] text-amber-400">You&apos;re offline. Connect to the internet to change your password.</p>
      )}
      {error && (
        <p className="text-[11px] text-red-400" role="alert">
          {error}
        </p>
      )}
      <p className="text-[11px] text-neutral-500">Other phones and computers signed in to this account will be signed out.</p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setPassword("");
            setRepeat("");
            setError(null);
          }}
          className="py-2.5 rounded-xl bg-neutral-800/70 border border-neutral-700/80 text-xs font-medium text-neutral-300 hover:text-white"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !sessionLive || !password || !repeat}
          className="py-2.5 rounded-xl bg-red-500 hover:bg-red-400 disabled:opacity-50 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save
        </button>
      </div>
    </form>
  );
}
