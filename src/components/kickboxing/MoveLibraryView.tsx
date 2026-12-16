"use client";

import React, { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { AnimPoseKey, MoveCategory, StanceMode } from "@/types/kickboxing";
import { MOVES } from "@/lib/kickboxingData";
import { EXERCISE_MOVES, FighterExercise, buildExerciseMoves } from "@/lib/fighterExercises";
import { FighterCanvas } from "./FighterCanvas";
import { cn } from "@/lib/utils";

interface MoveLibraryViewProps {
  /** Live exercise library from the database (conditioning + calisthenics). */
  exerciseCatalog: FighterExercise[];
  stance: StanceMode;
  onStanceChange: (s: StanceMode) => void;
}

const CATEGORIES: Array<{ id: "all" | MoveCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "punch", label: "Punches & Elbows" },
  { id: "kick", label: "Kicks & Knees" },
  { id: "defense", label: "Defense" },
  { id: "stance", label: "Stance & Footwork" },
  { id: "conditioning", label: "Conditioning" },
  { id: "calisthenics", label: "Calisthenics" },
];

export function MoveLibraryView({ exerciseCatalog, stance, onStanceChange }: MoveLibraryViewProps) {
  const [category, setCategory] = useState<"all" | MoveCategory>("all");
  const [comboBuilder, setComboBuilder] = useState<Array<{ name: string; animKey: AnimPoseKey }>>([
    { name: "1 Jab", animKey: "jab" },
    { name: "2 Cross", animKey: "cross" },
    { name: "RK Kick", animKey: "roundhouse" },
  ]);

  const allMoves = useMemo(() => {
    // Techniques stay in code; exercises come from the live library so new rows show up here.
    const techniques = Object.values(MOVES).filter((move) => !(move.id in EXERCISE_MOVES));
    return [...techniques, ...Object.values(buildExerciseMoves(exerciseCatalog))];
  }, [exerciseCatalog]);

  const moveList = allMoves.filter(
    (m) => category === "all" || m.category === category
  );

  const sequence = comboBuilder.map((c) => c.animKey);

  return (
    <div className="lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-6 lg:items-start space-y-4 lg:space-y-0">
      {/* Live Combo Lab (sticky on desktop) */}
      <div className="space-y-3 lg:sticky lg:top-2">
        <FighterCanvas
          sequence={sequence.length ? sequence : ["guard"]}
          stance={stance}
          onStanceChange={onStanceChange}
        />

        <div className="p-3 rounded-2xl bg-neutral-900/60 border border-neutral-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
              Combo Lab ({comboBuilder.length}/6)
            </span>
            {comboBuilder.length > 0 && (
              <button
                type="button"
                onClick={() => setComboBuilder([])}
                className="flex items-center gap-1 text-[11px] text-neutral-400 hover:text-red-400"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-h-[28px]">
            {comboBuilder.length === 0 ? (
              <span className="text-xs text-neutral-500">
                Tap moves to preview any custom combo
              </span>
            ) : (
              comboBuilder.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setComboBuilder((prev) => prev.filter((_, i) => i !== idx))}
                  className="px-2.5 py-1 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 text-[11px] font-semibold hover:bg-red-500/25"
                  title="Tap to remove from combo"
                >
                  {item.name} ×
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Right Column: Category Filter & Move Encyclopedia */}
      <div className="space-y-3 min-w-0">

      {/* Category Filter */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategory(c.id)}
            className={cn(
              "px-3 py-1 rounded-full text-xs font-semibold border whitespace-nowrap transition-colors",
              category === c.id
                ? "bg-red-500 border-red-500 text-white"
                : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white"
            )}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Move Cards */}
      <div className="space-y-2">
        {moveList.map((move) => (
          <div
            key={move.id}
            className="p-3.5 rounded-2xl bg-neutral-900/40 border border-neutral-800/80 flex items-center justify-between gap-3"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {move.code && (
                  <span className="px-2 py-0.5 rounded-full bg-neutral-800 text-red-400 font-mono text-[10px] font-bold">
                    {move.code}
                  </span>
                )}
                <p className="text-sm font-bold text-white truncate">{move.name}</p>
              </div>
              <p className="text-xs text-neutral-400 mt-1 line-clamp-2">{move.shortDesc}</p>
            </div>

            <div className="flex flex-col sm:flex-row gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={() =>
                  setComboBuilder([{ name: move.code ? `${move.code}` : move.name.split(" ")[0], animKey: move.animKey }])
                }
                className="px-2.5 py-1.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-[11px] font-semibold text-white"
              >
                Watch
              </button>
              <button
                type="button"
                disabled={comboBuilder.length >= 6}
                onClick={() =>
                  setComboBuilder((prev) =>
                    prev.length < 6
                      ? [...prev, { name: move.code || move.name.split(" ")[0], animKey: move.animKey }]
                      : prev
                  )
                }
                className="px-2.5 py-1.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 hover:bg-red-500/25 disabled:opacity-40 text-[11px] font-semibold"
              >
                + Combo
              </button>
            </div>
          </div>
        ))}
      </div>
      </div>
    </div>
  );
}
