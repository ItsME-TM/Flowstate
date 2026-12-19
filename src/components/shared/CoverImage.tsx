"use client";

import React, { useEffect, useState } from "react";
import type { CoverLookup, CoverStore } from "@/lib/coverCache";
import { cn } from "@/lib/utils";

export function coverInitials(title: string): string {
  return (
    title
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?"
  );
}

// ---------------------------------------------------------------------------
// Cover image: shows the copy saved on this device when there is one. Otherwise walks the
// cover's URL list (best quality first) until one loads, and (on cards) saves a copy of it.
// ---------------------------------------------------------------------------

function CoverPlaceholder({
  title,
  className,
  tint,
}: {
  title: string;
  className?: string;
  tint: string;
}) {
  return (
    <div className={cn("flex items-center justify-center bg-gradient-to-br", tint, className)}>
      <span className="text-2xl font-extrabold text-white/70 tracking-tight">{coverInitials(title)}</span>
    </div>
  );
}

export function CoverImage({
  store,
  title,
  urls,
  className,
  saveCopy = false,
  placeholderTint = "from-violet-600/40 via-indigo-700/30 to-neutral-900",
}: {
  /** Which list's saved covers to use (games or books). */
  store: CoverStore;
  title: string;
  urls?: string[];
  className?: string;
  /** Save a copy on this device once it loads (cards only; picker thumbnails aren't kept). */
  saveCopy?: boolean;
  /** Gradient classes behind the initials when there is no cover. */
  placeholderTint?: string;
}) {
  const [index, setIndex] = useState(0);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [saved, setSaved] = useState<CoverLookup>(() => store.lookupCoverNow(urls));
  const urlsKey = urls?.join("|") ?? "";
  const startsOnWeb = saved.kind === "web";

  useEffect(() => {
    if (!urlsKey || startsOnWeb) return;
    let cancelled = false;
    let opened: string | null = null;
    store.openSavedCover(urlsKey.split("|")).then((copy) => {
      if (cancelled) {
        if (copy) store.releaseCover(copy.url);
        return;
      }
      if (copy) {
        opened = copy.url;
        setSaved({ kind: "saved", url: copy.url, objectUrl: copy.objectUrl });
      } else {
        setSaved({ kind: "web" });
      }
    });
    return () => {
      cancelled = true;
      if (opened) store.releaseCover(opened);
    };
  }, [urlsKey, startsOnWeb, store]);

  if (saved.kind === "saved") {
    // A copy on this device opens almost at once, so it only gets the soft fade, no skeleton.
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a blob: URL of the copy saved on this device
      <img
        src={saved.objectUrl}
        alt={`${title} cover`}
        decoding="async"
        onError={() => {
          void store.dropSavedCover(saved.url);
          setSaved({ kind: "web" });
        }}
        className={cn("object-cover bg-neutral-900 fs-reveal", className)}
      />
    );
  }

  // Still checking this device for a saved copy (a few milliseconds): keep the space plain.
  if (saved.kind === "unknown") return <div className={cn("bg-neutral-900", className)} />;

  const url = urls?.[index];
  if (!url) return <CoverPlaceholder title={title} className={className} tint={placeholderTint} />;

  // Skeleton loader and reveal: a shimmering shape while the cover downloads, then the picture
  // fades in from a soft blur.
  const isLoaded = loadedUrl === url;
  return (
    <span className={cn("relative block overflow-hidden", !isLoaded && "fs-skeleton", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- covers come from other sites, so next/image would need every host listed */}
      <img
        src={url}
        alt={`${title} cover`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => {
          setLoadedUrl(url);
          if (saveCopy) store.saveCoverInBackground(url);
        }}
        onError={() => setIndex((i) => i + 1)}
        className={cn("absolute inset-0 w-full h-full object-cover", isLoaded ? "fs-reveal" : "opacity-0")}
      />
    </span>
  );
}

