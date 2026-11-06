"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Type,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  CheckSquare,
  Quote,
  Code2,
  Minus,
  Lightbulb,
  Check,
  Plus,
} from "lucide-react";
import { Block, BlockType } from "@/types/flowstate";
import { newBlock } from "@/lib/storage";
import { cn } from "@/lib/utils";

interface BlockEditorProps {
  blocks: Block[];
  onChange: (blocks: Block[]) => void;
  className?: string;
}

const MENU: Array<{ type: BlockType; label: string; hint: string; icon: React.ElementType; keys: string }> = [
  { type: "paragraph", label: "Text", hint: "Plain paragraph", icon: Type, keys: "text paragraph p" },
  { type: "h1", label: "Heading 1", hint: "Big section title", icon: Heading1, keys: "heading h1 title" },
  { type: "h2", label: "Heading 2", hint: "Medium heading", icon: Heading2, keys: "heading h2" },
  { type: "h3", label: "Heading 3", hint: "Small heading", icon: Heading3, keys: "heading h3" },
  { type: "bullet", label: "Bulleted list", hint: "Simple bullet list", icon: List, keys: "bullet list ul" },
  { type: "numbered", label: "Numbered list", hint: "Ordered list", icon: ListOrdered, keys: "numbered list ol" },
  { type: "todo", label: "To-do list", hint: "Checklist items", icon: CheckSquare, keys: "todo task checkbox check" },
  { type: "quote", label: "Quote", hint: "Highlight a quote", icon: Quote, keys: "quote" },
  { type: "callout", label: "Callout", hint: "Make text stand out", icon: Lightbulb, keys: "callout note info" },
  { type: "code", label: "Code", hint: "Monospace code block", icon: Code2, keys: "code snippet" },
  { type: "divider", label: "Divider", hint: "Visually separate", icon: Minus, keys: "divider line hr" },
];

const SHORTCUTS: Array<[string, BlockType]> = [
  ["# ", "h1"],
  ["## ", "h2"],
  ["### ", "h3"],
  ["- ", "bullet"],
  ["* ", "bullet"],
  ["1. ", "numbered"],
  ["[] ", "todo"],
  ["> ", "quote"],
  ["```", "code"],
];

const LIST_TYPES: BlockType[] = ["bullet", "numbered", "todo"];

const TEXT_STYLE: Record<BlockType, string> = {
  paragraph: "text-sm text-neutral-200",
  h1: "text-2xl font-extrabold text-white tracking-tight",
  h2: "text-xl font-bold text-white tracking-tight",
  h3: "text-base font-bold text-white",
  bullet: "text-sm text-neutral-200",
  numbered: "text-sm text-neutral-200",
  todo: "text-sm text-neutral-200",
  quote: "text-sm italic text-neutral-300",
  code: "text-xs font-mono text-emerald-300",
  callout: "text-sm text-neutral-100",
  divider: "",
};

const PLACEHOLDER: Record<BlockType, string> = {
  paragraph: "Type '/' for commands",
  h1: "Heading 1",
  h2: "Heading 2",
  h3: "Heading 3",
  bullet: "List item",
  numbered: "List item",
  todo: "To-do",
  quote: "Quote",
  code: "Code",
  callout: "Callout",
  divider: "",
};

