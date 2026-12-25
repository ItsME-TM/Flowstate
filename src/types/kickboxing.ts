export type StanceMode = "orthodox" | "southpaw";

export type MoveCategory = "stance" | "punch" | "defense" | "kick" | "conditioning" | "calisthenics";

export type AnimPoseKey =
  | "guard"
  | "jab"
  | "cross"
  | "lead-hook"
  | "rear-hook"
  | "lead-uppercut"
  | "rear-uppercut"
  | "slip-left"
  | "slip-right"
  | "weave"
  | "parry"
  | "parry-check"
  | "teep"
  | "roundhouse"
  | "switch-kick"
  | "knee"
  | "squat-kick"
  | "plank-tap"
  | "pivot-step"
  | "hip-turn"
  | "lean-off-line"
  // Fighter-body exercises (mocap clips)
  | "push-up"
  | "jump-push-up"
  | "burpee"
  | "jumping-jacks"
  | "jump-rope"
  | "sit-up"
  | "bicycle-crunch"
  | "cross-jumps"
  | "pistol-squat"
  | "boxing-warmup"
  | "pike-walk"
  | "side-jumps"
  // Muay Thai weapons, defense and full-combo clips
  | "rising-elbow"
  | "rear-elbow"
  | "low-kick"
  | "side-kick"
  | "shin-check"
  | "sprawl"
  | "shadow-boxing"
  // More fighter-body exercises
  | "high-knees"
  | "jump-squat"
  | "reverse-lunge"
  | "glute-bridge"
  | "forearm-plank"
  | "russian-twist"
  | "mountain-climbers"
  // Exercise variations built from the clips above (scripts/build-exercise-variants.mjs)
  | ExerciseVariantKey;

/** Clips built from the mocap clips so each exercise variation moves the way it should. */
export type ExerciseVariantKey =
  | "push-up-wide"
  | "push-up-diamond"
  | "push-up-incline"
  | "push-up-decline"
  | "push-up-knee"
  | "push-up-archer"
  | "push-up-pseudo-planche"
  | "push-up-staggered"
  | "push-up-tempo"
  | "push-up-hand-release"
  | "push-up-spiderman"
  | "push-up-shoulder-tap"
  | "push-up-one-two"
  | "push-up-clap"
  | "plank-hold"
  | "plank-jab-reach"
  | "plank-jacks"
  | "plank-up-down"
  | "bear-shoulder-tap"
  | "squat-sumo"
  | "wall-sit"
  | "squat-pulse"
  | "squat-tempo"
  | "squat-cossack"
  | "squat-hindu"
  | "squat-front-kick"
  | "calf-raise"
  | "jump-rope-sprint"
  | "high-knee-sprint"
  | "climber-sprint"
  | "punch-straight-burnout"
  | "punch-hook-burnout"
  | "punch-uppercut-burnout"
  | "punch-speed"
  | "teep-alternating"
  | "kickboxing-shadow-round"
  | "sprawl-one-two-three"
  | "crunch"
  | "sit-up-punches"
  | "sit-up-twist"
  | "heel-taps"
  | "hollow-hold"
  | "hollow-rocks"
  | "toe-touches"
  | "v-up"
  | "leg-raises"
  | "flutter-kicks"
  | "windshield-wipers"
  | "dead-bug"
  | "seated-knee-tuck"
  | "v-sit-hold"
  | "glute-bridge-single"
  | "glute-bridge-march"
  | "side-plank"
  | "side-plank-hip-dips"
  | "long-lever-plank"
  | "bird-dog"
  | "bear-crawl"
  | "spiderman-plank"
  | "plank-knee-to-elbow"
  | "cross-body-climbers"
  | "lunge-alternating"
  | "lunge-curtsy"
  | "lunge-lateral"
  | "jumping-lunge"
  | "split-squat"
  | "split-squat-pulse"
  | "bulgarian-split-squat"
  | "tuck-jump"
  | "pop-squats"
  | "frog-jump"
  | "broad-jump"
  | "seal-jacks"
  | "star-jump"
  | "butt-kicks"
  | "fast-feet"
  | "single-leg-hops"
  | "skipping-knees"
  | "skater-jump"
  | "lateral-shuffle"
  | "squat-thrust"
  | "half-burpee"
  | "burpee-tuck-jump"
  | "burpee-push-up"
  | "fighter-burpee"
  | "burpee-broad-jump"
  | "pike-push-up"
  | "pike-push-up-elevated"
  | "hindu-push-up"
  | "dive-bomber-push-up"
  | "shrimp-squat"
  | "skater-squat"
  | "oblique-knees"
  | "slip-bob-pivot"
  | "roundhouse-reps"
  | "low-kick-reps"
  | "side-kick-reps"
  | "switch-kick-burnout"
  | "weave-twists"
  | "knee-drill"
  | "boxer-shuffle"
  | "ski-jumps"
  | "cross-crunch"
  | "superman-hold"
  | "superman-pull"
  | "reverse-snow-angel"
  | "prone-y-t-raise"
  | "prone-one-two"
  | "swimmers"
  | "good-morning"
  | "superman-rocks";

