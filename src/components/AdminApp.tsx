"use client";

import React from "react";
import { Activity, Inbox, Users } from "lucide-react";
import { UsersAdmin } from "@/components/UsersAdmin";
import { RequestsAdmin } from "@/components/RequestsAdmin";
import { pendingRequests } from "@/lib/appRequests";
import { useAllAppRequests } from "@/lib/useAppRequests";
import { AutomationsAdmin } from "@/components/AutomationsAdmin";
import type { AdminTab } from "@/lib/adminRoute";
import type { AppView } from "@/lib/subApps";
import { cn } from "@/lib/utils";

/**
 * Admin: the admin account's own app, with Users (which apps each account may use), Requests
 * (apps people asked for) and Automations (how the automated jobs ran) as its sections. Only shown to the admin; the
 * database also refuses both sections' data to everyone else (is_app_admin in supabase/schema.sql).
 */

const TABS: { id: AdminTab; label: string; icon: React.ElementType }[] = [
  { id: "users", label: "Users", icon: Users },
  { id: "requests", label: "Requests", icon: Inbox },
  { id: "automations", label: "Automations", icon: Activity },
];

function AdminTabs({ tab, onTab, waiting }: { tab: AdminTab; onTab: (tab: AdminTab) => void; waiting: number }) {
  return (
    <div role="tablist" aria-label="Admin sections" className="mb-5 grid grid-cols-3 gap-1 p-1 rounded-2xl bg-neutral-900/80 border border-neutral-800">
      {TABS.map(({ id, label, icon: Icon }) => {
        const selected = id === tab;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onTab(id)}
            className={cn(
              "h-9 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold transition-colors",
              selected ? "bg-neutral-800 text-white shadow" : "text-neutral-400 hover:text-white"
            )}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
            {id === "requests" && waiting > 0 && (
              <span className="min-w-4 h-4 px-1 rounded-full bg-amber-500 text-[10px] leading-4 font-bold text-neutral-950">
                {waiting}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function AdminApp({
  tab,
  onTab,
  onSwitchApp,
}: {
  tab: AdminTab;
  onTab: (tab: AdminTab) => void;
  onSwitchApp: (view: AppView) => void;
}) {
  // Loaded here so the Requests tab shows how many are waiting from any section.
  const requests = useAllAppRequests(true);
  const waiting = requests.requests ? pendingRequests(requests.requests).length : 0;
  const tabs = <AdminTabs tab={tab} onTab={onTab} waiting={waiting} />;
  if (tab === "requests") return <RequestsAdmin onSwitchApp={onSwitchApp} tabs={tabs} state={requests} />;
  return tab === "automations" ? (
    <AutomationsAdmin onSwitchApp={onSwitchApp} tabs={tabs} />
  ) : (
    <UsersAdmin onSwitchApp={onSwitchApp} tabs={tabs} />
  );
}
