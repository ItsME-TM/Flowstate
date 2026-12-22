"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowUpRight,
  Check,
  ClipboardPaste,
  Copy,
  Facebook,
  Github,
  Globe,
  Instagram,
  Link2,
  Linkedin,
  Loader2,
  MessageCircle,
  Music,
  Pencil,
  RefreshCw,
  Send,
  Star,
  Trash2,
  Twitch,
  Twitter,
  X,
  Youtube,
  type LucideIcon,
} from "lucide-react";
import type { LinkEntry } from "@/types/links";
import { LikeBurst, Swap } from "@/components/shared/Effects";
import {
  KIND_LABELS,
  detectKind,
  detectPlatform,
  displayHost,
  getPlatform,
  normalizeUrl,
  openTarget,
  sameLink,
  suggestTitle,
  type DeviceOs,
  type LinkPlatform,
} from "@/lib/links";
import { type LinkPreview } from "@/lib/linkPreview";
import { Portal } from "@/components/Portal";
import { useVisualViewportStyle, scrollFocusedIntoView, shouldAutoFocus } from "@/lib/useVisualViewport";
import { IOS_EASE, SPRING_BOUNCE, SPRING_SHEET } from "@/lib/animations";
import { cn } from "@/lib/utils";

/** The link card, the favourite tile and the sheet that adds and edits a link. */

// Links: Facebook pages, YouTube channels and any other link, saved in one place. Tapping a
// saved link opens it in its own phone app (YouTube, Facebook, Instagram, ...) and falls back to
// the browser when the app isn't there (see lib/links.ts). Saved on the device first, then synced
// to public.links when signed in.

const TEXT_INPUT =
  "mt-1 w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-sky-500";

export const PLATFORM_ICONS: Record<LinkPlatform, LucideIcon> = {
  youtube: Youtube,
  facebook: Facebook,
  instagram: Instagram,
  tiktok: Music,
  x: Twitter,
  telegram: Send,
  whatsapp: MessageCircle,
  spotify: Music,
  linkedin: Linkedin,
  reddit: MessageCircle,
  twitch: Twitch,
  github: Github,
  website: Globe,
};

