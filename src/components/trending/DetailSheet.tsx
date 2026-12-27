"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ExternalLink, Heart, X } from "lucide-react";
import type { DetailFact, TrendDetails, TrendItem } from "@/lib/trending";
import { SPRING_SHEET } from "@/lib/animations";
import { Portal } from "@/components/Portal";
import { cn } from "@/lib/utils";
import { LikeBurst } from "@/components/shared/Effects";

// Details already read this session, so opening an item again is instant.
const memo = new Map<string, TrendDetails>();

function itemFacts(item: TrendItem): DetailFact[] {
  if (item.section === "food" || item.section === "cards") {
    return [
      ...(item.badge ? [{ label: "Deal", value: item.badge }] : []),
      ...(item.subtitle ? [{ label: "From", value: item.subtitle }] : []),
      ...(item.note ? [{ label: "Valid", value: item.note }] : []),
    ];
  }
  if (item.section === "tech") {
    const when = item.date ? new Date(item.date).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : undefined;
    return [
      ...(item.subtitle ? [{ label: "From", value: item.subtitle }] : []),
      ...(when ? [{ label: "Published", value: when }] : []),
    ];
  }
  if (item.section === "ufc") {
    return [
      ...(item.times ?? []).map((t) => ({ label: t.label, value: localTime(t.at) })),
      ...(item.subtitle ? [{ label: "Where", value: item.subtitle }] : []),
    ];
  }
  return [];
}

/** A UFC start time in the reader's own time zone, e.g. "Sun 17 Jan, 5:30 am". */
export function localTime(at: string): string {
  return new Date(at).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
}

