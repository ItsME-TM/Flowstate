"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { getFormattedDate } from "@/lib/storage";
import { clearWorkout, loadWorkout, saveWorkout } from "@/lib/workoutResume";
import {
  advanceClock,
  clockPosition,
  pauseClock,
  readClock,
  resumeClock,
  startClock,
  timerIntervals,
  type ClockInterval,
  type ClockState,
} from "@/lib/workoutClock";
import { motion } from "framer-motion";
import {
  Play,
  Pause,
  Square,
  Volume2,
  VolumeX,
  Flame,
  Dumbbell,
  Sliders,
} from "lucide-react";
import { StanceMode, WorkoutProgram } from "@/types/kickboxing";
import { HOME_WORKOUTS } from "@/lib/kickboxingData";
import { FighterCanvas } from "./FighterCanvas";
import {
  playBoxingBell,
  playLessonCompleteChime,
  playWarningClapper,
  speakCoachCallout,
  stopCoachSpeech,
} from "@/lib/boxingAudio";
import { SPRING_BOUNCE } from "@/lib/animations";
import { cn } from "@/lib/utils";

interface WorkoutTimerViewProps {
  stance: StanceMode;
  onStanceChange: (s: StanceMode) => void;
  onWorkoutComplete: (rounds: number, minutes: number) => void;
}

type TimerPhase = "idle" | "prep" | "work" | "rest" | "finished";

const PREP_SECONDS = 5;

/** A round-timer workout under way, as kept on the device. */
interface SavedTimerWorkout {
  clock: ClockState;
  workoutId: string;
  customMode: boolean;
  customRounds: number;
  customWorkSec: number;
  customRestSec: number;
  voiceEnabled: boolean;
  bellEnabled: boolean;
}

