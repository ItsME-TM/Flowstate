"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Check,
  ChevronRight,
  Flame,
  Pause,
  Play,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Wind,
  Swords,
  Target,
  Dumbbell,
  Snowflake,
} from "lucide-react";
import {
  DailySessionResult,
  SessionBlock,
  SessionBlockKind,
  SessionInterval,
  StanceMode,
} from "@/types/kickboxing";
import {
  SESSION_LENGTH_OPTIONS,
  buildDailySession,
  getBlockSeconds,
  getSessionXp,
} from "@/lib/dailySession";
import { getFormattedDate } from "@/lib/storage";
import { clearWorkout, loadWorkout, saveWorkout } from "@/lib/workoutResume";
import {
  advanceClock,
  clockPosition,
  creditCurrent,
  pauseClock,
  readClock,
  resumeClock,
  skipTo,
  startClock,
  type ClockInterval,
  type ClockState,
} from "@/lib/workoutClock";
import { BODY_FOCUS_SHORT_LABELS, getBodyFocusForDate } from "@/lib/fighterExercises";
import {
  playBoxingBell,
  playLessonCompleteChime,
  playWarningClapper,
  speakCoachCallout,
  stopCoachSpeech,
} from "@/lib/boxingAudio";
import { SPRING_BOUNCE } from "@/lib/animations";
import { FighterCanvas } from "./FighterCanvas";
import { cn } from "@/lib/utils";
import type { TrainingDayStats } from "@/lib/workoutLog";
import type { FighterExercise } from "@/lib/fighterExercises";
import { caloriesFromMetSeconds, getIntervalMet } from "@/lib/calories";
import { getSessionBodyParts } from "@/lib/sessionMuscles";

export interface CloudSyncNote {
  text: string;
  isError: boolean;
}

interface DailySessionViewProps {
  stance: StanceMode;
  completedLessonIds: string[];
  sessionDates: string[];
  trainingDays: TrainingDayStats;
  /** Short line about where progress is saved (device / account / error). */
  cloudSyncNote: CloudSyncNote;
  sessionLengthMinutes: number;
  /** Live exercise library (database, cached on the device). */
  exerciseCatalog: FighterExercise[];
  bodyWeightKg?: number;
  onSessionLengthChange: (minutes: number) => void;
  onStanceChange: (stance: StanceMode) => void;
  onSessionComplete: (result: DailySessionResult) => void;
}

type SessionPhase = "overview" | "prep" | "running" | "finished";

/** A daily session under way, as kept on the device. */
interface SavedDailySession {
  clock: ClockState;
  skipWarmup: boolean;
  skippedBlock: boolean;
  voiceEnabled: boolean;
  /** The plan it was started on, so a changed plan (another length) isn't resumed. */
  planSeconds: number;
  planLength: number;
}

interface PlayableInterval extends SessionInterval {
  blockIndex: number;
  /** Effort used for the calorie estimate of each second in this interval. */
  effortMet: number;
}

const PREP_SECONDS = 5;
const WARNING_SECONDS = 10;
const WARNING_MIN_INTERVAL_SECONDS = 30;
const MIN_SECONDS_TO_COUNT = 60;
const WEEK_DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

const BLOCK_ICONS: Record<SessionBlockKind, React.ComponentType<{ className?: string }>> = {
  warmup: Wind,
  technique: Target,
  combos: Swords,
  conditioning: Dumbbell,
  cooldown: Snowflake,
};

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatMinutes(totalSeconds: number): string {
  return `${Math.round(totalSeconds / 60)} min`;
}

/** Monday-first dates of the current week as YYYY-MM-DD. */
function getCurrentWeekDates(): string[] {
  const today = new Date();
  const mondayOffset = (today.getDay() + 6) % 7;
  return WEEK_DAY_LABELS.map((_, index) => getFormattedDate(index - mondayOffset));
}

