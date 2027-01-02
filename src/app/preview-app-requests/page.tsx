"use client";

// Screenshot page for the PR only (this branch is never merged): the new tiles and the admin's
// Requests list with made-up data, no account needed.
import React, { useState } from "react";
import { RequestAppTiles } from "@/components/RequestAppTiles";
import { RequestsAdmin } from "@/components/RequestsAdmin";
import type { AppRequest, RequestableApp } from "@/lib/appRequests";
import { CheckSquare, Gamepad2, BookOpen, Link2 } from "lucide-react";

const now = Date.now();
const iso = (h: number) => new Date(now - h * 3600_000).toISOString();
const fake: AppRequest[] = [
  { id: "1", user_id: "u1", email: "tester.one@example.com", app: "songs", status: "pending", created_at: iso(3), decided_at: null },
  { id: "2", user_id: "u2", email: "tester.two@example.com", app: "kickboxing", status: "pending", created_at: iso(2), decided_at: null },
  { id: "3", user_id: "u2", email: "tester.two@example.com", app: "drive", status: "pending", created_at: iso(1), decided_at: null },
  { id: "4", user_id: "u3", email: "friend@example.com", app: "songs", status: "approved", created_at: iso(30), decided_at: iso(26) },
  { id: "5", user_id: "u3", email: "friend@example.com", app: "drive", status: "rejected", created_at: iso(30), decided_at: iso(25) },
];
const mine: AppRequest[] = [
  { id: "m1", user_id: "me", email: null, app: "songs", status: "pending", created_at: iso(1), decided_at: null },
  { id: "m2", user_id: "me", email: null, app: "drive", status: "rejected", created_at: iso(20), decided_at: iso(10) },
];

const STARTERS = [
  { label: "FlowState Tasks", icon: CheckSquare, tile: "from-red-500 to-rose-600" },
  { label: "Game Tracker", icon: Gamepad2, tile: "from-violet-500 via-indigo-500 to-fuchsia-600" },
  { label: "Book Collection", icon: BookOpen, tile: "from-teal-500 via-emerald-500 to-cyan-600" },
  { label: "Links", icon: Link2, tile: "from-indigo-500 via-sky-500 to-cyan-400" },
];

export default function Preview() {
  const [view] = useState(() => (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("view") : null));
  const [asking, setAsking] = useState<RequestableApp | null>(null);
  if (view === "admin") {
    return (
      <RequestsAdmin
        onSwitchApp={() => {}}
        tabs={null}
        state={{ requests: fake, loading: false, error: null, deciding: new Set(), decide: async () => true, refresh: async () => {} }}
      />
    );
  }
  return (
    <div className="min-h-screen bg-neutral-950 text-white px-5 py-8 max-w-md mx-auto">
      <h1 className="text-3xl font-extrabold tracking-tight text-center">Choose your mode</h1>
      <div className="mt-6 grid grid-cols-1 gap-3">
        {STARTERS.map(({ label, icon: Icon, tile }) => (
          <div key={label} className="p-4 rounded-3xl bg-neutral-900/75 border border-neutral-800 flex items-center gap-4">
            <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${tile} flex items-center justify-center`}>
              <Icon className="w-7 h-7 text-white" />
            </div>
            <p className="text-lg font-extrabold">{label}</p>
          </div>
        ))}
      </div>
      <RequestAppTiles
        apps={["songs", "kickboxing", "drive"]}
        requests={mine}
        asking={asking}
        error={null}
        onAsk={(app) => {
          setAsking(app);
          setTimeout(() => setAsking(null), 800);
        }}
      />
    </div>
  );
}
