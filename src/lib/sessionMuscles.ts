import { AnimPoseKey, DailySession } from "@/types/kickboxing";
import { BUNDLED_EXERCISES, FighterExercise } from "@/lib/fighterExercises";

/**
 * Works out which body parts a daily session trains the most, so the plan can show
 * "Works most today: Legs, Core, Shoulders" before the user starts.
 *
 * Every working interval adds its seconds to the body parts it trains:
 * - Fighter Body exercises use their own `muscles` text (e.g. "Chest, shoulders, triceps").
 * - Technique and combo rounds use the moves in the sequence (punches -> shoulders and arms,
 *   kicks -> legs and hips, defence -> core and legs). Combo rounds also count as cardio.
 * Warm-up, cool-down and rests are left out: they don't build anything.
 */

export type BodyPart = "shoulders" | "chest" | "arms" | "back" | "core" | "hips" | "legs" | "cardio";

export const BODY_PART_LABELS: Record<BodyPart, string> = {
  shoulders: "Shoulders",
  chest: "Chest",
  arms: "Arms",
  back: "Back",
  core: "Abs & core",
  hips: "Glutes & hips",
  legs: "Legs",
  cardio: "Heart & lungs",
};

type Weights = Partial<Record<BodyPart, number>>;

// Words in an exercise's muscles text -> body part. Checked in order; the first match wins
// for each comma-separated piece.
const MUSCLE_WORDS: Array<[string, Weights]> = [
  ["full body", { cardio: 1, legs: 0.5, core: 0.5, shoulders: 0.5 }],
  ["shin conditioning", { legs: 1 }],
  ["heart rate", { cardio: 1 }],
  ["cardio", { cardio: 1 }],
  ["conditioning", { cardio: 1 }],
  ["hip flexor", { hips: 0.6, core: 0.4 }],
  ["shoulder", { shoulders: 1 }],
  ["chest", { chest: 1 }],
  ["tricep", { arms: 1 }],
  ["bicep", { arms: 1 }],
  ["one-arm", { arms: 1 }],
  ["arm speed", { arms: 1 }],
  ["punching power", { arms: 0.5, shoulders: 0.5 }],
  ["explosive hands", { arms: 0.5, shoulders: 0.5 }],
  ["lower back", { back: 1 }],
  ["spine", { back: 1 }],
  ["back", { back: 1 }],
  ["lats", { back: 1 }],
  ["abs", { core: 1 }],
  ["core", { core: 1 }],
  ["oblique", { core: 1 }],
  ["rotation", { core: 1 }],
  ["glute", { hips: 1 }],
  ["adductor", { hips: 0.5, legs: 0.5 }],
  ["hip", { hips: 1 }],
  ["quad", { legs: 1 }],
  ["hamstring", { legs: 1 }],
  ["calf", { legs: 1 }],
  ["calves", { legs: 1 }],
  ["thigh", { legs: 1 }],
  ["ankle", { legs: 1 }],
  ["shin", { legs: 1 }],
  ["leg", { legs: 1 }],
  ["footwork", { legs: 1 }],
  ["lateral power", { legs: 0.5, hips: 0.5 }],
  ["explosive power", { legs: 0.6, hips: 0.4 }],
  ["explosiveness", { legs: 0.6, hips: 0.4 }],
  ["takedown defense", { legs: 0.5, core: 0.5 }],
];

const PUNCH: Weights = { shoulders: 1, arms: 0.6, core: 0.6, legs: 0.2 };
const KICK: Weights = { legs: 1, hips: 0.8, core: 0.6 };
const HEAD_MOVEMENT: Weights = { legs: 0.6, core: 0.6 };
const CHECK: Weights = { hips: 0.7, core: 0.6, legs: 0.5 };

const MOVE_WEIGHTS: Partial<Record<AnimPoseKey, Weights>> = {
  jab: PUNCH,
  cross: PUNCH,
  "lead-hook": PUNCH,
  "rear-hook": PUNCH,
  "lead-uppercut": PUNCH,
  "rear-uppercut": PUNCH,
  "rear-elbow": PUNCH,
  "rising-elbow": PUNCH,
  "shadow-boxing": PUNCH,
  teep: KICK,
  roundhouse: KICK,
  "switch-kick": KICK,
  "low-kick": KICK,
  "side-kick": KICK,
  knee: KICK,
  "slip-left": HEAD_MOVEMENT,
  "slip-right": HEAD_MOVEMENT,
  weave: HEAD_MOVEMENT,
  "lean-off-line": HEAD_MOVEMENT,
  "pivot-step": HEAD_MOVEMENT,
  "hip-turn": { core: 0.8, hips: 0.6 },
  parry: { shoulders: 0.6, arms: 0.4 },
  "parry-check": CHECK,
  "shin-check": CHECK,
  sprawl: { legs: 0.6, core: 0.6, shoulders: 0.4, cardio: 0.4 },
};

