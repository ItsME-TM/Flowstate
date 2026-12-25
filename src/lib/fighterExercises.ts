import { AnimPoseKey, MoveDefinition } from "@/types/kickboxing";
import { FIGHTER_CLIPS } from "@/lib/fighterAnimationManifest";
import exerciseSeed from "@/data/exercises.json";

/**
 * Fighter-body exercise library (no equipment). Each exercise has a mocap clip, a body focus
 * and a level. The daily session rotates the focus through the week and unlocks harder
 * exercises as the user keeps showing up (progressive overload, Duolingo-style).
 */

export type BodyFocus = "upper" | "legs" | "core" | "cardio";

export type ExerciseStyle = "conditioning" | "calisthenics";

export interface FighterExercise {
  /** Stable slug, also the primary key of the Supabase `exercises` table. */
  id: string;
  name: string;
  /** "calisthenics" = bodyweight strength variations mixed into the circuit. */
  style: ExerciseStyle;
  focus: BodyFocus;
  /** 1 = beginner, 2 = after a few sessions, 3 = advanced. */
  level: 1 | 2 | 3;
  /** Clip the 3D fighter plays. Variations have their own clip built from the closest mocap clip. */
  animKey: AnimPoseKey;
  /** Metabolic equivalent (Compendium of Physical Activities), used to estimate calories burned. */
  met: number;
  muscles: string;
  spoken: string;
  cues: string[];
  commonMistake: string;
  sortOrder: number;
}

export const BODY_FOCUS_LABELS: Record<BodyFocus, string> = {
  upper: "Upper Body Power",
  legs: "Leg Drive & Explosiveness",
  core: "Core & Rotation",
  cardio: "Fight Cardio",
};

/** Short labels for the weekly program strip. */
export const BODY_FOCUS_SHORT_LABELS: Record<BodyFocus, string> = {
  upper: "Upper",
  legs: "Legs",
  core: "Core",
  cardio: "Cardio",
};

/** Circuit order alternates muscle groups so no area works twice in a row. */
export const BALANCED_CIRCUIT_ORDER: BodyFocus[] = ["upper", "legs", "core", "cardio"];

// Monday-first emphasis. Every day still trains all four areas (balanced circuit) and the combo
// rounds are cardio every day, so cardio only needs one emphasis day.
const WEEKLY_FOCUS: BodyFocus[] = ["upper", "legs", "core", "cardio", "upper", "legs", "core"];

// Sessions completed before harder exercises appear.
const LEVEL_2_AFTER_SESSIONS = 5;
const LEVEL_3_AFTER_SESSIONS = 15;

const BODY_FOCUSES: BodyFocus[] = ["upper", "legs", "core", "cardio"];

/**
 * True when an exercise's main (first listed) muscle is the back. Push-ups and punches only push, so
 * the daily circuit makes room for these on purpose.
 */
export function isBackExercise(exercise: FighterExercise): boolean {
  return /\b(back|lats)\b/i.test(exercise.muscles.split(",")[0]);
}

/** Turns an untrusted record (bundled JSON, cache or database row) into an exercise, or null if invalid. */
export function toFighterExercise(raw: Record<string, unknown>): FighterExercise | null {
  const animKey = (raw.animKey ?? raw.anim_key) as string;
  const focus = raw.focus as BodyFocus;
  const level = Number(raw.level);
  const cues = Array.isArray(raw.cues) ? raw.cues.filter((cue): cue is string => typeof cue === "string") : [];
  if (typeof raw.id !== "string" || typeof raw.name !== "string") return null;
  if (!BODY_FOCUSES.includes(focus) || ![1, 2, 3].includes(level)) return null;
  return {
    id: raw.id,
    name: raw.name,
    style: raw.style === "calisthenics" ? "calisthenics" : "conditioning",
    focus,
    level: level as 1 | 2 | 3,
    // A clip the app doesn't ship yet falls back to the guard idle instead of breaking the session.
    animKey: animKey in FIGHTER_CLIPS ? (animKey as AnimPoseKey) : "guard",
    met: Number(raw.met) > 0 ? Number(raw.met) : DEFAULT_EXERCISE_MET,
    muscles: String(raw.muscles ?? ""),
    spoken: String(raw.spoken ?? raw.name),
    cues: cues.length > 0 ? cues : [String(raw.name)],
    commonMistake: String(raw.commonMistake ?? raw.common_mistake ?? ""),
    sortOrder: Number(raw.sortOrder ?? raw.sort_order ?? 0),
  };
}

export function normalizeExerciseList(rows: Array<Record<string, unknown>>): FighterExercise[] {
  return rows
    .map(toFighterExercise)
    .filter((exercise): exercise is FighterExercise => exercise !== null)
    .sort((first, second) => first.sortOrder - second.sortOrder);
}

