import {
  AnimPoseKey,
  DailySession,
  Lesson,
  SessionBlock,
  SessionInterval,
} from "@/types/kickboxing";
import { CURRICULUM_UNITS } from "@/lib/kickboxingData";
import {
  BALANCED_CIRCUIT_ORDER,
  BODY_FOCUS_LABELS,
  BUNDLED_EXERCISES,
  BodyFocus,
  FighterExercise,
  getBodyFocusForDate,
  getDayNumber,
  getExercisesFor,
  getUnlockedExerciseLevel,
} from "@/lib/fighterExercises";

/**
 * Builds the Duolingo-style daily training session.
 * - Same date -> same session (seeded), so reopening the app mid-day shows the same plan.
 * - Only uses techniques from lessons the user has completed, plus a preview of the next lesson.
 * - Length scales between 15 / 30 / 45 minutes; the warm-up can be skipped.
 * - A balanced "Fighter Body" circuit trains upper body, legs, core and cardio every day. The day's
 *   emphasis (extra exercise) rotates through the week, variations rotate daily, and harder
 *   exercises unlock as more sessions are completed.
 */

export const SESSION_LENGTH_OPTIONS = [15, 30, 45] as const;

const COMBO_ROUND_WORK_SECONDS = 120;
const COMBO_ROUND_REST_SECONDS = 30;
const COMBO_CALLOUT_SECONDS = 20;
const TECHNIQUE_DRILL_SECONDS = 60;
const TECHNIQUE_REST_SECONDS = 15;
const CIRCUIT_WORK_SECONDS = 40;
const CIRCUIT_WORK_SECONDS_ADVANCED = 45;
const CIRCUIT_REST_SECONDS = 20;
const FINISHER_SECONDS = 30;
const SESSION_DATES_KEPT = 60;

interface ComboTemplate {
  callout: string;
  spoken: string;
  sequence: AnimPoseKey[];
  /** Lesson ids that must be unlocked before this combo appears. */
  requires: string[];
}

