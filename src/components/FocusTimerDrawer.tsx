"use client";

import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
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
} from "lucide-react";
import { FocusSessionState } from "@/types/flowstate";
import { IOS_EASE, SPRING_SHEET, SPRING_BOUNCE } from "@/lib/animations";

interface FocusTimerDrawerProps {
  session: FocusSessionState | null;
  onPause: () => void;
  onResume: () => void;
  onStop: (completed?: boolean) => void;
}

export function FocusTimerDrawer({
  session,
  onPause,
  onResume,
  onStop,
}: FocusTimerDrawerProps) {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFullScreen, setIsFullScreen] = useState(false);

  // Play chime sound using Web Audio API
  const playChime = () => {
    if (!soundEnabled || typeof window === "undefined") return;
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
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
  };

  // Trigger chime when timer completes
  useEffect(() => {
    if (session && session.remainingSeconds === 0) {
      playChime();
    }
  }, [session?.remainingSeconds]);

  const totalSeconds = session ? session.targetDurationMinutes * 60 : 1500;
  const progressRatio = session && totalSeconds > 0 ? (totalSeconds - session.remainingSeconds) / totalSeconds : 0;
  const minutes = session ? Math.floor(session.remainingSeconds / 60) : 25;
  const seconds = session ? session.remainingSeconds % 60 : 0;
  const timeString = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  // SVG circle calculation
  const radius = 80;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - progressRatio * circumference;

  return (
    <AnimatePresence>
      {session && (
        <div className="fixed inset-0 z-50 pointer-events-none flex flex-col justify-end">
          {/* Backdrop for distraction-free mode with smooth fade */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: isFullScreen ? 0.96 : 0.45 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: IOS_EASE }}
            className="absolute inset-0 bg-black pointer-events-auto backdrop-blur-md"
          />

          {/* Focus Timer Sheet with iOS spring physics */}
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={SPRING_SHEET}
            className={`pointer-events-auto w-full mx-auto relative glass border-t border-neutral-800 shadow-2xl flex flex-col items-center transition-all duration-400 gpu-accelerated ${
              isFullScreen
                ? "h-full max-w-full justify-center p-8 bg-neutral-950"
                : "rounded-t-3xl max-w-lg p-6 bg-neutral-900/95 pb-10"
            }`}
          >
            {/* Top Sheet Drag/Action Bar */}
            <div className="w-full flex items-center justify-between mb-4">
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

            <p className="text-[11px] text-neutral-500 mt-4 text-center">
              Tap green check to log time and mark task complete
            </p>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
