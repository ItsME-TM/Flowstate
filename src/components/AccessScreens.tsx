"use client";

import React from "react";
import { motion } from "framer-motion";
import { ArrowLeft, Check, Loader2, Lock } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { isRequestableApp, tileState } from "@/lib/appRequests";
import { useMyAppRequests } from "@/lib/useAppRequests";
import { useAccess } from "@/context/AccessContext";
import { getSubApp, type SubApp } from "@/lib/subApps";
import { IOS_EASE } from "@/lib/animations";
import { cn } from "@/lib/utils";

/** Shown for the moment it takes to learn which apps this account may use (first load only). */
export function AccessSplash() {
  return (
    <div className="fixed inset-0 bg-neutral-950 flex items-center justify-center">
      <Loader2 className="w-4 h-4 text-neutral-500 animate-spin" aria-label="Loading your apps" />
    </div>
  );
}

/** An app this account may not use (an old link or bookmark, or the admin switched it off). */
export function NoAccessScreen({ app, onHome }: { app: SubApp | "admin"; onHome: () => void }) {
  const info = app === "admin" ? null : getSubApp(app);
  const Icon = info?.icon ?? Lock;
  // Trending, Kickboxing and Master Drive can be asked for straight from here.
  const { cloudConfigured, user } = useAuth();
  const requestable = app !== "admin" && isRequestableApp(app) && cloudConfigured && !!user;
  const mine = useMyAppRequests(requestable);
  const asked = requestable && isRequestableApp(app) ? tileState(app, mine.requests) : "none";
  return (
    <div className="fixed inset-0 bg-neutral-950 text-white flex items-center justify-center px-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: IOS_EASE }}
        className="w-full max-w-sm text-center"
      >
        <div className="relative inline-flex">
          <div
            className={cn(
              "w-16 h-16 rounded-2xl bg-gradient-to-br flex items-center justify-center opacity-40",
              info?.tile ?? "from-neutral-700 to-neutral-800"
            )}
          >
            <Icon className={cn("w-8 h-8 text-white", info?.filledIcon && "fill-current")} />
          </div>
          <span className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-neutral-900 border border-neutral-700 flex items-center justify-center">
            <Lock className="w-3.5 h-3.5 text-neutral-300" />
          </span>
        </div>
        <h1 className="mt-5 text-xl font-extrabold tracking-tight">
          {info ? `You don't have access to ${info.label}` : "Only the admin can open this"}
        </h1>
        <p className="mt-1.5 text-sm text-neutral-400">
          {requestable
            ? asked === "pending"
              ? "You've asked the Flow State admin for it. It opens here once they approve."
              : "Ask the Flow State admin to switch it on for your account."
            : info?.adminOnly
            ? "This app is only for the Flow State owner."
            : info
            ? "Ask the Flow State admin to switch it on for your account. Anything you saved in it is kept."
            : "Admin picks which apps each account can use and shows how Flow State's automated jobs ran."}
        </p>
        {requestable && isRequestableApp(app) && (
          <div className="mt-5">
            <button
              type="button"
              disabled={asked === "pending" || mine.asking === app}
              onClick={() => void mine.ask(app)}
              className={cn(
                "inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-sm font-bold",
                asked === "pending"
                  ? "bg-amber-500/15 border border-amber-500/30 text-amber-300"
                  : "bg-white text-neutral-950 hover:bg-neutral-200"
              )}
            >
              {mine.asking === app ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : asked === "pending" ? (
                <Check className="w-4 h-4" />
              ) : (
                <Lock className="w-4 h-4" />
              )}
              {asked === "pending" ? "Requested" : asked === "rejected" ? "Ask again" : "Request access"}
            </button>
            {mine.error && <p className="mt-2 text-xs text-red-300">{mine.error}</p>}
          </div>
        )}
        <button
          type="button"
          onClick={onHome}
          className="mt-6 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-neutral-900 border border-neutral-800 text-sm font-semibold text-neutral-200 hover:text-white hover:border-neutral-700"
        >
          <ArrowLeft className="w-4 h-4" /> Back to your apps
        </button>
      </motion.div>
    </div>
  );
}

/** Wraps an app's own page (/games, /books, /kickboxing): shows it only if this account has the app. */
export function AppGate({ app, onHome, children }: { app: SubApp; onHome: () => void; children: React.ReactNode }) {
  const { ready, canUse } = useAccess();
  if (!ready) return <AccessSplash />;
  if (!canUse(app)) return <NoAccessScreen app={app} onHome={onHome} />;
  return <>{children}</>;
}