const COMBO_POOL: ComboTemplate[] = [
  { callout: "Jab", spoken: "Jab!", sequence: ["jab"], requires: ["u2-jab"] },
  { callout: "Double Jab", spoken: "Double jab!", sequence: ["jab", "jab"], requires: ["u2-jab"] },
  { callout: "1 - 2", spoken: "One, two!", sequence: ["jab", "cross"], requires: ["u2-cross"] },
  { callout: "1 - 1 - 2", spoken: "Double jab, cross!", sequence: ["jab", "jab", "cross"], requires: ["u2-cross"] },
  { callout: "1 - 2 - 3", spoken: "One, two, hook!", sequence: ["jab", "cross", "lead-hook"], requires: ["u2-hooks"] },
  { callout: "1 - 2 - 3 - 2", spoken: "One, two, three, two!", sequence: ["jab", "cross", "lead-hook", "cross"], requires: ["u2-hooks"] },
  { callout: "3 - 4", spoken: "Hook, hook!", sequence: ["lead-hook", "rear-hook"], requires: ["u2-hooks"] },
  { callout: "1 - 2 - 5 - 2", spoken: "Jab, cross, uppercut, cross!", sequence: ["jab", "cross", "lead-uppercut", "cross"], requires: ["u2-uppercuts"] },
  { callout: "5 - 6 - 3", spoken: "Uppercut, uppercut, hook!", sequence: ["lead-uppercut", "rear-uppercut", "lead-hook"], requires: ["u2-uppercuts", "u2-hooks"] },
  { callout: "1 - 2 - Slip", spoken: "One, two, slip!", sequence: ["jab", "cross", "slip-right"], requires: ["u3-slip"] },
  { callout: "Slip - 2 - 3", spoken: "Slip, cross, hook!", sequence: ["slip-left", "cross", "lead-hook"], requires: ["u3-slip", "u2-hooks"] },
  { callout: "3 - Roll - 3", spoken: "Hook, roll, hook!", sequence: ["lead-hook", "weave", "lead-hook"], requires: ["u3-slip", "u2-hooks"] },
  { callout: "1 - 2 - Pivot", spoken: "One, two, pivot out!", sequence: ["jab", "cross", "pivot-step"], requires: ["u3-slip-pivot"] },
  { callout: "Check - 2", spoken: "Check, cross!", sequence: ["parry-check", "cross"], requires: ["u3-check"] },
  { callout: "Teep - 2", spoken: "Teep, cross!", sequence: ["teep", "cross"], requires: ["u4-teep"] },
  { callout: "1 - Teep", spoken: "Jab, teep!", sequence: ["jab", "teep"], requires: ["u4-teep"] },
  { callout: "2 - Kick", spoken: "Cross, roundhouse!", sequence: ["cross", "roundhouse"], requires: ["u4-roundhouse"] },
  { callout: "1 - 2 - Kick", spoken: "One, two, roundhouse kick!", sequence: ["jab", "cross", "roundhouse"], requires: ["u4-roundhouse"] },
  { callout: "1 - 2 - Switch", spoken: "One, two, switch kick!", sequence: ["jab", "cross", "switch-kick"], requires: ["u4-switch-knee"] },
  { callout: "Check - 2 - Knee", spoken: "Check, cross, knee!", sequence: ["parry-check", "cross", "knee"], requires: ["u4-switch-knee", "u3-check"] },
  { callout: "Check - Low Kick", spoken: "Check, low kick!", sequence: ["shin-check", "low-kick"], requires: ["u3-check", "u7-low-kick"] },
  { callout: "1 - Elbow", spoken: "Jab, elbow!", sequence: ["jab", "rear-elbow"], requires: ["u7-elbows"] },
  { callout: "1 - Up Elbow", spoken: "Jab, rising elbow!", sequence: ["jab", "rising-elbow"], requires: ["u7-elbows"] },
  { callout: "3 - Elbow", spoken: "Hook, elbow!", sequence: ["lead-hook", "rear-elbow"], requires: ["u7-elbows", "u2-hooks"] },
  { callout: "1 - 2 - Low Kick", spoken: "One, two, low kick!", sequence: ["jab", "cross", "low-kick"], requires: ["u7-low-kick"] },
  { callout: "Side Kick - 2", spoken: "Side kick, cross!", sequence: ["side-kick", "cross"], requires: ["u7-side-kick-sprawl"] },
  { callout: "Sprawl - 1 - 2", spoken: "Sprawl, up, one two!", sequence: ["sprawl", "jab", "cross"], requires: ["u7-side-kick-sprawl"] },
  { callout: "1 - 2 - 3 - Kick", spoken: "One, two, hook, kick!", sequence: ["jab", "cross", "lead-hook", "roundhouse"], requires: ["u5-dutch"] },
  { callout: "Slip - 2 - 3 - Kick", spoken: "Slip, cross, hook, kick!", sequence: ["slip-right", "cross", "lead-hook", "roundhouse"], requires: ["u5-counter"] },
];

// Beginners (nothing unlocked yet) still get a real session built from the basics.
const STARTER_COMBOS: ComboTemplate[] = [
  { callout: "Guard Bounce", spoken: "Hands up, bounce on your toes!", sequence: ["guard"], requires: [] },
  { callout: "Jab", spoken: "Jab!", sequence: ["jab"], requires: [] },
  { callout: "1 - 2", spoken: "One, two!", sequence: ["jab", "cross"], requires: [] },
];

const WARMUP_INTERVALS: SessionInterval[] = [
  { label: "Jumping jacks", spoken: "Warm up. Jumping jacks, nice and light.", seconds: 45, sequence: ["jumping-jacks"], tip: "Land softly on the balls of your feet." },
  { label: "Boxing warm-up", spoken: "Loosen up. Shoulders, arms and hips.", seconds: 60, sequence: ["boxing-warmup"], tip: "Big relaxed circles, get the blood moving." },
  { label: "High knees", spoken: "High knees. Get the legs going.", seconds: 30, sequence: ["high-knees"], tip: "Quick feet, knees to hip height." },
  { label: "Shadow boxing", spoken: "Easy shadow boxing. Move and breathe.", seconds: 45, sequence: ["shadow-boxing"], tip: "Light and loose, no power yet." },
  { label: "Hip turns", spoken: "Hip turns. Let the hips lead.", seconds: 45, sequence: ["hip-turn"], tip: "Rotate from the hips, not the shoulders." },
  { label: "Pivot steps", spoken: "Pivot steps on the front foot.", seconds: 45, sequence: ["pivot-step"], tip: "Front foot stays planted, rear foot swings." },
  { label: "Easy slips", spoken: "Easy slips, left and right.", seconds: 45, sequence: ["slip-left", "slip-right"], tip: "Small head movement, eyes forward." },
  { label: "Easy one-twos", spoken: "Easy one twos. Fifty percent power.", seconds: 60, sequence: ["jab", "cross"], tip: "Snap back to guard every time." },
];

