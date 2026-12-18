"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";
import { X } from "lucide-react";
import { Portal } from "@/components/Portal";
import {
  DEFAULT_FILTERS,
  SIZE_STEPS,
  SORT_LABELS,
  TYPE_LABELS,
  type AccountSummary,
  type FileFilters,
  type SortOrder,
  type TypeFilter,
} from "@/lib/masterDrive";
import { cn } from "@/lib/utils";

/** Master Drive's search filters: type, Drive, date, size and sort, picked with taps. */

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap",
        on ? "bg-neutral-100 text-neutral-900 border-neutral-100" : "bg-neutral-950/60 border-neutral-800 text-neutral-300"
      )}
    >
      {children}
    </button>
  );
}

function day(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function FilterSheet({
  filters,
  accounts,
  dots,
  onApply,
  onClose,
}: {
  filters: FileFilters;
  accounts: AccountSummary[];
  dots: Map<string, { email: string; dot: string }>;
  onApply: (filters: FileFilters) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<FileFilters>(filters);
  const set = (patch: Partial<FileFilters>) => setDraft((d) => ({ ...d, ...patch }));
  const now = new Date();
  const presets: { label: string; after: string; before: string | null }[] = [
    { label: "Last 30 days", after: day(new Date(now.getTime() - 30 * 86_400_000)), before: null },
    { label: "This year", after: `${now.getFullYear()}-01-01`, before: null },
    { label: "Last year", after: `${now.getFullYear() - 1}-01-01`, before: `${now.getFullYear() - 1}-12-31` },
  ];
  const working = accounts.filter((a) => a.status === "ok");

  return (
    <Portal>
      <div className="fixed inset-0 z-[90] bg-black/70 flex items-end sm:items-center justify-center" onClick={onClose}>
        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="w-full sm:max-w-md max-h-[88vh] overflow-y-auto bg-neutral-900 border border-neutral-800 rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] text-white"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-label="Filters"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold">Filters</h2>
            <button type="button" onClick={onClose} className="p-1.5 rounded-full text-neutral-400 hover:text-white" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="mt-4 mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Type</p>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(TYPE_LABELS) as TypeFilter[]).map((t) => (
              <Chip key={t} on={draft.type === t} onClick={() => set({ type: t })}>
                {TYPE_LABELS[t]}
              </Chip>
            ))}
          </div>

          {working.length > 1 && (
            <>
              <p className="mt-4 mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Drive</p>
              <div className="flex flex-wrap gap-1.5">
                <Chip on={!draft.accountId} onClick={() => set({ accountId: null })}>
                  All Drives
                </Chip>
                {working.map((a) => (
                  <Chip key={a.id} on={draft.accountId === a.id} onClick={() => set({ accountId: a.id })}>
                    <span className={cn("w-2 h-2 rounded-full", dots.get(a.id)?.dot)} />
                    <span className="max-w-[11rem] truncate">{a.email}</span>
                  </Chip>
                ))}
              </div>
            </>
          )}

          <p className="mt-4 mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Date added</p>
          <div className="flex flex-wrap gap-1.5">
            <Chip on={!draft.after && !draft.before} onClick={() => set({ after: null, before: null })}>
              Any time
            </Chip>
            {presets.map((p) => (
              <Chip key={p.label} on={draft.after === p.after && draft.before === p.before} onClick={() => set({ after: p.after, before: p.before })}>
                {p.label}
              </Chip>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="text-[11px] text-neutral-400">
              From
              <input
                type="date"
                value={draft.after ?? ""}
                max={draft.before ?? undefined}
                onChange={(e) => set({ after: e.target.value || null })}
                className="mt-1 w-full rounded-xl bg-neutral-950/60 border border-neutral-800 px-2 py-1.5 text-sm text-white [color-scheme:dark]"
              />
            </label>
            <label className="text-[11px] text-neutral-400">
              To
              <input
                type="date"
                value={draft.before ?? ""}
                min={draft.after ?? undefined}
                onChange={(e) => set({ before: e.target.value || null })}
                className="mt-1 w-full rounded-xl bg-neutral-950/60 border border-neutral-800 px-2 py-1.5 text-sm text-white [color-scheme:dark]"
              />
            </label>
          </div>

          <p className="mt-4 mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Size</p>
          <div className="flex flex-wrap gap-1.5">
            <Chip on={!draft.minSize} onClick={() => set({ minSize: null })}>
              Any size
            </Chip>
            {SIZE_STEPS.map((s) => (
              <Chip key={s.bytes} on={draft.minSize === s.bytes} onClick={() => set({ minSize: s.bytes })}>
                {s.label}
              </Chip>
            ))}
          </div>

          <p className="mt-4 mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Sort by</p>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(SORT_LABELS) as SortOrder[]).map((s) => (
              <Chip key={s} on={draft.sort === s} onClick={() => set({ sort: s })}>
                {SORT_LABELS[s]}
              </Chip>
            ))}
          </div>

          <div className="mt-6 flex gap-2">
            <button type="button" onClick={() => setDraft({ ...DEFAULT_FILTERS, text: draft.text })} className="flex-1 py-2.5 rounded-full bg-neutral-800 text-sm font-semibold">
              Reset
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(draft);
                onClose();
              }}
              className="flex-1 py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 text-sm font-bold"
            >
              Show results
            </button>
          </div>
        </motion.div>
      </div>
    </Portal>
  );
}