export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `link_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Ask our server for the page's real name and picture. Throws when offline. */
export async function fetchPreview(url: string): Promise<LinkPreview> {
  const res = await fetch(`/api/links/preview?url=${encodeURIComponent(url)}`);
  if (!res.ok) return {};
  return (await res.json()) as LinkPreview;
}

export function makeEntry(url: string, extra: Partial<LinkEntry> = {}): LinkEntry {
  const stamp = new Date().toISOString();
  const platform = detectPlatform(url);
  return {
    id: newId(),
    url,
    title: suggestTitle(url),
    platform,
    kind: detectKind(url, platform),
    createdAt: stamp,
    updatedAt: stamp,
    ...extra,
  };
}

export async function readClipboard(): Promise<string | null> {
  try {
    if (!navigator.clipboard?.readText) return null;
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

export function PlatformTile({ platform, size = "md" }: { platform: LinkPlatform; size?: "sm" | "md" | "lg" }) {
  const info = getPlatform(platform);
  const Icon = PLATFORM_ICONS[platform];
  const box = size === "lg" ? "w-14 h-14 rounded-2xl" : size === "sm" ? "w-7 h-7 rounded-lg" : "w-12 h-12 rounded-xl";
  const icon = size === "lg" ? "w-7 h-7" : size === "sm" ? "w-3.5 h-3.5" : "w-6 h-6";
  return (
    <div className={cn("bg-gradient-to-br flex items-center justify-center flex-shrink-0 shadow-lg", box, info.tile)}>
      <Icon className={cn(icon, "text-white")} />
    </div>
  );
}

/** The page's picture when it loads, the platform's tile when there is none (or it breaks). */
function LinkThumb({ entry, size = "md" }: { entry: LinkEntry; size?: "md" | "lg" }) {
  const [broken, setBroken] = useState(false);
  if (!entry.image || broken) return <PlatformTile platform={entry.platform} size={size} />;
  const box = size === "lg" ? "w-14 h-14 rounded-2xl" : "w-12 h-12 rounded-xl";
  return (
    <div className={cn("relative flex-shrink-0 overflow-hidden bg-neutral-800", box)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={entry.image}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="absolute inset-0 w-full h-full object-cover"
      />
      <div className="absolute -bottom-0.5 -right-0.5">
        <PlatformTile platform={entry.platform} size="sm" />
      </div>
    </div>
  );
}

export function LinkCard({
  entry,
  os,
  onOpen,
  onBrowser,
  onCopy,
  onEdit,
  onFavorite,
}: {
  entry: LinkEntry;
  os: DeviceOs;
  onOpen: () => void;
  onBrowser: () => void;
  onCopy: () => Promise<boolean>;
  onEdit: () => void;
  onFavorite: () => void;
}) {
  // Icon swap: the copy icon turns into a tick for a moment once the link is copied.
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const info = getPlatform(entry.platform);
  const target = openTarget(entry.url, os, entry.platform, entry);
  const hasApp = os !== "desktop" && (!!target.appUrl || !!target.universal);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.22, ease: IOS_EASE }}
      className="group relative rounded-2xl bg-neutral-900/80 border border-neutral-800 hover:border-sky-500/40 transition-colors"
    >
      <button
        type="button"
        onClick={onOpen}
        className="w-full flex items-center gap-3 p-3 pr-20 text-left"
        aria-label={`Open ${entry.title}${hasApp ? ` in the ${info.label} app` : ""}`}
      >
        <LinkThumb entry={entry} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-white leading-tight truncate">{entry.title}</p>
          <div className="flex items-center gap-1.5 mt-1 min-w-0">
            <span className={cn("text-[10px] font-bold uppercase tracking-wide flex-shrink-0", info.accent)}>
              {KIND_LABELS[entry.kind]}
            </span>
            <span className="text-[11px] text-neutral-500 truncate">{displayHost(entry.url)}</span>
          </div>
          {entry.note && <p className="text-[11px] text-neutral-400 mt-1 line-clamp-1">{entry.note}</p>}
          {hasApp && (
            <p className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-semibold text-neutral-400">
              <ArrowUpRight className="w-3 h-3" /> Opens in {info.label}
            </p>
          )}
        </div>
      </button>

      <div className="absolute top-2 right-2 flex items-center gap-0.5">
        <motion.button
          type="button"
          whileTap={{ scale: 0.85 }}
          transition={SPRING_BOUNCE}
          onClick={onFavorite}
          className="p-2 rounded-full hover:bg-neutral-800"
          aria-label={entry.favorite ? `Remove ${entry.title} from favourites` : `Add ${entry.title} to favourites`}
          aria-pressed={!!entry.favorite}
        >
          <LikeBurst active={!!entry.favorite} sparkClassName="bg-amber-400">
            <Star className={cn("w-4 h-4 transition-colors", entry.favorite ? "text-amber-400 fill-current" : "text-neutral-600")} />
          </LikeBurst>
        </motion.button>
        <button
          type="button"
          onClick={onEdit}
          className="p-2 rounded-full text-neutral-500 hover:text-white hover:bg-neutral-800"
          aria-label={`Edit ${entry.title}`}
        >
          <Pencil className="w-4 h-4" />
        </button>
      </div>
      <div className="absolute bottom-2 right-2 flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => {
            void onCopy().then((ok) => {
              if (ok) setCopied(true);
            });
          }}
          className={cn("p-2 rounded-full hover:bg-neutral-800", copied ? "text-emerald-400" : "text-neutral-500 hover:text-white")}
          aria-label={copied ? "Link copied" : `Copy the link to ${entry.title}`}
        >
          <Swap swapKey={copied ? "done" : "copy"}>
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          </Swap>
        </button>
        {hasApp && (
          <button
            type="button"
            onClick={onBrowser}
            className="p-2 rounded-full text-neutral-500 hover:text-white hover:bg-neutral-800"
            aria-label={`Open ${entry.title} in the browser`}
          >
            <Globe className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </motion.div>
  );
}

export function FavoriteTile({ entry, onOpen }: { entry: LinkEntry; onOpen: () => void }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.94 }}
      transition={SPRING_BOUNCE}
      onClick={onOpen}
      className="w-24 flex-shrink-0 flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-neutral-900/80 border border-neutral-800 hover:border-amber-500/40"
      aria-label={`Open ${entry.title}`}
    >
      <LinkThumb entry={entry} size="lg" />
      <span className="w-full text-[11px] font-semibold text-neutral-200 text-center leading-tight line-clamp-2">
        {entry.title}
      </span>
    </motion.button>
  );
}

// ---------------------------------------------------------------------------
// Add / edit sheet
// ---------------------------------------------------------------------------

export interface Draft {
  url: string;
  title: string;
  note: string;
  favorite: boolean;
  image?: string;
  /** App addresses the page named for itself, and the link they were found for. */
  appLinks?: { for: string; ios?: string; android?: string };
}

export function LinkSheet({
  entry,
  initialUrl,
  existing,
  onClose,
  onSave,
  onDelete,
}: {
  entry: LinkEntry | null;
  initialUrl?: string;
  existing: LinkEntry[];
  onClose: () => void;
  onSave: (draft: Draft, titleTouched: boolean, previewChecked: boolean) => void;
  onDelete?: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => ({
    url: entry?.url ?? initialUrl ?? "",
    title: entry?.title ?? (initialUrl ? suggestTitle(initialUrl) : ""),
    note: entry?.note ?? "",
    favorite: !!entry?.favorite,
    image: entry?.image,
    appLinks: entry ? { for: entry.url, ios: entry.iosAppUrl, android: entry.androidAppUrl } : undefined,
  }));
  // A name typed by hand is never replaced by the one found online.
  const [titleTouched, setTitleTouched] = useState(!!entry && entry.title !== suggestTitle(entry.url));
  const [looking, setLooking] = useState(false);
  const [checkedFor, setCheckedFor] = useState<string | null>(entry?.previewCheckedAt ? entry.url : null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const requestRef = useRef(0);
  const vvStyle = useVisualViewportStyle(true);

  const url = normalizeUrl(draft.url);
  const platform = url ? detectPlatform(url) : null;
  const duplicate = url ? existing.find((l) => l.id !== entry?.id && sameLink(l.url, url)) : undefined;

  const lookUp = async (target: string, force: boolean) => {
    const request = ++requestRef.current;
    setLooking(true);
    try {
      const found = await fetchPreview(target);
      if (request !== requestRef.current) return;
      setCheckedFor(target);
      setDraft((d) => ({
        ...d,
        title: found.title && (force || !titleTouched) ? found.title : d.title,
        image: found.image ?? (force ? undefined : d.image),
        appLinks: { for: target, ios: found.iosAppUrl, android: found.androidAppUrl },
      }));
      if (found.title && force) setTitleTouched(false);
    } catch {
      /* offline: the name is looked up later */
    } finally {
      if (request === requestRef.current) setLooking(false);
    }
  };

  /** A new link was typed or pasted: until a name is typed by hand, show the suggested one. */
  const setUrl = (value: string) => {
    setDraft((d) => {
      const next = normalizeUrl(value);
      return { ...d, url: value, title: !titleTouched && next ? suggestTitle(next) : d.title };
    });
  };

  // Look the name up shortly after a new link is pasted or typed.
  useEffect(() => {
    if (!url || url === checkedFor || duplicate) return;
    const timer = window.setTimeout(() => void lookUp(url, false), 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, checkedFor, duplicate]);

  const paste = async () => {
    const text = await readClipboard();
    if (text) setUrl(text.trim());
  };

  const canSave = !!url && !duplicate && draft.title.trim().length > 0;

  return (
    <Portal>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:p-6"
        style={vvStyle}
        onClick={onClose}
      >
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={SPRING_SHEET}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg max-h-full flex flex-col rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-5 pt-4 pb-2 flex-shrink-0">
            <h2 className="text-base font-extrabold text-white">{entry ? "Edit link" : "Save a link"}</h2>
            <button type="button" onClick={onClose} className="p-2 rounded-full text-neutral-400 hover:bg-neutral-800" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div onFocusCapture={scrollFocusedIntoView} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-4 space-y-4">
            {/* Preview of the card */}
            <div className="flex items-center gap-3 p-3 rounded-2xl bg-neutral-950 border border-neutral-800">
              {url && platform ? (
                <LinkThumb
                  key={draft.image ?? "none"}
                  entry={{ ...makeEntry(url), image: draft.image, platform }}
                />
              ) : (
                <div className="w-12 h-12 rounded-xl border border-dashed border-neutral-700 flex items-center justify-center flex-shrink-0">
                  <Link2 className="w-5 h-5 text-neutral-600" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white truncate">{draft.title.trim() || "Paste a link"}</p>
                <p className="text-[11px] text-neutral-500 truncate">
                  {url && platform
                    ? `${getPlatform(platform).label} · ${KIND_LABELS[detectKind(url, platform)]} · ${displayHost(url)}`
                    : "YouTube, Facebook, Instagram, TikTok or any website"}
                </p>
              </div>
              {looking && <Loader2 className="w-4 h-4 text-sky-400 animate-spin flex-shrink-0" aria-label="Finding the name" />}
            </div>

            <label className="block">
              <span className="text-[11px] font-semibold text-neutral-400">Link</span>
              <div className="flex gap-2">
                <input
                  value={draft.url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://www.youtube.com/@channel"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoFocus={!entry && !initialUrl && shouldAutoFocus()}
                  className={TEXT_INPUT}
                />
                <button
                  type="button"
                  onClick={paste}
                  className="mt-1 flex items-center gap-1 px-3 rounded-xl bg-neutral-800 text-xs font-bold text-neutral-200 hover:bg-neutral-700 flex-shrink-0"
                >
                  <ClipboardPaste className="w-4 h-4" /> Paste
                </button>
              </div>
              {draft.url.trim() && !url && (
                <span className="block mt-1 text-[11px] text-red-400">That doesn&apos;t look like a web link.</span>
              )}
              {duplicate && (
                <span className="block mt-1 text-[11px] text-amber-300">Already saved as &ldquo;{duplicate.title}&rdquo;.</span>
              )}
            </label>

            <label className="block">
              <span className="flex items-center justify-between text-[11px] font-semibold text-neutral-400">
                Name
                {url && !duplicate && (
                  <button
                    type="button"
                    onClick={() => void lookUp(url, true)}
                    disabled={looking}
                    className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 disabled:opacity-50"
                  >
                    <RefreshCw className={cn("w-3 h-3", looking && "animate-spin")} /> Find name
                  </button>
                )}
              </span>
              <input
                value={draft.title}
                onChange={(e) => {
                  setTitleTouched(true);
                  setDraft((d) => ({ ...d, title: e.target.value }));
                }}
                placeholder="Channel or page name"
                maxLength={140}
                className={TEXT_INPUT}
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-semibold text-neutral-400">Note (optional)</span>
              <textarea
                value={draft.note}
                onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))}
                placeholder="Why you saved it"
                rows={2}
                maxLength={500}
                className={cn(TEXT_INPUT, "resize-none")}
              />
            </label>

            <button
              type="button"
              onClick={() => setDraft((d) => ({ ...d, favorite: !d.favorite }))}
              className={cn(
                "w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-semibold transition-colors",
                draft.favorite ? "bg-amber-500/10 border-amber-500/40 text-amber-200" : "bg-neutral-950 border-neutral-800 text-neutral-300"
              )}
              aria-pressed={draft.favorite}
            >
              <Star className={cn("w-4 h-4", draft.favorite ? "text-amber-400 fill-current" : "text-neutral-500")} />
              {draft.favorite ? "In your favourites" : "Add to favourites"}
            </button>
          </div>

          <div className="flex items-center gap-2 px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] border-t border-neutral-800 flex-shrink-0">
            {onDelete && (
              <button
                type="button"
                onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}
                className={cn(
                  "flex items-center gap-1 px-3 py-2.5 rounded-xl text-xs font-bold border",
                  confirmDelete ? "bg-red-600 border-red-500 text-white" : "bg-neutral-950 border-neutral-800 text-red-400"
                )}
              >
                <Trash2 className="w-4 h-4" /> {confirmDelete ? "Tap to delete" : "Delete"}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-xs font-bold text-neutral-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSave}
              onClick={() => onSave({ ...draft, url: url as string }, titleTouched, checkedFor === url)}
              className="flex-1 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-sm font-bold text-white"
            >
              {entry ? "Save" : "Save link"}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
}
