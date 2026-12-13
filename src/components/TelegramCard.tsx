"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Send, Loader2, CheckCircle2, ExternalLink } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  TelegramStatus,
  createTelegramLink,
  getTelegramStatus,
  sendTelegramTest,
  unlinkTelegram,
  updateTelegramSettings,
} from "@/lib/telegram";

const HOURS = Array.from({ length: 24 }, (_, h) => h);

function hourLabel(h: number) {
  const suffix = h < 12 ? "AM" : "PM";
  const n = h % 12 === 0 ? 12 : h % 12;
  return `${n}:00 ${suffix}`;
}

/** Lets each account connect its own Telegram chat for due-date reminders. */
export function TelegramCard() {
  const { user, cloudConfigured } = useAuth();
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  };

  const refresh = useCallback(async () => {
    try {
      const s = await getTelegramStatus();
      setStatus(s);
      return s;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getTelegramStatus()
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [user]);

  if (!cloudConfigured) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const connect = () =>
    run(async () => {
      const url = await createTelegramLink();
      setLink(url);
      stopPolling();
      const started = Date.now();
      // Wait for the person to tap Start in Telegram (the server checks the bot every 10 seconds).
      pollRef.current = setInterval(async () => {
        const s = await refresh();
        if (s?.linked || Date.now() - started > 10 * 60_000) {
          stopPolling();
          if (s?.linked) setLink(null);
        }
      }, 3000);
    });

  const linked = !!status?.linked;

  return (
    <div className="p-3.5 rounded-2xl bg-neutral-900 border border-neutral-800 space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-full bg-sky-500/15 border border-sky-500/30 flex items-center justify-center flex-shrink-0 text-sky-400">
          <Send className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white flex items-center gap-1.5">
            Telegram reminders
            {linked && status?.enabled && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
          </p>
          <p className="text-xs text-neutral-400 mt-0.5">
            {!user
              ? "Sign in to get reminders on Telegram."
              : linked
                ? status?.enabled
                  ? "Connected. You get a message about tasks due soon in projects with Telegram reminders on."
                  : "Connected, but reminders are paused."
                : "Get a Telegram message before due dates in projects with Telegram reminders switched on."}
          </p>
        </div>
      </div>

      {user && !linked && (
        <div className="space-y-2">
          {!link ? (
            <button
              type="button"
              disabled={busy}
              onClick={connect}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Connect Telegram
            </button>
          ) : (
            <>
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-semibold transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Telegram and tap Start
              </a>
              <p className="text-[11px] text-neutral-500 flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 animate-spin" />
                Waiting for Telegram… this takes a few seconds after you tap Start.
              </p>
            </>
          )}
        </div>
      )}

      {user && linked && status && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <label className="text-xs text-neutral-400 flex-1">Daily message at</label>
            <select
              value={status.send_hour ?? 8}
              disabled={busy}
              onChange={(e) =>
                run(async () => {
                  await updateTelegramSettings({ sendHour: Number(e.target.value) });
                  await refresh();
                })
              }
              className="bg-neutral-800 border border-neutral-700 rounded-lg px-2 py-1.5 text-white text-xs outline-none focus:border-sky-500"
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </div>
          {status.timezone && (
            <p className="text-[11px] text-neutral-500">Time zone: {status.timezone}</p>
          )}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busy || !status.enabled}
              onClick={() =>
                run(async () => {
                  await sendTelegramTest();
                  setNote("Test sent. Check Telegram.");
                })
              }
              className="py-2 rounded-xl bg-neutral-800 border border-neutral-700 hover:border-sky-500/50 disabled:opacity-50 text-xs font-medium text-white"
            >
              Send test
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await updateTelegramSettings({ enabled: !status.enabled });
                  await refresh();
                })
              }
              className="py-2 rounded-xl bg-neutral-800 border border-neutral-700 hover:border-neutral-600 disabled:opacity-50 text-xs font-medium text-white"
            >
              {status.enabled ? "Pause" : "Resume"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                // Two taps, so a stray tap doesn't cut off the reminders.
                if (!confirmUnlink) {
                  setConfirmUnlink(true);
                  window.setTimeout(() => setConfirmUnlink(false), 4000);
                  return;
                }
                setConfirmUnlink(false);
                void run(async () => {
                  await unlinkTelegram();
                  await refresh();
                });
              }}
              className={`py-2 rounded-xl border disabled:opacity-50 text-xs font-medium ${
                confirmUnlink
                  ? "bg-red-500/15 border-red-500/50 text-red-400"
                  : "bg-neutral-800 border-neutral-700 hover:border-red-500/40 text-neutral-400 hover:text-red-400"
              }`}
            >
              {confirmUnlink ? "Tap to confirm" : "Disconnect"}
            </button>
          </div>
        </div>
      )}

      {note && <p className="text-[11px] text-neutral-400">{note}</p>}
    </div>
  );
}
