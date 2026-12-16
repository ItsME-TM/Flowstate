"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { EyeOff, Heart, Music2, Pause, Play, RefreshCw, Sparkles, Undo2 } from "lucide-react";
import { AppSwitcher } from "@/components/AppSwitcher";
import type { AppView } from "@/lib/subApps";
import { spotifyLink, youtubeLink, type Song, type SongMood, type SongTab, type SongsResponse } from "@/lib/songs";
import { IOS_EASE } from "@/lib/animations";
import { cn } from "@/lib/utils";

// New Songs: two tabs, New English and New Sinhala, filled by /api/songs (Apple Music, no rap,
// picked for melodic pop, country/acoustic and lofi). Tap play for a 30-second preview, or open the
// song on YouTube, Spotify or Apple Music. Saved and hidden songs are kept on this device.

type Filter = "all" | Exclude<SongMood, "sinhala"> | "trending" | "saved";

const CACHE_KEY = "flowstate_songs_cache_v1";
const SAVED_KEY = "flowstate_songs_saved_v1";
const HIDDEN_KEY = "flowstate_songs_hidden_v1";
// Ask the server again after this long; it refreshes its own list every few hours.
const STALE_MS = 60 * 60 * 1000;

const TABS: Array<{ id: SongTab; label: string }> = [
  { id: "english", label: "New English" },
  { id: "sinhala", label: "New Sinhala" },
];

const FILTERS: Record<SongTab, Array<{ id: Filter; label: string }>> = {
  english: [
    { id: "all", label: "All" },
    { id: "pop", label: "Pop & dance" },
    { id: "country", label: "Country & acoustic" },
    { id: "lofi", label: "Lofi" },
    { id: "trending", label: "Trending" },
    { id: "saved", label: "Saved" },
  ],
  sinhala: [
    { id: "all", label: "All" },
    { id: "trending", label: "Trending in Sri Lanka" },
    { id: "saved", label: "Saved" },
  ],
};

const MOOD_LABEL: Record<SongMood, string> = {
  pop: "Pop",
  country: "Country",
  lofi: "Lofi",
  sinhala: "Sinhala",
};

type Cache = Partial<Record<SongTab, SongsResponse & { fetchedAt: number }>>;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: not critical */
  }
}

