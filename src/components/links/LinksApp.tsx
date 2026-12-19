"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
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
  Plus,
  RefreshCw,
  Send,
  Star,
  Trash2,
  Twitch,
  Twitter,
  Video,
  X,
  Youtube,
  type LucideIcon,
} from "lucide-react";
import type { LinkEntry } from "@/types/links";
import { LikeBurst, PopNumber, SearchField, Swap } from "@/components/shared/Effects";
import { shake } from "@/lib/effects";
import {
  KIND_LABELS,
  PLATFORMS,
  detectKind,
  detectOs,
  detectPlatform,
  displayHost,
  getPlatform,
  normalizeUrl,
  openTarget,
  safeAppUrl,
  sameLink,
  suggestTitle,
  type DeviceOs,
  type LinkPlatform,
} from "@/lib/links";
import { isPlaceholderTitle, type LinkPreview } from "@/lib/linkPreview";
import { StorageService } from "@/lib/storage";
import { Portal } from "@/components/Portal";
import { useVisualViewportStyle, scrollFocusedIntoView, shouldAutoFocus } from "@/lib/useVisualViewport";
import { AppSwitcher } from "@/components/AppSwitcher";
import { useEntryCloudSync } from "@/components/shared/useEntryCloudSync";
import { linksRowSync } from "@/lib/linksSync";
import type { AppView } from "@/lib/subApps";
import { IOS_EASE, SPRING_BOUNCE, SPRING_SHEET } from "@/lib/animations";
import { cn } from "@/lib/utils";

// Links: Facebook pages, YouTube channels and any other link, saved in one place. Tapping a
// saved link opens it in its own phone app (YouTube, Facebook, Instagram, ...) and falls back to
// the browser when the app isn't there (see lib/links.ts). Saved on the device first, then synced
// to public.links when signed in.

const TEXT_INPUT =
  "mt-1 w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-sky-500";
// Look a link's name up again after this long when nothing was found.
const RETRY_PREVIEW_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
// iPhone: if the app hasn't taken over after this long, it isn't installed: open the web page.
const IOS_APP_WAIT_MS = 1500;
// Version 2 of the look-up also reads the app address a page names for itself (al:ios:url), so
// Facebook and Instagram links saved before it are looked up once more.
const PREVIEW_VERSION = 2;
const APP_LINK_PLATFORMS = new Set<LinkPlatform>(["facebook", "instagram"]);

type Filter = "all" | "favorites" | LinkPlatform;
type SortBy = "recent" | "opened" | "name";

