"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "framer-motion";
import { Camera, Loader2, Pause, Play, RotateCw } from "lucide-react";
import { AnimPoseKey, StanceMode } from "@/types/kickboxing";
import { POSE_OVERLAYS } from "@/lib/mannequinPoses";
import type { CameraPreset } from "./Mannequin3D";
import { loadMannequin } from "@/lib/lazyApps";
import { cn } from "@/lib/utils";

// The 3D engine is a big download, so the lesson shows first and the fighter follows.
const Mannequin3D = dynamic(() => loadMannequin().then((m) => m.Mannequin3D), {
  ssr: false,
  loading: () => (
    <div className="w-full h-80 flex items-center justify-center text-orange-400">
      <Loader2 className="w-6 h-6 animate-spin" aria-label="Loading fighter" />
    </div>
  ),
});

interface FighterCanvasProps {
  sequence: AnimPoseKey[];
  stance: StanceMode;
  onStanceChange?: (s: StanceMode) => void;
  compact?: boolean;
  externalActivePose?: AnimPoseKey;
}

const CAMERA_OPTIONS: { id: CameraPreset; label: string }[] = [
  { id: "studio", label: "3/4" },
  { id: "front", label: "Front" },
  { id: "side", label: "Side" },
];

export function FighterCanvas({
  sequence,
  stance,
  onStanceChange,
  compact = false,
  externalActivePose,
}: FighterCanvasProps) {
  const safeSeq: AnimPoseKey[] = useMemo(
    () => (sequence.length > 0 ? sequence : ["guard"]),
    [sequence]
  );

  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState<number>(1);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("studio");

  const activeKey: AnimPoseKey =
    externalActivePose ?? safeSeq[stepIndex % safeSeq.length] ?? "guard";
  const activeOverlay = POSE_OVERLAYS[activeKey];

  const handleSelectStep = (idx: number) => {
    setStepIndex(idx);
    setIsPlaying(false);
  };

  const handleCycleCamera = () => {
    const idx = CAMERA_OPTIONS.findIndex((c) => c.id === cameraPreset);
    const next = CAMERA_OPTIONS[(idx + 1) % CAMERA_OPTIONS.length];
    setCameraPreset(next.id);
  };

  return (
    <div className="rounded-2xl bg-[#0e0a08] border border-neutral-800/90 overflow-hidden relative shadow-xl">
      {/* Top Overlay Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5 pb-1.5 bg-[#120d0a] border-b border-white/5 relative z-10">
        <div className="flex items-center gap-1.5">
          {/* Step title cross-fades like the reference video's lesson captions */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={activeOverlay.badgeLabel}
              initial={{ opacity: 0, y: 4, filter: "blur(2px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -4, filter: "blur(2px)" }}
              transition={{ duration: 0.22, ease: "easeInOut" }}
              className="px-2.5 py-0.5 rounded-full bg-orange-500/15 border border-orange-500/35 text-orange-300 text-[11px] font-bold tracking-tight"
            >
              {activeOverlay.badgeLabel}
            </motion.span>
          </AnimatePresence>
          {!externalActivePose && safeSeq.length > 1 && (
            <span className="text-[10px] font-mono text-neutral-400">
              {(stepIndex % safeSeq.length) + 1}/{safeSeq.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {compact ? (
            <button
              type="button"
              onClick={handleCycleCamera}
              className="flex items-center gap-1 px-2 py-1 rounded-full bg-neutral-900 border border-neutral-800 text-[10px] font-semibold text-neutral-300 hover:text-white transition-colors"
              title="Switch 3D camera angle"
            >
              <Camera className="w-3 h-3 text-orange-400" />
              <span>{CAMERA_OPTIONS.find((c) => c.id === cameraPreset)?.label}</span>
            </button>
          ) : (
            <div className="flex items-center bg-neutral-900/90 border border-neutral-800 rounded-full p-0.5">
              {CAMERA_OPTIONS.map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => setCameraPreset(cam.id)}
                  className={cn(
                    "px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors",
                    cameraPreset === cam.id
                      ? "bg-orange-500/20 text-orange-300 border border-orange-500/30"
                      : "text-neutral-400 hover:text-white"
                  )}
                >
                  {cam.label}
                </button>
              ))}
            </div>
          )}

          {onStanceChange && (
            <button
              type="button"
              onClick={() => onStanceChange(stance === "orthodox" ? "southpaw" : "orthodox")}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-neutral-900 border border-neutral-800 text-[10px] font-semibold text-neutral-300 hover:text-white transition-colors"
              title="Mirror stance for Orthodox or Southpaw"
            >
              <RotateCw className="w-3 h-3 text-amber-400" />
              <span>{stance === "orthodox" ? "Orthodox (L)" : "Southpaw (R)"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Interactive 3D WebGL Mannequin Arena */}
      <Mannequin3D
        sequence={safeSeq}
        stance={stance}
        isPlaying={isPlaying}
        speed={speed}
        cameraPreset={cameraPreset}
        externalActivePose={externalActivePose}
        compact={compact}
        stepIndex={stepIndex % safeSeq.length}
        onStepChange={setStepIndex}
      />

      {/* Interactive Sequence Breakdown Pills */}
      {!externalActivePose && safeSeq.length > 1 && !compact && (
        <div className="flex items-center gap-1.5 px-3 py-1.5 overflow-x-auto bg-[#120d0a] border-t border-white/5 no-scrollbar">
          {safeSeq.map((poseKey, idx) => {
            const isCurrent = idx === stepIndex % safeSeq.length;
            return (
              <button
                key={`${poseKey}-${idx}`}
                type="button"
                onClick={() => handleSelectStep(idx)}
                className={cn(
                  "shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors border",
                  isCurrent
                    ? "bg-orange-500/20 border-orange-500/40 text-orange-200"
                    : "bg-neutral-900/70 border-neutral-800/80 text-neutral-400 hover:text-neutral-200"
                )}
              >
                {idx + 1}. {POSE_OVERLAYS[poseKey].badgeLabel}
              </button>
            );
          })}
        </div>
      )}

      {/* Playback Controls Bar */}
      {!externalActivePose && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#120d0a] border-t border-white/5">
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-neutral-900 hover:bg-neutral-800 text-xs font-semibold text-white transition-colors"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isPlaying ? "Pause" : "Play"}</span>
          </button>

          <div className="flex items-center gap-1">
            {([0.5, 1, 1.25] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setSpeed(spd)}
                className={cn(
                  "px-2 py-0.5 rounded-full text-[10px] font-mono font-bold transition-colors",
                  speed === spd
                    ? "bg-orange-500 text-white"
                    : "bg-neutral-900 text-neutral-400 hover:text-white"
                )}
              >
                {spd}x{spd === 0.5 ? " Slow" : ""}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
