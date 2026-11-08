"use client";

import React, { useState } from "react";
import { Repeat } from "lucide-react";
import { Recurrence, RecurrenceFreq } from "@/types/flowstate";
import {
  RECURRENCE_PRESETS,
  DAY_LABELS_SHORT,
  DAY_NAMES_SHORT,
  describeRecurrence,
} from "@/lib/recurrence";
import { cn } from "@/lib/utils";

interface RecurrencePickerProps {
  value?: Recurrence;
  onChange: (rule: Recurrence | undefined) => void;
  /** Due date (YYYY-MM-DD); weekly rules default to its weekday */
  dueDate: string;
}

const FREQ_UNITS: Record<RecurrenceFreq, string> = {
  daily: "day(s)",
  weekly: "week(s)",
  monthly: "month(s)",
  yearly: "year(s)",
};

function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).getDay();
}

function sameRule(a?: Recurrence, b?: Recurrence | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (b.freq === "weekly" && !b.weekdays) {
    // "Weekly" preset = one weekday (the due date's)
    return a.freq === "weekly" && a.interval === 1 && !a.endDate && (a.weekdays?.length ?? 0) <= 1;
  }
  return (
    a.freq === b.freq &&
    a.interval === b.interval &&
    !a.endDate &&
    JSON.stringify([...(a.weekdays || [])].sort()) === JSON.stringify([...(b.weekdays || [])].sort())
  );
}

export function RecurrencePicker({ value, onChange, dueDate }: RecurrencePickerProps) {
  const matchedPreset = RECURRENCE_PRESETS.find((p) => sameRule(value, p.rule));
  const [customOpen, setCustomOpen] = useState(!!value && !matchedPreset);
  const showCustom = customOpen || (!!value && !matchedPreset);

  const chip = (active: boolean) =>
    cn(
      "px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap flex-shrink-0 border transition-colors",
      active
        ? "bg-red-500 border-red-500 text-white"
        : "bg-neutral-800 border-neutral-800 text-neutral-400 hover:text-white"
    );

  const update = (patch: Partial<Recurrence>) => {
    const base: Recurrence = value || { freq: "weekly", interval: 1, weekdays: [weekdayOf(dueDate)] };
    onChange({ ...base, ...patch });
  };

  const setFreq = (freq: RecurrenceFreq) => {
    const next: Recurrence = { ...(value || { interval: 1 }), freq, interval: value?.interval || 1 };
    if (freq === "weekly") next.weekdays = value?.weekdays?.length ? value.weekdays : [weekdayOf(dueDate)];
    else delete next.weekdays;
    onChange(next);
  };

  const toggleDay = (day: number) => {
    const cur = value?.weekdays || [];
    const days = cur.includes(day) ? cur.filter((d) => d !== day) : [...cur, day];
    if (days.length === 0) return; // keep at least one day
    update({ weekdays: days.sort((a, b) => a - b) });
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
        {RECURRENCE_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              setCustomOpen(false);
              onChange(p.rule ? { ...p.rule, weekdays: p.rule.freq === "weekly" && !p.rule.weekdays ? [weekdayOf(dueDate)] : p.rule.weekdays } : undefined);
            }}
            className={chip(!showCustom && matchedPreset?.id === p.id)}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setCustomOpen(true);
            if (!value) onChange({ freq: "weekly", interval: 1, weekdays: [weekdayOf(dueDate)] });
          }}
          className={chip(showCustom)}
        >
          Custom
        </button>
      </div>

      {showCustom && value && (
        <div className="space-y-3 p-3 rounded-2xl bg-neutral-950/50 border border-neutral-800/80">
          <div className="flex items-center gap-2 text-xs text-neutral-300">
            <span>Every</span>
            <input
              type="number"
              min={1}
              max={99}
              value={value.interval}
              onChange={(e) => update({ interval: Math.max(1, Math.min(99, parseInt(e.target.value) || 1)) })}
              className="w-14 bg-neutral-800 border border-neutral-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono outline-none focus:border-red-500"
              aria-label="Repeat interval"
            />
            <select
              value={value.freq}
              onChange={(e) => setFreq(e.target.value as RecurrenceFreq)}
              className="bg-neutral-800 border border-neutral-700 rounded-lg px-2 py-1.5 text-xs text-white outline-none focus:border-red-500"
              aria-label="Repeat unit"
            >
              {(Object.keys(FREQ_UNITS) as RecurrenceFreq[]).map((f) => (
                <option key={f} value={f}>
                  {FREQ_UNITS[f]}
                </option>
              ))}
            </select>
          </div>

          {value.freq === "weekly" && (
            <div className="flex items-center justify-between gap-1">
              {DAY_LABELS_SHORT.map((label, day) => {
                const active = value.weekdays?.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    aria-label={DAY_NAMES_SHORT[day]}
                    aria-pressed={active}
                    className={cn(
                      "w-9 h-9 rounded-full text-xs font-bold border transition-colors",
                      active
                        ? "bg-red-500 border-red-500 text-white"
                        : "bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white"
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2 text-xs text-neutral-300">
            <span className="flex-shrink-0">Ends</span>
            <input
              type="date"
              value={value.endDate || ""}
              min={dueDate}
              onChange={(e) => update({ endDate: e.target.value || undefined })}
              className="block flex-1 min-w-0 appearance-none bg-neutral-800 border border-neutral-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono outline-none focus:border-red-500"
              aria-label="End date"
            />
            {value.endDate && (
              <button type="button" onClick={() => update({ endDate: undefined })} className="text-neutral-500 hover:text-white flex-shrink-0">
                Never
              </button>
            )}
          </div>
        </div>
      )}

      {value && (
        <p className="flex items-center gap-1.5 text-[11px] text-neutral-400">
          <Repeat className="w-3 h-3 text-red-400" />
          {describeRecurrence(value)}
          {value.endDate ? ` until ${value.endDate}` : ""}
        </p>
      )}
    </div>
  );
}