const PLATFORM_ICONS: Record<LinkPlatform, LucideIcon> = {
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

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `link_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function currentOs(): DeviceOs {
  if (typeof navigator === "undefined") return "desktop";
  return detectOs(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

/** Ask our server for the page's real name and picture. Throws when offline. */
async function fetchPreview(url: string): Promise<LinkPreview> {
  const res = await fetch(`/api/links/preview?url=${encodeURIComponent(url)}`);
  if (!res.ok) return {};
  return (await res.json()) as LinkPreview;
}

function makeEntry(url: string, extra: Partial<LinkEntry> = {}): LinkEntry {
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

/** Open a saved link in its phone app, or the browser when there's no app for it. */
function openInApp(entry: LinkEntry, preferBrowser = false) {
  const os = currentOs();
  const target = openTarget(entry.url, os, entry.platform, entry);
  if (!preferBrowser && target.universal) {
    // A normal tap on the web address: iOS opens it in the app when the app is installed.
    const a = document.createElement("a");
    a.href = target.webUrl;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }
  if (preferBrowser || !target.appUrl || os === "desktop") {
    const win = window.open(target.webUrl, "_blank", "noopener,noreferrer");
    if (!win) window.location.href = target.webUrl;
    return;
  }
  if (os === "android") {
    // The intent opens the app, or Chrome loads the web page when the app isn't installed.
    window.location.href = target.appUrl;
    return;
  }
  // iPhone/iPad: try the app; if the page is still on screen a moment later, open the web page.
  let left = false;
  const onHide = () => {
    if (document.visibilityState === "hidden") left = true;
  };
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onHide);
  window.location.href = target.appUrl;
  window.setTimeout(() => {
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onHide);
    if (!left && document.visibilityState === "visible") window.location.href = target.webUrl;
  }, IOS_APP_WAIT_MS);
}

async function readClipboard(): Promise<string | null> {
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

function PlatformTile({ platform, size = "md" }: { platform: LinkPlatform; size?: "sm" | "md" | "lg" }) {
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

function LinkCard({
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

function FavoriteTile({ entry, onOpen }: { entry: LinkEntry; onOpen: () => void }) {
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

interface Draft {
  url: string;
  title: string;
  note: string;
  favorite: boolean;
  image?: string;
  /** App addresses the page named for itself, and the link they were found for. */
  appLinks?: { for: string; ios?: string; android?: string };
}

function LinkSheet({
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

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------

interface LinksAppProps {
  /** Show another part of Flow State (picked in the top-right menu). */
  onSwitchApp: (view: AppView) => void;
}

export function LinksApp({ onSwitchApp }: LinksAppProps) {
  const [links, setLinks] = useState<LinkEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [sortBy, setSortBy] = useState<SortBy>("recent");
  const [query, setQuery] = useState("");
  const [quick, setQuick] = useState("");
  const [sheet, setSheet] = useState<{ id: string | null; url?: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const quickFormRef = useRef<HTMLFormElement>(null);
  const [os, setOs] = useState<DeviceOs>("desktop");

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setLinks(StorageService.getLinks());
      setOs(currentOs());
      setLoaded(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (loaded) StorageService.saveLinks(links);
  }, [links, loaded]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const cloudSync = useEntryCloudSync(linksRowSync, "Links", links, setLinks, loaded);

  // Find real names and pictures for links saved without one (added offline, or quick-saved).
  const triedPreviews = useRef(new Set<string>());
  useEffect(() => {
    if (!loaded) return;
    const now = Date.now();
    const next = links.find(
      (l) =>
        !triedPreviews.current.has(l.id) &&
        (!l.previewCheckedAt ||
          (!l.image && now - new Date(l.previewCheckedAt).getTime() > RETRY_PREVIEW_AFTER_MS) ||
          (APP_LINK_PLATFORMS.has(l.platform) && (l.previewVersion ?? 1) < PREVIEW_VERSION))
    );
    if (!next) return;
    triedPreviews.current.add(next.id);
    fetchPreview(next.url)
      .then((found) => {
        const stamp = new Date().toISOString();
        setLinks((list) =>
          list.map((l) => {
            if (l.id !== next.id) return l;
            // A name typed by hand stays; the suggested one, or a sign-in page's, is replaced.
            const keepTitle = l.title !== suggestTitle(l.url) && !isPlaceholderTitle(l.title);
            return {
              ...l,
              title: found.title && !keepTitle ? found.title : isPlaceholderTitle(l.title) ? suggestTitle(l.url) : l.title,
              kind: detectKind(l.url, l.platform),
              image: found.image ?? l.image,
              iosAppUrl: safeAppUrl(found.iosAppUrl, l.platform) ?? l.iosAppUrl,
              androidAppUrl: safeAppUrl(found.androidAppUrl, l.platform) ?? l.androidAppUrl,
              previewCheckedAt: stamp,
              previewVersion: PREVIEW_VERSION,
              updatedAt: stamp,
            };
          })
        );
      })
      .catch(() => {
        /* offline: try again next time Links opens */
      });
  }, [links, loaded]);

  const counts = useMemo(() => {
    const byPlatform = new Map<LinkPlatform, number>();
    links.forEach((l) => byPlatform.set(l.platform, (byPlatform.get(l.platform) ?? 0) + 1));
    return byPlatform;
  }, [links]);
  const favorites = useMemo(
    () => links.filter((l) => l.favorite).sort((a, b) => a.title.localeCompare(b.title)),
    [links]
  );

  const sorted = useMemo(() => {
    const list = [...links];
    if (sortBy === "name") list.sort((a, b) => a.title.localeCompare(b.title));
    else if (sortBy === "opened")
      list.sort(
        (a, b) =>
          (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? "") || b.createdAt.localeCompare(a.createdAt)
      );
    else list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return list;
  }, [links, sortBy]);

  const q = query.trim().toLowerCase();
  const shown = sorted.filter((l) => {
    if (filter === "favorites" && !l.favorite) return false;
    if (filter !== "all" && filter !== "favorites" && l.platform !== filter) return false;
    if (!q) return true;
    return (
      l.title.toLowerCase().includes(q) ||
      l.url.toLowerCase().includes(q) ||
      (l.note ?? "").toLowerCase().includes(q) ||
      getPlatform(l.platform).label.toLowerCase().includes(q)
    );
  });

  // "All" groups the list by platform, in the order of PLATFORMS.
  const groups = useMemo(() => {
    if (filter !== "all") return [{ platform: null as LinkPlatform | null, items: shown }];
    return PLATFORMS.map((p) => ({ platform: p.id as LinkPlatform | null, items: shown.filter((l) => l.platform === p.id) })).filter(
      (g) => g.items.length > 0
    );
  }, [filter, shown]);

  const open = (entry: LinkEntry, preferBrowser = false) => {
    const stamp = new Date().toISOString();
    setLinks((list) =>
      list.map((l) => (l.id === entry.id ? { ...l, openCount: (l.openCount ?? 0) + 1, lastOpenedAt: stamp } : l))
    );
    // Give the save a moment before the page may be left.
    StorageService.saveLinks(
      links.map((l) => (l.id === entry.id ? { ...l, openCount: (l.openCount ?? 0) + 1, lastOpenedAt: stamp } : l))
    );
    openInApp(entry, preferBrowser);
  };

  const copy = async (entry: LinkEntry): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(entry.url);
      setToast("Link copied");
      return true;
    } catch {
      setToast("Couldn't copy on this device");
      return false;
    }
  };

  const toggleFavorite = (entry: LinkEntry) => {
    const stamp = new Date().toISOString();
    setLinks((list) => list.map((l) => (l.id === entry.id ? { ...l, favorite: !l.favorite || undefined, updatedAt: stamp } : l)));
  };

  /** Quick save from the bar: saves straight away, the name is found in the background. */
  const quickSave = (text: string) => {
    const url = normalizeUrl(text);
    if (!url) {
      setToast("That doesn't look like a web link");
      shake(quickFormRef.current);
      return;
    }
    const dup = links.find((l) => sameLink(l.url, url));
    if (dup) {
      setToast(`Already saved as "${dup.title}"`);
      setQuick("");
      return;
    }
    const entry = makeEntry(url);
    setLinks((list) => [entry, ...list]);
    setQuick("");
    setFilter("all");
    setToast(`Saved to ${getPlatform(entry.platform).label}`);
  };

  const pasteAndSave = async () => {
    const text = await readClipboard();
    if (text) quickSave(text);
    else setSheet({ id: null });
  };

  const editing = sheet?.id ? links.find((l) => l.id === sheet.id) ?? null : null;

  const saveDraft = (draft: Draft, titleTouched: boolean, previewChecked: boolean) => {
    const stamp = new Date().toISOString();
    const platform = detectPlatform(draft.url);
    const apps = draft.appLinks && sameLink(draft.appLinks.for, draft.url) ? draft.appLinks : undefined;
    const fields = {
      url: draft.url,
      iosAppUrl: safeAppUrl(apps?.ios, platform),
      androidAppUrl: safeAppUrl(apps?.android, platform),
      title: draft.title.trim() || suggestTitle(draft.url),
      platform,
      kind: detectKind(draft.url, platform),
      note: draft.note.trim() || undefined,
      favorite: draft.favorite || undefined,
      image: draft.image,
      updatedAt: stamp,
    };
    if (editing) {
      const urlChanged = !sameLink(editing.url, draft.url);
      setLinks((list) =>
        list.map((l) =>
          l.id === editing.id
            ? {
                ...l,
                ...fields,
                previewCheckedAt: urlChanged && !previewChecked ? undefined : previewChecked ? stamp : l.previewCheckedAt,
                previewVersion: previewChecked ? PREVIEW_VERSION : urlChanged ? undefined : l.previewVersion,
              }
            : l
        )
      );
      if (urlChanged && !previewChecked) triedPreviews.current.delete(editing.id);
    } else {
      setLinks((list) => [
        {
          id: newId(),
          createdAt: stamp,
          ...fields,
          previewCheckedAt: previewChecked || titleTouched ? stamp : undefined,
          previewVersion: previewChecked ? PREVIEW_VERSION : undefined,
        },
        ...list,
      ]);
      setToast(`Saved to ${getPlatform(platform).label}`);
    }
    setSheet(null);
  };

  const syncNote = !cloudSync.isSignedIn
    ? "Saved on this device · sign in to back it up"
    : cloudSync.syncError
    ? `Cloud sync failed: ${cloudSync.syncError}`
    : cloudSync.isCloudReady
    ? "Synced to your account"
    : "Syncing…";

  const filterChips: Array<{ id: Filter; label: string; count: number; icon?: LucideIcon }> = [
    { id: "all", label: "All", count: links.length },
    ...(favorites.length ? [{ id: "favorites" as Filter, label: "Favourites", count: favorites.length, icon: Star }] : []),
    ...PLATFORMS.filter((p) => counts.get(p.id)).map((p) => ({
      id: p.id as Filter,
      label: p.label,
      count: counts.get(p.id) ?? 0,
      icon: PLATFORM_ICONS[p.id],
    })),
  ];

  const videoCount = links.filter((l) => l.kind === "video").length;

  return (
    <div className="fixed inset-0 w-full flex flex-col bg-neutral-950 text-white overflow-hidden">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(14,165,233,0.13),transparent_55%)]" />

      <header className="relative flex-shrink-0 flex items-center justify-between gap-2 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:pt-4 pb-3 max-w-5xl mx-auto w-full border-b border-neutral-900">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 via-sky-500 to-cyan-400 flex items-center justify-center flex-shrink-0 shadow-lg shadow-sky-500/20">
            <Link2 className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm lg:text-lg font-extrabold tracking-tight truncate">Links</h1>
            <p className="text-[10px] lg:text-xs text-neutral-400 truncate">
              {links.length} saved · {counts.size} {counts.size === 1 ? "app" : "apps"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={() => setSheet({ id: null })}
            className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-full bg-sky-600 hover:bg-sky-500 text-xs font-bold"
          >
            <Plus className="w-4 h-4" /> Add link
          </button>
          <AppSwitcher current="links" onSelect={onSwitchApp} />
        </div>
      </header>

      <main className="relative flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
        <div className="max-w-5xl mx-auto w-full px-4 lg:px-8 pt-4 pb-32 space-y-4">
          {/* Quick save */}
          <form
            ref={quickFormRef}
            onSubmit={(e) => {
              e.preventDefault();
              if (quick.trim()) quickSave(quick);
              else void pasteAndSave();
            }}
            className="flex items-center gap-2 p-1.5 rounded-2xl bg-neutral-900 border border-neutral-800 focus-within:border-sky-500/60"
          >
            <Link2 className="w-4 h-4 text-neutral-500 ml-2 flex-shrink-0" />
            <input
              value={quick}
              onChange={(e) => setQuick(e.target.value)}
              placeholder="Paste a YouTube, Facebook or any link"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="flex-1 min-w-0 bg-transparent py-2 text-sm text-white placeholder:text-neutral-600 focus:outline-none"
              aria-label="Link to save"
            />
            <button
              type="submit"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-bold flex-shrink-0"
            >
              <Swap swapKey={quick.trim() ? "save" : "paste"}>
                {quick.trim() ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Plus className="w-4 h-4" /> Save
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <ClipboardPaste className="w-4 h-4" /> Paste
                  </span>
                )}
              </Swap>
            </button>
          </form>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Saved links", value: links.length, icon: Link2, color: "text-sky-300" },
              { label: "Favourites", value: favorites.length, icon: Star, color: "text-amber-300" },
              { label: "Videos", value: videoCount, icon: Video, color: "text-rose-300" },
            ].map((s) => (
              <div key={s.label} className="p-3 rounded-2xl bg-neutral-900/70 border border-neutral-800">
                <s.icon className={cn("w-4 h-4", s.color)} />
                <p className="text-lg font-extrabold mt-1 font-mono">
                  <PopNumber value={s.value} />
                </p>
                <p className="text-[10px] text-neutral-400 leading-tight">{s.label}</p>
              </div>
            ))}
          </div>

          {/* Favourites row */}
          {favorites.length > 0 && filter === "all" && !q && (
            <section>
              <h2 className="flex items-center gap-1.5 text-xs font-bold text-neutral-300 mb-2">
                <Star className="w-3.5 h-3.5 text-amber-400 fill-current" /> Favourites
              </h2>
              <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 lg:mx-0 lg:px-0">
                {favorites.map((entry) => (
                  <FavoriteTile key={entry.id} entry={entry} onOpen={() => open(entry)} />
                ))}
              </div>
            </section>
          )}

          {/* Filter chips */}
          {links.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-4 px-4 lg:mx-0 lg:px-0">
              {filterChips.map((chip) => {
                const active = filter === chip.id;
                const Icon = chip.icon;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setFilter(chip.id)}
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold whitespace-nowrap transition-colors",
                      active
                        ? "bg-white text-neutral-950 border-white"
                        : "bg-neutral-900 text-neutral-300 border-neutral-800 hover:border-neutral-700"
                    )}
                    aria-pressed={active}
                  >
                    {Icon && <Icon className={cn("w-3.5 h-3.5", chip.id === "favorites" && !active && "text-amber-400")} />}
                    {chip.label}
                    <span className={cn("text-[10px]", active ? "text-neutral-500" : "text-neutral-500")}>{chip.count}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Search + sort */}
          {links.length > 0 && (
            <div className="flex gap-2">
              <SearchField
                value={query}
                onChange={setQuery}
                placeholder="Search names, notes or links"
                focusClass="focus:border-sky-500"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortBy)}
                className="px-3 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-neutral-200 [color-scheme:dark] focus:outline-none focus:border-sky-500"
                aria-label="Sort links"
              >
                <option value="recent">Newest</option>
                <option value="opened">Last opened</option>
                <option value="name">A to Z</option>
              </select>
            </div>
          )}

          {/* List */}
          {loaded && shown.length === 0 ? (
            <div className="text-center py-14 px-6 rounded-3xl border border-dashed border-neutral-800">
              <div className="flex justify-center -space-x-2">
                {(["youtube", "facebook", "instagram"] as LinkPlatform[]).map((p) => (
                  <div key={p} className="ring-4 ring-neutral-950 rounded-xl">
                    <PlatformTile platform={p} />
                  </div>
                ))}
              </div>
              <p className="text-sm font-bold mt-4">{q || filter !== "all" ? "No links match" : "Save your first link"}</p>
              {!q && filter === "all" && (
                <>
                  <p className="text-xs text-neutral-500 mt-1 max-w-xs mx-auto">
                    Copy a channel, page or video link in YouTube, Facebook or any app, then paste it here. Tapping it later
                    opens it straight in that app.
                  </p>
                  <button
                    type="button"
                    onClick={() => void pasteAndSave()}
                    className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-sky-600 hover:bg-sky-500 text-xs font-bold"
                  >
                    <ClipboardPaste className="w-4 h-4" /> Paste a link
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {groups.map((group) => (
                <section key={group.platform ?? "list"}>
                  {group.platform && (
                    <h2 className="flex items-center gap-2 text-xs font-bold text-neutral-300 mb-2">
                      <PlatformTile platform={group.platform} size="sm" />
                      {getPlatform(group.platform).label}
                      <span className="text-neutral-600">{group.items.length}</span>
                    </h2>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    <AnimatePresence initial={false}>
                      {group.items.map((entry) => (
                        <LinkCard
                          key={entry.id}
                          entry={entry}
                          os={os}
                          onOpen={() => open(entry)}
                          onBrowser={() => open(entry, true)}
                          onCopy={() => copy(entry)}
                          onEdit={() => setSheet({ id: entry.id })}
                          onFavorite={() => toggleFavorite(entry)}
                        />
                      ))}
                    </AnimatePresence>
                  </div>
                </section>
              ))}
            </div>
          )}

          <p className={cn("text-center text-[11px] pt-2", cloudSync.syncError ? "text-red-400" : "text-neutral-600")}>
            {syncNote}
          </p>
        </div>
      </main>

      {/* Floating add button on phones */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.92 }}
        transition={SPRING_BOUNCE}
        onClick={() => setSheet({ id: null })}
        className="sm:hidden fixed right-5 bottom-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] z-30 flex items-center gap-1.5 px-4 py-3 rounded-full bg-sky-600 shadow-xl shadow-sky-600/30 text-sm font-bold"
      >
        <Plus className="w-5 h-5" /> Add link
      </motion.button>

      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast}
            initial={{ opacity: 0, y: 24, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.94, transition: { duration: 0.16, ease: IOS_EASE } }}
            transition={{ type: "spring", stiffness: 420, damping: 28, mass: 0.8 }}
            className="fixed left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] sm:bottom-8 z-40 px-4 py-2.5 rounded-full bg-neutral-800 border border-neutral-700 text-xs font-semibold text-white shadow-xl"
            role="status"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {sheet && (
          <LinkSheet
            key={sheet.id ?? "new"}
            entry={editing}
            initialUrl={sheet.url}
            existing={links}
            onClose={() => setSheet(null)}
            onSave={saveDraft}
            onDelete={
              editing
                ? () => {
                    setLinks((list) => list.filter((l) => l.id !== editing.id));
                    setSheet(null);
                    setToast("Link deleted");
                  }
                : undefined
            }
          />
        )}
      </AnimatePresence>
    </div>
  );
}