function releasedLabel(releaseDate: string): string {
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((todayUtc - new Date(`${releaseDate}T00:00:00Z`).getTime()) / 86_400_000);
  if (days <= 0) return "Out today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "Last week";
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return new Date(`${releaseDate}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function updatedLabel(iso?: string): string {
  if (!iso) return "";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 2) return "Updated just now";
  if (mins < 60) return `Updated ${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `Updated ${hours} h ago` : `Updated ${Math.round(hours / 24)} d ago`;
}

export function SongsApp({ onSwitchApp }: { onSwitchApp: (view: AppView) => void }) {
  const [tab, setTab] = useState<SongTab>("english");
  const [filter, setFilter] = useState<Filter>("all");
  const [cache, setCache] = useState<Cache>({});
  const [saved, setSaved] = useState<Song[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [loading, setLoading] = useState<Partial<Record<SongTab, boolean>>>({});
  const [error, setError] = useState<Partial<Record<SongTab, string>>>({});
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [lastHidden, setLastHidden] = useState<Song | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  // Saved answers, so the list shows straight away (and offline).
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setCache(readJson<Cache>(CACHE_KEY, {}));
      setSaved(readJson<Song[]>(SAVED_KEY, []));
      setHidden(readJson<string[]>(HIDDEN_KEY, []));
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const load = useCallback(async (which: SongTab, force = false) => {
    setLoading((l) => ({ ...l, [which]: true }));
    setError((e) => ({ ...e, [which]: undefined }));
    try {
      const res = await fetch(`/api/songs?tab=${which}${force ? `&t=${Date.now()}` : ""}`);
      const data = (await res.json()) as SongsResponse & { error?: string };
      if (!res.ok || !Array.isArray(data.songs)) throw new Error(data.error || "Couldn't load songs");
      setCache((current) => {
        const next = { ...current, [which]: { ...data, fetchedAt: Date.now() } };
        writeJson(CACHE_KEY, next);
        return next;
      });
    } catch (e) {
      setError((err) => ({ ...err, [which]: e instanceof Error ? e.message : "Couldn't load songs" }));
    } finally {
      setLoading((l) => ({ ...l, [which]: false }));
    }
  }, []);

  // Load the open tab when it has nothing yet or its list is old.
  useEffect(() => {
    const entry = readJson<Cache>(CACHE_KEY, {})[tab];
    if (!entry || Date.now() - entry.fetchedAt > STALE_MS) void load(tab);
  }, [tab, load]);

  // One preview at a time; stop when leaving the app.
  useEffect(() => {
    const audio = new Audio();
    audio.preload = "none";
    const onEnd = () => setPlayingId(null);
    audio.addEventListener("ended", onEnd);
    audio.addEventListener("error", onEnd);
    audioRef.current = audio;
    return () => {
      audio.pause();
      audio.removeEventListener("ended", onEnd);
      audio.removeEventListener("error", onEnd);
      audioRef.current = null;
    };
  }, []);

  const togglePlay = (song: Song) => {
    const audio = audioRef.current;
    if (!audio || !song.previewUrl) return;
    if (playingId === song.id) {
      audio.pause();
      setPlayingId(null);
      return;
    }
    audio.src = song.previewUrl;
    setPlayingId(song.id);
    audio.play().catch(() => setPlayingId(null));
  };

  const savedIds = useMemo(() => new Set(saved.map((s) => s.id)), [saved]);
  const hiddenIds = useMemo(() => new Set(hidden), [hidden]);

  const toggleSave = (song: Song) => {
    setSaved((current) => {
      const next = current.some((s) => s.id === song.id)
        ? current.filter((s) => s.id !== song.id)
        : [{ ...song, tab }, ...current];
      writeJson(SAVED_KEY, next);
      return next;
    });
  };

  const hide = (song: Song) => {
    if (playingId === song.id) {
      audioRef.current?.pause();
      setPlayingId(null);
    }
    setHidden((current) => {
      const next = [...current.filter((id) => id !== song.id), song.id].slice(-500);
      writeJson(HIDDEN_KEY, next);
      return next;
    });
    setLastHidden(song);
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

  useEffect(() => {
    if (!lastHidden) return;
    const timer = window.setTimeout(() => setLastHidden(null), 5000);
    return () => window.clearTimeout(timer);
  }, [lastHidden]);

  const entry = cache[tab];
  const shown = useMemo(() => {
    if (filter === "saved") return saved.filter((s) => s.tab === tab);
    const list = (entry?.songs ?? []).filter((s) => !hiddenIds.has(s.id));
    if (filter === "all") return list;
    if (filter === "trending") return list.filter((s) => s.trending);
    return list.filter((s) => s.mood === filter);
  }, [entry, filter, saved, tab, hiddenIds]);

  const switchTab = (next: SongTab) => {
    if (next === tab) return;
    setTab(next);
    setFilter("all");
    mainRef.current?.scrollTo({ top: 0 });
  };

  const isLoading = !!loading[tab];
  const tabError = error[tab];
  // Show placeholders until the first list arrives (or fails), not an empty message.
  const firstLoad = !entry && !tabError;

  return (
    <div className="fixed inset-0 w-full flex flex-col bg-neutral-950 text-white overflow-hidden">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(236,72,153,0.12),transparent_55%)]" />

      <header className="relative flex-shrink-0 flex items-center justify-between gap-2 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:pt-4 pb-3 max-w-5xl mx-auto w-full border-b border-neutral-900">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-pink-500 via-rose-500 to-orange-500 flex items-center justify-center flex-shrink-0 shadow-lg shadow-pink-500/20">
            <Music2 className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm lg:text-lg font-extrabold tracking-tight truncate">New Songs</h1>
            <p className="text-[10px] lg:text-xs text-neutral-400 truncate">
              Fresh melodic pop, country, lofi and Sinhala · no rap
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={() => void load(tab, true)}
            disabled={isLoading}
            aria-label="Check for new songs"
            className="w-9 h-9 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-300 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={cn("w-4 h-4", isLoading && "animate-spin")} />
          </button>
          <AppSwitcher current="songs" onSelect={onSwitchApp} />
        </div>
      </header>

      <main ref={mainRef} className="relative flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
        <div className="max-w-3xl mx-auto w-full px-4 lg:px-8 pt-4 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)] space-y-3">
          {/* Tabs */}
          <div role="tablist" aria-label="Language" className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-900 border border-neutral-800">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => switchTab(t.id)}
                className={cn(
                  "py-2.5 rounded-lg text-xs font-bold transition-colors",
                  tab === t.id ? "bg-gradient-to-r from-pink-600 to-rose-600 text-white" : "text-neutral-400 hover:text-white"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Filters */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 pb-0.5">
            {FILTERS[tab].map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  aria-pressed={active}
                  className={cn(
                    "flex-shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full border text-[11px] font-semibold transition-colors",
                    active
                      ? "bg-pink-500/15 border-pink-500/40 text-pink-200"
                      : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white"
                  )}
                >
                  {f.id === "saved" && <Heart className="w-3 h-3" />}
                  {f.id === "trending" && <Sparkles className="w-3 h-3" />}
                  {f.label}
                </button>
              );
            })}
          </div>

          {tabError && (
            <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex items-center justify-between gap-2">
              <span>{entry ? `Showing the last list. ${tabError}` : tabError}</span>
              <button type="button" onClick={() => void load(tab, true)} className="px-2.5 py-1 rounded-full bg-red-500/20 font-semibold flex-shrink-0">
                Try again
              </button>
            </div>
          )}

          {firstLoad ? (
            <div className="space-y-2" aria-label="Loading songs">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-[76px] rounded-2xl bg-neutral-900/70 border border-neutral-800 animate-pulse" />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <div className="text-center py-14 px-6 rounded-3xl border border-dashed border-neutral-800">
              <Music2 className="w-10 h-10 mx-auto text-neutral-700" />
              <p className="text-sm font-bold mt-3">
                {filter === "saved"
                  ? "No saved songs yet"
                  : isLoading
                  ? "Looking for new songs…"
                  : "Nothing new here right now"}
              </p>
              <p className="text-xs text-neutral-500 mt-1">
                {filter === "saved" ? "Tap the heart on a song to keep it here." : "Try another filter, or check again later."}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              <AnimatePresence initial={false}>
                {shown.map((song) => (
                  <SongRow
                    key={song.id}
                    song={song}
                    playing={playingId === song.id}
                    saved={savedIds.has(song.id)}
                    canHide={filter !== "saved"}
                    onPlay={() => togglePlay(song)}
                    onSave={() => toggleSave(song)}
                    onHide={() => hide(song)}
                  />
                ))}
              </AnimatePresence>
            </ul>
          )}

          {entry && filter !== "saved" && (
            <p className="text-center text-[11px] text-neutral-600 pt-2">
              {updatedLabel(entry.updatedAt)} · from Apple Music · previews are 30 seconds
            </p>
          )}
        </div>
      </main>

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
    </div>
  );
}

function SongRow({
  song,
  playing,
  saved,
  canHide,
  onPlay,
  onSave,
  onHide,
}: {
  song: Song;
  playing: boolean;
  saved: boolean;
  canHide: boolean;
  onPlay: () => void;
  onSave: () => void;
  onHide: () => void;
}) {
  const [artFailed, setArtFailed] = useState(false);
  const linkClass =
    "px-2.5 py-1 rounded-full bg-neutral-800 hover:bg-neutral-700 text-[11px] font-semibold text-neutral-200 transition-colors";
  return (
    <motion.li
      layout="position"
      initial={false}
      exit={{ opacity: 0, height: 0, marginTop: 0 }}
      transition={{ duration: 0.2, ease: IOS_EASE }}
      className={cn(
        "p-2.5 rounded-2xl bg-neutral-900/70 border transition-colors",
        playing ? "border-pink-500/50" : "border-neutral-800"
      )}
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onPlay}
          disabled={!song.previewUrl}
          aria-label={song.previewUrl ? (playing ? `Pause ${song.title}` : `Play a preview of ${song.title}`) : "No preview"}
          className="relative w-14 h-14 rounded-xl overflow-hidden flex-shrink-0 bg-gradient-to-br from-pink-600/40 via-rose-700/30 to-neutral-900 disabled:cursor-default"
        >
          {song.artwork && !artFailed ? (
            // Apple's cover art (small, from Apple's image server).
            // eslint-disable-next-line @next/next/no-img-element
            <img src={song.artwork} alt="" loading="lazy" onError={() => setArtFailed(true)} className="w-full h-full object-cover" />
          ) : (
            <Music2 className="w-6 h-6 text-white/60 absolute inset-0 m-auto" />
          )}
          {song.previewUrl && (
            <span className={cn("absolute inset-0 flex items-center justify-center transition-colors", playing ? "bg-black/50" : "bg-black/25")}>
              {playing ? <Pause className="w-6 h-6 text-white fill-current" /> : <Play className="w-6 h-6 text-white fill-current" />}
            </span>
          )}
        </button>

        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold truncate">{song.title}</p>
          <p className="text-xs text-neutral-400 truncate">{song.artist}</p>
          <div className="flex items-center gap-1.5 mt-1 text-[10px] text-neutral-500">
            <span>{releasedLabel(song.releaseDate)}</span>
            {song.mood !== "sinhala" && <span className="px-1.5 py-px rounded-full bg-neutral-800 text-neutral-300">{MOOD_LABEL[song.mood]}</span>}
            {song.trending && <span className="px-1.5 py-px rounded-full bg-pink-500/15 text-pink-300">Trending</span>}
          </div>
        </div>

        <div className="flex flex-col items-center gap-1 flex-shrink-0">
          <button
            type="button"
            onClick={onSave}
            aria-pressed={saved}
            aria-label={saved ? `Remove ${song.title} from saved` : `Save ${song.title}`}
            className={cn("w-9 h-9 rounded-full flex items-center justify-center", saved ? "text-pink-400" : "text-neutral-500 hover:text-white")}
          >
            <Heart className={cn("w-[18px] h-[18px]", saved && "fill-current")} />
          </button>
          {canHide && (
            <button
              type="button"
              onClick={onHide}
              aria-label={`Hide ${song.title}`}
              className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-600 hover:text-white"
            >
              <EyeOff className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 mt-2 pl-[68px]">
        <a href={youtubeLink(song)} target="_blank" rel="noopener noreferrer" className={linkClass}>
          YouTube
        </a>
        <a href={spotifyLink(song)} target="_blank" rel="noopener noreferrer" className={linkClass}>
          Spotify
        </a>
        {song.appleUrl && (
          <a href={song.appleUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
            Apple Music
          </a>
        )}
        {!song.previewUrl && <span className="text-[10px] text-neutral-600">No preview</span>}
      </div>
    </motion.li>
  );
}
