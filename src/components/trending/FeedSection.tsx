"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Clapperboard, CreditCard, Cpu, EyeOff, Heart, Swords, Tv, Undo2, UtensilsCrossed, type LucideIcon } from "lucide-react";
import type { FeedSection as Section, ItemSection, TrendItem, TrendResponse } from "@/lib/trending";
import { dealIsOver } from "@/lib/foodDeals";
import { splitByNew } from "@/lib/techNews";
import { getTechNewsDaily, getUfcReminders, setTechNewsDaily, setUfcReminders } from "@/lib/telegram";
import { IOS_EASE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import { DetailSheet, localTime } from "./DetailSheet";
import { TelegramSwitch } from "./TelegramSwitch";

// Trending > Movies, TV, Food deals, Tech and UFC: one list each from /api/trending, with filter chips
// (genre, channel, chain or topic), save and hide. My cards (CardsSection.tsx) shows its deals with the same rows. Saved and hidden items stay on this device.

const CACHE_KEY = "flowstate_trending_cache_v1";
export const SAVED_KEY = "flowstate_trending_saved_v1";
export const HIDDEN_KEY = "flowstate_trending_hidden_v1";
const STALE_MS: Record<Section, number> = {
  movies: 3 * 3600_000,
  tv: 3 * 3600_000,
  food: 3 * 3600_000,
  tech: 30 * 60_000,
  ufc: 3 * 3600_000,
};

const EMPTY_ICON: Record<ItemSection, LucideIcon> = { movies: Clapperboard, tv: Tv, food: UtensilsCrossed, cards: CreditCard, tech: Cpu, ufc: Swords };
const NOUN: Record<Section, string> = { movies: "movies", tv: "shows", food: "offers", tech: "stories", ufc: "events" };

type Cache = Partial<Record<Section, TrendResponse & { fetchedAt: number }>>;

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: not critical */
  }
}

