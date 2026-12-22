"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ClipboardPaste, Link2, Plus, Star, Video, type LucideIcon } from "lucide-react";
import type { LinkEntry } from "@/types/links";
import { PopNumber, SearchField, Swap } from "@/components/shared/Effects";
import { shake } from "@/lib/effects";
import {
  PLATFORMS,
  detectKind,
  detectOs,
  detectPlatform,
  getPlatform,
  normalizeUrl,
  openTarget,
  planOpen,
  safeAppUrl,
  sameLink,
  suggestTitle,
  type DeviceOs,
  type LinkPlatform,
} from "@/lib/links";
import { isPlaceholderTitle } from "@/lib/linkPreview";
import { StorageService } from "@/lib/storage";
import { AppSwitcher } from "@/components/AppSwitcher";
import { useEntryCloudSync } from "@/components/shared/useEntryCloudSync";
import { linksRowSync } from "@/lib/linksSync";
import type { AppView } from "@/lib/subApps";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import {
  fetchPreview,
  readClipboard,
  PLATFORM_ICONS,
  newId,
  makeEntry,
  PlatformTile,
  LinkCard,
  FavoriteTile,
  LinkSheet,
  type Draft,
} from "@/components/links/LinkPieces";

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

function currentOs(): DeviceOs {
  if (typeof navigator === "undefined") return "desktop";
  return detectOs(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

/** Open a web address in a new tab without moving Flow State itself (see planOpen). */
function openInNewTab(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Open a saved link in its phone app, or the browser when there's no app for it. */
function openInApp(entry: LinkEntry, preferBrowser = false) {
  const os = currentOs();
  const plan = planOpen(openTarget(entry.url, os, entry.platform, entry), os, preferBrowser);
  if (plan.kind === "newTab") {
    openInNewTab(plan.url);
    return;
  }
  if (plan.kind === "intent") {
    window.location.href = plan.url;
    return;
  }
  // iPhone/iPad: try the app; if the page is still on screen a moment later, open the web page.
  let left = false;
  const onHide = () => {
    if (document.visibilityState === "hidden") left = true;
  };
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onHide);
  window.location.href = plan.appUrl;
  window.setTimeout(() => {
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onHide);
    if (!left && document.visibilityState === "visible") window.location.href = plan.webUrl;
  }, IOS_APP_WAIT_MS);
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
