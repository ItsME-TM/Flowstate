"use client";

import React, { useMemo } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, Check, Inbox, Info, Loader2, RefreshCw, ShieldCheck, X } from "lucide-react";
import { getSubApp, type AppView } from "@/lib/subApps";
import {
  REQUESTABLE_LABELS,
  answeredRequests,
  canApprove,
  pendingRequests,
  type AppRequest,
} from "@/lib/appRequests";
import { IOS_EASE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import type { useAllAppRequests } from "@/lib/useAppRequests";

/**
 * Admin > Requests: apps people asked for from their home screen. Approve switches that app on
 * for them (the same as its switch in Users); Reject tells them it wasn't approved. The database
 * only lets the admin answer (decide_app_request in supabase/app_requests.sql).
 */

function formatWhen(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function AppChip({ request }: { request: AppRequest }) {
  const info = getSubApp(request.app);
  const Icon = info.icon;
  return (
    <span className="flex items-center gap-2 min-w-0">
      <span className={cn("w-7 h-7 rounded-lg bg-gradient-to-br flex items-center justify-center flex-shrink-0", info.tile)}>
        <Icon className={cn("w-3.5 h-3.5 text-white", info.filledIcon && "fill-current")} />
      </span>
      <span className="text-xs font-semibold text-white truncate">{REQUESTABLE_LABELS[request.app]}</span>
    </span>
  );
}

export function RequestsAdmin({
  onSwitchApp,
  tabs,
  state,
}: {
  onSwitchApp: (view: AppView) => void;
  tabs?: React.ReactNode;
  state: ReturnType<typeof useAllAppRequests>;
}) {
  const { requests, loading, error, deciding, decide, refresh } = state;
  const waiting = useMemo(() => (requests ? pendingRequests(requests) : null), [requests]);
  const answered = useMemo(() => (requests ? answeredRequests(requests) : []), [requests]);

  return (
    <div className="fixed inset-0 w-full bg-neutral-950 text-white flex flex-col overflow-y-auto overscroll-y-contain">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(14,165,233,0.10),transparent_55%)]" />
      <div className="relative w-full max-w-2xl mx-auto px-4 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+2rem)]">
        <header className="flex items-center gap-3 mb-5">
          <button
            type="button"
            onClick={() => onSwitchApp("home")}
            aria-label="Back to all apps"
            className="w-9 h-9 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-300 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 via-blue-500 to-indigo-600 flex items-center justify-center">
            <ShieldCheck className="w-4.5 h-4.5 text-white" />
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-extrabold tracking-tight">Admin</h1>
            <p className="text-[11px] text-neutral-400">Apps people asked for</p>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            aria-label="Refresh"
            className="w-9 h-9 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-300 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
          </button>
        </header>
        {tabs}

        {error && (
          <p className="mb-4 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">{error}</p>
        )}

        {waiting === null ? (
          <div className="flex justify-center py-16">
            <Loader2 className="w-5 h-5 text-neutral-500 animate-spin" aria-label="Loading requests" />
          </div>
        ) : (
          <>
            <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wide text-neutral-400">
              Waiting {waiting.length > 0 && <span className="text-amber-300">{waiting.length}</span>}
            </h2>
            {waiting.length === 0 ? (
              <div className="py-10 text-center rounded-3xl bg-neutral-900/50 border border-neutral-800">
                <Inbox className="w-5 h-5 text-neutral-500 mx-auto" />
                <p className="mt-2 text-sm text-neutral-400">No requests waiting.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {waiting.map((request) => {
                  const busy = deciding.has(request.id);
                  const approvable = canApprove(request.app);
                  return (
                    <motion.div
                      key={request.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25, ease: IOS_EASE }}
                      className="p-4 rounded-3xl bg-neutral-900/75 border border-neutral-800"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate select-text">{request.email ?? "No email"}</p>
                          <p className="text-[11px] text-neutral-500">Asked {formatWhen(request.created_at)}</p>
                        </div>
                        <AppChip request={request} />
                      </div>
                      {!approvable && (
                        <p className="mt-3 flex gap-1.5 text-[11px] text-neutral-400">
                          <Info className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
                          Master Drive only shows your own Google Drives, so it can&apos;t be shared yet.
                        </p>
                      )}
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void decide(request, false)}
                          className="h-10 rounded-2xl bg-neutral-800 border border-neutral-700 flex items-center justify-center gap-1.5 text-xs font-bold text-neutral-200 hover:text-white disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5" /> Reject
                        </button>
                        <button
                          type="button"
                          disabled={busy || !approvable}
                          onClick={() => void decide(request, true)}
                          className="h-10 rounded-2xl bg-emerald-500 flex items-center justify-center gap-1.5 text-xs font-bold text-neutral-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Approve
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}

            {answered.length > 0 && (
              <>
                <h2 className="mt-7 mb-2 px-1 text-xs font-bold uppercase tracking-wide text-neutral-400">Answered</h2>
                <div className="rounded-3xl bg-neutral-900/50 border border-neutral-800 divide-y divide-neutral-800">
                  {answered.map((request) => (
                    <div key={request.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-neutral-200 truncate select-text">{request.email ?? "No email"}</p>
                        <p className="text-[11px] text-neutral-500">
                          {REQUESTABLE_LABELS[request.app]} · {formatWhen(request.decided_at ?? request.created_at)}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "px-2.5 py-0.5 rounded-full text-[11px] font-semibold flex-shrink-0",
                          request.status === "approved"
                            ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-300"
                            : "bg-neutral-800 border border-neutral-700 text-neutral-400"
                        )}
                      >
                        {request.status === "approved" ? "Approved" : "Rejected"}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        <p className="mt-6 text-center text-[11px] text-neutral-600">
          Approving switches the app on in Users. It shows on their phone the next time they open Flow State.
        </p>
      </div>
    </div>
  );
}