const COOLDOWN_INTERVALS: SessionInterval[] = [
  { label: "Walk it out", spoken: "Cool down. Shake out your arms, slow your breathing.", seconds: 40, sequence: ["guard"], tip: "In through the nose, out through the mouth." },
  { label: "Shoulder stretch", spoken: "Pull each arm across your chest.", seconds: 40, sequence: ["guard"], tip: "20 seconds each arm." },
  { label: "Hip and quad stretch", spoken: "Hold your ankle behind you, then switch.", seconds: 40, sequence: ["guard"], tip: "20 seconds each leg, stand tall." },
];

// ---------------------------------------------------------------------------
// Seeded random (same date -> same session)
// ---------------------------------------------------------------------------

function hashText(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createSeededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const swapIndex = Math.floor(random() * (i + 1));
    [copy[i], copy[swapIndex]] = [copy[swapIndex], copy[i]];
  }
  return copy;
}

// ---------------------------------------------------------------------------
// Block builders
// ---------------------------------------------------------------------------

function scaleWarmup(lengthMinutes: number): SessionInterval[] {
  if (lengthMinutes > 15) return WARMUP_INTERVALS;
  // Short session: jumping jacks, boxing warm-up and easy one-twos.
  return [WARMUP_INTERVALS[0], WARMUP_INTERVALS[1], WARMUP_INTERVALS[WARMUP_INTERVALS.length - 1]];
}

function buildTechniqueBlock(focusLessons: Lesson[], lengthMinutes: number): SessionBlock {
  const drillsPerLesson = lengthMinutes >= 45 ? 3 : lengthMinutes >= 30 ? 2 : 1;
  const intervals: SessionInterval[] = [];

  for (const lesson of focusLessons) {
    for (let set = 1; set <= drillsPerLesson; set++) {
      intervals.push({
        label: `${lesson.title} · set ${set}`,
        spoken: set === 1 ? `Technique. ${lesson.title}.` : `Again. ${lesson.title}.`,
        seconds: TECHNIQUE_DRILL_SECONDS,
        sequence: lesson.sequence,
        tip: lesson.drillPrompt,
      });
      intervals.push({
        label: "Reset your stance",
        spoken: "Reset.",
        seconds: TECHNIQUE_REST_SECONDS,
        sequence: ["guard"],
        isRest: true,
      });
    }
  }
  intervals.pop(); // no rest needed right before the next block

  return {
    id: "technique",
    kind: "technique",
    title: "Technique Focus",
    subtitle: focusLessons.map((lesson) => lesson.title).join(" + "),
    skippable: false,
    intervals,
  };
}

function buildComboBlock(combos: ComboTemplate[], rounds: number, random: () => number): SessionBlock {
  const calloutsPerRound = Math.floor(COMBO_ROUND_WORK_SECONDS / COMBO_CALLOUT_SECONDS);
  const intervals: SessionInterval[] = [];

  for (let round = 1; round <= rounds; round++) {
    const roundCombos = shuffled(combos, random);
    for (let callout = 0; callout < calloutsPerRound; callout++) {
      const combo = roundCombos[callout % roundCombos.length];
      intervals.push({
        label: `Round ${round} · ${combo.callout}`,
        spoken: callout === 0 ? `Round ${round}. ${combo.spoken}` : combo.spoken,
        seconds: COMBO_CALLOUT_SECONDS,
        sequence: combo.sequence,
      });
    }
    if (round < rounds) {
      intervals.push({
        label: "Rest",
        spoken: "Rest. Deep breaths.",
        seconds: COMBO_ROUND_REST_SECONDS,
        sequence: ["guard"],
        isRest: true,
      });
    }
  }

  return {
    id: "combos",
    kind: "combos",
    title: "Combo Rounds",
    subtitle: `${rounds} × 2 min rounds · new combo every ${COMBO_CALLOUT_SECONDS}s`,
    skippable: false,
    intervals,
  };
}

