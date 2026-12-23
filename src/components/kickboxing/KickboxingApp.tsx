"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Flame,
  Trophy,
  Dumbbell,
  BookOpen,
  Compass,
  Check,
  Play,
  CheckSquare,
  RotateCw,
  CalendarCheck,
  BarChart3,
  Sun,
  SunDim,
} from "lucide-react";
import { DailySessionResult, KickboxingProgress, Lesson, StanceMode } from "@/types/kickboxing";
import { CURRICULUM_UNITS } from "@/lib/kickboxingData";
import { getBeltRank } from "@/lib/kickboxingRanks";
import { DEFAULT_KICKBOXING_PROGRESS, StorageService, getFormattedDate } from "@/lib/storage";
import { LessonModal } from "./LessonModal";
import { WorkoutTimerView } from "./WorkoutTimerView";
import { MoveLibraryView } from "./MoveLibraryView";
import { CloudSyncNote, DailySessionView } from "./DailySessionView";
import { addSessionDate, getSessionXp } from "@/lib/dailySession";
import { backfillWorkoutLog, createWorkoutLogEntry, getTrainingDayStats } from "@/lib/workoutLog";
import { useKickboxingCloudSync } from "./useKickboxingCloudSync";
import { ProgressDashboardView } from "./ProgressDashboardView";
import { useExerciseCatalog } from "@/lib/exerciseCatalog";
import { LESSON_MET, TIMER_WORKOUT_MET, caloriesFor, caloriesFromMetSeconds } from "@/lib/calories";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import { AppSwitcher } from "@/components/AppSwitcher";
import { PopNumber } from "@/components/shared/Effects";
import { fireConfetti } from "@/lib/effects";
import type { AppView } from "@/lib/subApps";
import { useKeepScreenOnPref, useWakeLock, useWakeLockSupported } from "@/lib/useWakeLock";

type DojoTab = "today" | "progress" | "path" | "train" | "moves";

const DOJO_TABS = [
  { id: "today", label: "Today's Session", shortLabel: "Today", icon: CalendarCheck },
  { id: "progress", label: "Progress", shortLabel: "Progress", icon: BarChart3 },
  { id: "path", label: "Learn Path", shortLabel: "Path", icon: Compass },
  { id: "train", label: "Home Workouts", shortLabel: "Workouts", icon: Dumbbell },
  { id: "moves", label: "Move & Combo Lab", shortLabel: "Moves", icon: BookOpen },
] as const;

const TAB_TITLES: Record<DojoTab, string> = {
  today: "Today's Training",
  progress: "Your Progress",
  path: "Kickboxing Skill Path",
  train: "Home Workouts & Timer",
  moves: "Move & Combo Lab",
};

interface CloudSyncState {
  isSignedIn: boolean;
  isCloudReady: boolean;
  syncError: string | null;
}

function getCloudSyncNote(cloudSync: CloudSyncState): CloudSyncNote {
  if (!cloudSync.isSignedIn) return { text: "Saved on this device · sign in to back it up", isError: false };
  if (cloudSync.syncError) return { text: `Cloud sync failed: ${cloudSync.syncError}`, isError: true };
  if (!cloudSync.isCloudReady) return { text: "Syncing…", isError: false };
  return { text: "Synced to your account", isError: false };
}

interface KickboxingAppProps {
  /** Show another part of Flow State (picked in the top-right menu). */
  onSwitchApp: (view: AppView) => void;
}