export function WorkoutTimerView({
  stance,
  onStanceChange,
  onWorkoutComplete,
}: WorkoutTimerViewProps) {
  // A workout under way is kept on the device and runs on the wall clock, like the daily session
  // (src/lib/workoutResume.ts, src/lib/workoutClock.ts): switching apps or reloading doesn't stop it.
  const [saved] = useState(() => loadWorkout<SavedTimerWorkout>("timer", getFormattedDate(0)));
  const [selectedWorkout, setSelectedWorkout] = useState<WorkoutProgram>(
    () => HOME_WORKOUTS.find((w) => w.id === saved?.workoutId) ?? HOME_WORKOUTS[0]
  );
  const [customMode, setCustomMode] = useState(() => saved?.customMode ?? false);
  const [customRounds, setCustomRounds] = useState(() => saved?.customRounds ?? 3);
  const [customWorkSec, setCustomWorkSec] = useState(() => saved?.customWorkSec ?? 120);
  const [customRestSec, setCustomRestSec] = useState(() => saved?.customRestSec ?? 30);

  const [phase, setPhase] = useState<TimerPhase>(() => (saved ? "prep" : "idle"));
  const [isPaused, setIsPaused] = useState(() => saved?.clock.endsAt === null);
  const [currentRound, setCurrentRound] = useState(1);
  const [remainingSec, setRemainingSec] = useState(0);
  const [comboIdx, setComboIdx] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(() => saved?.voiceEnabled ?? true);
  const [bellEnabled, setBellEnabled] = useState(() => saved?.bellEnabled ?? true);

  const activeRounds = customMode ? customRounds : selectedWorkout.rounds;
  const activeWorkSec = customMode ? customWorkSec : selectedWorkout.roundSeconds;
  const activeRestSec = customMode ? customRestSec : selectedWorkout.restSeconds;

  const currentCombo = selectedWorkout.combos[comboIdx % selectedWorkout.combos.length];

  // Work, rest, work, ... work: no rest after the last round.
  const intervals = useMemo<ClockInterval[]>(
    () => timerIntervals(activeRounds, activeWorkSec, activeRestSec),
    [activeRounds, activeWorkSec, activeRestSec]
  );

  const clockRef = useRef<ClockState | null>(saved ? readClock(saved.clock, intervals.length) : null);
  const lastComboRef = useRef(-1);
  const lastRemainingRef = useRef<number | null>(null);
  const settingsRef = useRef({ intervals, activeRounds, activeWorkSec, bellEnabled, voiceEnabled, selectedWorkout, onWorkoutComplete });
  useEffect(() => {
    settingsRef.current = { intervals, activeRounds, activeWorkSec, bellEnabled, voiceEnabled, selectedWorkout, onWorkoutComplete };
  }, [intervals, activeRounds, activeWorkSec, bellEnabled, voiceEnabled, selectedWorkout, onWorkoutComplete]);

  const saveProgress = () => {
    const clock = clockRef.current;
    if (!clock) return;
    const s = settingsRef.current;
    saveWorkout<SavedTimerWorkout>(
      "timer",
      {
        clock,
        workoutId: s.selectedWorkout.id,
        customMode: customModeRef.current.customMode,
        customRounds: customModeRef.current.customRounds,
        customWorkSec: customModeRef.current.customWorkSec,
        customRestSec: customModeRef.current.customRestSec,
        voiceEnabled: s.voiceEnabled,
        bellEnabled: s.bellEnabled,
      },
      getFormattedDate(0)
    );
  };
  const customModeRef = useRef({ customMode, customRounds, customWorkSec, customRestSec });
  useEffect(() => {
    customModeRef.current = { customMode, customRounds, customWorkSec, customRestSec };
  }, [customMode, customRounds, customWorkSec, customRestSec]);

  /** Shows where the clock is now, with the bell and callout for a round that has just started. */
  const syncFromClock = (announce: boolean) => {
    const clock = clockRef.current;
    if (!clock) return;
    const s = settingsRef.current;
    const now = Date.now();
    const { state, advanced } = advanceClock(clock, s.intervals, now, PREP_SECONDS);
    clockRef.current = state;
    const position = clockPosition(state, s.intervals, now, PREP_SECONDS);
    if (position.finished) {
      clockRef.current = null;
      clearWorkout("timer");
      playBoxingBell(3, s.bellEnabled);
      playLessonCompleteChime(s.bellEnabled);
      speakCoachCallout("Time! Great session!", s.voiceEnabled);
      setPhase("finished");
      setRemainingSec(0);
      s.onWorkoutComplete(s.activeRounds, Math.max(1, Math.round((s.activeRounds * s.activeWorkSec) / 60)));
      return;
    }
    const interval = state.index >= 0 ? s.intervals[state.index] : undefined;
    const nextPhase: TimerPhase = !interval ? "prep" : interval.isRest ? "rest" : "work";
    const round = state.index < 0 ? 1 : Math.floor(state.index / 2) + 1;
    setPhase(nextPhase);
    setCurrentRound(round);
    setRemainingSec(position.remaining);

    // A fresh combo every 7 seconds of work, counted across rounds.
    const combos = s.selectedWorkout.combos.length || 1;
    const workDone = state.workSeconds + (nextPhase === "work" ? position.elapsed : 0);
    const combo = Math.floor(workDone / 7) % combos;
    setComboIdx(combo);

    if (announce && advanced > 0) {
      if (nextPhase === "work") {
        playBoxingBell(1, s.bellEnabled);
        const first = s.selectedWorkout.combos[combo];
        speakCoachCallout(round === 1 ? first?.spoken ?? "Fight!" : `Round ${round}! Hands up!`, s.voiceEnabled);
      } else if (nextPhase === "rest") {
        playBoxingBell(2, s.bellEnabled);
        speakCoachCallout("Rest! Deep breaths.", s.voiceEnabled);
      }
    } else if (announce && nextPhase === "work" && combo !== lastComboRef.current && lastComboRef.current !== -1) {
      const c = s.selectedWorkout.combos[combo];
      if (c) speakCoachCallout(c.spoken, s.voiceEnabled);
    }
    if (announce && nextPhase === "work" && position.remaining === 10 && lastRemainingRef.current === 11) {
      playWarningClapper(s.bellEnabled);
    }
    lastComboRef.current = combo;
    lastRemainingRef.current = position.remaining;
    if (advanced > 0) saveProgress();
  };

  const startWorkout = () => {
    clockRef.current = startClock(Date.now(), PREP_SECONDS);
    lastComboRef.current = -1;
    lastRemainingRef.current = null;
    setCurrentRound(1);
    setComboIdx(0);
    setIsPaused(false);
    setPhase("prep");
    setRemainingSec(PREP_SECONDS);
    saveProgress();
    speakCoachCallout("Get ready! Guard up!", voiceEnabled);
  };

  const stopWorkout = () => {
    clockRef.current = null;
    clearWorkout("timer");
    setPhase("idle");
    setIsPaused(false);
    stopCoachSpeech();
  };

  const togglePause = () => {
    const clock = clockRef.current;
    if (!clock) return;
    const now = Date.now();
    if (isPaused) {
      clockRef.current = resumeClock(clock, now);
      setIsPaused(false);
    } else {
      clockRef.current = pauseClock(advanceClock(clock, settingsRef.current.intervals, now, PREP_SECONDS).state, now);
      setIsPaused(true);
    }
    saveProgress();
  };

  // A saved workout that can't be read is dropped; one that can is shown where it is now.
  useEffect(() => {
    if (saved && !clockRef.current) {
      clearWorkout("timer");
      setPhase("idle");
      setIsPaused(false);
    } else if (clockRef.current) {
      syncFromClock(false);
    }
    // Runs once, for the workout found when the view opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Main countdown loop. It also catches up straight away when the page comes back from the background.
  useEffect(() => {
    if (phase === "idle" || phase === "finished" || isPaused) return;
    const id = window.setInterval(() => syncFromClock(document.visibilityState === "visible"), 250);
    const onVisible = () => {
      if (document.visibilityState === "visible") syncFromClock(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // syncFromClock only reads refs, so the loop does not need to restart for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase === "idle" || phase === "finished", isPaused]);

  useEffect(() => {
    if (phase !== "idle" && phase !== "finished") saveProgress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPaused, voiceEnabled, bellEnabled]);

  useEffect(() => () => stopCoachSpeech(), []);

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const clockStr = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  if (phase !== "idle") {
    return (
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6 lg:items-start space-y-4 lg:space-y-0">
        <div className="space-y-4">
        {/* Live Round Header */}
        <div
          className={cn(
            "p-4 rounded-2xl border text-center transition-colors",
            phase === "work"
              ? "bg-red-950/30 border-red-500/40"
              : phase === "rest"
              ? "bg-emerald-950/30 border-emerald-500/40"
              : phase === "finished"
              ? "bg-amber-950/30 border-amber-500/40"
              : "bg-neutral-900 border-neutral-800"
          )}
        >
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="font-bold uppercase tracking-wider text-neutral-300">
              {phase === "prep"
                ? "Get Ready"
                : phase === "work"
                ? `Round ${currentRound} / ${activeRounds}`
                : phase === "rest"
                ? "Active Rest"
                : "Workout Complete"}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setVoiceEnabled((v) => !v)}
                className={cn(
                  "px-2.5 py-1 rounded-full text-[10px] font-semibold border",
                  voiceEnabled
                    ? "bg-red-500/15 border-red-500/30 text-red-300"
                    : "bg-neutral-900 border-neutral-800 text-neutral-400"
                )}
              >
                Coach {voiceEnabled ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                onClick={() => setBellEnabled((v) => !v)}
                className="p-1.5 rounded-full bg-neutral-900 border border-neutral-800 text-neutral-300"
                aria-label="Toggle bell"
              >
                {bellEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-400" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          <p className="text-5xl font-extrabold font-mono text-white tracking-tight py-1">
            {clockStr}
          </p>

          {phase === "work" && currentCombo && (
            <div className="mt-2 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-neutral-950/80 border border-red-500/30">
              <span className="text-xs font-bold text-amber-300 uppercase tracking-wider">Callout:</span>
              <span className="text-sm font-extrabold text-white">{currentCombo.callout}</span>
            </div>
          )}

          {phase === "rest" && (
            <p className="text-xs text-emerald-300 mt-1">
              Shake arms out • {selectedWorkout.finisherNote}
            </p>
          )}
        </div>

        {/* Controls */}
        <div className="flex items-center justify-center gap-3 pt-1">
          {phase !== "finished" ? (
            <>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                transition={SPRING_BOUNCE}
                onClick={togglePause}
                className="flex items-center gap-2 px-6 py-3 rounded-full bg-neutral-800 hover:bg-neutral-700 text-white text-sm font-bold"
              >
                {isPaused ? <Play className="w-4 h-4 fill-current" /> : <Pause className="w-4 h-4 fill-current" />}
                <span>{isPaused ? "Resume" : "Pause"}</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                transition={SPRING_BOUNCE}
                onClick={stopWorkout}
                className="flex items-center gap-2 px-5 py-3 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 hover:bg-red-500/25 text-sm font-bold"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>End</span>
              </motion.button>
            </>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_BOUNCE}
              onClick={stopWorkout}
              className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 text-white text-sm font-bold"
            >
              Done — Return to Workouts
            </motion.button>
          )}
        </div>
        </div>

        {/* Live Animated Combo Preview */}
        {phase !== "finished" && currentCombo && (
          <FighterCanvas
            sequence={phase === "work" ? currentCombo.sequence : ["guard"]}
            stance={stance}
            onStanceChange={onStanceChange}
            compact
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Mode Switch: Guided Programs vs Custom Timer */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCustomMode(false)}
            className={cn(
              "px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors",
              !customMode
                ? "bg-red-500 border-red-500 text-white"
                : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white"
            )}
          >
            Home Programs
          </button>
          <button
            type="button"
            onClick={() => setCustomMode(true)}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors",
              customMode
                ? "bg-red-500 border-red-500 text-white"
                : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white"
            )}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Custom Timer</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setVoiceEnabled((v) => !v)}
          className={cn(
            "px-2.5 py-1 rounded-full text-[11px] font-semibold border",
            voiceEnabled
              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
              : "bg-neutral-900 border-neutral-800 text-neutral-400"
          )}
        >
          Voice Coach: {voiceEnabled ? "ON" : "OFF"}
        </button>
      </div>

      {/* Program Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
        {HOME_WORKOUTS.map((wo) => {
          const active = selectedWorkout.id === wo.id;
          return (
            <button
              key={wo.id}
              type="button"
              onClick={() => setSelectedWorkout(wo)}
              className={cn(
                "w-full text-left p-3.5 rounded-2xl border transition-all",
                active
                  ? "bg-neutral-900 border-red-500/60 shadow-lg shadow-red-500/10"
                  : "bg-neutral-900/40 border-neutral-800/80 hover:border-neutral-700"
              )}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-sm font-bold text-white">{wo.title}</span>
                <span className="px-2 py-0.5 rounded-full bg-neutral-800 text-[10px] font-semibold text-amber-300 flex-shrink-0">
                  {wo.focusTag}
                </span>
              </div>
              <p className="text-xs text-neutral-400 leading-relaxed">{wo.subtitle}</p>
              <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] text-neutral-500 font-mono">
                <span className="flex items-center gap-1 text-neutral-300">
                  <Flame className="w-3 h-3 text-red-400" />
                  {wo.rounds}×{Math.round(wo.roundSeconds / 60 * 10) / 10}m
                </span>
                <span>•</span>
                <span>{wo.restSeconds}s rest</span>
                <span>•</span>
                <span className="flex items-center gap-1 text-emerald-400 font-sans">
                  <Dumbbell className="w-3 h-3" /> {wo.equipment}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Custom Round Controls */}
      {customMode && (
        <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800 grid grid-cols-3 gap-2.5">
          <div>
            <label className="text-[10px] font-semibold uppercase text-neutral-400 block mb-1">
              Rounds
            </label>
            <input
              type="number"
              min={1}
              max={12}
              value={customRounds}
              onChange={(e) => setCustomRounds(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
              className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-2.5 py-2 text-xs text-white font-mono outline-none focus:border-red-500"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold uppercase text-neutral-400 block mb-1">
              Work (sec)
            </label>
            <input
              type="number"
              min={30}
              max={300}
              step={15}
              value={customWorkSec}
              onChange={(e) => setCustomWorkSec(Math.max(30, Math.min(300, Number(e.target.value) || 60)))}
              className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-2.5 py-2 text-xs text-white font-mono outline-none focus:border-red-500"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold uppercase text-neutral-400 block mb-1">
              Rest (sec)
            </label>
            <input
              type="number"
              min={15}
              max={120}
              step={5}
              value={customRestSec}
              onChange={(e) => setCustomRestSec(Math.max(15, Math.min(120, Number(e.target.value) || 30)))}
              className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-2.5 py-2 text-xs text-white font-mono outline-none focus:border-red-500"
            />
          </div>
        </div>
      )}

      {/* Start Workout CTA */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        transition={SPRING_BOUNCE}
        onClick={startWorkout}
        className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 text-white text-sm font-bold shadow-xl shadow-red-500/25 flex items-center justify-center gap-2"
      >
        <Play className="w-4 h-4 fill-current" />
        <span>
          Start {activeRounds} Rounds ({Math.round((activeRounds * (activeWorkSec + activeRestSec)) / 60)} min)
        </span>
      </motion.button>
    </div>
  );
}
