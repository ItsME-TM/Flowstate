"use client";

import React, { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { cn } from "@/lib/utils";

interface Status {
  on: boolean;
  linked: boolean;
}

// One on/off switch for something the Flow State bot sends to Telegram (UFC reminders, the morning tech news).
// Hidden when cloud sync or that part of the database isn't set up. `load` and `save` must be stable functions.
export function TelegramSwitch({ title, text, label, load, save }: {
  title: string;
  text: string;
  label: string;
  load: () => Promise<Status>;
  save: (on: boolean) => Promise<void>;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    load()
      .then((s) => live && setStatus(s))
      .catch(() => live && setStatus(null));
    return () => {
      live = false;
    };
  }, [load]);

  if (!status) return null;

  const toggle = async () => {
    if (!status.linked) return;
    setBusy(true);
    setError(null);
    try {
      await save(!status.on);
      setStatus({ ...status, on: !status.on });
    } catch {
      setError("Couldn't change that just now. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-3 rounded-2xl bg-neutral-900/70 border border-neutral-800 flex items-center gap-3">
      <BellRing className={cn("w-5 h-5 flex-shrink-0", status.on ? "text-pink-300" : "text-neutral-500")} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold">{title}</p>
        <p className="text-[11px] text-neutral-400">
          {status.linked
            ? text
            : "Connect Telegram in Settings first, then turn this on."}
        </p>
        {error && <p className="text-[11px] text-red-300 mt-0.5">{error}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={status.on}
        aria-label={label}
        disabled={busy || !status.linked}
        onClick={() => void toggle()}
        className={cn(
          "relative w-11 h-6 rounded-full flex-shrink-0 transition-colors disabled:opacity-40",
          status.on ? "bg-pink-500" : "bg-neutral-700"
        )}
      >
        <span className={cn("absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform", status.on && "translate-x-5")} />
      </button>
    </div>
  );
}