export function DailySessionView({
  stance,
  completedLessonIds,
  sessionDates,
  trainingDays,
  cloudSyncNote,
  sessionLengthMinutes,
  exerciseCatalog,
  bodyWeightKg,
  onSessionLengthChange,
  onStanceChange,
  onSessionComplete,
}: DailySessionViewProps) {
  const today = getFormattedDate(0);
  const session = useMemo(
    () =>
      buildDailySession(
        today,
        completedLessonIds,
        sessionLengthMinutes,
        sessionDates.length,
        exerciseCatalog,
        sessionDates
      ),
    [today, completedLessonIds, sessionLengthMinutes, sessionDates, exerciseCatalog]
  );

  // Which body parts today's plan trains most, shown on the plan card.
  const bodyParts = useMemo(() => getSessionBodyParts(session, exerciseCatalog).slice(0, 4), [session, exerciseCatalog]);

  // A session under way is kept on the device (src/lib/workoutResume.ts), so switching apps,
  // leaving the Kickboxing tab or reloading doesn't lose it. It runs on the wall clock
  // (src/lib/workoutClock.ts): time spent on another app counts, as it would at the gym.
  const [saved] = useState(() => loadWorkout<SavedDailySession>("daily", today));

  const [skipWarmup, setSkipWarmup] = useState(() => saved?.skipWarmup ?? false);
  const [phase, setPhase] = useState<SessionPhase>(() => (saved ? (saved.clock.index < 0 ? "prep" : "running") : "overview"));
  const [isPaused, setIsPaused] = useState(() => saved?.clock.endsAt === null);
  const [voiceEnabled, setVoiceEnabled] = useState(() => saved?.voiceEnabled ?? true);
  const [intervalIndex, setIntervalIndex] = useState(() => Math.max(0, saved?.clock.index ?? 0));
  const [remainingSec, setRemainingSec] = useState(0);
  const [finalResult, setFinalResult] = useState<DailySessionResult | null>(null);

  const activeBlocks = useMemo(
    () => session.blocks.filter((block) => !(skipWarmup && block.skippable)),
    [session, skipWarmup]
  );

  const playlist = useMemo<PlayableInterval[]>(
    () =>
      activeBlocks.flatMap((block, blockIndex) =>
        block.intervals.map((interval) => ({
          ...interval,
          blockIndex,
          effortMet: getIntervalMet(interval, block.kind),
        }))
      ),
    [activeBlocks]
  );
  const clockIntervals = useMemo<ClockInterval[]>(
    () => playlist.map((interval) => ({ seconds: interval.seconds, isRest: interval.isRest, met: interval.effortMet })),
    [playlist]
  );

  const totalSeconds = activeBlocks.reduce((total, block) => total + getBlockSeconds(block), 0);
  const comboBlock = activeBlocks.find((block) => block.kind === "combos");
  const comboRounds = comboBlock ? comboBlock.intervals.filter((interval) => interval.isRest).length + 1 : 0;

  const plannedWorkSeconds = playlist
    .filter((interval) => !interval.isRest)
    .reduce((total, interval) => total + interval.seconds, 0);

  const weekDates = getCurrentWeekDates();
  const doneToday = sessionDates.includes(today);
  const currentInterval = playlist[intervalIndex];
  const nextInterval = playlist[intervalIndex + 1];
  const currentBlock = currentInterval ? activeBlocks[currentInterval.blockIndex] : undefined;

  // The ticker reads/writes these refs so it never depends on stale render values
  // (and never runs side effects inside a state updater, which React may call twice).
  const clockRef = useRef<ClockState | null>(
    saved && saved.planSeconds === totalSeconds && saved.planLength === playlist.length
      ? readClock(saved.clock, playlist.length)
      : null
  );
  const skippedBlockRef = useRef(saved?.skippedBlock ?? false);
  const lastRemainingRef = useRef<number | null>(null);
  const settingsRef = useRef({ playlist, clockIntervals, voiceEnabled, comboRounds, totalSeconds, onSessionComplete });
  useEffect(() => {
    settingsRef.current = { playlist, clockIntervals, voiceEnabled, comboRounds, totalSeconds, onSessionComplete };
  }, [playlist, clockIntervals, voiceEnabled, comboRounds, totalSeconds, onSessionComplete]);

  const saveProgress = () => {
    const clock = clockRef.current;
    if (!clock) return;
    const settings = settingsRef.current;
    saveWorkout<SavedDailySession>(
      "daily",
      {
        clock,
        skipWarmup: skipWarmupRef.current,
        skippedBlock: skippedBlockRef.current,
        voiceEnabled: settings.voiceEnabled,
        planSeconds: settings.totalSeconds,
        planLength: settings.playlist.length,
      },
      today
    );
  };
  const skipWarmupRef = useRef(skipWarmup);
  useEffect(() => {
    skipWarmupRef.current = skipWarmup;
  }, [skipWarmup]);

  const finishSession = (completedAllBlocks: boolean) => {
    const settings = settingsRef.current;
    const clock = clockRef.current ? creditCurrent(clockRef.current, settings.clockIntervals, Date.now(), PREP_SECONDS) : null;
    clockRef.current = null;
    clearWorkout("daily");
    const result: DailySessionResult = {
      workSeconds: Math.round(clock?.workSeconds ?? 0),
      totalSeconds: settings.totalSeconds,
      rounds: completedAllBlocks ? settings.comboRounds : 0,
      completedAllBlocks,
      metSeconds: clock?.metSeconds ?? 0,
    };
    stopCoachSpeech();
    playBoxingBell(3, true);
    playLessonCompleteChime(true);
    speakCoachCallout(
      completedAllBlocks ? "Session complete! Great work today." : "Good work. Session saved.",
      settings.voiceEnabled
    );
    setFinalResult(result);
    setPhase("finished");
    if (result.workSeconds >= MIN_SECONDS_TO_COUNT) {
      settings.onSessionComplete(result);
    }
  };

  /** Shows where the clock is now; announces a new interval when one has just started. */
  const syncFromClock = (announce: boolean) => {
    const clock = clockRef.current;
    if (!clock) return;
    const settings = settingsRef.current;
    const now = Date.now();
    const { state, advanced } = advanceClock(clock, settings.clockIntervals, now, PREP_SECONDS);
    clockRef.current = state;
    const position = clockPosition(state, settings.clockIntervals, now, PREP_SECONDS);
    if (position.finished) {
      finishSession(!skippedBlockRef.current);
      return;
    }
    if (state.index >= 0) {
      setPhase("running");
      setIntervalIndex(state.index);
    }
    setRemainingSec(position.remaining);
    const interval = state.index >= 0 ? settings.playlist[state.index] : undefined;
    if (advanced > 0 && interval && announce) {
      // After time away, only the interval playing now is announced.
      if (!interval.isRest) playBoxingBell(1, true);
      speakCoachCallout(interval.spoken, settings.voiceEnabled);
    }
    const isLongWork = interval && !interval.isRest && interval.seconds > WARNING_MIN_INTERVAL_SECONDS;
    if (
      announce &&
      isLongWork &&
      advanced === 0 &&
      position.remaining === WARNING_SECONDS &&
      lastRemainingRef.current === WARNING_SECONDS + 1
    ) {
      playWarningClapper(true);
    }
    lastRemainingRef.current = position.remaining;
    if (advanced > 0) saveProgress();
  };

  const startSession = () => {
    clockRef.current = startClock(Date.now(), PREP_SECONDS);
    skippedBlockRef.current = false;
    lastRemainingRef.current = null;
    setIntervalIndex(0);
    setIsPaused(false);
    setFinalResult(null);
    setRemainingSec(PREP_SECONDS);
    setPhase("prep");
    saveProgress();
    speakCoachCallout("Get ready. Guard up!", voiceEnabled);
  };

  // A saved session that no longer matches today's plan (another length, another day) is dropped.
  useEffect(() => {
    if (saved && !clockRef.current) {
      clearWorkout("daily");
      setPhase("overview");
      setIsPaused(false);
    } else if (clockRef.current) {
      syncFromClock(false);
    }
    // Runs once, for the session found when the view opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One ticker drives the prep countdown and every interval. It also catches up straight away
  // when the page comes back from the background.
  useEffect(() => {
    if ((phase !== "prep" && phase !== "running") || isPaused) return;
    const tick = () => syncFromClock(document.visibilityState === "visible");
    const timerId = window.setInterval(tick, 250);
    const onVisible = () => {
      if (document.visibilityState === "visible") syncFromClock(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timerId);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // syncFromClock only reads refs, so the ticker does not need to restart for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, isPaused]);

  // Keep the saved copy current (pause, sound, warm-up choice).
  useEffect(() => {
    if (phase === "prep" || phase === "running") saveProgress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, isPaused, voiceEnabled, skipWarmup]);

  useEffect(() => () => stopCoachSpeech(), []);

  const togglePause = () => {
    const clock = clockRef.current;
    if (!clock) return;
    const now = Date.now();
    if (isPaused) {
      clockRef.current = resumeClock(clock, now);
      setIsPaused(false);
    } else {
      clockRef.current = pauseClock(advanceClock(clock, settingsRef.current.clockIntervals, now, PREP_SECONDS).state, now);
      setIsPaused(true);
    }
    saveProgress();
  };

  const skipToNextBlock = () => {
    const clock = clockRef.current;
    if (!currentInterval || !clock) return;
    const nextBlockStart = playlist.findIndex(
      (interval, index) => index > intervalIndex && interval.blockIndex !== currentInterval.blockIndex
    );
    skippedBlockRef.current = true;
    clockRef.current = skipTo(
      clock,
      clockIntervals,
      nextBlockStart === -1 ? clockIntervals.length : nextBlockStart,
      Date.now(),
      PREP_SECONDS
    );
    if (nextBlockStart === -1) {
      finishSession(false);
      return;
    }
    lastRemainingRef.current = null;
    setIntervalIndex(nextBlockStart);
    setRemainingSec(playlist[nextBlockStart].seconds);
    const interval = playlist[nextBlockStart];
    if (!interval.isRest) playBoxingBell(1, true);
    speakCoachCallout(interval.spoken, voiceEnabled);
    saveProgress();
  };

  // -------------------------------------------------------------------------
  // Finished screen
  // -------------------------------------------------------------------------
  if (phase === "finished" && finalResult) {
    const earnedXp = getSessionXp(finalResult.workSeconds, finalResult.completedAllBlocks);
    const saved = finalResult.workSeconds >= MIN_SECONDS_TO_COUNT;
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md mx-auto p-6 rounded-3xl bg-neutral-900/70 border border-amber-500/30 text-center space-y-4"
      >
        <div className="w-16 h-16 mx-auto rounded-full bg-gradient-to-tr from-amber-500 to-red-600 flex items-center justify-center shadow-xl shadow-amber-500/25">
          <Flame className="w-8 h-8 text-white fill-current" />
        </div>
        <div>
          <h2 className="text-xl font-extrabold text-white">
            {finalResult.completedAllBlocks ? "Session Complete!" : "Session Saved"}
          </h2>
          <p className="text-xs text-neutral-400 mt-1">
            {saved ? "Your streak is safe for today." : "Train at least 1 minute to count today."}
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="p-3 rounded-2xl bg-neutral-950/70 border border-neutral-800">
            <p className="text-lg font-extrabold font-mono text-amber-300">+{saved ? earnedXp : 0}</p>
            <p className="text-[10px] uppercase font-semibold text-neutral-500">XP</p>
          </div>
          <div className="p-3 rounded-2xl bg-neutral-950/70 border border-neutral-800">
            <p className="text-lg font-extrabold font-mono text-white">{Math.floor(finalResult.workSeconds / 60)}</p>
            <p className="text-[10px] uppercase font-semibold text-neutral-500">Work min</p>
          </div>
          <div className="p-3 rounded-2xl bg-neutral-950/70 border border-neutral-800">
            <p className="text-lg font-extrabold font-mono text-white">{finalResult.rounds}</p>
            <p className="text-[10px] uppercase font-semibold text-neutral-500">Rounds</p>
          </div>
          <div className="p-3 rounded-2xl bg-neutral-950/70 border border-neutral-800">
            <p className="text-lg font-extrabold font-mono text-white">
              {caloriesFromMetSeconds(finalResult.metSeconds, bodyWeightKg)}
            </p>
            <p className="text-[10px] uppercase font-semibold text-neutral-500">kcal (est.)</p>
          </div>
        </div>
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          transition={SPRING_BOUNCE}
          onClick={() => setPhase("overview")}
          className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 text-white text-sm font-bold"
        >
          Done
        </motion.button>
      </motion.div>
    );
  }

  // -------------------------------------------------------------------------
  // Running player
  // -------------------------------------------------------------------------
  if (phase === "prep" || phase === "running") {
    const isPrep = phase === "prep";
    const isRest = Boolean(currentInterval?.isRest);
    const BlockIcon = currentBlock ? BLOCK_ICONS[currentBlock.kind] : Flame;

    return (
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6 lg:items-start space-y-3 lg:space-y-0">
        <div className="space-y-3">
          {/* Block progress segments */}
          <div className="flex items-center gap-1">
            {activeBlocks.map((block, index) => {
              const isCurrent = currentInterval?.blockIndex === index && !isPrep;
              const isDone = currentInterval ? index < currentInterval.blockIndex : false;
              return (
                <div key={block.id} className="flex-1 h-1.5 rounded-full bg-neutral-800 overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-500",
                      isDone ? "w-full bg-emerald-500" : isCurrent ? "w-1/2 bg-red-500" : "w-0"
                    )}
                  />
                </div>
              );
            })}
          </div>

          {/* Compact timer card: clock beside the exercise so the 3D fighter keeps most of the screen */}
          <div
            className={cn(
              "px-3.5 py-3 rounded-2xl border transition-colors",
              isPrep
                ? "bg-neutral-900 border-neutral-800"
                : isRest
                ? "bg-emerald-950/30 border-emerald-500/40"
                : "bg-red-950/30 border-red-500/40"
            )}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="flex items-center gap-1.5 min-w-0 font-bold uppercase tracking-wider text-neutral-300">
                <BlockIcon className="w-3.5 h-3.5 flex-shrink-0 text-amber-400" />
                <span className="truncate">{isPrep ? "Get Ready" : currentBlock?.title}</span>
              </span>
              <button
                type="button"
                onClick={() => setVoiceEnabled((enabled) => !enabled)}
                className={cn(
                  "flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border flex-shrink-0",
                  voiceEnabled
                    ? "bg-red-500/15 border-red-500/30 text-red-300"
                    : "bg-neutral-900 border-neutral-800 text-neutral-400"
                )}
                aria-label={voiceEnabled ? "Turn coach voice off" : "Turn coach voice on"}
              >
                {voiceEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
                Coach
              </button>
            </div>

            <div className="flex items-center gap-3.5 mt-1.5">
              <p className="text-4xl lg:text-5xl font-extrabold font-mono text-white tracking-tight leading-none flex-shrink-0">
                {formatClock(remainingSec)}
              </p>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={isPrep ? "prep" : intervalIndex}
                  initial={{ opacity: 0, x: 6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -6 }}
                  transition={{ duration: 0.2 }}
                  className="min-w-0 flex-1"
                >
                  <p className="text-sm font-extrabold text-white leading-tight truncate">
                    {isPrep ? playlist[0]?.label : currentInterval?.label}
                  </p>
                  {!isPrep && !isRest && currentInterval?.muscles && (
                    <p className="text-[10px] text-sky-300/90 leading-snug truncate mt-0.5">
                      Works: {currentInterval.muscles}
                    </p>
                  )}
                  {!isPrep && currentInterval?.tip && (
                    <p className="text-[11px] text-amber-200/80 leading-snug line-clamp-2 mt-0.5">
                      {currentInterval.tip}
                    </p>
                  )}
                  {nextInterval && !isPrep && (
                    <p className="text-[10px] text-neutral-500 truncate mt-0.5">
                      Next: <span className="text-neutral-300 font-semibold">{nextInterval.label}</span>
                    </p>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              transition={SPRING_BOUNCE}
              onClick={togglePause}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-bold"
            >
              {isPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5 fill-current" />}
              <span>{isPaused ? "Resume" : "Pause"}</span>
            </motion.button>
            {!isPrep && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                transition={SPRING_BOUNCE}
                onClick={skipToNextBlock}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-neutral-200 text-xs font-bold"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>Skip block</span>
              </motion.button>
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              transition={SPRING_BOUNCE}
              onClick={() => finishSession(false)}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 hover:bg-red-500/25 text-xs font-bold"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>End</span>
            </motion.button>
          </div>
        </div>

        <FighterCanvas
          sequence={isPrep || isRest || !currentInterval ? ["guard"] : currentInterval.sequence}
          stance={stance}
          onStanceChange={onStanceChange}
          compact
        />
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Overview (today's plan)
  // -------------------------------------------------------------------------
  return (
    <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6 lg:items-start lg:space-y-0">
      <div className="space-y-4">
        {/* Week streak tracker */}
        <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-neutral-300">
              This Week <span className="font-normal text-neutral-500">· full body daily, focus rotates</span>
            </span>
            <span className="font-mono font-bold text-amber-300">
              {weekDates.filter((date) => sessionDates.includes(date)).length}/7 sessions
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {weekDates.map((date, index) => {
              const done = sessionDates.includes(date);
              const isToday = date === today;
              return (
                <div key={date} className="flex flex-col items-center gap-1">
                  <div
                    className={cn(
                      "w-8 h-8 rounded-full flex items-center justify-center border-2 text-[11px] font-bold",
                      done
                        ? "bg-emerald-500/20 border-emerald-500 text-emerald-400"
                        : isToday
                        ? "bg-red-500/15 border-red-500 text-red-300"
                        : "bg-neutral-800 border-neutral-700 text-neutral-500"
                    )}
                  >
                    {done ? <Check className="w-4 h-4 stroke-[2.5]" /> : WEEK_DAY_LABELS[index]}
                  </div>
                  <span
                    className={cn(
                      "text-[9px] font-semibold leading-none",
                      isToday ? "text-red-300" : "text-neutral-500"
                    )}
                  >
                    {BODY_FOCUS_SHORT_LABELS[getBodyFocusForDate(date)]}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
            <span className="text-neutral-400">
              <span className="font-mono font-bold text-white">{trainingDays.totalDays}</span> days trained ·{" "}
              <span className="font-mono font-bold text-white">{trainingDays.daysThisMonth}</span> this month
            </span>
            <span
              className={cn(
                "truncate text-right",
                cloudSyncNote.isError ? "text-red-400" : "text-neutral-500"
              )}
              title={cloudSyncNote.text}
            >
              {cloudSyncNote.text}
            </span>
          </div>
        </div>

        {/* Today's session card */}
        <div className="p-4 rounded-2xl bg-neutral-900 border border-red-500/50 shadow-lg shadow-red-500/10 space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-red-400">
                {doneToday ? "Done today · train again for extra XP" : "Today's Training"}
              </p>
              <h2 className="text-lg font-extrabold text-white mt-0.5">
                {formatMinutes(totalSeconds)} Kickboxing Session
              </h2>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-300 mt-1">
                <Dumbbell className="w-3.5 h-3.5 text-red-400" />
                Full body · focus: <span className="font-semibold text-white">{session.bodyFocusLabel}</span>
                <span className="px-1.5 py-0.5 rounded bg-neutral-800 text-[10px] font-bold text-amber-300">
                  Level {session.exerciseLevel}
                </span>
              </p>
              {session.newSkillTitle && (
                <p className="flex items-center gap-1 text-xs text-amber-300 mt-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  New skill today: <span className="font-semibold">{session.newSkillTitle}</span>
                </p>
              )}
            </div>
            <div className="flex items-center bg-neutral-950 border border-neutral-800 rounded-full p-0.5 flex-shrink-0">
              {SESSION_LENGTH_OPTIONS.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => onSessionLengthChange(minutes)}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-[11px] font-bold font-mono transition-colors",
                    sessionLengthMinutes === minutes
                      ? "bg-red-500 text-white"
                      : "text-neutral-400 hover:text-white"
                  )}
                >
                  {minutes}m
                </button>
              ))}
            </div>
          </div>

          {bodyParts.length > 0 && (
            <div className="p-2.5 rounded-xl bg-neutral-950/70 border border-neutral-800 space-y-1.5">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-300">
                <Activity className="w-3.5 h-3.5 text-sky-400" />
                Works most today
              </p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                {bodyParts.map((share) => (
                  <div key={share.part} className="min-w-0">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-white font-semibold truncate">{share.label}</span>
                      <span className="font-mono text-neutral-400">{share.percent}%</span>
                    </div>
                    <div className="h-1 mt-0.5 rounded-full bg-neutral-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-sky-400"
                        style={{ width: `${Math.round((share.percent / bodyParts[0].percent) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            {session.blocks.map((block: SessionBlock) => {
              const Icon = BLOCK_ICONS[block.kind];
              const isSkipped = skipWarmup && block.skippable;
              return (
                <div
                  key={block.id}
                  className={cn(
                    "flex items-center gap-3 p-2.5 rounded-xl border transition-opacity",
                    isSkipped
                      ? "bg-neutral-950/40 border-neutral-900 opacity-40"
                      : "bg-neutral-950/70 border-neutral-800"
                  )}
                >
                  <div className="w-8 h-8 rounded-full bg-neutral-800 flex items-center justify-center flex-shrink-0">
                    <Icon className="w-4 h-4 text-amber-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm font-bold text-white", isSkipped && "line-through")}>{block.title}</p>
                    <p className="text-[11px] text-neutral-400 truncate">{block.subtitle}</p>
                  </div>
                  <span className="text-[11px] font-mono text-neutral-400 flex-shrink-0">
                    {formatMinutes(getBlockSeconds(block))}
                  </span>
                  {block.skippable && (
                    <button
                      type="button"
                      onClick={() => setSkipWarmup((skip) => !skip)}
                      className={cn(
                        "px-2 py-1 rounded-full text-[10px] font-bold border flex-shrink-0",
                        isSkipped
                          ? "bg-neutral-900 border-neutral-700 text-neutral-300"
                          : "bg-amber-500/10 border-amber-500/30 text-amber-300"
                      )}
                    >
                      {isSkipped ? "Add back" : "Skip"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={SPRING_BOUNCE}
            onClick={startSession}
            className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 text-white text-sm font-bold shadow-xl shadow-red-500/25 flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Start {formatMinutes(totalSeconds)} Session</span>
            <ChevronRight className="w-4 h-4" />
          </motion.button>
          <p className="text-center text-[11px] text-neutral-500">
            ~{getSessionXp(plannedWorkSeconds, true)} XP · changes every day · uses moves you&apos;ve learned
          </p>
        </div>
      </div>

      {/* Preview of today's first combo on the 3D fighter */}
      <FighterCanvas
        sequence={
          session.blocks.find((block) => block.kind === "combos")?.intervals[0]?.sequence ?? ["guard"]
        }
        stance={stance}
        onStanceChange={onStanceChange}
        compact
      />
    </div>
  );
}