export function BlockEditor({ blocks, onChange, className }: BlockEditorProps) {
  const refs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const [pendingFocus, setPendingFocus] = useState<{ id: string; atEnd: boolean } | null>(null);
  const [menu, setMenu] = useState<{ blockId: string; query: string; index: number } | null>(null);

  const list = useMemo(() => (blocks.length ? blocks : [newBlock("paragraph")]), [blocks]);

  // Move focus after a structural change
  useEffect(() => {
    if (!pendingFocus) return;
    const el = refs.current[pendingFocus.id];
    if (el) {
      el.focus();
      const pos = pendingFocus.atEnd ? el.value.length : 0;
      el.setSelectionRange(pos, pos);
      setPendingFocus(null);
    }
  }, [pendingFocus, list]);

  // Auto-size every textarea to its content
  useEffect(() => {
    Object.values(refs.current).forEach((el) => {
      if (!el) return;
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
    });
  }, [list]);

  const update = (id: string, patch: Partial<Block>) =>
    onChange(list.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  const insertAfter = (id: string, block: Block) => {
    const idx = list.findIndex((b) => b.id === id);
    const next = [...list];
    next.splice(idx + 1, 0, block);
    onChange(next);
    if (block.type !== "divider") setPendingFocus({ id: block.id, atEnd: false });
  };

  const removeBlock = (id: string) => {
    const idx = list.findIndex((b) => b.id === id);
    if (list.length === 1) {
      onChange([newBlock("paragraph")]);
      return;
    }
    const next = list.filter((b) => b.id !== id);
    onChange(next);
    const prev = list[idx - 1] || list[idx + 1];
    if (prev && prev.type !== "divider") setPendingFocus({ id: prev.id, atEnd: true });
  };

  const applyMenuChoice = (blockId: string, type: BlockType) => {
    if (type === "divider") {
      const idx = list.findIndex((b) => b.id === blockId);
      const next = [...list];
      next[idx] = { ...next[idx], type: "divider", text: "" };
      const after = newBlock("paragraph");
      next.splice(idx + 1, 0, after);
      onChange(next);
      setPendingFocus({ id: after.id, atEnd: false });
    } else {
      update(blockId, { type, text: "", checked: type === "todo" ? false : undefined });
      setPendingFocus({ id: blockId, atEnd: true });
    }
    setMenu(null);
  };

  const filteredMenu = (query: string) => {
    const q = query.trim().toLowerCase();
    if (!q) return MENU;
    return MENU.filter((m) => m.label.toLowerCase().includes(q) || m.keys.includes(q));
  };

  const handleChange = (block: Block, value: string) => {
    // Markdown-style shortcuts at the start of a paragraph
    if (block.type === "paragraph") {
      for (const [prefix, type] of SHORTCUTS) {
        if (value === prefix || (prefix === "```" && value.startsWith(prefix))) {
          update(block.id, { type, text: "", checked: type === "todo" ? false : undefined });
          setMenu(null);
          return;
        }
      }
    }
    update(block.id, { text: value });

    // Slash menu: open when the block starts with "/"
    if (value.startsWith("/") && block.type !== "code") {
      setMenu({ blockId: block.id, query: value.slice(1), index: 0 });
    } else if (menu?.blockId === block.id) {
      setMenu(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, block: Block, idx: number) => {
    const el = e.currentTarget;

    if (menu?.blockId === block.id) {
      const items = filteredMenu(menu.query);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMenu({ ...menu, index: Math.min(menu.index + 1, items.length - 1) });
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMenu({ ...menu, index: Math.max(menu.index - 1, 0) });
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const choice = items[menu.index];
        if (choice) applyMenuChoice(block.id, choice.type);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMenu(null);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey && block.type !== "code") {
      e.preventDefault();
      // Empty list item exits the list
      if (LIST_TYPES.includes(block.type) && block.text === "") {
        update(block.id, { type: "paragraph", checked: undefined });
        return;
      }
      const cursor = el.selectionStart;
      const before = block.text.slice(0, cursor);
      const after = block.text.slice(cursor);
      const nextType: BlockType = LIST_TYPES.includes(block.type) ? block.type : "paragraph";
      const created: Block = { ...newBlock(nextType, after), checked: nextType === "todo" ? false : undefined };
      const next = [...list];
      next[idx] = { ...block, text: before };
      next.splice(idx + 1, 0, created);
      onChange(next);
      setPendingFocus({ id: created.id, atEnd: false });
      return;
    }

    if (e.key === "Backspace" && el.selectionStart === 0 && el.selectionEnd === 0) {
      if (block.type !== "paragraph") {
        e.preventDefault();
        update(block.id, { type: "paragraph", checked: undefined });
      } else if (block.text === "" && list.length > 1) {
        e.preventDefault();
        removeBlock(block.id);
      } else if (idx > 0 && list[idx - 1].type !== "divider") {
        // Merge into previous block
        e.preventDefault();
        const prev = list[idx - 1];
        const next = list.filter((b) => b.id !== block.id).map((b) =>
          b.id === prev.id ? { ...b, text: b.text + block.text } : b
        );
        onChange(next);
        setPendingFocus({ id: prev.id, atEnd: true });
      }
      return;
    }

    if (e.key === "ArrowUp" && el.selectionStart === 0 && idx > 0) {
      const prev = list[idx - 1];
      if (prev.type !== "divider") {
        e.preventDefault();
        setPendingFocus({ id: prev.id, atEnd: true });
      }
    }
    if (e.key === "ArrowDown" && el.selectionStart === el.value.length && idx < list.length - 1) {
      const nxt = list[idx + 1];
      if (nxt.type !== "divider") {
        e.preventDefault();
        setPendingFocus({ id: nxt.id, atEnd: false });
      }
    }
  };

  // Running index for numbered lists
  const numberFor = (idx: number) => {
    let n = 1;
    for (let i = idx - 1; i >= 0 && list[i].type === "numbered"; i--) n++;
    return n;
  };

  const addEmptyBlock = () => {
    const last = list[list.length - 1];
    if (last && last.type === "paragraph" && last.text === "") {
      setPendingFocus({ id: last.id, atEnd: true });
      return;
    }
    insertAfter(last.id, newBlock("paragraph"));
  };

  return (
    <div className={cn("w-full min-w-0", className)}>
      {list.map((block, idx) => {
        if (block.type === "divider") {
          return (
            <div key={block.id} className="group relative py-3">
              <hr className="border-neutral-800" />
              <button
                type="button"
                onClick={() => removeBlock(block.id)}
                className="absolute right-0 top-1 text-[10px] text-neutral-600 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
              >
                remove
              </button>
            </div>
          );
        }

        const menuOpen = menu?.blockId === block.id;
        const items = menuOpen ? filteredMenu(menu!.query) : [];

        return (
          <div key={block.id} className="relative">
            <div
              className={cn(
                "flex items-start gap-2 py-0.5",
                block.type === "quote" && "border-l-2 border-red-500/70 pl-3",
                block.type === "callout" && "rounded-xl bg-neutral-800/60 border border-neutral-700/60 p-3 my-1",
                block.type === "code" && "rounded-xl bg-neutral-950 border border-neutral-800 p-3 my-1"
              )}
            >
              {block.type === "bullet" && (
                <span className="mt-[9px] w-1.5 h-1.5 rounded-full bg-neutral-400 flex-shrink-0" />
              )}
              {block.type === "numbered" && (
                <span className="mt-[1px] text-sm text-neutral-400 w-5 text-right flex-shrink-0 font-mono">
                  {numberFor(idx)}.
                </span>
              )}
              {block.type === "todo" && (
                <button
                  type="button"
                  onClick={() => update(block.id, { checked: !block.checked })}
                  className={cn(
                    "mt-[3px] w-4 h-4 rounded-md border flex items-center justify-center flex-shrink-0 transition-colors",
                    block.checked ? "bg-red-500 border-red-500 text-white" : "border-neutral-600"
                  )}
                  aria-label="Toggle to-do"
                >
                  {block.checked && <Check className="w-3 h-3 stroke-[3]" />}
                </button>
              )}
              {block.type === "callout" && <Lightbulb className="w-4 h-4 mt-0.5 text-amber-400 flex-shrink-0" />}

              <textarea
                ref={(el) => {
                  refs.current[block.id] = el;
                }}
                rows={1}
                value={block.text}
                placeholder={PLACEHOLDER[block.type]}
                onChange={(e) => handleChange(block, e.target.value)}
                onKeyDown={(e) => handleKeyDown(e, block, idx)}
                spellCheck={block.type !== "code"}
                className={cn(
                  "flex-1 min-w-0 bg-transparent outline-none resize-none overflow-hidden leading-relaxed placeholder-neutral-600 select-text",
                  TEXT_STYLE[block.type],
                  block.type === "todo" && block.checked && "line-through text-neutral-500"
                )}
              />
            </div>

            {menuOpen && (
              <div className="absolute left-0 top-full z-30 mt-1 w-full max-w-xs max-h-64 overflow-y-auto rounded-2xl bg-neutral-900 border border-neutral-700 shadow-2xl p-1.5">
                {items.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-neutral-500">No results</p>
                ) : (
                  items.map((m, i) => {
                    const Icon = m.icon;
                    return (
                      <button
                        key={m.type}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => applyMenuChoice(block.id, m.type)}
                        className={cn(
                          "w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors",
                          i === menu!.index ? "bg-neutral-800" : "hover:bg-neutral-800/60"
                        )}
                      >
                        <span className="w-8 h-8 rounded-lg bg-neutral-950 border border-neutral-800 flex items-center justify-center flex-shrink-0">
                          <Icon className="w-4 h-4 text-neutral-300" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold text-white truncate">{m.label}</span>
                          <span className="block text-[10px] text-neutral-500 truncate">{m.hint}</span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        );
      })}

      <button
        type="button"
        onClick={addEmptyBlock}
        className="mt-2 flex items-center gap-1.5 text-xs text-neutral-500 hover:text-neutral-300 transition-colors py-1"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add a block</span>
      </button>
    </div>
  );
}