/**
 * Bundled exercises plus the live `exercises` table. A database row replaces the bundled exercise
 * with the same id (except its animation, which comes with the app), and rows the app doesn't ship yet are added, so exercises added in either
 * place show up without waiting for the other.
 */
export function mergeExerciseCatalogs(bundled: FighterExercise[], live: FighterExercise[]): FighterExercise[] {
  const byId = new Map(bundled.map((exercise) => [exercise.id, exercise]));
  for (const exercise of live) {
    // The animation ships with the app, so an exercise the app knows keeps the app's own clip.
    const known = byId.get(exercise.id);
    byId.set(exercise.id, known ? { ...exercise, animKey: known.animKey } : exercise);
  }
  return [...byId.values()].sort((first, second) => first.sortOrder - second.sortOrder);
}

/** Moderate calisthenics MET, used when a row has no value. */
export const DEFAULT_EXERCISE_MET = 3.8;

/**
 * Bundled copy of the exercise library (same data as the seed in supabase/schema.sql).
 * Used on first launch and offline; the live list comes from the `exercises` table.
 */
export const BUNDLED_EXERCISES: FighterExercise[] = normalizeExerciseList(
  exerciseSeed as Array<Record<string, unknown>>
);

export function getBodyFocusForDate(date: string): BodyFocus {
  // Parse YYYY-MM-DD as a local date so the weekday matches the user's calendar.
  const [year, month, day] = date.split("-").map(Number);
  const weekday = new Date(year, month - 1, day).getDay();
  const mondayFirstIndex = (weekday + 6) % 7;
  return WEEKLY_FOCUS[mondayFirstIndex];
}

/** Whole days since 1970-01-01 for a YYYY-MM-DD date; used to rotate exercise variations daily. */
export function getDayNumber(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  const MS_PER_DAY = 86_400_000;
  return Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

export function getUnlockedExerciseLevel(sessionsCompleted: number): 1 | 2 | 3 {
  if (sessionsCompleted >= LEVEL_3_AFTER_SESSIONS) return 3;
  if (sessionsCompleted >= LEVEL_2_AFTER_SESSIONS) return 2;
  return 1;
}

/**
 * Exercises for a focus up to the unlocked level, hardest first (so the newest ones get used).
 * Within a level, conditioning and calisthenics moves alternate so the rotation mixes both styles.
 */
export function getExercisesFor(
  focus: BodyFocus,
  maxLevel: number,
  catalog: FighterExercise[] = BUNDLED_EXERCISES
): FighterExercise[] {
  const eligible = catalog.filter((exercise) => exercise.focus === focus && exercise.level <= maxLevel);
  const levels = [...new Set(eligible.map((exercise) => exercise.level))].sort((a, b) => b - a);
  return levels.flatMap((level) => {
    const atLevel = eligible.filter((exercise) => exercise.level === level);
    const conditioning = atLevel.filter((exercise) => exercise.style === "conditioning");
    const calisthenics = atLevel.filter((exercise) => exercise.style === "calisthenics");
    const mixed: FighterExercise[] = [];
    for (let index = 0; index < Math.max(conditioning.length, calisthenics.length); index++) {
      if (conditioning[index]) mixed.push(conditioning[index]);
      if (calisthenics[index]) mixed.push(calisthenics[index]);
    }
    return mixed;
  });
}

// These exercises already have a Move Lab entry in kickboxingData (same id, or the same move), so the
// lab doesn't list the same animation twice.
const EXERCISES_ALREADY_IN_MOVES = ["plank-tap", "squat-kick", "sprawl", "squat-front-kick", "plank-shoulder-tap"];

/** Move Lab entries for exercises that are not already listed as moves. */
export function buildExerciseMoves(catalog: FighterExercise[]): Record<string, MoveDefinition> {
  return Object.fromEntries(
    catalog
      .filter((exercise) => !EXERCISES_ALREADY_IN_MOVES.includes(exercise.id))
      .map((exercise) => [
        exercise.id,
        {
          id: exercise.id,
          name: exercise.name,
          category: exercise.style === "calisthenics" ? "calisthenics" : "conditioning",
          animKey: exercise.animKey,
          shortDesc: `${exercise.muscles}. ${BODY_FOCUS_LABELS[exercise.focus]}.`,
          cues: exercise.cues,
          commonMistake: exercise.commonMistake,
        } satisfies MoveDefinition,
      ])
  );
}

export const EXERCISE_MOVES: Record<string, MoveDefinition> = buildExerciseMoves(BUNDLED_EXERCISES);
