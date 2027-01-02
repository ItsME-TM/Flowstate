"use client";

import React from "react";
import { motion } from "framer-motion";
import { Check, Clock, Loader2, Lock, RotateCcw } from "lucide-react";
import { getSubApp } from "@/lib/subApps";
import { REQUESTABLE_LABELS, tileState, type AppRequest, type RequestableApp, type TileState } from "@/lib/appRequests";
import { cn } from "@/lib/utils";

/**
 * The home screen's small locked tiles for the apps this account doesn't have yet (Trending,
 * Kickboxing Dojo, Master Drive). Tapping "Request" asks the admin; the tile then shows
 * "Requested" until the admin answers. An approved app moves up into the main grid.
 */

const BUTTON: Record<TileState, { label: string; icon: React.ElementType; className: string }> = {
  none: { label: "Request", icon: Lock, className: "bg-white text-neutral-950 hover:bg-neutral-200" },
  pending: { label: "Requested", icon: Clock, className: "bg-amber-500/15 border border-amber-500/30 text-amber-300" },
  rejected: { label: "Ask again", icon: RotateCcw, className: "bg-neutral-800 border border-neutral-700 text-neutral-200 hover:text-white" },
};

export function RequestAppTiles({
  apps,
  requests,
  asking,
  error,
  onAsk,
}: {
  /** Requestable apps this account doesn't have, in tile order. */
  apps: RequestableApp[];
  requests: AppRequest[];
  asking: RequestableApp | null;
  error: string | null;
  onAsk: (app: RequestableApp) => void;
}) {
  if (apps.length === 0) return null;
  const anyPending = apps.some((app) => tileState(app, requests) === "pending");
  return (
    <section aria-labelledby="more-apps-heading" className="w-full mt-6">
      <div className="flex items-baseline justify-between gap-3 mb-2.5 px-1">
        <h2 id="more-apps-heading" className="text-sm font-bold text-white">
          More apps
        </h2>
        <p className="text-[11px] text-neutral-500 text-right">
          {anyPending ? "The admin will see your request" : "Ask the admin to switch one on"}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        {apps.map((app) => {
          const info = getSubApp(app);
          const Icon = info.icon;
          const state = tileState(app, requests);
          const button = BUTTON[state];
          const ButtonIcon = button.icon;
          const busy = asking === app;
          return (
            <motion.div
              key={app}
              initial={false}
              className="relative flex flex-col items-center text-center p-3 rounded-2xl bg-neutral-900/75 border border-neutral-800"
            >
              <div className="relative">
                <div
                  className={cn(
                    "w-11 h-11 rounded-xl bg-gradient-to-br flex items-center justify-center opacity-45",
                    info.tile
                  )}
                >
                  <Icon className={cn("w-5 h-5 text-white", info.filledIcon && "fill-current")} />
                </div>
                <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-neutral-950 border border-neutral-700 flex items-center justify-center">
                  <Lock className="w-2.5 h-2.5 text-neutral-300" />
                </span>
              </div>
              <p className="mt-2 text-xs font-semibold text-neutral-200 leading-tight">{REQUESTABLE_LABELS[app]}</p>
              <p className={cn("mt-0.5 text-[10px] leading-tight", state === "rejected" ? "text-red-300/80" : "text-neutral-500")}>
                {state === "pending" ? "Waiting for admin" : state === "rejected" ? "Not approved" : "Locked"}
              </p>
              <button
                type="button"
                disabled={state === "pending" || busy}
                onClick={() => onAsk(app)}
                aria-label={state === "pending" ? `${info.label} requested` : `Request access to ${info.label}`}
                className={cn(
                  "mt-2.5 w-full h-8 rounded-full flex items-center justify-center gap-1 text-[11px] font-bold transition-colors disabled:cursor-default",
                  button.className,
                  busy && "opacity-70"
                )}
              >
                {busy ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : state === "pending" ? (
                  <Check className="w-3 h-3" />
                ) : (
                  <ButtonIcon className="w-3 h-3" />
                )}
                {busy ? "Sending" : button.label}
              </button>
            </motion.div>
          );
        })}
      </div>
      {error && <p className="mt-2 px-1 text-[11px] text-red-300">{error}</p>}
    </section>
  );
}