/** Picks the exercise at a rotating position so each day uses a different variation. */
function pickRotated(pool: FighterExercise[], rotation: number): FighterExercise | undefined {
  if (pool.length === 0) return undefined;
  return pool[rotation % pool.length];
}

/**
 * Balanced circuit: one exercise for every body area (upper, legs, core, cardio), plus a second
 * exercise for today's emphasis on longer sessions.
 */
function pickBalancedCircuit(
  emphasis: BodyFocus,
  maxLevel: number,
  dayNumber: number,
  includeEmphasisExtra: boolean,
  catalog: FighterExercise[]
): FighterExercise[] {
  const picked: FighterExercise[] = [];
  for (const focus of BALANCED_CIRCUIT_ORDER) {
    const exercise = pickRotated(getExercisesFor(focus, maxLevel, catalog), dayNumber);
    if (exercise) picked.push(exercise);
  }
  if (!includeEmphasisExtra) return picked;

  // The emphasis extra is a different style from today's pick for that area, so every session
  // mixes kickboxing conditioning with a calisthenics strength move.
  const emphasisPool = getExercisesFor(emphasis, maxLevel, catalog);
  const alreadyPicked = (exercise: FighterExercise) => picked.some((already) => already.id === exercise.id);
  const emphasisPick = picked.find((exercise) => exercise.focus === emphasis);
  const emphasisExtra =
    pickRotated(
      emphasisPool.filter((exercise) => !alreadyPicked(exercise) && exercise.style !== emphasisPick?.style),
      dayNumber
    ) ?? emphasisPool.find((exercise) => !alreadyPicked(exercise));
  if (emphasisExtra) picked.push(emphasisExtra);
  return picked;
}

function buildFighterBodyBlock(
  focus: BodyFocus,
  maxLevel: number,
  lengthMinutes: number,
  dayNumber: number,
  catalog: FighterExercise[]
): SessionBlock {
  const circuitRounds = lengthMinutes >= 45 ? 3 : lengthMinutes >= 30 ? 2 : 1;
  const includeEmphasisExtra = lengthMinutes > 15;
  const workSeconds = maxLevel >= 2 ? CIRCUIT_WORK_SECONDS_ADVANCED : CIRCUIT_WORK_SECONDS;
  const exercises = pickBalancedCircuit(focus, maxLevel, dayNumber, includeEmphasisExtra, catalog);

  const intervals: SessionInterval[] = [];
  for (let round = 1; round <= circuitRounds; round++) {
    for (const exercise of exercises) {
      intervals.push({
        label: circuitRounds > 1 ? `${exercise.name} · round ${round}` : exercise.name,
        spoken: exercise.spoken,
        seconds: workSeconds,
        sequence: [exercise.animKey],
        tip: exercise.cues[0],
        met: exercise.met,
      });
      intervals.push({
        label: "Rest",
        spoken: "Rest.",
        seconds: CIRCUIT_REST_SECONDS,
        sequence: ["guard"],
        isRest: true,
      });
    }
  }
  // Fighter finisher: punch out the last of the energy.
  intervals.push({
    label: "Finisher · fast 1-2s",
    spoken: "Finisher! Fast one twos, empty the tank!",
    seconds: FINISHER_SECONDS,
    sequence: ["jab", "cross"],
    tip: "Speed over power, hands straight back to the chin.",
  });

  return {
    id: "conditioning",
    kind: "conditioning",
    title: `Fighter Body · Full body, ${BODY_FOCUS_LABELS[focus]} focus`,
    subtitle: exercises.map((exercise) => exercise.name).join(", "),
    skippable: false,
    intervals,
  };
}

function sumSeconds(intervals: SessionInterval[]): number {
  return intervals.reduce((total, interval) => total + interval.seconds, 0);
}

