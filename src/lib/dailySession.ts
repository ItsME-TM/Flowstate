import { DailySession, Lesson, SessionBlock, SessionInterval } from "@/types/kickboxing";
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
  isBackExercise,
} from "@/lib/fighterExercises";
import {
  COMBO_POOL,
  COMBO_THEME_TITLES,
  COOLDOWN_BREATHING,
  COOLDOWN_STRETCHES,
  ComboTag,
  ComboTemplate,
  FINISHER_POOL,
  PoolInterval,
  STARTER_COMBOS,
  WARMUP_MOBILITY,
  WARMUP_PULSE,
  WARMUP_SKILL,
} from "@/lib/sessionPools";

/**
 * Builds the Duolingo-style daily training session.
 * - Same date -> same session (seeded), so reopening the app mid-day shows the same plan.
 * - Only uses techniques from lessons the user has completed, plus a preview of the next lesson.
 * - Length scales between 15 / 30 / 45 minutes; the warm-up can be skipped.
 * - Variety: warm-up, combos, circuit exercises, finisher and stretches are drawn from big pools
 *   (see sessionPools.ts and the exercise library). Anything used in the last two sessions is
 *   picked last, each combo round has its own theme, and every circuit round uses different
 *   exercises for the same body areas.
 * - A balanced "Fighter Body" circuit trains upper body, legs, core and cardio every day. The day's
 *   emphasis (extra exercise) rotates through the week, and harder exercises unlock as more
 *   sessions are completed. Easier exercises stay in the mix at every level.
 * - Back work: upper-body picks are mostly pushing, so one round uses a back exercise instead.
 * - The circuit comes before the combo rounds, so a session that ends early still trains the body.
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
/** Breather between the all-out circuit finisher and the first combo round. */
const CIRCUIT_TO_COMBOS_REST_SECONDS = 30;
/** Chance that a circuit pick is an easier exercise once harder ones are unlocked. */
const EASIER_EXERCISE_CHANCE = 0.25;
const SESSION_DATES_KEPT = 60;
/** How many earlier sessions to avoid repeating. */
const SESSIONS_TO_AVOID = 2;
/** Earlier sessions rebuilt to work out what the last two used (more = closer to what was shown). */
const SESSIONS_REPLAYED = 6;
/** A combo theme needs this many unlocked combos to get a round of its own. */
const MIN_COMBOS_PER_THEME = 3;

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


/** Puts fresh items (not used in recent sessions) first, keeping the shuffled order otherwise. */
function freshFirst<T>(items: T[], isRecent: (item: T) => boolean): T[] {
  return [...items.filter((item) => !isRecent(item)), ...items.filter(isRecent)];
}

function isUnlocked(requires: string[] | undefined, unlockedIds: Set<string>): boolean {
  return (requires ?? []).every((id) => unlockedIds.has(id));
}

/** Keys of everything a session used, so the next sessions can avoid repeating it. */
type UsedKeys = Set<string>;

const exerciseKey = (exercise: FighterExercise) => `exercise:${exercise.id}`;
const comboKey = (combo: ComboTemplate) => `combo:${combo.callout}`;
const drillKey = (interval: SessionInterval) => `drill:${interval.label}`;

function pickDrills(
  pool: PoolInterval[],
  count: number,
  random: () => number,
  unlockedIds: Set<string>,
  recent: UsedKeys
): SessionInterval[] {
  const available = pool.filter((interval) => isUnlocked(interval.requires, unlockedIds));
  return freshFirst(shuffled(available, random), (interval) => recent.has(drillKey(interval)))
    .slice(0, count);
}

// ---------------------------------------------------------------------------
// Block builders
// ---------------------------------------------------------------------------

function buildWarmupBlock(
  lengthMinutes: number,
  random: () => number,
  unlockedIds: Set<string>,
  recent: UsedKeys
): SessionBlock {
  const isShort = lengthMinutes <= 15;
  // Pulse raiser first, then mobility, then easy technique.
  const intervals = [
    ...pickDrills(WARMUP_PULSE, isShort ? 1 : 2, random, unlockedIds, recent),
    ...pickDrills(WARMUP_MOBILITY, isShort ? 1 : 2, random, unlockedIds, recent),
    ...pickDrills(WARMUP_SKILL, isShort ? 1 : 3, random, unlockedIds, recent),
  ];
  return {
    id: "warmup",
    kind: "warmup",
    title: "Warm-up",
    subtitle: intervals.map((interval) => interval.label).join(", "),
    skippable: true,
    intervals,
  };
}