export function ago(iso?: string): string {
  if (!iso) return "";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 0) return "";
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days < 7 ? `${days} d ago` : new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** "Today", "Tomorrow" or "In 5 days", for an event still to come. */
function until(iso?: string): string {
  if (!iso) return "";
  const start = new Date(iso);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(start) - day(new Date())) / 86_400_000);
  if (start.getTime() < Date.now()) return "On now";
  if (days <= 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

function shortDate(iso?: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** A food deal that has ended, also one kept from an earlier list or saved with the heart. */
function isOver(item: TrendItem, now: number): boolean {
  return item.section === "food" && dealIsOver(item, now);
}

export function FeedSection({
  section,
  refreshTick,
  onLoadingChange,
}: {
  section: Section;
  refreshTick: number;
  onLoadingChange: (loading: boolean) => void;
}) {
  const [cache, setCache] = useState<Cache>({});
  const [saved, setSaved] = useState<TrendItem[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [filter, setFilter] = useState<string>("all");
  const [loading, setLoading] = useState<Partial<Record<Section, boolean>>>({});
  const [error, setError] = useState<Partial<Record<Section, string>>>({});
  const [lastHidden, setLastHidden] = useState<TrendItem | null>(null);
  const [ready, setReady] = useState(false);
  const [opened, setOpened] = useState<TrendItem | null>(null);
  // The time used to drop food deals that have ended; moves on while the app stays open and when you come back to it.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setCache(readJson<Cache>(CACHE_KEY, {}));
      setSaved(readJson<TrendItem[]>(SAVED_KEY, []));
      setHidden(readJson<string[]>(HIDDEN_KEY, []));
      setReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const load = useCallback(async (which: Section, force = false) => {
    setLoading((l) => ({ ...l, [which]: true }));
    setError((e) => ({ ...e, [which]: undefined }));
    try {
      const res = await fetch(`/api/trending?section=${which}${force ? `&t=${Date.now()}` : ""}`);
      const data = (await res.json()) as TrendResponse & { error?: string };
      if (!res.ok || !Array.isArray(data.items)) throw new Error(data.error || "Couldn't load this list");
      setCache((current) => {
        const next = { ...current, [which]: { ...data, fetchedAt: Date.now() } };
        writeJson(CACHE_KEY, next);
        return next;
      });
    } catch (e) {
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      const message = offline ? "You're offline." : e instanceof Error ? e.message : "Couldn't load this list";
      setError((err) => ({ ...err, [which]: message }));
    } finally {
      setLoading((l) => ({ ...l, [which]: false }));
    }
  }, []);

  // New section: reset the filter, and load when there's nothing yet or the list is old.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setFilter("all");
      const entry = readJson<Cache>(CACHE_KEY, {})[section];
      if (!entry || Date.now() - entry.fetchedAt > STALE_MS[section]) void load(section);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [section, load]);

  const handledTick = useRef(refreshTick);
  useEffect(() => {
    if (refreshTick === handledTick.current) return;
    handledTick.current = refreshTick;
    void load(section, true);
  }, [refreshTick, section, load]);

  const isLoading = !!loading[section];
  useEffect(() => {
    onLoadingChange(isLoading);
  }, [isLoading, onLoadingChange]);

  useEffect(() => {
    if (!lastHidden) return;
    const timer = window.setTimeout(() => setLastHidden(null), 5000);
    return () => window.clearTimeout(timer);
  }, [lastHidden]);

  const entry = cache[section];
  const hiddenIds = useMemo(() => new Set(hidden), [hidden]);
  const savedIds = useMemo(() => new Set(saved.map((s) => s.id)), [saved]);
  const visible = useMemo(() => (entry?.items ?? []).filter((i) => !hiddenIds.has(i.id) && !isOver(i, now)), [entry, hiddenIds, now]);

  // Chips: the groups with at least two items, biggest first.
  const chips = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of visible) if (item.group) counts.set(item.group, (counts.get(item.group) ?? 0) + 1);
    return [...counts.entries()]
      .filter(([, n]) => n >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([g]) => g);
  }, [visible]);

  const shown = useMemo(() => {
    if (filter === "saved") return saved.filter((s) => s.section === section && !isOver(s, now));
    if (filter === "all") return visible;
    return visible.filter((i) => i.group === filter);
  }, [filter, now, saved, section, visible]);

  // Tech: what's new since yesterday, then the rest of the week. Every other list is one part.
  const parts = useMemo((): Array<{ title?: string; items: TrendItem[] }> => {
    if (section !== "tech" || filter === "saved") return [{ items: shown }];
    const { fresh, earlier } = splitByNew(shown, now);
    return [
      { title: "New since yesterday", items: fresh },
      { title: fresh.length ? "Earlier this week" : "Nothing big since yesterday. This week:", items: earlier },
    ].filter((part) => part.items.length > 0);
  }, [filter, now, section, shown]);

  const toggleSave = (item: TrendItem) => {
    setSaved((current) => {
      const next = current.some((s) => s.id === item.id) ? current.filter((s) => s.id !== item.id) : [item, ...current].slice(0, 300);
      writeJson(SAVED_KEY, next);
      return next;
    });
  };

  const hide = (item: TrendItem) => {
    setHidden((current) => {
      const next = [...current.filter((id) => id !== item.id), item.id].slice(-800);
      writeJson(HIDDEN_KEY, next);
      return next;
    });
    setLastHidden(item);
  };

  const undoHide = () => {
    if (!lastHidden) return;
    setHidden((current) => {
      const next = current.filter((id) => id !== lastHidden.id);
      writeJson(HIDDEN_KEY, next);
      return next;
    });
    setLastHidden(null);
  };

  const sectionError = error[section];
  const firstLoad = !entry && !sectionError;
  const Empty = EMPTY_ICON[section];

  return (
    <>
      <div className="space-y-3">
        {section === "ufc" && (
          <TelegramSwitch
            key="ufc"
            title="Telegram reminders"
            text="The day before each event, and 10 minutes before the first fight."
            label="Telegram reminders for UFC events"
            load={getUfcReminders}
            save={setUfcReminders}
          />
        )}
        {section === "tech" && (
          <TelegramSwitch
            key="tech"
            title="Top 3 on Telegram"
            text="One message each morning, about 8 AM. Never the same story twice."
            label="Daily top 3 tech news on Telegram"
            load={getTechNewsDaily}
            save={setTechNewsDaily}
          />
        )}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 pb-0.5">
          {["all", ...chips, "saved"].map((id) => {
            const active = filter === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                aria-pressed={active}
                className={cn(
                  "flex-shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full border text-[11px] font-semibold transition-colors",
                  active
                    ? "bg-pink-500/15 border-pink-500/40 text-pink-200"
                    : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white"
                )}
              >
                {id === "saved" && <Heart className="w-3 h-3" />}
                {id === "all" ? "All" : id === "saved" ? "Saved" : id}
              </button>
            );
          })}
        </div>

        {sectionError && (
          <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex items-center justify-between gap-2">
            <span>{entry ? `Showing the last list. ${sectionError}` : sectionError}</span>
            <button type="button" onClick={() => void load(section, true)} className="px-2.5 py-1 rounded-full bg-red-500/20 font-semibold flex-shrink-0">
              Try again
            </button>
          </div>
        )}

        {firstLoad || !ready ? (
          <div className="space-y-2" aria-label="Loading">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="relative h-[104px] rounded-2xl border border-neutral-800 fs-skeleton" style={{ opacity: 1 - i * 0.12 }} />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <div className="text-center py-14 px-6 rounded-3xl border border-dashed border-neutral-800">
            <Empty className="w-10 h-10 mx-auto text-neutral-700" />
            <p className="text-sm font-bold mt-3">
              {filter === "saved" ? `No saved ${NOUN[section]} yet` : isLoading ? "Loading…" : `No ${NOUN[section]} here right now`}
            </p>
            <p className="text-xs text-neutral-500 mt-1">
              {filter === "saved" ? "Tap the heart to keep one here." : "Try another filter, or check again later."}
            </p>
          </div>
        ) : (
          parts.map(({ title, items }) => (
            <React.Fragment key={title ?? "all"}>
              {title && <h2 className="pt-1 text-xs font-bold text-neutral-300">{title}</h2>}
              <ul className="space-y-2">
                <AnimatePresence initial={false}>
                  {items.map((item) => (
                    <FeedRow
                      key={item.id}
                      item={item}
                      saved={savedIds.has(item.id)}
                      canHide={filter !== "saved"}
                      onSave={() => toggleSave(item)}
                      onHide={() => hide(item)}
                      onOpen={() => setOpened(item)}
                    />
                  ))}
                </AnimatePresence>
              </ul>
            </React.Fragment>
          ))
        )}

        {entry && filter !== "saved" && (
          <p className="text-center text-[11px] text-neutral-600 pt-2">
            Updated {ago(entry.updatedAt)} · from {entry.source}
            {section === "food" && " · check the deal's page before you go"}
            <br />
            Press and hold an item for its full details
          </p>
        )}
      </div>

      <AnimatePresence>
        {lastHidden && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.2, ease: IOS_EASE }}
            className="fixed left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] z-30 flex items-center gap-3 pl-4 pr-2 py-2 rounded-full bg-neutral-800 border border-neutral-700 shadow-xl text-xs"
          >
            <span className="truncate max-w-[12rem]">Hid {lastHidden.title}</span>
            <button type="button" onClick={undoHide} className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-neutral-700 font-semibold">
              <Undo2 className="w-3.5 h-3.5" /> Undo
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {opened && (
          <DetailSheet
            key={opened.id}
            item={opened}
            saved={savedIds.has(opened.id)}
            onSave={() => toggleSave(opened)}
            onClose={() => setOpened(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

export function FeedRow({
  item,
  saved,
  canHide,
  onSave,
  onHide,
  onOpen,
}: {
  item: TrendItem;
  saved: boolean;
  canHide: boolean;
  onSave: () => void;
  onHide: () => void;
  onOpen: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const hold = useLongPress(onOpen);
  const Icon = EMPTY_ICON[item.section];
  const poster = item.section === "movies" || item.section === "tv";
  // News is read by its headline, so without a picture the text takes the whole row, and votes go on the small line.
  const news = item.section === "tech";
  const picture = !news || (!!item.image && !imgFailed);
  const meta =
    news
      ? [item.subtitle, ago(item.date), item.badge]
      : item.section === "movies"
      ? [item.group, item.date ? `Released ${shortDate(item.date)}` : undefined]
      : item.section === "tv"
      ? [item.note, item.date ? ago(item.date) : undefined]
      : item.section === "ufc"
      ? [item.date ? localTime(item.date) : undefined, until(item.date)]
      : [item.note];
  const linkClass =
    "px-2.5 py-1 rounded-full bg-neutral-800 hover:bg-neutral-700 text-[11px] font-semibold text-neutral-200 transition-colors";

  return (
    <motion.li
      layout="position"
      initial={false}
      exit={{ opacity: 0, height: 0, marginTop: 0 }}
      transition={{ duration: 0.2, ease: IOS_EASE }}
      {...hold.handlers}
      style={{ WebkitTouchCallout: "none" }}
      className={cn(
        "p-2.5 rounded-2xl bg-neutral-900/70 border border-neutral-800 select-none transition-transform duration-200",
        hold.pressing && "scale-[0.98] border-pink-500/40"
      )}
    >
      <div className="flex gap-3">
        {picture && <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${item.title}`}
          className={cn(
            "relative rounded-xl overflow-hidden flex-shrink-0 bg-gradient-to-br from-pink-600/30 via-rose-700/20 to-neutral-900",
            poster ? "w-16 h-24" : "w-24 h-[72px]"
          )}
        >
          {item.image && !imgFailed ? (
            // Pictures come from each source's own image server.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.image} alt="" loading="lazy" onError={() => setImgFailed(true)} className={cn("w-full h-full", item.section === "cards" ? "object-contain bg-white p-1" : "object-cover")} />
          ) : (
            <Icon className="w-6 h-6 text-white/50 absolute inset-0 m-auto" />
          )}
          {item.badge && poster && (
            <span className="absolute left-1 top-1 px-1.5 py-px rounded-md bg-black/70 text-[10px] font-bold text-white">{item.badge}</span>
          )}
        </a>}

        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-2">
            <p className={cn("flex-1 min-w-0 text-sm font-bold", news ? "line-clamp-4" : "line-clamp-2")}>{item.title}</p>
            {item.badge && !poster && !news && (
              <span className="flex-shrink-0 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-300">
                {item.badge}
              </span>
            )}
          </div>
          {item.subtitle && !news && <p className="text-xs text-neutral-400 truncate mt-0.5">{item.subtitle}</p>}
          {meta.some(Boolean) && (
            <p className="text-[10px] text-neutral-500 mt-0.5 line-clamp-2">{meta.filter(Boolean).join(" · ")}</p>
          )}
          {item.summary && item.section !== "food" && item.section !== "cards" && (
            <p className="text-[11px] text-neutral-400 mt-1 line-clamp-2">{item.summary}</p>
          )}
        </div>

        <div className="flex flex-col items-center gap-1 flex-shrink-0 -mr-1">
          <button
            type="button"
            onClick={onSave}
            aria-pressed={saved}
            aria-label={saved ? `Remove ${item.title} from saved` : `Save ${item.title}`}
            className={cn("w-9 h-9 rounded-full flex items-center justify-center", saved ? "text-pink-400" : "text-neutral-500 hover:text-white")}
          >
            <Heart className={cn("w-[18px] h-[18px]", saved && "fill-current")} />
          </button>
          {canHide && (
            <button
              type="button"
              onClick={onHide}
              aria-label={`Hide ${item.title}`}
              className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-600 hover:text-white"
            >
              <EyeOff className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {item.links && item.links.length > 0 && (
        <div className={cn("flex flex-wrap items-center gap-1.5 mt-2", !picture ? "" : poster ? "pl-[76px]" : "pl-[108px]")}>
          {item.links.map((link) => (
            <a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer" className={linkClass}>
              {link.label}
            </a>
          ))}
        </div>
      )}
    </motion.li>
  );
}

/**
 * Press and hold (about half a second) opens the full details. A long press on a phone
 * also fires the browser's own menu and, on release, a click on the link under the
 * finger; both are swallowed so only the details open. Right-click does the same on a computer.
 */
function useLongPress(onLongPress: () => void) {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const [pressing, setPressing] = useState(false);

  const cancel = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
    setPressing(false);
  }, []);

  useEffect(() => cancel, [cancel]);

  const fire = useCallback(() => {
    cancel();
    fired.current = true;
    navigator.vibrate?.(10);
    onLongPress();
  }, [cancel, onLongPress]);

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      // The heart and hide buttons keep their own tap.
      if ((e.target as HTMLElement).closest("button")) return;
      fired.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      setPressing(true);
      timer.current = window.setTimeout(fire, 480);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!start.current) return;
      if (Math.abs(e.clientX - start.current.x) > 10 || Math.abs(e.clientY - start.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      if (!fired.current) fire();
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (fired.current) {
        e.preventDefault();
        e.stopPropagation();
        fired.current = false;
      }
    },
  };

  return { handlers, pressing };
}