export function DetailSheet({
  item,
  saved,
  onSave,
  onClose,
}: {
  item: TrendItem;
  saved: boolean;
  onSave: () => void;
  onClose: () => void;
}) {
  const [details, setDetails] = useState<TrendDetails | null>(() => memo.get(item.id) ?? null);
  const [failed, setFailed] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    if (memo.has(item.id)) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ section: item.section, id: item.id, ...(item.url ? { url: item.url } : {}) });
    if (item.section === "ufc") query.set("tz", Intl.DateTimeFormat().resolvedOptions().timeZone);
    fetch(`/api/trending/details?${query.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        const data = (await res.json()) as TrendDetails & { error?: string };
        if (!res.ok || !Array.isArray(data.paragraphs)) throw new Error(data.error);
        memo.set(item.id, data);
        setDetails(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [item]);

  // Escape closes; the page behind stays still while the sheet is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      html.style.overflow = before;
    };
  }, [onClose]);

  const poster = item.section === "movies" || item.section === "tv";
  const facts = [...itemFacts(item), ...(details?.facts ?? [])];
  const paragraphs = details?.paragraphs.length ? details.paragraphs : item.summary ? [item.summary] : [];
  const loading = !details && !failed;

  return (
    <Portal>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:p-6"
        onClick={onClose}
      >
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={SPRING_SHEET}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label={item.title}
          className="w-full max-w-lg max-h-full flex flex-col rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-1 flex-shrink-0">
            <div className="w-10 h-1 rounded-full bg-neutral-700 mx-auto absolute left-1/2 -translate-x-1/2 top-2 sm:hidden" />
            <button
              type="button"
              onClick={onSave}
              aria-pressed={saved}
              aria-label={saved ? "Remove from saved" : "Save"}
              className={cn("p-2 rounded-full hover:bg-neutral-800", saved ? "text-pink-400" : "text-neutral-400")}
            >
              <LikeBurst active={saved} sparkClassName="bg-pink-400">
                <Heart className={cn("w-4 h-4 transition-colors", saved && "fill-current")} />
              </LikeBurst>
            </button>
            <button type="button" onClick={onClose} className="p-2 rounded-full text-neutral-400 hover:bg-neutral-800" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)]">
            <AnimatePresence mode="wait" initial={false}>
              {loading ? (
                <motion.div
                  key="skeleton"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  aria-busy="true"
                  aria-label="Loading the full details"
                >
                  <DetailSkeleton poster={poster} />
                </motion.div>
              ) : (
                <motion.div
                  key="content"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: "easeOut" }}
                >
                  <div className={cn(poster ? "flex gap-4" : "space-y-3")}>
                    {item.image && !imgFailed && (
                      <div
                        className={cn(
                          "relative rounded-2xl overflow-hidden border border-neutral-800 flex-shrink-0 bg-neutral-800",
                          poster ? "w-28 aspect-[2/3]" : "w-full h-48",
                          !imgLoaded && "fs-skeleton"
                        )}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.image}
                          alt=""
                          onLoad={() => setImgLoaded(true)}
                          onError={() => setImgFailed(true)}
                          className={cn(
                            "absolute inset-0 w-full h-full",
                            item.section === "cards" ? "object-contain bg-white p-4" : "object-cover",
                            imgLoaded ? "fs-reveal" : "opacity-0"
                          )}
                        />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h2 className="text-lg font-extrabold leading-snug text-white">{item.title}</h2>
                      {item.subtitle && item.section !== "food" && item.section !== "cards" && item.section !== "tech" && (
                        <p className="text-xs text-neutral-400 mt-1">{item.subtitle}</p>
                      )}
                      {item.badge && (
                        <span className="inline-block mt-2 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-300">
                          {item.badge}
                        </span>
                      )}
                    </div>
                  </div>

                  {facts.length > 0 && (
                    <dl className="mt-4 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1.5 text-xs">
                      {facts.map((f) => (
                        <React.Fragment key={`${f.label}-${f.value}`}>
                          <dt className="text-neutral-500">{f.label}</dt>
                          <dd className="text-neutral-200">{f.value}</dd>
                        </React.Fragment>
                      ))}
                    </dl>
                  )}

                  <div className="mt-4 space-y-3 text-sm leading-relaxed text-neutral-300">
                    {paragraphs.map((p, i) =>
                      p.startsWith("## ") ? (
                        <h3 key={i} className="pt-1 text-sm font-bold text-white">
                          {p.slice(3)}
                        </h3>
                      ) : (
                        <p key={i}>{p}</p>
                      )
                    )}
                    {failed && (
                      <p className="text-xs text-neutral-500">I couldn&apos;t read the full details just now. The page below has them.</p>
                    )}
                  </div>

                  {details?.people && details.people.length > 0 && (
                    <div className="mt-5">
                      <p className="text-xs font-bold text-white mb-2">Cast</p>
                      <div className="flex flex-wrap gap-1.5">
                        {details.people.map((person) => (
                          <span key={person} className="px-2.5 py-1 rounded-full bg-neutral-800 text-[11px] text-neutral-300">
                            {person}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="mt-5 flex flex-wrap gap-2">
                    {(item.links ?? []).map((link) => (
                      <a
                        key={link.label}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-xs font-semibold text-neutral-100"
                      >
                        {link.label}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ))}
                  </div>
                  {details?.source && <p className="mt-4 text-[11px] text-neutral-600">Details from {details.source}</p>}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
}

/** The sheet's shape in grey while the details load, so nothing jumps in half-filled. */
function DetailSkeleton({ poster }: { poster: boolean }) {
  const bar = "rounded bg-neutral-800 animate-pulse";
  return (
    <div>
      <div className={cn(poster ? "flex gap-4" : "space-y-3")}>
        <div className={cn("rounded-2xl bg-neutral-800 animate-pulse flex-shrink-0", poster ? "w-28 aspect-[2/3]" : "w-full h-48")} />
        <div className="min-w-0 flex-1 space-y-2 pt-1">
          <div className={cn(bar, "h-5 w-4/5")} />
          <div className={cn(bar, "h-5 w-1/2")} />
          <div className={cn(bar, "h-3 w-2/5 mt-3")} />
          <div className="h-5 w-14 rounded-full bg-neutral-800 animate-pulse mt-3" />
        </div>
      </div>
      <div className="mt-5 grid grid-cols-[4rem,1fr] gap-x-3 gap-y-2">
        {[70, 55, 80, 45].map((w, i) => (
          <React.Fragment key={i}>
            <div className={cn(bar, "h-3")} />
            <div className={cn(bar, "h-3")} style={{ width: `${w}%` }} />
          </React.Fragment>
        ))}
      </div>
      <div className="mt-5 space-y-2">
        {[96, 100, 88, 100, 92, 64].map((w, i) => (
          <div key={i} className={cn(bar, "h-3")} style={{ width: `${w}%` }} />
        ))}
      </div>
      <div className="mt-4 space-y-2">
        {[100, 90, 72].map((w, i) => (
          <div key={i} className={cn(bar, "h-3")} style={{ width: `${w}%` }} />
        ))}
      </div>
      <div className="mt-5 flex gap-2">
        <div className="h-7 w-20 rounded-full bg-neutral-800 animate-pulse" />
        <div className="h-7 w-28 rounded-full bg-neutral-800 animate-pulse" />
      </div>
    </div>
  );
}