/** Cardio share added to every combo-round second (non-stop striking). */
const COMBO_CARDIO = 0.5;

/** Body parts named by an exercise's muscles text, e.g. "Chest, shoulders, triceps". */
export function getBodyPartsFromMuscles(muscles: string): Weights {
  const weights: Weights = {};
  for (const piece of muscles.toLowerCase().split(",")) {
    const match = MUSCLE_WORDS.find(([word]) => piece.includes(word));
    if (!match) continue;
    for (const [part, weight] of Object.entries(match[1]) as Array<[BodyPart, number]>) {
      weights[part] = (weights[part] ?? 0) + weight;
    }
  }
  return weights;
}

function addScaled(total: Weights, weights: Weights, scale: number) {
  const sum = Object.values(weights).reduce((acc, value) => acc + (value ?? 0), 0);
  if (sum <= 0) return;
  for (const [part, weight] of Object.entries(weights) as Array<[BodyPart, number]>) {
    total[part] = (total[part] ?? 0) + (weight / sum) * scale;
  }
}

/** Weights for a sequence of moves: each move gets an equal share of the interval. */
function getSequenceWeights(sequence: AnimPoseKey[], exerciseByAnim: Map<AnimPoseKey, FighterExercise>): Weights {
  const weights: Weights = {};
  const moves = sequence.filter((key) => key !== "guard");
  for (const key of moves) {
    const exercise = exerciseByAnim.get(key);
    const moveWeights = MOVE_WEIGHTS[key] ?? (exercise ? getBodyPartsFromMuscles(exercise.muscles) : undefined);
    if (moveWeights) addScaled(weights, moveWeights, 1 / moves.length);
  }
  return weights;
}

export interface BodyPartShare {
  part: BodyPart;
  label: string;
  /** Share of the session's training time, 0-100 (rounded). */
  percent: number;
}

/** Body parts the session trains, most first, as a share of its training time. */
export function getSessionBodyParts(
  session: DailySession,
  catalog: FighterExercise[] = BUNDLED_EXERCISES
): BodyPartShare[] {
  const exerciseByName = new Map(catalog.map((exercise) => [exercise.name, exercise]));
  const exerciseByAnim = new Map<AnimPoseKey, FighterExercise>();
  for (const exercise of catalog) {
    if (!exerciseByAnim.has(exercise.animKey)) exerciseByAnim.set(exercise.animKey, exercise);
  }

  const total: Weights = {};
  for (const block of session.blocks) {
    if (block.kind === "warmup" || block.kind === "cooldown") continue;
    for (const interval of block.intervals) {
      if (interval.isRest) continue;
      let weights: Weights;
      if (block.kind === "conditioning") {
        const exercise = exerciseByName.get(interval.label.replace(/ · round \d+$/, ""));
        weights = exercise
          ? getBodyPartsFromMuscles(exercise.muscles)
          : interval.muscles
          ? getBodyPartsFromMuscles(interval.muscles)
          : getSequenceWeights(interval.sequence, exerciseByAnim);
      } else {
        weights = getSequenceWeights(interval.sequence, exerciseByAnim);
        if (block.kind === "combos") weights = { ...weights, cardio: (weights.cardio ?? 0) + COMBO_CARDIO };
      }
      addScaled(total, weights, interval.seconds);
    }
  }

  const grandTotal = Object.values(total).reduce((acc, value) => acc + (value ?? 0), 0);
  if (grandTotal <= 0) return [];
  return (Object.entries(total) as Array<[BodyPart, number]>)
    .map(([part, value]) => ({ part, label: BODY_PART_LABELS[part], percent: Math.round((value / grandTotal) * 100) }))
    .filter((share) => share.percent > 0)
    .sort((first, second) => second.percent - first.percent);
}
