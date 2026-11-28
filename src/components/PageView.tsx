"use client";

import React, { useState } from "react";
import { Star, Trash2, Plus, ChevronRight, FileText } from "lucide-react";
import { BlockEditor } from "@/components/BlockEditor";
import { useFlowState } from "@/context/FlowStateContext";
import { cn } from "@/lib/utils";

const EMOJIS = [
  "\u{1F4C4}", "\u{1F4DD}", "\u{1F4A1}", "\u{1F3AF}", "\u{1F4DA}", "\u{1F680}", "\u{1F9E0}", "\u{2705}",
  "\u{1F4C5}", "\u{1F3E0}", "\u{1F4BC}", "\u{1F4B0}", "\u{2764}\u{FE0F}", "\u{1F31F}", "\u{1F525}", "\u{1F331}",
];

export function PageView() {
  const { pages, activePageId, updatePage, deletePage, togglePageFavorite, addPage, openPage } =
    useFlowState();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const page = pages.find((p) => p.id === activePageId);

  if (!page) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center px-6 pb-32">
        <FileText className="w-10 h-10 text-neutral-600 mb-3" />
        <p className="text-sm font-semibold text-white">No page selected</p>
        <p className="text-xs text-neutral-500 mt-1 mb-4">Pick a page from the sidebar or create a new one.</p>
        <button
          type="button"
          onClick={() => addPage()}
          className="px-4 py-2 rounded-full bg-red-500 text-white text-xs font-bold"
        >
          New page
        </button>
      </div>
    );
  }

  const parent = page.parentId ? pages.find((p) => p.id === page.parentId) : null;
  const children = pages.filter((p) => p.parentId === page.id);

  return (
    <div className="flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
      <div className="pb-40 lg:pb-12 px-4 lg:px-8 pt-1 w-full max-w-3xl lg:max-w-4xl mx-auto min-w-0">
      {/* Breadcrumb + actions */}
      <div className="flex items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-1 text-[11px] text-neutral-500 min-w-0">
          {parent && (
            <>
              <button
                type="button"
                onClick={() => openPage(parent.id)}
                className="truncate max-w-[120px] hover:text-neutral-300"
              >
                {parent.icon} {parent.title || "Untitled"}
              </button>
              <ChevronRight className="w-3 h-3 flex-shrink-0" />
            </>
          )}
          <span className="truncate text-neutral-400">{page.title || "Untitled"}</span>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            type="button"
            onClick={() => togglePageFavorite(page.id)}
            className={cn(
              "p-2 rounded-full hover:bg-neutral-800 transition-colors",
              page.isFavorite ? "text-amber-400" : "text-neutral-500"
            )}
            aria-label="Toggle favorite"
          >
            <Star className={cn("w-4 h-4", page.isFavorite && "fill-current")} />
          </button>
          {confirmDelete ? (
            <button
              type="button"
              onClick={() => {
                deletePage(page.id);
                setConfirmDelete(false);
              }}
              className="px-3 py-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold"
            >
              Delete page + subpages?
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(true);
                setTimeout(() => setConfirmDelete(false), 3500);
              }}
              className="p-2 rounded-full text-neutral-500 hover:text-red-400 hover:bg-neutral-800 transition-colors"
              aria-label="Delete page"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Icon + title */}
      <div className="relative mb-4">
        <button
          type="button"
          onClick={() => setPickerOpen((v) => !v)}
          className="text-5xl leading-none mb-2 hover:scale-105 transition-transform"
          aria-label="Change icon"
        >
          {page.icon}
        </button>
        {pickerOpen && (
          <div className="absolute z-30 left-0 top-full mt-1 grid grid-cols-8 gap-1 p-2 rounded-2xl bg-neutral-900 border border-neutral-700 shadow-2xl max-w-full">
            {EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  updatePage(page.id, { icon: em });
                  setPickerOpen(false);
                }}
                className="w-8 h-8 rounded-lg hover:bg-neutral-800 text-lg flex items-center justify-center"
              >
                {em}
              </button>
            ))}
          </div>
        )}
        <input
          type="text"
          value={page.title}
          onChange={(e) => updatePage(page.id, { title: e.target.value })}
          placeholder="Untitled"
          className="w-full min-w-0 bg-transparent text-3xl font-extrabold text-white tracking-tight outline-none placeholder-neutral-700 select-text"
        />
      </div>

      <BlockEditor blocks={page.blocks} onChange={(blocks) => updatePage(page.id, { blocks })} />

      {/* Sub pages */}
      <div className="mt-8 pt-4 border-t border-neutral-800">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Subpages</span>
          <button
            type="button"
            onClick={() => addPage(page.id)}
            className="flex items-center gap-1 text-xs text-neutral-400 hover:text-white"
          >
            <Plus className="w-3.5 h-3.5" /> New subpage
          </button>
        </div>
        {children.length === 0 ? (
          <p className="text-xs text-neutral-600">No subpages yet.</p>
        ) : (
          <div className="space-y-1">
            {children.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => openPage(c.id)}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-neutral-900/70 border border-neutral-800 hover:border-neutral-700 text-left min-w-0"
              >
                <span className="text-base">{c.icon}</span>
                <span className="text-xs font-medium text-white truncate">{c.title || "Untitled"}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