function buildCooldownBlock(
  lengthMinutes: number,
  random: () => number,
  unlockedIds: Set<string>,
  recent: UsedKeys
): SessionBlock {
  const intervals = [
    ...pickDrills(COOLDOWN_BREATHING, 1, random, unlockedIds, recent),
    ...pickDrills(COOLDOWN_STRETCHES, lengthMinutes > 15 ? 2 : 1, random, unlockedIds, recent),
  ];
  return {
    id: "cooldown",
    kind: "cooldown",
    title: "Cool-down",
    subtitle: intervals.map((interval) => interval.label).join(", "),
    skippable: false,
    intervals,
  };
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

interface ComboRoundPlan {
  title: string;
  combos: ComboTemplate[];
}

/**
 * Gives each round a theme (hands, defense, kicks, elbows and knees) when enough combos for it are
 * unlocked, and deals combos like cards: nothing repeats in the block until the pool runs out, and
 * combos from the last sessions come last.
 */
export function planComboRounds(
  combos: ComboTemplate[],
  rounds: number,
  calloutsPerRound: number,
  random: () => number,
  recent: UsedKeys = new Set()
): ComboRoundPlan[] {
  const isRecent = (combo: ComboTemplate) => recent.has(comboKey(combo));
  const tags = (Object.keys(COMBO_THEME_TITLES) as ComboTag[]).filter(
    (tag) => combos.filter((combo) => combo.tag === tag).length >= MIN_COMBOS_PER_THEME
  );
  const themeOrder = shuffled(tags, random);
  const usedInBlock = new Map<string, number>();
  const timesUsed = (combo: ComboTemplate) => usedInBlock.get(comboKey(combo)) ?? 0;

  const plans: ComboRoundPlan[] = [];
  let previous: ComboTemplate | undefined;
  for (let round = 0; round < rounds; round++) {
    // Themed rounds first; once every theme had a round (or none qualify) it's freestyle.
    const tag = round < themeOrder.length ? themeOrder[round] : undefined;
    const themePool = tag ? combos.filter((combo) => combo.tag === tag) : combos;
    // Mostly on theme, with a couple of freestyle callouts mixed in for longer rounds.
    const onTheme = tag ? Math.min(calloutsPerRound, Math.max(calloutsPerRound - 2, MIN_COMBOS_PER_THEME)) : calloutsPerRound;

    const roundCombos: ComboTemplate[] = [];
    const take = (pool: ComboTemplate[]) => {
      const ordered = freshFirst(shuffled(pool, random), isRecent)
        .map((combo, index) => ({ combo, index }))
        .sort((a, b) => timesUsed(a.combo) - timesUsed(b.combo) || a.index - b.index)
        .map(({ combo }) => combo);
      const pick =
        ordered.find((combo) => combo !== previous && !roundCombos.includes(combo)) ??
        ordered.find((combo) => combo !== previous) ??
        ordered[0];
      roundCombos.push(pick);
      usedInBlock.set(comboKey(pick), timesUsed(pick) + 1);
      previous = pick;
    };
    for (let callout = 0; callout < calloutsPerRound; callout++) {
      take(callout < onTheme ? themePool : combos);
    }
    plans.push({ title: tag ? COMBO_THEME_TITLES[tag] : "Freestyle", combos: roundCombos });
  }
  return plans;
}

function buildComboBlock(plans: ComboRoundPlan[]): SessionBlock {
  const intervals: SessionInterval[] = [];

  plans.forEach((plan, index) => {
    const round = index + 1;
    plan.combos.forEach((combo, callout) => {
      intervals.push({
        label: `Round ${round} · ${combo.callout}`,
        spoken: callout === 0 ? `Round ${round}. ${plan.title}. ${combo.spoken}` : combo.spoken,
        seconds: COMBO_CALLOUT_SECONDS,
        sequence: combo.sequence,
        tip: callout === 0 ? `${plan.title} round` : undefined,
      });
    });
    if (round < plans.length) {
      intervals.push({
        label: "Rest",
        spoken: "Rest. Deep breaths.",
        seconds: COMBO_ROUND_REST_SECONDS,
        sequence: ["guard"],
        isRest: true,
      });
    }
  });

  const themes = [...new Set(plans.map((plan) => plan.title))].join(", ");
  return {
    id: "combos",
    kind: "combos",
    title: "Combo Rounds",
    subtitle: `${plans.length} × 2 min rounds · ${themes}`,
    skippable: false,
    intervals,
  };
}

/**
 * Exercises in the order to pick them: ones from the last sessions go last. Easier exercises (two or
 * more levels below what's unlocked) are mixed in now and then, so they never disappear.
 */
function orderForLevel(pool: FighterExercise[], maxLevel: number, random: () => number, recent: UsedKeys) {
  const shuffledPool = shuffled(pool, random);
  // One roll per exercise, whatever the history: the seeded picks after this one must not depend on
  // what earlier sessions used, or rebuilding those sessions would give different exercises.
  const takesEasier = pool.map(() => random() < EASIER_EXERCISE_CHANCE);
  const isEasier = (exercise: FighterExercise) => exercise.level < maxLevel - 1;
  const mix = (items: FighterExercise[]) => {
    const main = items.filter((exercise) => !isEasier(exercise));
    const easier = items.filter(isEasier);
    const mixed: FighterExercise[] = [];
    while (main.length > 0 && easier.length > 0) {
      mixed.push((takesEasier[mixed.length] ? easier : main).shift()!);
    }
    return [...mixed, ...main, ...easier];
  };
  const isRecent = (exercise: FighterExercise) => recent.has(exerciseKey(exercise));
  return [
    ...mix(shuffledPool.filter((exercise) => !isRecent(exercise))),
    ...mix(shuffledPool.filter(isRecent)),
  ];
}

/**
 * Balanced circuit: every round has one exercise for every body area (upper, legs, core, cardio),
 * plus a second exercise for today's emphasis on longer sessions. Each round uses different
 * variations, and exercises from the last sessions are only used when nothing else is left.
 * The last `backRounds` rounds use a back exercise as their upper-body pick. On upper-body days
 * the extra is the other half, so every round has a push and a back exercise.
 */
export function planCircuitRounds(
  emphasis: BodyFocus,
  maxLevel: number,
  rounds: number,
  includeEmphasisExtra: boolean,
  catalog: FighterExercise[],
  random: () => number,
  recent: UsedKeys = new Set(),
  backRounds = 0
): FighterExercise[][] {
  const plan: FighterExercise[][] = Array.from({ length: rounds }, () => []);
  const usedInSession = new Set<string>();

  const pickFrom = (ordered: FighterExercise[], fallbackIndex: number, extraCheck?: (e: FighterExercise) => boolean) => {
    const fresh = ordered.find((exercise) => !usedInSession.has(exercise.id) && (extraCheck?.(exercise) ?? true));
    const pick = fresh ?? ordered.find((exercise) => !usedInSession.has(exercise.id)) ?? ordered[fallbackIndex % ordered.length];
    if (pick) usedInSession.add(pick.id);
    return pick;
  };

  for (const focus of BALANCED_CIRCUIT_ORDER) {
    const ordered = orderForLevel(getExercisesFor(focus, maxLevel, catalog), maxLevel, random, recent);
    if (ordered.length === 0) continue;
    for (let round = 0; round < rounds; round++) {
      const wantsBack = round >= rounds - backRounds;
      const pick = pickFrom(ordered, round, (exercise) => focus !== "upper" || isBackExercise(exercise) === wantsBack);
      if (pick) plan[round].push(pick);
    }
  }

  if (includeEmphasisExtra) {
    // The emphasis extra is a different style from that round's pick for the same area, so every
    // round mixes kickboxing conditioning with a calisthenics strength move. For the upper body it
    // is a back exercise next to a push, or the other way round.
    const ordered = orderForLevel(getExercisesFor(emphasis, maxLevel, catalog), maxLevel, random, recent);
    for (let round = 0; round < rounds && ordered.length > 0; round++) {
      const emphasisPick = plan[round].find((exercise) => exercise.focus === emphasis);
      const extra = pickFrom(ordered, round + 1, (exercise) =>
        emphasis === "upper" && emphasisPick
          ? isBackExercise(exercise) !== isBackExercise(emphasisPick)
          : exercise.style !== emphasisPick?.style
      );
      if (extra && extra.id !== emphasisPick?.id) plan[round].push(extra);
    }
  }
  return plan;
}

function buildFighterBodyBlock(
  focus: BodyFocus,
  maxLevel: number,
  plan: FighterExercise[][],
  finisher: SessionInterval
): SessionBlock {
  const workSeconds = maxLevel >= 2 ? CIRCUIT_WORK_SECONDS_ADVANCED : CIRCUIT_WORK_SECONDS;
  const intervals: SessionInterval[] = [];
  plan.forEach((roundExercises, index) => {
    for (const exercise of roundExercises) {
      intervals.push({
        label: plan.length > 1 ? `${exercise.name} · round ${index + 1}` : exercise.name,
        spoken: exercise.spoken,
        seconds: workSeconds,
        sequence: [exercise.animKey],
        tip: exercise.cues[0],
        met: exercise.met,
        muscles: exercise.muscles,
      });
      intervals.push({
        label: "Rest",
        spoken: "Rest.",
        seconds: CIRCUIT_REST_SECONDS,
        sequence: ["guard"],
        isRest: true,
      });
    }
  });
  // Fighter finisher: empty the last of the energy.
  intervals.push(finisher);
  intervals.push({
    label: "Rest",
    spoken: "Rest. Combo rounds are next.",
    seconds: CIRCUIT_TO_COMBOS_REST_SECONDS,
    sequence: ["guard"],
    isRest: true,
  });

  const names = [...new Set(plan.flat().map((exercise) => exercise.name))];
  return {
    id: "conditioning",
    kind: "conditioning",
    title: `Fighter Body · Full body, ${BODY_FOCUS_LABELS[focus]} focus`,
    subtitle: names.join(", "),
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

/** Everything a session used: exercises, combos and drills. */
export function getSessionUsedKeys(session: DailySession, catalog: FighterExercise[]): UsedKeys {
  const used: UsedKeys = new Set();
  const exerciseByName = new Map(catalog.map((exercise) => [exercise.name, exercise]));
  const comboByCallout = new Map([...COMBO_POOL, ...STARTER_COMBOS].map((combo) => [combo.callout, combo]));
  for (const block of session.blocks) {
    for (const interval of block.intervals) {
      if (interval.isRest) continue;
      if (block.kind === "conditioning") {
        const name = interval.label.replace(/ · round \d+$/, "");
        const exercise = exerciseByName.get(name);
        used.add(exercise ? exerciseKey(exercise) : drillKey(interval));
      } else if (block.kind === "combos") {
        const combo = comboByCallout.get(interval.label.replace(/^Round \d+ · /, ""));
        if (combo) used.add(comboKey(combo));
      } else if (block.kind !== "technique") {
        used.add(drillKey(interval));
      }
    }
  }
  return used;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function buildSession(
  date: string,
  completedLessonIds: string[],
  lengthMinutes: number,
  sessionsCompleted: number,
  catalog: FighterExercise[],
  recent: UsedKeys
): DailySession {
  const random = createSeededRandom(hashText(`${date}:${lengthMinutes}`));
  const allLessons = CURRICULUM_UNITS.flatMap((unit) => unit.lessons);
  const completedLessons = allLessons.filter((lesson) => completedLessonIds.includes(lesson.id));
  const nextLesson = allLessons.find((lesson) => !completedLessonIds.includes(lesson.id));

  // Today's skills = everything learned + a preview of the next lesson (Duolingo-style "new word").
  const unlockedIds = new Set(completedLessonIds);
  if (nextLesson) unlockedIds.add(nextLesson.id);

  const unlockedCombos = COMBO_POOL.filter((combo) => isUnlocked(combo.requires, unlockedIds));
  const comboChoices = unlockedCombos.length >= 3 ? unlockedCombos : [...STARTER_COMBOS, ...unlockedCombos];

  // Technique: the newest skill plus one older skill chosen for review (spaced repetition).
  const focusLessons: Lesson[] = [];
  if (nextLesson) focusLessons.push(nextLesson);
  const reviewPool = completedLessons.filter((lesson) => lesson.id !== nextLesson?.id);
  if (reviewPool.length > 0) {
    focusLessons.push(reviewPool[Math.floor(random() * reviewPool.length)]);
  }
  if (focusLessons.length === 0) focusLessons.push(allLessons[allLessons.length - 1]);

  const warmupBlock = buildWarmupBlock(lengthMinutes, random, unlockedIds, recent);
  const techniqueBlock = buildTechniqueBlock(focusLessons, lengthMinutes);

  const bodyFocus = getBodyFocusForDate(date);
  const exerciseLevel = getUnlockedExerciseLevel(sessionsCompleted);
  const circuitRounds = lengthMinutes >= 45 ? 3 : lengthMinutes >= 30 ? 2 : 1;
  // One round a day includes back work; the short single-round session has it every other day.
  const backRounds = circuitRounds > 1 ? 1 : getDayNumber(date) % 2;
  const circuitPlan = planCircuitRounds(
    bodyFocus,
    exerciseLevel,
    circuitRounds,
    lengthMinutes > 15,
    catalog,
    random,
    recent,
    backRounds
  );
  const [finisher] = pickDrills(FINISHER_POOL, 1, random, unlockedIds, recent);
  const conditioningBlock = buildFighterBodyBlock(bodyFocus, exerciseLevel, circuitPlan, finisher);
  const cooldownBlock = buildCooldownBlock(lengthMinutes, random, unlockedIds, recent);

  // Combo rounds fill whatever time is left in the chosen length.
  const fixedSeconds =
    getBlockSeconds(warmupBlock) +
    getBlockSeconds(techniqueBlock) +
    getBlockSeconds(conditioningBlock) +
    getBlockSeconds(cooldownBlock);
  const roundSeconds = COMBO_ROUND_WORK_SECONDS + COMBO_ROUND_REST_SECONDS;
  const rounds = Math.max(1, Math.round((lengthMinutes * 60 - fixedSeconds) / roundSeconds));
  const calloutsPerRound = Math.floor(COMBO_ROUND_WORK_SECONDS / COMBO_CALLOUT_SECONDS);
  const comboBlock = buildComboBlock(planComboRounds(comboChoices, rounds, calloutsPerRound, random, recent));

  return {
    date,
    lengthMinutes,
    blocks: [warmupBlock, techniqueBlock, conditioningBlock, comboBlock, cooldownBlock],
    newSkillTitle: nextLesson?.title,
    bodyFocusLabel: BODY_FOCUS_LABELS[bodyFocus],
    exerciseLevel,
  };
}

/**
 * @param previousSessionDates Days a session was finished (any order). Exercises, combos and drills
 *   from the last two sessions before `date` are used only when nothing fresh is left. Sessions
 *   finished later on `date` itself are ignored, so today's plan doesn't change after finishing it.
 */
export function buildDailySession(
  date: string,
  completedLessonIds: string[],
  lengthMinutes: number,
  sessionsCompleted = 0,
  catalog: FighterExercise[] = BUNDLED_EXERCISES,
  previousSessionDates: string[] = []
): DailySession {
  // Rebuild the last few sessions oldest first (same seed -> same picks), each avoiding the ones
  // before it just like it did on its own day, to see what they used.
  const earlier = [...new Set(previousSessionDates)]
    .filter((day) => day < date)
    .sort()
    .slice(-SESSIONS_REPLAYED);
  const usedPerSession: UsedKeys[] = [];
  const recentBefore = () => new Set(usedPerSession.slice(-SESSIONS_TO_AVOID).flatMap((used) => [...used]));
  for (const day of earlier) {
    const past = buildSession(day, completedLessonIds, lengthMinutes, sessionsCompleted, catalog, recentBefore());
    usedPerSession.push(getSessionUsedKeys(past, catalog));
  }
  return buildSession(date, completedLessonIds, lengthMinutes, sessionsCompleted, catalog, recentBefore());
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