export interface MoveDefinition {
  id: string;
  code?: string; // e.g. "1", "2", "3", "4", "5", "6", "TK", "RK"
  name: string;
  category: MoveCategory;
  animKey: AnimPoseKey;
  shortDesc: string;
  cues: string[];
  commonMistake: string;
}

export interface QuizQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface Lesson {
  id: string;
  unitId: string;
  title: string;
  subtitle: string;
  xpReward: number;
  durationLabel: string;
  sequence: AnimPoseKey[]; // animated sequence shown in FighterCanvas
  moveIds: string[]; // referenced moves shown in cues
  quiz: QuizQuestion;
  drillPrompt: string;
  drillSeconds: number;
}

export interface CurriculumUnit {
  id: string;
  order: number;
  title: string;
  subtitle: string;
  accentColor: string;
  lessons: Lesson[];
}

export interface WorkoutProgram {
  id: string;
  title: string;
  subtitle: string;
  focusTag: "Cardio HIIT" | "Technique" | "Strength & Core" | "Full Body" | "Calisthenics";
  equipment: "No Equipment";
  rounds: number;
  roundSeconds: number;
  restSeconds: number;
  combos: Array<{
    callout: string;
    spoken: string;
    sequence: AnimPoseKey[];
  }>;
  finisherNote: string;
}

export type SessionBlockKind = "warmup" | "technique" | "combos" | "conditioning" | "cooldown";

/** One timed step inside a daily session block (a drill, a combo burst, or a rest). */
export interface SessionInterval {
  label: string;
  spoken: string;
  seconds: number;
  sequence: AnimPoseKey[];
  isRest?: boolean;
  tip?: string;
  /** Effort (MET) for calorie estimates; defaults to the block's typical effort. */
  met?: number;
  /** Muscles an exercise works, e.g. "Chest, shoulders, triceps" (Fighter Body exercises). */
  muscles?: string;
}

export interface SessionBlock {
  id: string;
  kind: SessionBlockKind;
  title: string;
  subtitle: string;
  /** Warm-up can be skipped from the overview. */
  skippable: boolean;
  intervals: SessionInterval[];
}

export interface DailySession {
  date: string; // YYYY-MM-DD the session was generated for
  lengthMinutes: number;
  blocks: SessionBlock[];
  /** Lesson previewed today (next one on the Learn Path), if any. */
  newSkillTitle?: string;
  /** Today's Fighter Body focus, e.g. "Upper Body Power". */
  bodyFocusLabel: string;
  /** Exercise difficulty unlocked so far (1-3). */
  exerciseLevel: number;
}

export interface DailySessionResult {
  workSeconds: number;
  totalSeconds: number;
  rounds: number;
  completedAllBlocks: boolean;
  /** Sum of MET x seconds actually trained (rests included), for the calorie estimate. */
  metSeconds: number;
}

export interface KickboxingProgress {
  xp: number;
  dailyXp: number;
  dailyGoalXp: number;
  lastActiveDate: string; // YYYY-MM-DD
  streakDays: number;
  completedLessonIds: string[];
  workoutsCompleted: number;
  roundsLogged: number;
  minutesTrained: number;
  stance: StanceMode;
  /** Dates (YYYY-MM-DD) a daily session was finished, newest last; used for the week tracker. */
  sessionDates: string[];
  /** Preferred daily session length in minutes (15 / 30 / 45). */
  sessionLengthMinutes: number;
  /** Every finished activity, oldest first. Kept forever (synced to the workout_logs table). */
  workoutLog: WorkoutLogEntry[];
  /** Body weight for calorie estimates (kg). Unset = 70 kg default. */
  bodyWeightKg?: number;
  /** Weekly training goal in sessions (days with a finished workout). */
  weeklyGoalSessions?: number;
}

export type WorkoutKind = "daily-session" | "timer" | "lesson";

/** One finished activity. Mirrors a row of the Supabase workout_logs table. */
export interface WorkoutLogEntry {
  id: string;
  /** Local calendar day (YYYY-MM-DD) the activity was done. */
  performedOn: string;
  kind: WorkoutKind;
  minutes: number;
  rounds: number;
  xp: number;
  /** Estimated calories burned. Missing on entries logged before calories were tracked. */
  calories?: number;
  /** ISO timestamp of when it was finished. */
  createdAt: string;
  /** Extra info for future features (e.g. lesson id, completed all blocks). */
  details: Record<string, string | number | boolean>;
}