export function getBlockSeconds(block: SessionBlock): number {
  return sumSeconds(block.intervals);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function buildDailySession(
  date: string,
  completedLessonIds: string[],
  lengthMinutes: number,
  sessionsCompleted = 0,
  catalog: FighterExercise[] = BUNDLED_EXERCISES
): DailySession {
  const random = createSeededRandom(hashText(`${date}:${lengthMinutes}`));
  const allLessons = CURRICULUM_UNITS.flatMap((unit) => unit.lessons);
  const completedLessons = allLessons.filter((lesson) => completedLessonIds.includes(lesson.id));
  const nextLesson = allLessons.find((lesson) => !completedLessonIds.includes(lesson.id));

  // Today's skills = everything learned + a preview of the next lesson (Duolingo-style "new word").
  const unlockedIds = new Set(completedLessonIds);
  if (nextLesson) unlockedIds.add(nextLesson.id);

  const unlockedCombos = COMBO_POOL.filter((combo) => combo.requires.every((id) => unlockedIds.has(id)));
  const comboChoices = unlockedCombos.length >= 3 ? unlockedCombos : [...STARTER_COMBOS, ...unlockedCombos];

  // Technique: the newest skill plus one older skill chosen for review (spaced repetition).
  const focusLessons: Lesson[] = [];
  if (nextLesson) focusLessons.push(nextLesson);
  const reviewPool = completedLessons.filter((lesson) => lesson.id !== nextLesson?.id);
  if (reviewPool.length > 0) {
    focusLessons.push(reviewPool[Math.floor(random() * reviewPool.length)]);
  }
  if (focusLessons.length === 0) focusLessons.push(allLessons[allLessons.length - 1]);

  const warmupBlock: SessionBlock = {
    id: "warmup",
    kind: "warmup",
    title: "Warm-up",
    subtitle: "Jumping jacks, mobility, high knees, shadow boxing, hips, pivots, slips",
    skippable: true,
    intervals: scaleWarmup(lengthMinutes),
  };
  const techniqueBlock = buildTechniqueBlock(focusLessons, lengthMinutes);
  const bodyFocus = getBodyFocusForDate(date);
  const exerciseLevel = getUnlockedExerciseLevel(sessionsCompleted);
  const conditioningBlock = buildFighterBodyBlock(
    bodyFocus,
    exerciseLevel,
    lengthMinutes,
    getDayNumber(date),
    catalog
  );
  const cooldownBlock: SessionBlock = {
    id: "cooldown",
    kind: "cooldown",
    title: "Cool-down",
    subtitle: "Breathe and stretch",
    skippable: false,
    intervals: lengthMinutes > 15 ? COOLDOWN_INTERVALS : COOLDOWN_INTERVALS.slice(0, 2),
  };

  // Combo rounds fill whatever time is left in the chosen length.
  const fixedSeconds =
    getBlockSeconds(warmupBlock) +
    getBlockSeconds(techniqueBlock) +
    getBlockSeconds(conditioningBlock) +
    getBlockSeconds(cooldownBlock);
  const roundSeconds = COMBO_ROUND_WORK_SECONDS + COMBO_ROUND_REST_SECONDS;
  const rounds = Math.max(1, Math.round((lengthMinutes * 60 - fixedSeconds) / roundSeconds));
  const comboBlock = buildComboBlock(comboChoices, rounds, random);

  return {
    date,
    lengthMinutes,
    blocks: [warmupBlock, techniqueBlock, comboBlock, conditioningBlock, cooldownBlock],
    newSkillTitle: nextLesson?.title,
    bodyFocusLabel: BODY_FOCUS_LABELS[bodyFocus],
    exerciseLevel,
  };
}

/** XP for a session: 2 XP per minute actually worked, +20 bonus for finishing every block. */
export function getSessionXp(workSeconds: number, completedAllBlocks: boolean): number {
  const minutesWorked = Math.floor(workSeconds / 60);
  return minutesWorked * 2 + (completedAllBlocks ? 20 : 0);
}

/** Adds today to the session history (deduplicated, newest last, capped). */
export function addSessionDate(sessionDates: string[], date: string): string[] {
  const withoutToday = sessionDates.filter((existing) => existing !== date);
  return [...withoutToday, date].slice(-SESSION_DATES_KEPT);
}