export function KickboxingApp({ onSwitchApp }: KickboxingAppProps) {
  const onSwitchToTasks = () => onSwitchApp("tasks");
  const [tab, setTab] = useState<DojoTab>("today");
  const [progress, setProgress] = useState<KickboxingProgress>(DEFAULT_KICKBOXING_PROGRESS);
  const [loaded, setLoaded] = useState(false);
  const [activeLesson, setActiveLesson] = useState<Lesson | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const saved = StorageService.getKickboxingProgress();
      setProgress({ ...saved, workoutLog: backfillWorkoutLog(saved) });
      setLoaded(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (loaded) {
      StorageService.saveKickboxingProgress(progress);
    }
  }, [progress, loaded]);

  const cloudSync = useKickboxingCloudSync(progress, setProgress, loaded);

  // Confetti burst for a new belt or for reaching today's XP goal, only right after training here
  // (not when the cloud brings in progress from another device).
  const celebrateNext = useRef(false);
  const lastProgress = useRef(progress);
  useEffect(() => {
    const before = lastProgress.current;
    lastProgress.current = progress;
    if (!celebrateNext.current) return;
    celebrateNext.current = false;
    const goal = progress.dailyGoalXp || 60;
    const newBelt = getBeltRank(progress.xp).name !== getBeltRank(before.xp).name && progress.xp > before.xp;
    const reachedGoal = before.dailyXp < goal && progress.dailyXp >= goal;
    if (newBelt) fireConfetti({ count: 70 });
    else if (reachedGoal) fireConfetti();
  }, [progress]);
  const exerciseCatalog = useExerciseCatalog();

  const awardActivity = useCallback(
    (updater: (prev: KickboxingProgress) => KickboxingProgress) => {
      celebrateNext.current = true;
      setProgress((prev) => {
        const today = getFormattedDate(0);
        const yesterday = getFormattedDate(-1);
        let nextStreak = prev.streakDays;
        if (prev.lastActiveDate !== today) {
          nextStreak = prev.lastActiveDate === yesterday ? prev.streakDays + 1 : 1;
        }
        const nextDailyXp = prev.lastActiveDate === today ? prev.dailyXp : 0;
        return updater({
          ...prev,
          dailyXp: nextDailyXp,
          streakDays: nextStreak,
          lastActiveDate: today,
        });
      });
    },
    []
  );

  const handleLessonComplete = useCallback(
    (lesson: Lesson) => {
      awardActivity((prev) => {
        const alreadyDone = prev.completedLessonIds.includes(lesson.id);
        const earned = alreadyDone ? Math.round(lesson.xpReward / 2) : lesson.xpReward;
        const calories = caloriesFor(lesson.drillSeconds / 60, LESSON_MET, prev.bodyWeightKg);
        return {
          ...prev,
          xp: prev.xp + earned,
          dailyXp: prev.dailyXp + earned,
          completedLessonIds: alreadyDone
            ? prev.completedLessonIds
            : [...prev.completedLessonIds, lesson.id],
          workoutLog: [
            ...prev.workoutLog,
            createWorkoutLogEntry({
              kind: "lesson",
              minutes: 0,
              rounds: 0,
              xp: earned,
              calories,
              details: { lessonId: lesson.id },
            }),
          ],
        };
      });
    },
    [awardActivity]
  );

  const handleWorkoutComplete = useCallback(
    (rounds: number, minutes: number) => {
      const earned = rounds * 20;
      awardActivity((prev) => ({
        ...prev,
        xp: prev.xp + earned,
        dailyXp: prev.dailyXp + earned,
        workoutsCompleted: prev.workoutsCompleted + 1,
        roundsLogged: prev.roundsLogged + rounds,
        minutesTrained: prev.minutesTrained + minutes,
        workoutLog: [
          ...prev.workoutLog,
          createWorkoutLogEntry({
            kind: "timer",
            minutes,
            rounds,
            xp: earned,
            calories: caloriesFor(minutes, TIMER_WORKOUT_MET, prev.bodyWeightKg),
          }),
        ],
      }));
    },
    [awardActivity]
  );

  const handleSessionComplete = useCallback(
    (result: DailySessionResult) => {
      const earned = getSessionXp(result.workSeconds, result.completedAllBlocks);
      const minutes = Math.max(1, Math.round(result.workSeconds / 60));
      awardActivity((prev) => ({
        ...prev,
        xp: prev.xp + earned,
        dailyXp: prev.dailyXp + earned,
        workoutsCompleted: prev.workoutsCompleted + 1,
        roundsLogged: prev.roundsLogged + result.rounds,
        minutesTrained: prev.minutesTrained + minutes,
        sessionDates: addSessionDate(prev.sessionDates, getFormattedDate(0)),
        workoutLog: [
          ...prev.workoutLog,
          createWorkoutLogEntry({
            kind: "daily-session",
            minutes,
            rounds: result.rounds,
            xp: earned,
            calories: caloriesFromMetSeconds(result.metSeconds, prev.bodyWeightKg),
            details: { completedAllBlocks: result.completedAllBlocks },
          }),
        ],
      }));
    },
    [awardActivity]
  );

  const handleSessionLengthChange = useCallback((minutes: number) => {
    setProgress((prev) => ({ ...prev, sessionLengthMinutes: minutes }));
  }, []);

  const handleStanceChange = useCallback((stance: StanceMode) => {
    setProgress((prev) => ({ ...prev, stance }));
  }, []);

  const handleBodyWeightChange = useCallback((bodyWeightKg: number) => {
    setProgress((prev) => ({ ...prev, bodyWeightKg }));
  }, []);

  const handleWeeklyGoalChange = useCallback((weeklyGoalSessions: number) => {
    setProgress((prev) => ({ ...prev, weeklyGoalSessions }));
  }, []);

  const belt = getBeltRank(progress.xp);
  const trainingDays = getTrainingDayStats(progress.workoutLog);
  const dailyPct = Math.min(100, Math.round((progress.dailyXp / (progress.dailyGoalXp || 60)) * 100));
  const allLessons = CURRICULUM_UNITS.flatMap((u) => u.lessons);
  const nextRecommendedId =
    allLessons.find((l) => !progress.completedLessonIds.includes(l.id))?.id ||
    allLessons[allLessons.length - 1]?.id;

  return (
    <div className="fixed inset-0 w-full flex bg-neutral-950 text-white overflow-hidden">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex w-64 xl:w-72 flex-shrink-0 flex-col h-full bg-neutral-950 border-r border-neutral-900">
        <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-amber-500 to-red-600 flex items-center justify-center shadow-lg shadow-amber-500/20 flex-shrink-0">
              <Flame className="w-4 h-4 text-white fill-current" />
            </div>
            <span className="font-bold text-white text-base tracking-tight truncate">
              Kickboxing Dojo
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 pb-6 space-y-1">
          <button
            type="button"
            onClick={onSwitchToTasks}
            className="w-full flex items-center gap-2 px-3 py-2 mb-3 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-xs font-semibold text-neutral-300 hover:text-white transition-colors"
          >
            <CheckSquare className="w-4 h-4 text-red-400" />
            <span>Switch to FlowState Tasks</span>
          </button>

          {DOJO_TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  "w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors",
                  active
                    ? "bg-neutral-800 text-white"
                    : "text-neutral-400 hover:bg-neutral-900 hover:text-white"
                )}
              >
                <Icon className={cn("w-4 h-4 flex-shrink-0", active && "text-red-500")} />
                <span>{t.label}</span>
              </button>
            );
          })}

          <div className="pt-5 px-1 space-y-3">
            <div className="p-3 rounded-2xl bg-neutral-900/60 border border-neutral-800 space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                Belt Rank
              </p>
              <p className="text-xs font-bold" style={{ color: belt.color }}>
                {belt.name}
              </p>
              <div className="flex items-center justify-between text-[11px] text-neutral-400 font-mono">
                <span>
                  <PopNumber value={progress.xp} /> XP
                </span>
                <span>{progress.streakDays}d streak</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                handleStanceChange(progress.stance === "orthodox" ? "southpaw" : "orthodox")
              }
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-xs text-neutral-300"
            >
              <span className="flex items-center gap-2">
                <RotateCw className="w-3.5 h-3.5 text-amber-400" />
                <span>Stance</span>
              </span>
              <span className="font-semibold text-amber-300">
                {progress.stance === "orthodox" ? "Orthodox" : "Southpaw"}
              </span>
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 min-h-0 flex flex-col h-full">
      {/* Top Header (compact on desktop, full safe-area on mobile) */}
      <header className="flex-shrink-0 flex items-center justify-between gap-2 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:pt-4 pb-3 max-w-5xl mx-auto w-full border-b border-neutral-900">
        <div className="flex items-center gap-2 min-w-0">
          <div className="min-w-0">
            <h1 className="text-sm lg:text-lg font-extrabold text-white tracking-tight truncate">
              {TAB_TITLES[tab]}
            </h1>
            <p className="lg:hidden text-[10px] font-semibold truncate" style={{ color: belt.color }}>
              {belt.name}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs font-mono font-bold">
            <Flame className="w-3.5 h-3.5 fill-current text-red-400" />
            <span>
              <PopNumber value={progress.streakDays} />d
            </span>
          </div>
          <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-neutral-900 border border-neutral-800 text-white text-xs font-mono font-bold">
            <Trophy className="w-3.5 h-3.5 text-amber-400" />
            <PopNumber value={progress.xp} />
          </div>
          <KeepScreenOnButton />
          <AppSwitcher current="kickboxing" onSelect={onSwitchApp} />
        </div>
      </header>

      {/* Main Scroll Area */}
      <main className="flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
        <div className="max-w-2xl lg:max-w-5xl mx-auto w-full px-4 lg:px-8 pt-4 pb-36 lg:pb-12">
          {tab === "path" && (
            <div className="space-y-6">
              {/* Daily XP & Stance Quick Card */}
              <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800 glass space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-neutral-300">Daily Training Goal</span>
                  <span className="font-mono font-bold text-white">
                    <PopNumber value={progress.dailyXp} />/{progress.dailyGoalXp} XP ({dailyPct}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-neutral-800 overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${dailyPct}%` }}
                    transition={{ duration: 0.6, ease: IOS_EASE }}
                    className="h-full rounded-full bg-gradient-to-r from-red-500 to-amber-400"
                  />
                </div>
                <div className="flex items-center justify-between pt-1 text-[11px] text-neutral-400">
                  <span>
                    {progress.completedLessonIds.length}/{allLessons.length} skills • {progress.workoutsCompleted} workouts
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleStanceChange(progress.stance === "orthodox" ? "southpaw" : "orthodox")
                    }
                    className="flex items-center gap-1 text-amber-300 font-semibold hover:text-amber-200"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>{progress.stance === "orthodox" ? "Orthodox" : "Southpaw"}</span>
                  </button>
                </div>
              </div>

              {/* Duolingo-style Skill Units */}
              <div className="space-y-6 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-5">
              {CURRICULUM_UNITS.map((unit) => (
                <section key={unit.id} className="space-y-3">
                  {/* Unit Header Banner */}
                  <div
                    className="p-3.5 rounded-2xl border bg-neutral-900/70"
                    style={{ borderColor: `${unit.accentColor}40` }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-extrabold text-white">{unit.title}</h2>
                      <span
                        className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: `${unit.accentColor}22`,
                          color: unit.accentColor,
                        }}
                      >
                        {unit.lessons.filter((l) => progress.completedLessonIds.includes(l.id)).length}/
                        {unit.lessons.length}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-400 mt-0.5">{unit.subtitle}</p>
                  </div>

                  {/* Winding Lesson Nodes */}
                  <div className="space-y-2.5 pl-2 lg:pl-0">
                    {unit.lessons.map((lesson, idx) => {
                      const done = progress.completedLessonIds.includes(lesson.id);
                      const isNext = lesson.id === nextRecommendedId;
                      const staggerMargin = idx % 2 === 1 ? "ml-4 sm:ml-8 lg:ml-0" : "mr-4 sm:mr-8 lg:mr-0";

                      return (
                        <motion.button
                          key={lesson.id}
                          type="button"
                          whileTap={{ scale: 0.98 }}
                          transition={SPRING_BOUNCE}
                          onClick={() => setActiveLesson(lesson)}
                          className={cn(
                            "w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] lg:w-full text-left p-3.5 rounded-2xl border flex items-center justify-between gap-3 transition-all",
                            staggerMargin,
                            isNext
                              ? "bg-neutral-900 border-red-500/60 shadow-lg shadow-red-500/10"
                              : done
                              ? "bg-neutral-900/40 border-emerald-500/30"
                              : "bg-neutral-900/40 border-neutral-800/80 hover:border-neutral-700"
                          )}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={cn(
                                "w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 border-2",
                                done
                                  ? "bg-emerald-500/20 border-emerald-500 text-emerald-400"
                                  : isNext
                                  ? "bg-red-500 border-red-400 text-white shadow-md shadow-red-500/30"
                                  : "bg-neutral-800 border-neutral-700 text-neutral-300"
                              )}
                            >
                              {done ? (
                                <Check className="w-5 h-5 stroke-[2.5]" />
                              ) : (
                                <Play className="w-4 h-4 fill-current ml-0.5" />
                              )}
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-bold text-white truncate">
                                  {lesson.title}
                                </p>
                                {isNext && (
                                  <span className="px-1.5 py-0.5 rounded bg-red-500 text-white text-[9px] font-extrabold uppercase">
                                    Next
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-neutral-400 truncate mt-0.5">
                                {lesson.subtitle}
                              </p>
                            </div>
                          </div>

                          <div className="text-right flex-shrink-0">
                            <span className="text-[11px] font-mono font-bold text-amber-400 block">
                              +{lesson.xpReward} XP
                            </span>
                            <span className="text-[10px] text-neutral-500">{lesson.durationLabel}</span>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </section>
              ))}
              </div>
            </div>
          )}

          {tab === "today" && (
            <DailySessionView
              stance={progress.stance}
              completedLessonIds={progress.completedLessonIds}
              sessionDates={progress.sessionDates}
              trainingDays={trainingDays}
              cloudSyncNote={getCloudSyncNote(cloudSync)}
              sessionLengthMinutes={progress.sessionLengthMinutes}
              exerciseCatalog={exerciseCatalog}
              bodyWeightKg={progress.bodyWeightKg}
              onSessionLengthChange={handleSessionLengthChange}
              onStanceChange={handleStanceChange}
              onSessionComplete={handleSessionComplete}
            />
          )}

          {tab === "progress" && (
            <ProgressDashboardView
              progress={progress}
              cloudSyncNote={getCloudSyncNote(cloudSync)}
              onBodyWeightChange={handleBodyWeightChange}
              onWeeklyGoalChange={handleWeeklyGoalChange}
              onStartTraining={() => setTab("today")}
            />
          )}

          {tab === "train" && (
            <WorkoutTimerView
              stance={progress.stance}
              onStanceChange={handleStanceChange}
              onWorkoutComplete={handleWorkoutComplete}
            />
          )}

          {tab === "moves" && (
            <MoveLibraryView
              exerciseCatalog={exerciseCatalog}
              stance={progress.stance}
              onStanceChange={handleStanceChange}
            />
          )}
        </div>
      </main>

      {/* Bottom Dock Bar for Dojo (mobile/tablet only) */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 px-3 pt-6 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] bg-gradient-to-t from-neutral-950 via-neutral-950/90 to-transparent pointer-events-none">
        <div className="max-w-md mx-auto flex items-center gap-2 pointer-events-auto">
          <nav className="flex-1 flex items-center bg-neutral-900/95 border border-neutral-800 rounded-full p-1 glass shadow-2xl">
            {DOJO_TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "relative flex-1 flex flex-col items-center gap-0.5 py-1.5 rounded-full transition-colors",
                    active ? "text-white" : "text-neutral-400 hover:text-neutral-200"
                  )}
                >
                  {active && (
                    <motion.div
                      layoutId="dojoTabGlider"
                      className="absolute inset-0 bg-neutral-800 rounded-full shadow-sm -z-0"
                      transition={{ type: "spring", damping: 28, stiffness: 220 }}
                    />
                  )}
                  <Icon className={cn("w-[18px] h-[18px] relative z-10", active && "text-red-500")} />
                  <span className="text-[10px] font-semibold relative z-10">{t.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={onSwitchToTasks}
            className="w-12 h-12 rounded-full bg-neutral-900 border border-neutral-800 hover:border-neutral-700 flex items-center justify-center text-neutral-300 hover:text-white shadow-xl flex-shrink-0"
            title="Switch to FlowState Tasks"
            aria-label="Switch to FlowState Tasks"
          >
            <CheckSquare className="w-5 h-5 text-red-400" />
          </button>
        </div>
      </div>

      {/* Interactive Duolingo-style Lesson Modal */}
      <LessonModal
        lesson={activeLesson}
        stance={progress.stance}
        onStanceChange={handleStanceChange}
        isAlreadyCompleted={
          activeLesson ? progress.completedLessonIds.includes(activeLesson.id) : false
        }
        onClose={() => setActiveLesson(null)}
        onComplete={handleLessonComplete}
      />
      </div>
    </div>
  );
}

/**
 * Keep screen on: while Kickboxing is open, the phone doesn't dim or lock (saved on this device).
 * Hidden where the browser can't do it (on iPhone the Home Screen app needs iOS 18.4 or later).
 */
function KeepScreenOnButton() {
  const [on, setOn] = useKeepScreenOnPref();
  const supported = useWakeLockSupported();
  const held = useWakeLock(on && supported);
  if (!supported) return null;
  const Icon = on ? Sun : SunDim;
  return (
    <button
      type="button"
      onClick={() => setOn(!on)}
      aria-pressed={on}
      aria-label={on ? "Keep screen on: on" : "Keep screen on: off"}
      title={on ? (held ? "Screen stays on" : "Screen stays on when allowed") : "Let the screen turn off as usual"}
      className={cn(
        "flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-semibold transition-colors",
        on
          ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
          : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white"
      )}
    >
      <Icon className="w-3.5 h-3.5" />
      <span className="hidden sm:inline">{on ? "Screen on" : "Screen off"}</span>
    </button>
  );
}
