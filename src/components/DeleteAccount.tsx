"use client";

import React, { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useAccess } from "@/context/AccessContext";

const input =
  "w-full bg-neutral-950/70 border border-neutral-800 rounded-xl px-3 py-2.5 text-base text-white placeholder-neutral-500 outline-none focus:border-red-500 select-text";

/**
 * Settings -> Account: delete the signed-in account and everything in it, for good. Asks for the
 * password again. The admin account can't be deleted here (see supabase/account_and_ai_limit.sql).
 */
export function DeleteAccount({ email, onDeleted }: { email: string; onDeleted: () => void }) {
  const { deleteAccount, sessionLive } = useAuth();
  const { isAdmin } = useAccess();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isAdmin) {
    return (
      <p className="text-[11px] text-neutral-500 px-1">
        This is the admin account, so it can&apos;t be deleted from the app.
      </p>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-neutral-800/40 border border-neutral-800 hover:border-red-500/40 text-xs font-medium text-neutral-400 hover:text-red-400 transition-colors"
      >
        <Trash2 className="w-3.5 h-3.5" /> Delete my account
      </button>
    );
  }

  const cancel = () => {
    setOpen(false);
    setPassword("");
    setError(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await deleteAccount(password);
    setBusy(false);
    if (!result.ok) {
      setError(result.message ?? "Couldn't delete the account. Nothing was deleted.");
      return;
    }
    setPassword("");
    onDeleted();
  };

  return (
    <form onSubmit={submit} className="space-y-2 p-3 rounded-xl bg-red-500/5 border border-red-500/30">
      <p className="text-xs font-semibold text-red-400">Delete your account for good?</p>
      <p className="text-[11px] leading-snug text-neutral-400">
        This deletes {email ? <span className="text-neutral-200">{email}</span> : "this account"} and everything in it:
        tasks, pages, training, games, books, links, friends, and Telegram and phone reminders. It can&apos;t be
        undone. To keep a copy of your tasks, use Export JSON below first.
      </p>
      {/* Lets password managers fill the right account's password. */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <input
        type="password"
        autoComplete="current-password"
        autoFocus
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        placeholder="Your password"
        aria-label="Your password"
        className={input}
      />
      {!sessionLive && (
        <p className="text-[11px] text-amber-400">You&apos;re offline. Connect to the internet to delete your account.</p>
      )}
      {error && (
        <p className="text-[11px] text-red-400" role="alert">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={cancel}
          className="py-2.5 rounded-xl bg-neutral-800/70 border border-neutral-700/80 text-xs font-medium text-neutral-300 hover:text-white"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !sessionLive || !password}
          className="py-2.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Delete forever
        </button>
      </div>
    </form>
  );
}
