"use client";

import React, { useEffect, useState } from "react";
import { BellRing, CalendarClock, ExternalLink, Gift, RefreshCw } from "lucide-react";
import { STORE_LABELS, type FreeGame } from "@/lib/freeGames";
import { getFreeGameAlerts, setFreeGameAlerts, type FreeGameAlertStatus } from "@/lib/telegram";
import { cn } from "@/lib/utils";

// Game Tracker > Free now: PC games that are free to keep right now (Epic, Steam, GOG and other
// stores), Epic's next free games, and the switch for Telegram alerts about new ones.

interface FreeGamesResponse {
  games: FreeGame[];
  sources: { epic: boolean; gamerPower: boolean };
  checkedAt: string;
}

const STORE_BADGE: Record<string, string> = {
  epic: "bg-neutral-100 text-neutral-900",
  steam: "bg-sky-600 text-white",
  gog: "bg-purple-600 text-white",
  ubisoft: "bg-blue-600 text-white",
  itch: "bg-rose-500 text-white",
  indiegala: "bg-red-700 text-white",
};

async function fetchFreeGamesList(): Promise<FreeGamesResponse> {
  const res = await fetch("/api/games/free");
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as FreeGamesResponse;
}

function whenText(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

/** "2 days left", "5 hours left": shown when the end is under a week away. */
function leftText(iso: string | undefined, now: number): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - now;
  if (!(ms > 0) || ms > 7 * 24 * 3600 * 1000) return null;
  const hours = Math.floor(ms / 3600000);
  if (hours < 1) return "Ends within the hour";
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} left`;
  return `${Math.floor(hours / 24)} days left`;
}

function FreeGameAlerts() {
  const [status, setStatus] = useState<FreeGameAlertStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getFreeGameAlerts()
      .then((s) => live && setStatus(s))
      .catch(() => live && setStatus(null));
    return () => {
      live = false;
    };
  }, []);

  // Hidden when not signed in, or the database part isn't set up yet.
  if (!status) return null;

  const toggle = async () => {
    if (!status.linked) return;
    setBusy(true);
    setError(null);
    try {
      await setFreeGameAlerts(!status.on);
      setStatus({ ...status, on: !status.on });
    } catch {
      setError("Couldn't change that just now. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-3 rounded-2xl bg-neutral-900/70 border border-neutral-800 flex items-center gap-3">
      <BellRing className={cn("w-5 h-5 flex-shrink-0", status.on ? "text-violet-300" : "text-neutral-500")} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold">Telegram alerts</p>
        <p className="text-[11px] text-neutral-400">
          {status.linked
            ? "Checked at 10 AM and 10 PM. Each game is sent once while it's free, not every day."
            : "Connect Telegram in Settings first, then turn this on."}
        </p>
        {error && <p className="text-[11px] text-red-300 mt-0.5">{error}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={status.on}
        aria-label="Telegram alerts for free games"
        disabled={busy || !status.linked}
        onClick={() => void toggle()}
        className={cn(
          "relative w-11 h-6 rounded-full flex-shrink-0 transition-colors disabled:opacity-40",
          status.on ? "bg-violet-500" : "bg-neutral-700"
        )}
      >
        <span className={cn("absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform", status.on && "translate-x-5")} />
      </button>
    </div>
  );
}

function FreeGameCard({ game, now }: { game: FreeGame; now: number }) {
  const [imageFailed, setImageFailed] = useState(false);
  const ends = whenText(game.endsAt);
  const starts = whenText(game.startsAt);
  const left = game.upcoming ? null : leftText(game.endsAt, now);
  return (
    <a
      href={game.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex flex-col rounded-2xl overflow-hidden bg-neutral-900/70 border border-neutral-800 hover:border-violet-500/60 transition-colors"
    >
      <div className="relative aspect-[16/9] bg-neutral-800">
        {game.image && !imageFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={game.image}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Gift className="w-8 h-8 text-neutral-600" />
          </div>
        )}
        <span
          className={cn(
            "absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-bold",
            STORE_BADGE[game.store] ?? "bg-neutral-700 text-white"
          )}
        >
          {STORE_LABELS[game.store]}
        </span>
        {left && (
          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-neutral-950">
            {left}
          </span>
        )}
      </div>
      <div className="p-3 flex-1 flex flex-col gap-1">
        <p className="text-sm font-bold leading-tight line-clamp-2">{game.title}</p>
        <p className="text-[11px] text-neutral-400">
          {game.upcoming
            ? starts
              ? `Free from ${starts}`
              : "Free soon"
            : ends
            ? `Free until ${ends}`
            : "Free for a limited time"}
          {game.worth ? <span className="line-through text-neutral-600 ml-1.5">{game.worth}</span> : null}
        </p>
        {!game.upcoming && (
          <span className="mt-auto pt-2 inline-flex items-center gap-1 text-xs font-bold text-violet-300 group-hover:text-violet-200">
            Claim on {STORE_LABELS[game.store]} <ExternalLink className="w-3.5 h-3.5" />
          </span>
        )}
      </div>
    </a>
  );
}

export function FreeGames() {
  const [data, setData] = useState<FreeGamesResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());

  const load = async () => {
    setLoading(true);
    setFailed(false);
    try {
      setData(await fetchFreeGamesList());
      setNow(Date.now());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let live = true;
    fetchFreeGamesList()
      .then((d) => {
        if (!live) return;
        setData(d);
        setNow(Date.now());
      })
      .catch(() => live && setFailed(true))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);

  const freeNow = data?.games.filter((g) => !g.upcoming) ?? [];
  const upcoming = data?.games.filter((g) => g.upcoming) ?? [];
  const missing = data ? [!data.sources.epic && "Epic", !data.sources.gamerPower && "Steam, GOG and others"].filter(Boolean) : [];

  return (
    <div className="space-y-4">
      <FreeGameAlerts />

      {loading && !data ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="aspect-[4/5] rounded-2xl bg-neutral-900 animate-pulse" />
          ))}
        </div>
      ) : failed && !data ? (
        <div className="text-center py-14 px-6 rounded-3xl border border-dashed border-neutral-800">
          <Gift className="w-10 h-10 mx-auto text-neutral-700" />
          <p className="text-sm font-bold mt-3">Couldn&apos;t load the free games</p>
          <p className="text-xs text-neutral-500 mt-1">The stores didn&apos;t answer. Try again in a minute.</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-violet-600 hover:bg-violet-500 text-xs font-bold"
          >
            <RefreshCw className="w-4 h-4" /> Try again
          </button>
        </div>
      ) : (
        <>
          {freeNow.length === 0 ? (
            <div className="text-center py-10 px-6 rounded-3xl border border-dashed border-neutral-800">
              <Gift className="w-10 h-10 mx-auto text-neutral-700" />
              <p className="text-sm font-bold mt-3">No free games right now</p>
              <p className="text-xs text-neutral-500 mt-1">New ones usually show up within a few days.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {freeNow.map((g) => (
                <FreeGameCard key={g.key} game={g} now={now} />
              ))}
            </div>
          )}

          {upcoming.length > 0 && (
            <section className="space-y-2">
              <h2 className="flex items-center gap-1.5 text-xs font-bold text-neutral-300">
                <CalendarClock className="w-4 h-4 text-violet-300" /> Coming next on Epic
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {upcoming.map((g) => (
                  <FreeGameCard key={g.key} game={g} now={now} />
                ))}
              </div>
            </section>
          )}

          <p className="text-center text-[11px] text-neutral-600">
            {missing.length > 0 && <span className="text-amber-400">{missing.join(" and ")} didn&apos;t load this time. </span>}
            Epic&apos;s list comes from Epic. Steam, GOG and other stores come from{" "}
            <a href="https://www.gamerpower.com" target="_blank" rel="noopener noreferrer" className="underline">
              GamerPower
            </a>
            .
          </p>
        </>
      )}
    </div>
  );
}
