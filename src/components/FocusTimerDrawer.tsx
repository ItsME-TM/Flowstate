"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import {
  Play,
  Pause,
  Square,
  CheckCircle,
  X,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  ChevronDown,
  Coffee,
  Waves,
} from "lucide-react";
import { FocusSessionState } from "@/types/flowstate";
import { useFocusClock } from "@/lib/useFocusClock";
import { IOS_EASE, SPRING_SHEET, SPRING_BOUNCE } from "@/lib/animations";

type AmbientMode = "off" | "brown" | "rain";

interface FocusTimerDrawerProps {
  session: FocusSessionState | null;
  isMinimized: boolean;
  onMinimize: (minimized: boolean) => void;
  onPause: () => void;
  onResume: () => void;
  onExtend?: (minutes: number) => void;
  onStartBreak?: (minutes?: number) => void;
  onStop: (completed?: boolean) => void;
}

export function FocusTimerDrawer({
  session: savedSession,
  isMinimized,
  onMinimize,
  onPause,
  onResume,
  onExtend,
  onStartBreak,
  onStop,
}: FocusTimerDrawerProps) {
  const session = useFocusClock(savedSession);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [ambientMode, setAmbientMode] = useState<AmbientMode>("off");
  const ambientCtxRef = useRef<{ ctx: AudioContext; stop: () => void } | null>(null);
  const dragControls = useDragControls();

  // Play chime sound using Web Audio API
  const playChime = useCallback(() => {
    if (!soundEnabled || typeof window === "undefined") return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
      osc.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.3); // A5
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.8);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.8);
    } catch (e) {
      console.warn("Audio playback not supported", e);
    }
  }, [soundEnabled]);

  const hasSession = Boolean(session);
  const sessionTaskId = session?.taskId;
  const sessionPaused = session?.isPaused;
  const sessionRemaining = session?.remainingSeconds;

  // Trigger chime when timer completes
  useEffect(() => {
    if (hasSession && sessionRemaining === 0) {
      playChime();
    }
  }, [hasSession, sessionRemaining, playChime]);

  // Synthesize offline ambient soundscapes via Web Audio API
  useEffect(() => {
    const cleanup = () => {
      if (ambientCtxRef.current) {
        try {
          ambientCtxRef.current.stop();
          void ambientCtxRef.current.ctx.close();
        } catch {
          // ignore audio context cleanup errors
        }
        ambientCtxRef.current = null;
      }
    };

    const shouldPlay = hasSession && !sessionPaused && ambientMode !== "off";
    if (!shouldPlay || typeof window === "undefined") {
      cleanup();
      return cleanup;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);

      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        if (ambientMode === "brown") {
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 2.5;
        } else {
          data[i] = white * 0.35;
        }
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = ambientMode === "brown" ? "lowpass" : "bandpass";
      filter.frequency.value = ambientMode === "brown" ? 280 : 950;
      if (ambientMode === "rain") filter.Q.value = 0.7;

      const gain = ctx.createGain();
      gain.gain.value = ambientMode === "brown" ? 0.14 : 0.09;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();

      ambientCtxRef.current = {
        ctx,
        stop: () => source.stop(),
      };
    } catch {
      // ignore unsupported Web Audio
    }

    return cleanup;
  }, [ambientMode, hasSession, sessionTaskId, sessionPaused]);

  const totalSeconds = session ? session.targetDurationMinutes * 60 : 1500;
  const progressRatio = session && totalSeconds > 0 ? (totalSeconds - session.remainingSeconds) / totalSeconds : 0;
  const minutes = session ? Math.floor(session.remainingSeconds / 60) : 25;
  const seconds = session ? session.remainingSeconds % 60 : 0;
  const timeString = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  // Sync live countdown to browser tab title
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (session) {
      const status = session.isPaused ? "Paused" : "Focus";
      document.title = `${timeString} · ${status} — FlowState`;
    } else {
      document.title = "FlowState";
    }
    return () => {
      document.title = "FlowState";
    };
  }, [session, timeString]);

  // SVG circle calculation
  const radius = 80;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - progressRatio * circumference;

  return (
    <AnimatePresence>
      {session && isMinimized && (
        <motion.div
          key="focus-mini-pill"
          initial={{ opacity: 0, y: 24, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.94 }}
          transition={{ duration: 0.24, ease: IOS_EASE }}
          className="fixed left-4 right-20 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 bottom-[calc(5.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-8 z-40 sm:w-full sm:max-w-sm pointer-events-auto"
        >
          <div
            onClick={() => onMinimize(false)}
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-full bg-neutral-900/95 border border-red-500/30 glass shadow-2xl cursor-pointer hover:border-red-500/50 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <motion.span
                animate={
                  session.isPaused
                    ? { opacity: 0.4, scale: 1 }
                    : { scale: [1, 1.35, 1], opacity: [0.6, 1, 0.6] }
                }
                transition={{ repeat: Infinity, duration: 2, ease: "easeInOut" }}
                className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0"
              />
              <span className="text-xs font-mono font-bold text-white flex-shrink-0">
                {timeString}
              </span>
              <span className="text-xs text-neutral-300 truncate">
                {session.taskTitle}
              </span>
            </div>

            <div className="flex items-center gap-1 flex-shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={SPRING_BOUNCE}
                onClick={(e) => {
                  e.stopPropagation();
                  if (session.isPaused) onResume();
                  else onPause();
                }}
                className="p-1.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-white transition-colors"
                aria-label={session.isPaused ? "Resume focus" : "Pause focus"}
              >
                {session.isPaused ? (
                  <Play className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                )}
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={SPRING_BOUNCE}
                onClick={(e) => {
                  e.stopPropagation();
                  onStop(false);
                }}
                className="p-1.5 rounded-full text-neutral-400 hover:text-red-400 hover:bg-neutral-800 transition-colors"
                aria-label="Stop focus session"
              >
                <X className="w-3.5 h-3.5" />
              </motion.button>
            </div>
          </div>
        </motion.div>
      )}

      {session && !isMinimized && (
        <div key="focus-full-drawer" className="fixed inset-0 z-50 pointer-events-none flex flex-col justify-end">
          {/* Backdrop for distraction-free mode with smooth fade */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: isFullScreen ? 0.96 : 0.45 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: IOS_EASE }}
            onClick={() => !isFullScreen && onMinimize(true)}
            className="absolute inset-0 bg-black pointer-events-auto backdrop-blur-md"
          />

          {/* Focus Timer Sheet with iOS spring physics & handle drag to minimize */}
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={SPRING_SHEET}
            drag={!isFullScreen ? "y" : false}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.45 }}
            onDragEnd={(_, info) => {
              if (!isFullScreen && (info.offset.y > 100 || info.velocity.y > 500)) {
                onMinimize(true);
              }
            }}
            className={`pointer-events-auto w-full mx-auto relative glass border-t border-neutral-800 shadow-2xl flex flex-col items-center transition-all duration-400 ${
              isFullScreen
                ? "h-full max-w-full justify-center p-8 pt-[calc(env(safe-area-inset-top,0px)+2rem)] pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] bg-neutral-950"
                : "rounded-t-3xl max-w-lg p-6 bg-neutral-900/95 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)]"
            }`}
          >
            {!isFullScreen && (
              <div
                onPointerDown={(e) => dragControls.start(e)}
                className="w-full flex justify-center pb-3 -mt-2 touch-none cursor-grab sm:hidden"
              >
                <span className="w-10 h-1 rounded-full bg-neutral-700" />
              </div>
            )}
            {/* Top Sheet Drag/Action Bar */}
            <div
              onPointerDown={(e) => {
                if (!isFullScreen) dragControls.start(e);
              }}
              className="w-full flex items-center justify-between mb-4 touch-none"
            >
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-red-500">
                <motion.span
                  animate={{ scale: [1, 1.35, 1], opacity: [0.6, 1, 0.6] }}
                  transition={{ repeat: Infinity, duration: 2.4, ease: "easeInOut" }}
                  className="w-2 h-2 rounded-full bg-red-500 shadow-sm shadow-red-500/50"
                />
                <span>Deep Focus Mode</span>
              </div>

              <div className="flex items-center gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  transition={SPRING_BOUNCE}
                  onClick={() => {
                    setIsFullScreen(false);
                    onMinimize(true);
                  }}
                  className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
                  title="Minimize to floating pill"
                  aria-label="Minimize timer"
                >
                  <ChevronDown className="w-4 h-4" />
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  transition={SPRING_BOUNCE}
                  onClick={() => setSoundEnabled(!soundEnabled)}
                  className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
                  title={soundEnabled ? "Mute audio" : "Enable sound chime"}
                >
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-neutral-500" />
                  )}
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  transition={SPRING_BOUNCE}
                  onClick={() => setIsFullScreen(!isFullScreen)}
                  className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
                  title={isFullScreen ? "Minimize" : "Distraction-free Fullscreen"}
                >
                  {isFullScreen ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  transition={SPRING_BOUNCE}
                  onClick={() => onStop(false)}
                  className="p-1.5 rounded-full text-neutral-400 hover:text-red-400 hover:bg-neutral-800 transition-colors"
                  title="Cancel Focus Session"
                >
                  <X className="w-4 h-4" />
                </motion.button>
              </div>
            </div>

            {/* Current Task Details */}
            <div className="text-center max-w-sm mb-6">
              <h2 className="text-lg font-bold text-white tracking-tight line-clamp-2">
                {session.taskTitle}
              </h2>
              <p className="text-xs text-neutral-400 mt-1 flex items-center justify-center gap-1.5">
                <span>Sprint: {session.targetDurationMinutes} mins</span>
                <span>•</span>
                <span>Elapsed: {Math.floor(session.elapsedSeconds / 60)}m</span>
              </p>
            </div>

            {/* Circular Countdown Ring with gentle breathing ambient aura */}
            <div className="relative flex items-center justify-center my-2">
              <motion.div
                animate={
                  session.isRunning && !session.isPaused
                    ? { scale: [1, 1.025, 1], opacity: [0.35, 0.65, 0.35] }
                    : { scale: 1, opacity: 0.2 }
                }
                transition={{ repeat: Infinity, duration: 4, ease: "easeInOut" }}
                className="absolute inset-0 rounded-full bg-red-500/10 blur-xl pointer-events-none"
              />

              <svg className="w-52 h-52 transform -rotate-90">
                {/* Background track */}
                <circle
                  cx="104"
                  cy="104"
                  r={radius}
                  className="text-neutral-800"
                  strokeWidth="8"
                  stroke="currentColor"
                  fill="transparent"
                />
                {/* Animated Progress Arc */}
                <circle
                  cx="104"
                  cy="104"
                  r={radius}
                  className="text-red-500 transition-all duration-700 ease-out"
                  strokeWidth="8"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="transparent"
                />
              </svg>

              {/* Time Display */}
              <div className="absolute flex flex-col items-center">
                <span className="text-4xl font-extrabold text-white font-mono tracking-tighter">
                  {timeString}
                </span>
                <span className="text-[11px] font-semibold text-neutral-500 uppercase tracking-widest mt-1">
                  {session.isPaused ? "PAUSED" : "FOCUSING"}
                </span>
              </div>
            </div>

            {/* Controls with tactile spring feedback */}
            <div className="flex items-center gap-4 mt-6">
              {/* End / Stop session */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={SPRING_BOUNCE}
                onClick={() => onStop(false)}
                className="p-3.5 rounded-full bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700 transition-colors shadow-md"
                title="End session early"
              >
                <Square className="w-5 h-5 fill-current" />
              </motion.button>

              {/* Pause / Resume */}
              {session.isPaused ? (
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.9 }}
                  transition={SPRING_BOUNCE}
                  onClick={onResume}
                  className="p-4 rounded-full bg-red-500 text-white hover:bg-red-400 transition-colors shadow-xl shadow-red-500/30"
                  title="Resume focus"
                >
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                </motion.button>
              ) : (
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.9 }}
                  transition={SPRING_BOUNCE}
                  onClick={onPause}
                  className="p-4 rounded-full bg-neutral-800 border border-neutral-700 text-white hover:bg-neutral-700 transition-colors shadow-xl"
                  title="Pause timer"
                >
                  <Pause className="w-7 h-7 fill-current" />
                </motion.button>
              )}

              {/* Complete Task & Finish */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={SPRING_BOUNCE}
                onClick={() => onStop(true)}
                className="p-3.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500 hover:text-white transition-colors shadow-md"
                title="Mark Task Complete & Finish"
              >
                <CheckCircle className="w-5 h-5" />
              </motion.button>
            </div>

            {/* Quick Extend, Break & Ambient Audio Row */}
            <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
              {onExtend && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  transition={SPRING_BOUNCE}
                  onClick={() => onExtend(5)}
                  className="px-3 py-1.5 rounded-full bg-neutral-800/90 border border-neutral-700/80 text-xs font-mono font-semibold text-neutral-300 hover:text-white hover:border-neutral-600 transition-colors"
                >
                  +5m
                </motion.button>
              )}

              {onStartBreak && session.remainingSeconds === 0 && session.taskId !== "break-session" && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  transition={SPRING_BOUNCE}
                  onClick={() => onStartBreak(5)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-500/20 border border-blue-500/30 text-blue-300 hover:bg-blue-500/30 text-xs font-semibold transition-colors"
                >
                  <Coffee className="w-3.5 h-3.5" />
                  <span>5m Break</span>
                </motion.button>
              )}

              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={SPRING_BOUNCE}
                onClick={() =>
                  setAmbientMode((m) => (m === "off" ? "brown" : m === "brown" ? "rain" : "off"))
                }
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors ${
                  ambientMode !== "off"
                    ? "bg-red-500/15 border-red-500/30 text-red-300"
                    : "bg-neutral-800/90 border-neutral-700/80 text-neutral-400 hover:text-white"
                }`}
                title="Cycle offline ambient focus sound"
              >
                <Waves className="w-3.5 h-3.5" />
                <span>
                  {ambientMode === "off"
                    ? "Ambient: Off"
                    : ambientMode === "brown"
                    ? "Deep Hum"
                    : "Soft Rain"}
                </span>
              </motion.button>
            </div>

            <p className="text-[11px] text-neutral-500 mt-4 text-center">
              Tap green check to log time and mark task complete
            </p>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
