"use client";

import React from "react";
import { Activity, Users } from "lucide-react";
import { UsersAdmin } from "@/components/UsersAdmin";
import { AutomationsAdmin } from "@/components/AutomationsAdmin";
import type { AdminTab } from "@/lib/adminRoute";
import type { AppView } from "@/lib/subApps";
import { cn } from "@/lib/utils";

/**
 * Admin: the admin account's own app, with Users (which apps each account may use) and
 * Automations (how the automated jobs ran) as its two sections. Only shown to the admin; the
 * database also refuses both sections' data to everyone else (is_app_admin in supabase/schema.sql).
 */

const TABS: { id: AdminTab; label: string; icon: React.ElementType }[] = [
  { id: "users", label: "Users", icon: Users },
  { id: "automations", label: "Automations", icon: Activity },
];

function AdminTabs({ tab, onTab }: { tab: AdminTab; onTab: (tab: AdminTab) => void }) {
  return (
    <div role="tablist" aria-label="Admin sections" className="mb-5 grid grid-cols-2 gap-1 p-1 rounded-2xl bg-neutral-900/80 border border-neutral-800">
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
  const tabs = <AdminTabs tab={tab} onTab={onTab} />;
  return tab === "automations" ? (
    <AutomationsAdmin onSwitchApp={onSwitchApp} tabs={tabs} />
  ) : (
    <UsersAdmin onSwitchApp={onSwitchApp} tabs={tabs} />
  );
}
