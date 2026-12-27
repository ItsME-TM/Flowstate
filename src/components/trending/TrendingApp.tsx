"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Clapperboard, CreditCard, Cpu, Music2, RefreshCw, Swords, TrendingUp, Tv, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { AppSwitcher } from "@/components/AppSwitcher";
import { MusicSection } from "@/components/songs/MusicSection";
import { CardsSection } from "@/components/trending/CardsSection";
import { FeedSection } from "@/components/trending/FeedSection";
import type { TrendSection } from "@/lib/trending";
import type { AppView } from "@/lib/subApps";
import { cn } from "@/lib/utils";

// Trending: seven tabs of what's new. Music keeps the New English / New Sinhala song lists;
// Movies, TV, Food deals (Sri Lanka), Tech and UFC come from /api/trending; My cards shows today's bank card offers for the
// cards the user picked.

const SECTION_KEY = "flowstate_trending_section";

const SECTIONS: Array<{ id: TrendSection; label: string; icon: LucideIcon; blurb: string }> = [
  { id: "music", label: "Music", icon: Music2, blurb: "New English and Sinhala songs · no rap" },
  { id: "movies", label: "Movies", icon: Clapperboard, blurb: "Top movies right now, with trailers" },
  { id: "tv", label: "TV", icon: Tv, blurb: "Shows with new episodes this week" },
  { id: "food", label: "Food", icon: UtensilsCrossed, blurb: "Restaurant card offers in Sri Lanka" },
  { id: "cards", label: "Cards", icon: CreditCard, blurb: "Today's deals for your bank cards" },
  { id: "tech", label: "Tech", icon: Cpu, blurb: "AI, coding tools and dev news, best first" },
  { id: "ufc", label: "UFC", icon: Swords, blurb: "Upcoming UFC events and fight cards" },
];

function isSection(value: unknown): value is TrendSection {
  return SECTIONS.some((s) => s.id === value);
}

export function TrendingApp({ onSwitchApp }: { onSwitchApp: (view: AppView) => void }) {
  const [section, setSection] = useState<TrendSection>("music");
  const [ticks, setTicks] = useState<Record<TrendSection, number>>({ music: 0, movies: 0, tv: 0, food: 0, cards: 0, tech: 0, ufc: 0 });
  const [loading, setLoading] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = localStorage.getItem(SECTION_KEY);
        if (isSection(saved)) setSection(saved);
      } catch {
        /* ignore */
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const scrollTop = useCallback(() => mainRef.current?.scrollTo({ top: 0 }), []);

  const pick = (id: TrendSection) => {
    if (id === section) {
      scrollTop();
      return;
    }
    setSection(id);
    setLoading(false);
    scrollTop();
    try {
      localStorage.setItem(SECTION_KEY, id);
    } catch {
      /* ignore */
    }
  };

  const refresh = () => setTicks((t) => ({ ...t, [section]: t[section] + 1 }));
  const onLoadingChange = useCallback((value: boolean) => setLoading(value), []);
  const active = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];

  return (
    <div className="fixed inset-0 w-full flex flex-col bg-neutral-950 text-white overflow-hidden">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(236,72,153,0.12),transparent_55%)]" />

      <header className="relative flex-shrink-0 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:pt-4 pb-2 max-w-5xl mx-auto w-full border-b border-neutral-900">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-pink-500 via-rose-500 to-orange-500 flex items-center justify-center flex-shrink-0 shadow-lg shadow-pink-500/20">
              <TrendingUp className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm lg:text-lg font-extrabold tracking-tight truncate">Trending</h1>
              <p className="text-[10px] lg:text-xs text-neutral-400 truncate">{active.blurb}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={refresh}
              disabled={loading}
              aria-label={`Check for new ${active.label.toLowerCase()}`}
              className="w-9 h-9 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-300 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
            </button>
            <AppSwitcher current="songs" onSelect={onSwitchApp} />
          </div>
        </div>

        <nav className="grid grid-cols-7 gap-1 mt-3 max-w-3xl mx-auto" aria-label="Trending sections">
          {SECTIONS.map(({ id, label, icon: Icon }) => {
            const on = id === section;
            return (
              <button
                key={id}
                type="button"
                onClick={() => pick(id)}
                aria-pressed={on}
                className={cn(
                  "flex flex-col items-center gap-1 py-1.5 rounded-xl text-[10px] sm:text-[11px] font-semibold transition-colors",
                  on ? "bg-pink-500/15 text-pink-200" : "text-neutral-500 hover:text-white"
                )}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span className="truncate max-w-full px-0.5">{label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <main ref={mainRef} className="relative flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
        <div className="max-w-3xl mx-auto w-full px-4 lg:px-8 pt-4 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]">
          {section === "music" ? (
            <MusicSection refreshTick={ticks.music} onLoadingChange={onLoadingChange} onScrollTop={scrollTop} />
          ) : section === "cards" ? (
            <CardsSection refreshTick={ticks.cards} onLoadingChange={onLoadingChange} />
          ) : (
            <FeedSection key={section} section={section} refreshTick={ticks[section]} onLoadingChange={onLoadingChange} />
          )}
        </div>
      </main>
    </div>
  );
}
