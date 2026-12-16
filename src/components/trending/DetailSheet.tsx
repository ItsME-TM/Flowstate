"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ExternalLink, Heart, X } from "lucide-react";
import type { DetailFact, TrendDetails, TrendItem } from "@/lib/trending";
import { SPRING_SHEET } from "@/lib/animations";
import { Portal } from "@/components/Portal";
import { cn } from "@/lib/utils";

// Details already read this session, so opening an item again is instant.
const memo = new Map<string, TrendDetails>();

function itemFacts(item: TrendItem): DetailFact[] {
  if (item.section === "food") {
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
  return [];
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

  useEffect(() => {
    if (memo.has(item.id)) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ section: item.section, id: item.id, ...(item.url ? { url: item.url } : {}) });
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
              <Heart className={cn("w-4 h-4", saved && "fill-current")} />
            </button>
            <button type="button" onClick={onClose} className="p-2 rounded-full text-neutral-400 hover:bg-neutral-800" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)]">
            <div className={cn(poster ? "flex gap-4" : "space-y-3")}>
              {item.image && !imgFailed && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.image}
                  alt=""
                  onError={() => setImgFailed(true)}
                  className={cn(
                    "rounded-2xl object-cover border border-neutral-800 flex-shrink-0",
                    poster ? "w-28 aspect-[2/3]" : "w-full max-h-56"
                  )}
                />
              )}
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-extrabold leading-snug text-white">{item.title}</h2>
                {item.subtitle && item.section !== "food" && item.section !== "tech" && (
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
              {loading && (
                <div className="space-y-2" aria-label="Loading the full details">
                  {[92, 100, 84, 96, 60].map((w, i) => (
                    <div key={i} className="h-3 rounded bg-neutral-800 animate-pulse" style={{ width: `${w}%` }} />
                  ))}
                </div>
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
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
}
