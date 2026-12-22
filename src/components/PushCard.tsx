"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, CheckCircle2, Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  type PushStatus,
  type PushSettingsChange,
  disablePush,
  enablePush,
  getPushStatus,
  pushSupport,
  sendPushTest,
  updatePushSettings,
  type PushSupport,
} from "@/lib/push";

const HOURS = Array.from({ length: 24 }, (_, h) => h);

function hourLabel(h: number) {
  const suffix = h < 12 ? "AM" : "PM";
  const n = h % 12 === 0 ? 12 : h % 12;
  return `${n}:00 ${suffix}`;
}

const SUPPORT_NOTE: Record<Exclude<PushSupport, "ok">, string> = {
  dev: "Notifications only work in the live app, not in development.",
  "not-configured": "Notifications aren't set up on the server yet.",
  "install-first":
    "On iPhone, add Flow State to your Home Screen first (Share → Add to Home Screen), then open it from the icon and turn notifications on here.",
  unsupported: "This browser can't show notifications. On iPhone, update to iOS 16.4 or newer.",
};

function Switch({ on, disabled, onChange, label }: { on: boolean; disabled?: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative w-10 h-6 rounded-full flex-shrink-0 transition-colors disabled:opacity-50 ${on ? "bg-red-500" : "bg-neutral-700"}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${on ? "translate-x-4" : ""}`} />
    </button>
  );
}

function Row({
  title,
  detail,
  on,
  busy,
  onToggle,
  hour,
  onHour,
  hourLabelText,
}: {
  title: string;
  detail: string;
  on: boolean;
  busy: boolean;
  onToggle: (on: boolean) => void;
  hour?: number;
  onHour?: (h: number) => void;
  hourLabelText?: string;
}) {
  return (
    <div className="py-2.5 border-t border-neutral-800 first:border-t-0 space-y-2">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-white">{title}</p>
          <p className="text-[11px] text-neutral-500 mt-0.5">{detail}</p>
        </div>
        <Switch on={on} disabled={busy} onChange={onToggle} label={title} />
      </div>
      {on && hour !== undefined && onHour && (
        <div className="flex items-center gap-2">
          <label className="text-[11px] text-neutral-400 flex-1">{hourLabelText}</label>
          <select
            value={hour}
            disabled={busy}
            onChange={(e) => onHour(Number(e.target.value))}
            className="bg-neutral-800 border border-neutral-700 rounded-lg px-2 py-1 text-white text-xs outline-none focus:border-red-500"
          >
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

/** Settings → Phone notifications: turn them on for this phone and pick what to get. */
export function PushCard() {
  const { user, cloudConfigured } = useAuth();
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await getPushStatus());
    } catch {
      // Shown as "not on" until the next try; the buttons report their own errors.
    }
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setSupport(pushSupport()));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getPushStatus()
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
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

  const change = (c: PushSettingsChange) =>
    run(async () => {
      // Show it straight away; the server's answer follows.
      setStatus((s) =>
        s
          ? {
              ...s,
              tasks: c.tasks ?? s.tasks,
              morning_hour: c.morningHour ?? s.morning_hour,
              kickboxing: c.kickboxing ?? s.kickboxing,
              training_hour: c.trainingHour ?? s.training_hour,
              ufc: c.ufc ?? s.ufc,
            }
          : s,
      );
      await updatePushSettings(c);
      await refresh();
    });

  const on = !!status?.this_device;
  const otherDevices = status ? status.devices - (on ? 1 : 0) : 0;

  return (
    <div className="p-3.5 rounded-2xl bg-neutral-900 border border-neutral-800 space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center flex-shrink-0 text-red-400">
          <Bell className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white flex items-center gap-1.5">
            Phone notifications
            {on && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
          </p>
          <p className="text-xs text-neutral-400 mt-0.5">
            {!user
              ? "Sign in to get notifications on this phone."
              : on
                ? "On for this phone. Pick what you want below."
                : "Get task reminders, a training nudge and UFC alerts as notifications on this phone."}
          </p>
        </div>
      </div>

      {user && support && support !== "ok" && !on && <p className="text-[11px] text-neutral-400">{SUPPORT_NOTE[support]}</p>}

      {user && support === "ok" && !on && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await enablePush();
              await refresh();
              setNote("Notifications are on. Tap Send test to check.");
            })
          }
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-red-500 hover:bg-red-400 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5" />}
          Turn on for this phone
        </button>
      )}

      {user && on && status && (
        <>
          <div className="rounded-xl bg-neutral-950/60 border border-neutral-800 px-3">
            {status.can_tasks && (
              <Row
                title="Tasks"
                detail="A morning summary of what's due today and overdue, and each task's Reminder time."
                on={status.tasks}
                busy={busy}
                onToggle={(v) => change({ tasks: v })}
                hour={status.morning_hour}
                onHour={(h) => change({ morningHour: h })}
                hourLabelText="Morning summary at"
              />
            )}
            {status.can_kickboxing && (
              <Row
                title="Kickboxing"
                detail="A nudge to train when nothing is logged that day."
                on={status.kickboxing}
                busy={busy}
                onToggle={(v) => change({ kickboxing: v })}
                hour={status.training_hour}
                onHour={(h) => change({ trainingHour: h })}
                hourLabelText="Nudge at"
              />
            )}
            {status.can_ufc && (
              <Row
                title="UFC events"
                detail="The day before each event (from the morning summary hour) and 10 minutes before the first fight."
                on={status.ufc}
                busy={busy}
                onToggle={(v) => change({ ufc: v })}
              />
            )}
          </div>
          {status.timezone && <p className="text-[11px] text-neutral-500">Time zone: {status.timezone}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const phones = await sendPushTest();
                  setNote(`Test sent to ${phones} ${phones === 1 ? "phone" : "phones"}. It should arrive in a few seconds.`);
                })
              }
              className="py-2 rounded-xl bg-neutral-800 border border-neutral-700 hover:border-red-500/50 disabled:opacity-50 text-xs font-medium text-white"
            >
              Send test
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await disablePush();
                  await refresh();
                })
              }
              className="py-2 rounded-xl bg-neutral-800 border border-neutral-700 hover:border-neutral-600 disabled:opacity-50 text-xs font-medium text-neutral-300 flex items-center justify-center gap-1.5"
            >
              <BellOff className="w-3.5 h-3.5" /> Turn off here
            </button>
          </div>
        </>
      )}

      {user && !on && otherDevices > 0 && (
        <p className="text-[11px] text-neutral-500">
          On for {otherDevices} other {otherDevices === 1 ? "device" : "devices"}.
        </p>
      )}
      {note && <p className="text-[11px] text-neutral-400">{note}</p>}
    </div>
  );
}
