import type { SessionBlockKind, SessionInterval, WorkoutLogEntry } from "@/types/kickboxing";

/**
 * Calorie estimates from MET values (Compendium of Physical Activities):
 *   kcal per minute = MET x 3.5 x body weight (kg) / 200
 * These are estimates for a steady effort; real burn varies with intensity and fitness.
 */

export const DEFAULT_BODY_WEIGHT_KG = 70;
export const MIN_BODY_WEIGHT_KG = 30;
export const MAX_BODY_WEIGHT_KG = 250;

/** Standing rest between work intervals. */
export const REST_MET = 2.0;

/** Typical effort per session block when an interval doesn't carry its own MET. */
export const BLOCK_MET: Record<SessionBlockKind, number> = {
  warmup: 3.5, // light calisthenics / mobility
  technique: 5.0, // slow-pace martial arts drilling
  combos: 6.0, // shadow boxing combos at round pace
  conditioning: 5.0,
  cooldown: 2.3, // stretching
};

/** Home Workouts round timer (shadow boxing + bodyweight rounds). */
export const TIMER_WORKOUT_MET = 6.0;
/** Learn Path lesson drill (technique practice). */
export const LESSON_MET = 4.0;

export function getIntervalMet(interval: SessionInterval, blockKind: SessionBlockKind): number {
  if (interval.isRest) return REST_MET;
  return interval.met ?? BLOCK_MET[blockKind];
}

export function normalizeBodyWeight(weightKg: number | undefined): number {
  if (!weightKg || !Number.isFinite(weightKg)) return DEFAULT_BODY_WEIGHT_KG;
  return Math.min(MAX_BODY_WEIGHT_KG, Math.max(MIN_BODY_WEIGHT_KG, weightKg));
}

/** Calories for `metSeconds` = sum over seconds trained of that second's MET. */
export function caloriesFromMetSeconds(metSeconds: number, weightKg: number | undefined): number {
  const kcalPerMetMinute = (3.5 * normalizeBodyWeight(weightKg)) / 200;
  return Math.round((metSeconds / 60) * kcalPerMetMinute);
}

export function caloriesFor(minutes: number, met: number, weightKg: number | undefined): number {
  return caloriesFromMetSeconds(minutes * 60 * met, weightKg);
}

const KIND_FALLBACK_MET: Record<WorkoutLogEntry["kind"], number> = {
  "daily-session": 5.0,
  timer: TIMER_WORKOUT_MET,
  lesson: LESSON_MET,
};

/**
 * Calories for a log entry. New entries store their own value; older ones (logged before calories
 * were tracked) get an estimate from their minutes.
 */
export function getEntryCalories(entry: WorkoutLogEntry, weightKg: number | undefined): number {
  if (typeof entry.calories === "number") return entry.calories;
  return caloriesFor(entry.minutes, KIND_FALLBACK_MET[entry.kind], weightKg);
}
