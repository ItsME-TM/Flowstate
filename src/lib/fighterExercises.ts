import { AnimPoseKey, MoveDefinition } from "@/types/kickboxing";

/**
 * Fighter-body exercise library (no equipment). Each exercise has a mocap clip, a body focus
 * and a level. The daily session rotates the focus through the week and unlocks harder
 * exercises as the user keeps showing up (progressive overload, Duolingo-style).
 */

export type BodyFocus = "upper" | "legs" | "core" | "cardio";

export interface FighterExercise {
  key: AnimPoseKey;
  name: string;
  focus: BodyFocus;
  /** 1 = beginner, 2 = after a few sessions, 3 = advanced. */
  level: 1 | 2 | 3;
  muscles: string;
  spoken: string;
  cues: string[];
  commonMistake: string;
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

export const FIGHTER_EXERCISES: FighterExercise[] = [
  {
    key: "push-up",
    name: "Push-Up",
    focus: "upper",
    level: 1,
    muscles: "Chest, shoulders, triceps",
    spoken: "Push-ups! Full range, tight body.",
    cues: ["Hands under shoulders, body in one straight line.", "Chest to a fist's height off the floor.", "Push the floor away hard, like a cross."],
    commonMistake: "Hips sagging or only doing half the range.",
  },
  {
    key: "plank-tap",
    name: "Plank Hold",
    focus: "core",
    level: 1,
    muscles: "Abs, shoulders, glutes",
    spoken: "Plank! Squeeze everything.",
    cues: ["Elbows or hands under shoulders.", "Squeeze glutes and abs, breathe slowly."],
    commonMistake: "Hips too high or lower back dipping.",
  },
  {
    key: "squat-kick",
    name: "Air Squat",
    focus: "legs",
    level: 1,
    muscles: "Quads, glutes, hamstrings",
    spoken: "Squats! Drive through your heels.",
    cues: ["Feet shoulder-width, chest up.", "Sit back until thighs are parallel.", "Stand up fast, like driving a punch from the legs."],
    commonMistake: "Knees caving in or heels lifting.",
  },
  {
    key: "jumping-jacks",
    name: "Jumping Jacks",
    focus: "cardio",
    level: 1,
    muscles: "Full body, heart rate",
    spoken: "Jumping jacks! Stay light.",
    cues: ["Land softly on the balls of your feet.", "Keep a steady rhythm and breathe."],
    commonMistake: "Landing flat-footed and heavy.",
  },
  {
    key: "jump-rope",
    name: "Shadow Jump Rope",
    focus: "cardio",
    level: 1,
    muscles: "Calves, footwork, heart rate",
    spoken: "Jump rope! Quick, small bounces.",
    cues: ["Tiny hops, wrists turn the imaginary rope.", "Stay on the balls of your feet like in your stance."],
    commonMistake: "Jumping too high and wasting energy.",
  },
  {
    key: "sit-up",
    name: "Sit-Up",
    focus: "core",
    level: 1,
    muscles: "Abs, hip flexors",
    spoken: "Sit-ups! Control the way down.",
    cues: ["Feet flat, roll up one vertebra at a time.", "Lower slowly, don't drop."],
    commonMistake: "Yanking the neck with the hands.",
  },
  {
    key: "high-knees",
    name: "High Knees",
    focus: "cardio",
    level: 1,
    muscles: "Hip flexors, calves, heart rate",
    spoken: "High knees! Drive them up.",
    cues: ["Knees up to hip height, quick feet.", "Pump the arms, stay on the balls of your feet."],
    commonMistake: "Leaning back and letting the knees stay low.",
  },
  {
    key: "reverse-lunge",
    name: "Reverse Lunge",
    focus: "legs",
    level: 1,
    muscles: "Quads, glutes, balance",
    spoken: "Reverse lunges! Step back, drop the knee.",
    cues: ["Step back, back knee just above the floor.", "Push through the front heel to stand up."],
    commonMistake: "Front knee collapsing inward.",
  },
  {
    key: "glute-bridge",
    name: "Glute Bridge",
    focus: "legs",
    level: 1,
    muscles: "Glutes, hamstrings, lower back",
    spoken: "Glute bridges! Squeeze at the top.",
    cues: ["Feet flat, drive the hips up through the heels.", "Squeeze the glutes for a second at the top."],
    commonMistake: "Arching the lower back instead of using the glutes.",
  },
  {
    key: "forearm-plank",
    name: "Forearm Plank",
    focus: "core",
    level: 1,
    muscles: "Deep abs, shoulders",
    spoken: "Forearm plank! Long and tight.",
    cues: ["Elbows under shoulders, body in one line.", "Push the floor away and breathe steadily."],
    commonMistake: "Hips piking up to make it easier.",
  },
  {
    key: "russian-twist",
    name: "Russian Twist",
    focus: "core",
    level: 1,
    muscles: "Obliques, rotation power",
    spoken: "Russian twists! Rotate side to side.",
    cues: ["Lean back slightly, chest up.", "Turn the shoulders, not just the hands, like a hook."],
    commonMistake: "Rounding the back and only moving the arms.",
  },
  {
    key: "shadow-boxing",
    name: "Shadow Boxing",
    focus: "cardio",
    level: 1,
    muscles: "Shoulders, footwork, heart rate",
    spoken: "Shadow boxing! Keep punching, keep moving.",
    cues: ["Light punches, constant movement.", "Hands back to the chin after every punch."],
    commonMistake: "Standing still and dropping the hands.",
  },
  {
    key: "bicycle-crunch",
    name: "Bicycle Crunch",
    focus: "core",
    level: 2,
    muscles: "Obliques, abs",
    spoken: "Bicycle crunches! Twist elbow to knee.",
    cues: ["Rotate the shoulder toward the opposite knee.", "Slow and controlled, this is your hook rotation."],
    commonMistake: "Moving the elbows only instead of rotating the torso.",
  },
  {
    key: "cross-jumps",
    name: "Cross Jumps",
    focus: "cardio",
    level: 2,
    muscles: "Calves, coordination, heart rate",
    spoken: "Cross jumps! Quick feet.",
    cues: ["Small fast jumps, switch the feet each landing.", "Hands in guard the whole time."],
    commonMistake: "Dropping the hands while jumping.",
  },
  {
    key: "side-jumps",
    name: "Lateral Hops",
    focus: "legs",
    level: 2,
    muscles: "Glutes, adductors, lateral footwork",
    spoken: "Lateral hops! Side to side.",
    cues: ["Push off the outside foot, land soft and balanced.", "Stay low like cutting an angle in the ring."],
    commonMistake: "Standing up straight between hops.",
  },
  {
    key: "pike-walk",
    name: "Inchworm Walk",
    focus: "upper",
    level: 2,
    muscles: "Shoulders, core, hamstrings",
    spoken: "Inchworms! Walk the hands out and back.",
    cues: ["Walk hands out to a plank, then back to your feet.", "Keep the legs as straight as you can."],
    commonMistake: "Rushing and letting the hips sag in the plank.",
  },
  {
    key: "burpee",
    name: "Burpee",
    focus: "cardio",
    level: 2,
    muscles: "Full body, conditioning",
    spoken: "Burpees! Down, up, jump!",
    cues: ["Chest to the floor, snap the feet in, jump up.", "Land and go straight into the next rep."],
    commonMistake: "Skipping the full chest-to-floor part.",
  },
  {
    key: "mountain-climbers",
    name: "Mountain Climbers",
    focus: "core",
    level: 2,
    muscles: "Abs, shoulders, heart rate",
    spoken: "Mountain climbers! Knees to chest, fast.",
    cues: ["Hands under shoulders, hips level.", "Drive the knees toward the chest one at a time."],
    commonMistake: "Hips bouncing up and down.",
  },
  {
    key: "jump-squat",
    name: "Jump Squat",
    focus: "legs",
    level: 2,
    muscles: "Quads, glutes, explosive power",
    spoken: "Jump squats! Explode up, land soft.",
    cues: ["Squat to parallel, then jump as high as you can.", "Land softly and sink straight into the next rep."],
    commonMistake: "Landing with straight, locked knees.",
  },
  {
    key: "sprawl",
    name: "Sprawls",
    focus: "cardio",
    level: 2,
    muscles: "Full body, takedown defense",
    spoken: "Sprawls! Legs back, hips down, back up!",
    cues: ["Shoot the legs back and drop the hips.", "Pop straight back up into your fighting stance."],
    commonMistake: "Leaving the hips high.",
  },
  {
    key: "jump-push-up",
    name: "Explosive Push-Up",
    focus: "upper",
    level: 3,
    muscles: "Chest, triceps, punching power",
    spoken: "Explosive push-ups! Hands leave the floor!",
    cues: ["Lower with control, explode up so the hands lift.", "Land soft with bent elbows."],
    commonMistake: "Landing with locked elbows.",
  },
  {
    key: "pistol-squat",
    name: "Pistol Squat (assisted ok)",
    focus: "legs",
    level: 3,
    muscles: "Single-leg strength, balance",
    spoken: "Pistol squats! Hold something if you need it.",
    cues: ["One leg out in front, sit down slowly on the other.", "Hold a door frame or chair for balance at first."],
    commonMistake: "Heel lifting or knee collapsing inward.",
  },
];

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

/** Exercises for a focus up to the unlocked level, hardest first (so the newest ones get used). */
export function getExercisesFor(focus: BodyFocus, maxLevel: number): FighterExercise[] {
  return FIGHTER_EXERCISES.filter((exercise) => exercise.focus === focus && exercise.level <= maxLevel).sort(
    (first, second) => second.level - first.level
  );
}

export function getExerciseByKey(key: AnimPoseKey): FighterExercise | undefined {
  return FIGHTER_EXERCISES.find((exercise) => exercise.key === key);
}

// These exercises already have their own Move Lab entry in kickboxingData.
const EXERCISES_ALREADY_IN_MOVES: AnimPoseKey[] = ["plank-tap", "squat-kick", "sprawl"];

/** Move Lab entries for exercises that are not already listed as moves. */
export const EXERCISE_MOVES: Record<string, MoveDefinition> = Object.fromEntries(
  FIGHTER_EXERCISES.filter((exercise) => !EXERCISES_ALREADY_IN_MOVES.includes(exercise.key)).map(
    (exercise) => [
      exercise.key,
      {
        id: exercise.key,
        name: exercise.name,
        category: "conditioning",
        animKey: exercise.key,
        shortDesc: `${exercise.muscles}. ${BODY_FOCUS_LABELS[exercise.focus]}.`,
        cues: exercise.cues,
        commonMistake: exercise.commonMistake,
      } satisfies MoveDefinition,
    ]
  )
);
