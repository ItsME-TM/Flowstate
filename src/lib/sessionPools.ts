import { AnimPoseKey, SessionInterval } from "@/types/kickboxing";

/**
 * Everything the daily session draws from: strike combos, warm-up drills, cool-down stretches and
 * finishers. Each day picks a different mix (see dailySession.ts), so a bigger pool here means more
 * variety in the app. Items with `requires` only appear once those Learn Path lessons are unlocked.
 */

/** What a combo trains, used to give each combo round its own theme. */
export type ComboTag = "hands" | "defense" | "kicks" | "close";

export interface ComboTemplate {
  callout: string;
  spoken: string;
  sequence: AnimPoseKey[];
  /** Lesson ids that must be unlocked before this combo appears. */
  requires: string[];
  tag: ComboTag;
}

export const COMBO_THEME_TITLES: Record<ComboTag, string> = {
  hands: "Hands only",
  defense: "Defense and counters",
  kicks: "Kicks and punches",
  close: "Elbows and knees",
};

// Learn Path lesson ids, short names so the combo table stays readable.
const JAB = "u2-jab";
const CROSS = "u2-cross";
const HOOKS = "u2-hooks";
const UPPERCUTS = "u2-uppercuts";
const SLIP = "u3-slip";
const PIVOT = "u3-slip-pivot";
const CHECK = "u3-check";
const TEEP = "u4-teep";
const ROUNDHOUSE = "u4-roundhouse";
const SWITCH_KNEE = "u4-switch-knee";
const DUTCH = "u5-dutch";
const COUNTER = "u5-counter";
const LEG_POWER = "u6-legs";
const ELBOWS = "u7-elbows";
const LOW_KICK = "u7-low-kick";
const SIDE_KICK_SPRAWL = "u7-side-kick-sprawl";

export const COMBO_POOL: ComboTemplate[] = [
  // Hands
  { callout: "Jab", spoken: "Jab!", sequence: ["jab"], requires: [JAB], tag: "hands" },
  { callout: "Double Jab", spoken: "Double jab!", sequence: ["jab", "jab"], requires: [JAB], tag: "hands" },
  { callout: "1 - 2", spoken: "One, two!", sequence: ["jab", "cross"], requires: [CROSS], tag: "hands" },
  { callout: "1 - 1 - 2", spoken: "Double jab, cross!", sequence: ["jab", "jab", "cross"], requires: [CROSS], tag: "hands" },
  { callout: "1 - 2 - 1 - 2", spoken: "One two, one two!", sequence: ["jab", "cross", "jab", "cross"], requires: [CROSS], tag: "hands" },
  { callout: "Triple Jab - 2", spoken: "Jab, jab, jab, cross!", sequence: ["jab", "jab", "jab", "cross"], requires: [CROSS], tag: "hands" },
  { callout: "1 - 2 - 3", spoken: "One, two, hook!", sequence: ["jab", "cross", "lead-hook"], requires: [HOOKS], tag: "hands" },
  { callout: "1 - 2 - 3 - 2", spoken: "One, two, three, two!", sequence: ["jab", "cross", "lead-hook", "cross"], requires: [HOOKS], tag: "hands" },
  { callout: "1 - 2 - 3 - 4", spoken: "One, two, hook, hook!", sequence: ["jab", "cross", "lead-hook", "rear-hook"], requires: [HOOKS], tag: "hands" },
  { callout: "3 - 4", spoken: "Hook, hook!", sequence: ["lead-hook", "rear-hook"], requires: [HOOKS], tag: "hands" },
  { callout: "1 - 3", spoken: "Jab, hook!", sequence: ["jab", "lead-hook"], requires: [HOOKS], tag: "hands" },
  { callout: "2 - 3 - 2", spoken: "Cross, hook, cross!", sequence: ["cross", "lead-hook", "cross"], requires: [HOOKS], tag: "hands" },
  { callout: "3 - 2 - 3", spoken: "Hook, cross, hook!", sequence: ["lead-hook", "cross", "lead-hook"], requires: [HOOKS], tag: "hands" },
  { callout: "4 - 3 - 2", spoken: "Rear hook, lead hook, cross!", sequence: ["rear-hook", "lead-hook", "cross"], requires: [HOOKS], tag: "hands" },
  { callout: "1 - 1 - 2 - 3", spoken: "Jab, jab, cross, hook!", sequence: ["jab", "jab", "cross", "lead-hook"], requires: [HOOKS], tag: "hands" },
  { callout: "1 - 2 - 5 - 2", spoken: "Jab, cross, uppercut, cross!", sequence: ["jab", "cross", "lead-uppercut", "cross"], requires: [UPPERCUTS], tag: "hands" },
  { callout: "5 - 6 - 3", spoken: "Uppercut, uppercut, hook!", sequence: ["lead-uppercut", "rear-uppercut", "lead-hook"], requires: [UPPERCUTS, HOOKS], tag: "hands" },
  { callout: "1 - 6 - 3 - 2", spoken: "Jab, rear uppercut, hook, cross!", sequence: ["jab", "rear-uppercut", "lead-hook", "cross"], requires: [UPPERCUTS, HOOKS], tag: "hands" },
  { callout: "5 - 2 - 3", spoken: "Uppercut, cross, hook!", sequence: ["lead-uppercut", "cross", "lead-hook"], requires: [UPPERCUTS, HOOKS], tag: "hands" },
  { callout: "6 - 3 - 2", spoken: "Rear uppercut, hook, cross!", sequence: ["rear-uppercut", "lead-hook", "cross"], requires: [UPPERCUTS, HOOKS], tag: "hands" },
  { callout: "1 - 2 - 5 - 6", spoken: "One, two, uppercut, uppercut!", sequence: ["jab", "cross", "lead-uppercut", "rear-uppercut"], requires: [UPPERCUTS], tag: "hands" },
  { callout: "3 - 6 - 3", spoken: "Hook, uppercut, hook!", sequence: ["lead-hook", "rear-uppercut", "lead-hook"], requires: [UPPERCUTS, HOOKS], tag: "hands" },

  // Defense and counters
  { callout: "1 - 2 - Slip", spoken: "One, two, slip!", sequence: ["jab", "cross", "slip-right"], requires: [SLIP], tag: "defense" },
  { callout: "Slip - 2 - 3", spoken: "Slip, cross, hook!", sequence: ["slip-right", "cross", "lead-hook"], requires: [SLIP, HOOKS], tag: "defense" },
  { callout: "Slip - Slip - 2", spoken: "Slip, slip, cross!", sequence: ["slip-left", "slip-right", "cross"], requires: [SLIP, CROSS], tag: "defense" },
  { callout: "Slip - 3 - 2", spoken: "Slip, hook, cross!", sequence: ["slip-left", "lead-hook", "cross"], requires: [SLIP, HOOKS], tag: "defense" },
  { callout: "3 - Roll - 3", spoken: "Hook, roll, hook!", sequence: ["lead-hook", "weave", "lead-hook"], requires: [SLIP, HOOKS], tag: "defense" },
  { callout: "Roll - 3 - 4", spoken: "Roll under, hook, hook!", sequence: ["weave", "lead-hook", "rear-hook"], requires: [SLIP, HOOKS], tag: "defense" },
  { callout: "1 - 2 - Roll - 2 - 3", spoken: "One, two, roll, two, three!", sequence: ["jab", "cross", "weave", "cross", "lead-hook"], requires: [SLIP, HOOKS], tag: "defense" },
  { callout: "Slip - 6 - 3", spoken: "Slip, uppercut, hook!", sequence: ["slip-right", "rear-uppercut", "lead-hook"], requires: [SLIP, UPPERCUTS, HOOKS], tag: "defense" },
  { callout: "1 - 2 - Pivot", spoken: "One, two, pivot out!", sequence: ["jab", "cross", "pivot-step"], requires: [PIVOT], tag: "defense" },
  { callout: "3 - Pivot - 2", spoken: "Hook, pivot, cross!", sequence: ["lead-hook", "pivot-step", "cross"], requires: [PIVOT, HOOKS], tag: "defense" },
  { callout: "Roll - 2 - Pivot", spoken: "Roll, cross, pivot out!", sequence: ["weave", "cross", "pivot-step"], requires: [PIVOT], tag: "defense" },
  { callout: "1 - 2 - Lean - 2", spoken: "One, two, lean back, cross!", sequence: ["jab", "cross", "lean-off-line", "cross"], requires: [PIVOT], tag: "defense" },
  { callout: "Parry - 2", spoken: "Parry, cross!", sequence: ["parry-check", "cross"], requires: [CHECK], tag: "defense" },
  { callout: "Parry - 1 - 2", spoken: "Parry, one, two!", sequence: ["parry-check", "jab", "cross"], requires: [CHECK], tag: "defense" },
  { callout: "Shin Check - 1 - 2", spoken: "Shin check, one, two!", sequence: ["shin-check", "jab", "cross"], requires: [CHECK], tag: "defense" },
  { callout: "Slip - 2 - 3 - Kick", spoken: "Slip, cross, hook, kick!", sequence: ["slip-right", "cross", "lead-hook", "roundhouse"], requires: [COUNTER], tag: "defense" },
  { callout: "Roll - 2 - 3 - Kick", spoken: "Roll, cross, hook, kick!", sequence: ["weave", "cross", "lead-hook", "roundhouse"], requires: [COUNTER], tag: "defense" },
  { callout: "Check - Low Kick", spoken: "Check, low kick!", sequence: ["shin-check", "low-kick"], requires: [CHECK, LOW_KICK], tag: "defense" },
  { callout: "Sprawl - 1 - 2", spoken: "Sprawl, up, one two!", sequence: ["sprawl", "jab", "cross"], requires: [SIDE_KICK_SPRAWL], tag: "defense" },

  // Kicks with punches
  { callout: "Teep - 2", spoken: "Teep, cross!", sequence: ["teep", "cross"], requires: [TEEP], tag: "kicks" },
  { callout: "1 - Teep", spoken: "Jab, teep!", sequence: ["jab", "teep"], requires: [TEEP], tag: "kicks" },
  { callout: "Teep - Teep", spoken: "Double teep!", sequence: ["teep", "teep"], requires: [TEEP], tag: "kicks" },
  { callout: "1 - 2 - Teep", spoken: "One, two, teep!", sequence: ["jab", "cross", "teep"], requires: [TEEP, CROSS], tag: "kicks" },
  { callout: "Teep - 2 - 3", spoken: "Teep, cross, hook!", sequence: ["teep", "cross", "lead-hook"], requires: [TEEP, HOOKS], tag: "kicks" },
  { callout: "3 - Kick", spoken: "Hook, roundhouse!", sequence: ["lead-hook", "roundhouse"], requires: [ROUNDHOUSE, HOOKS], tag: "kicks" },
  { callout: "1 - Kick", spoken: "Jab, roundhouse kick!", sequence: ["jab", "roundhouse"], requires: [ROUNDHOUSE], tag: "kicks" },
  { callout: "1 - 2 - 3 - Kick", spoken: "One, two, hook, kick!", sequence: ["jab", "cross", "lead-hook", "roundhouse"], requires: [DUTCH], tag: "kicks" },
  { callout: "Kick - 1 - 2", spoken: "Kick, land, one two!", sequence: ["roundhouse", "jab", "cross"], requires: [ROUNDHOUSE], tag: "kicks" },
  { callout: "Teep - 1 - 2 - Switch", spoken: "Teep, one, two, switch kick!", sequence: ["teep", "jab", "cross", "switch-kick"], requires: [TEEP, SWITCH_KNEE], tag: "kicks" },
  { callout: "6 - 3 - Kick", spoken: "Rear uppercut, hook, kick!", sequence: ["rear-uppercut", "lead-hook", "roundhouse"], requires: [UPPERCUTS, HOOKS, ROUNDHOUSE], tag: "kicks" },
  { callout: "1 - 2 - Switch", spoken: "One, two, switch kick!", sequence: ["jab", "cross", "switch-kick"], requires: [SWITCH_KNEE], tag: "kicks" },
  { callout: "Switch - 2", spoken: "Switch kick, cross!", sequence: ["switch-kick", "cross"], requires: [SWITCH_KNEE], tag: "kicks" },
  { callout: "Teep - Switch", spoken: "Teep, switch kick!", sequence: ["teep", "switch-kick"], requires: [TEEP, SWITCH_KNEE], tag: "kicks" },
  { callout: "Switch - Kick", spoken: "Switch kick, rear kick!", sequence: ["switch-kick", "roundhouse"], requires: [SWITCH_KNEE, ROUNDHOUSE], tag: "kicks" },
  { callout: "3 - 2 - Switch", spoken: "Hook, cross, switch kick!", sequence: ["lead-hook", "cross", "switch-kick"], requires: [DUTCH, HOOKS], tag: "kicks" },
  { callout: "1 - Low Kick", spoken: "Jab, low kick!", sequence: ["jab", "low-kick"], requires: [LOW_KICK], tag: "kicks" },
  { callout: "2 - 3 - Low Kick", spoken: "Cross, hook, low kick!", sequence: ["cross", "lead-hook", "low-kick"], requires: [LOW_KICK, HOOKS], tag: "kicks" },
  { callout: "1 - 2 - 3 - Low Kick", spoken: "One, two, hook, low kick!", sequence: ["jab", "cross", "lead-hook", "low-kick"], requires: [LOW_KICK, HOOKS], tag: "kicks" },
  { callout: "Low Kick - 2 - 3 - Kick", spoken: "Low kick, cross, hook, high kick!", sequence: ["low-kick", "cross", "lead-hook", "roundhouse"], requires: [LOW_KICK, ROUNDHOUSE, HOOKS], tag: "kicks" },
  { callout: "Side Kick - 2", spoken: "Side kick, cross!", sequence: ["side-kick", "cross"], requires: [SIDE_KICK_SPRAWL], tag: "kicks" },
  { callout: "1 - 2 - Side Kick", spoken: "One, two, side kick!", sequence: ["jab", "cross", "side-kick"], requires: [SIDE_KICK_SPRAWL], tag: "kicks" },
  { callout: "Side Kick - 1 - 2", spoken: "Side kick, one, two!", sequence: ["side-kick", "jab", "cross"], requires: [SIDE_KICK_SPRAWL], tag: "kicks" },
  { callout: "Squat - Teep", spoken: "Squat, front kick!", sequence: ["squat-kick", "teep"], requires: [LEG_POWER], tag: "kicks" },

  // Close range: elbows and knees
  { callout: "Parry - 2 - Knee", spoken: "Parry, cross, knee!", sequence: ["parry-check", "cross", "knee"], requires: [SWITCH_KNEE, CHECK], tag: "close" },
  { callout: "Knee - Knee", spoken: "Knee, knee!", sequence: ["knee", "knee"], requires: [SWITCH_KNEE], tag: "close" },
  { callout: "1 - 2 - Knee", spoken: "One, two, knee!", sequence: ["jab", "cross", "knee"], requires: [SWITCH_KNEE], tag: "close" },
  { callout: "Knee - 2 - 3", spoken: "Knee, cross, hook!", sequence: ["knee", "cross", "lead-hook"], requires: [SWITCH_KNEE, HOOKS], tag: "close" },
  { callout: "1 - Elbow", spoken: "Jab, elbow!", sequence: ["jab", "rear-elbow"], requires: [ELBOWS], tag: "close" },
  { callout: "1 - Up Elbow", spoken: "Jab, rising elbow!", sequence: ["jab", "rising-elbow"], requires: [ELBOWS], tag: "close" },
  { callout: "3 - Elbow", spoken: "Hook, elbow!", sequence: ["lead-hook", "rear-elbow"], requires: [ELBOWS, HOOKS], tag: "close" },
  { callout: "Up Elbow - 3 - Elbow", spoken: "Rising elbow, hook, elbow!", sequence: ["rising-elbow", "lead-hook", "rear-elbow"], requires: [ELBOWS, HOOKS], tag: "close" },
  { callout: "1 - 2 - 3 - Elbow", spoken: "One, two, hook, elbow!", sequence: ["jab", "cross", "lead-hook", "rear-elbow"], requires: [ELBOWS, HOOKS], tag: "close" },
  { callout: "5 - Up Elbow", spoken: "Uppercut, rising elbow!", sequence: ["lead-uppercut", "rising-elbow"], requires: [ELBOWS, UPPERCUTS], tag: "close" },
  { callout: "Slip - Elbow", spoken: "Slip, elbow!", sequence: ["slip-right", "rear-elbow"], requires: [ELBOWS, SLIP], tag: "close" },
  { callout: "Elbow - Knee", spoken: "Elbow, knee!", sequence: ["rear-elbow", "knee"], requires: [ELBOWS, SWITCH_KNEE], tag: "close" },
  { callout: "3 - Elbow - Knee", spoken: "Hook, elbow, knee!", sequence: ["lead-hook", "rear-elbow", "knee"], requires: [ELBOWS, SWITCH_KNEE, HOOKS], tag: "close" },
  { callout: "Sprawl - Knee", spoken: "Sprawl, up, knee!", sequence: ["sprawl", "knee"], requires: [SIDE_KICK_SPRAWL, SWITCH_KNEE], tag: "close" },
];

// Beginners (fewer than three combos unlocked) still get a real session built from the basics.
export const STARTER_COMBOS: ComboTemplate[] = [
  { callout: "Guard Bounce", spoken: "Hands up, bounce on your toes!", sequence: ["guard"], requires: [], tag: "hands" },
  { callout: "Jab", spoken: "Jab!", sequence: ["jab"], requires: [], tag: "hands" },
  { callout: "Double Jab", spoken: "Double jab!", sequence: ["jab", "jab"], requires: [], tag: "hands" },
  { callout: "1 - 2", spoken: "One, two!", sequence: ["jab", "cross"], requires: [], tag: "hands" },
];

/** A timed drill that may need lessons unlocked first. */
export interface PoolInterval extends SessionInterval {
  requires?: string[];
}

/** Warm-up: raise the pulse first, then loosen the joints, then wake up the technique. */
export const WARMUP_PULSE: PoolInterval[] = [
  { label: "Jumping jacks", spoken: "Warm up. Jumping jacks, nice and light.", seconds: 45, sequence: ["jumping-jacks"], tip: "Land softly on the balls of your feet." },
  { label: "High knees", spoken: "High knees. Get the legs going.", seconds: 30, sequence: ["high-knees"], tip: "Quick feet, knees to hip height." },
  { label: "Shadow jump rope", spoken: "Warm up. Easy jump rope, small bounces.", seconds: 45, sequence: ["jump-rope"], tip: "Tiny hops, wrists turn the rope." },
  { label: "Boxer shuffle", spoken: "Boxer shuffle. Light on your feet.", seconds: 45, sequence: ["jump-rope"], tip: "Bounce in stance, small steps in every direction." },
  { label: "Butt kicks", spoken: "Butt kicks. Heels up, easy pace.", seconds: 30, sequence: ["high-knees"], tip: "Stay on the balls of your feet." },
  { label: "Seal jacks", spoken: "Seal jacks. Open the chest.", seconds: 45, sequence: ["jumping-jacks"], tip: "Arms open wide to the sides, then clap in front." },
  { label: "Easy cross jumps", spoken: "Cross jumps, light and quick.", seconds: 30, sequence: ["cross-jumps"], tip: "Small jumps, switch the feet each landing." },
  { label: "Lateral shuffle", spoken: "Lateral shuffle. Stay low, side to side.", seconds: 30, sequence: ["side-jumps"], tip: "Don't cross the feet." },
];

export const WARMUP_MOBILITY: PoolInterval[] = [
  { label: "Boxing warm-up", spoken: "Loosen up. Shoulders, arms and hips.", seconds: 60, sequence: ["boxing-warmup"], tip: "Big relaxed circles, get the blood moving." },
  { label: "Hip turns", spoken: "Hip turns. Let the hips lead.", seconds: 45, sequence: ["hip-turn"], tip: "Rotate from the hips, not the shoulders." },
  { label: "Arm and shoulder circles", spoken: "Arm circles. Forwards, then backwards.", seconds: 45, sequence: ["boxing-warmup"], tip: "Start small, finish with big circles." },
  { label: "Inchworm walkouts", spoken: "Inchworms. Walk out to a plank and back.", seconds: 45, sequence: ["pike-walk"], tip: "Slow and controlled, legs as straight as you can." },
  { label: "Slow squats", spoken: "Slow bodyweight squats. Open the hips.", seconds: 45, sequence: ["squat-kick"], tip: "Pause at the bottom, chest up." },
  { label: "Lunge with a twist", spoken: "Reverse lunges. Twist over the front leg.", seconds: 45, sequence: ["reverse-lunge"], tip: "Rotate toward the front knee, then switch." },
  { label: "Leg swings", spoken: "Leg swings. Front to back, then side to side.", seconds: 45, sequence: ["teep"], tip: "Hold a wall, let the leg swing loose." },
  { label: "Torso twists", spoken: "Torso twists. Turn the hips and shoulders together.", seconds: 30, sequence: ["hip-turn"], tip: "Pivot the back foot as you turn, like a cross." },
];

export const WARMUP_SKILL: PoolInterval[] = [
  { label: "Shadow boxing", spoken: "Easy shadow boxing. Move and breathe.", seconds: 45, sequence: ["shadow-boxing"], tip: "Light and loose, no power yet." },
  { label: "Pivot steps", spoken: "Pivot steps on the front foot.", seconds: 45, sequence: ["pivot-step"], tip: "Front foot stays planted, rear foot swings." },
  { label: "Easy slips", spoken: "Easy slips, left and right.", seconds: 45, sequence: ["slip-left", "slip-right"], tip: "Small head movement, eyes forward.", requires: [SLIP] },
  { label: "Easy one-twos", spoken: "Easy one twos. Fifty percent power.", seconds: 60, sequence: ["jab", "cross"], tip: "Snap back to guard every time." },
  { label: "Easy bob and weave", spoken: "Easy bob and weave. Roll under.", seconds: 45, sequence: ["weave"], tip: "Bend the knees, trace a U with the head.", requires: [SLIP] },
  { label: "Light teeps", spoken: "Light teeps. Chamber high, push out.", seconds: 45, sequence: ["teep"], tip: "Half speed, focus on balance.", requires: [TEEP] },
  { label: "Light knees", spoken: "Light knees. Drive the hips through.", seconds: 30, sequence: ["knee"], tip: "Easy pace, stay tall.", requires: [SWITCH_KNEE] },
  { label: "Easy hooks", spoken: "Easy hooks. Turn the hips, stay relaxed.", seconds: 45, sequence: ["lead-hook", "rear-hook"], tip: "Short and loose, elbows up.", requires: [HOOKS] },
  { label: "Slow roundhouses", spoken: "Slow roundhouse kicks. Pivot and turn over.", seconds: 45, sequence: ["roundhouse"], tip: "Half height, full pivot.", requires: [ROUNDHOUSE] },
];

/** First cool-down step: bring the heart rate down. */
export const COOLDOWN_BREATHING: PoolInterval[] = [
  { label: "Walk it out", spoken: "Cool down. Shake out your arms, slow your breathing.", seconds: 40, sequence: ["guard"], tip: "In through the nose, out through the mouth." },
  { label: "Box breathing", spoken: "Cool down. Breathe in for four, hold four, out for four.", seconds: 40, sequence: ["guard"], tip: "Count slowly, let the shoulders drop." },
  { label: "Easy shadow, slow motion", spoken: "Cool down. Slow motion shadow boxing.", seconds: 40, sequence: ["shadow-boxing"], tip: "Very slow, breathe out with every punch." },
];

export const COOLDOWN_STRETCHES: PoolInterval[] = [
  { label: "Shoulder stretch", spoken: "Pull each arm across your chest.", seconds: 40, sequence: ["guard"], tip: "20 seconds each arm." },
  { label: "Hip and quad stretch", spoken: "Hold your ankle behind you, then switch.", seconds: 40, sequence: ["guard"], tip: "20 seconds each leg, stand tall." },
  { label: "Hamstring stretch", spoken: "Straight legs, reach down toward your toes.", seconds: 40, sequence: ["guard"], tip: "Soft knees, let the head hang." },
  { label: "Chest opener", spoken: "Hands behind your back, open the chest.", seconds: 40, sequence: ["guard"], tip: "Squeeze the shoulder blades together." },
  { label: "Triceps stretch", spoken: "Hand behind your head, gently pull the elbow.", seconds: 40, sequence: ["guard"], tip: "20 seconds each arm." },
  { label: "Hip flexor stretch", spoken: "Kneel in a lunge and push the hips forward.", seconds: 40, sequence: ["guard"], tip: "20 seconds each side, squeeze the back glute." },
  { label: "Calf stretch", spoken: "Hands on a wall, press one heel down.", seconds: 40, sequence: ["guard"], tip: "20 seconds each leg, back knee straight." },
  { label: "Side bend stretch", spoken: "Reach one arm overhead and lean to the side.", seconds: 40, sequence: ["guard"], tip: "20 seconds each side, breathe into the ribs." },
  { label: "Neck and wrist rolls", spoken: "Slow neck rolls, then circle the wrists.", seconds: 40, sequence: ["guard"], tip: "Gentle, no forcing." },
];

/** Last 30 seconds of the Fighter Body circuit: one burst to empty the tank. */
export const FINISHER_POOL: PoolInterval[] = [
  { label: "Finisher · fast 1-2s", spoken: "Finisher! Fast one twos, empty the tank!", seconds: 30, sequence: ["jab", "cross"], tip: "Speed over power, hands straight back to the chin." },
  { label: "Finisher · hook storm", spoken: "Finisher! Hooks, left and right, nonstop!", seconds: 30, sequence: ["lead-hook", "rear-hook"], tip: "Short hooks, keep turning the hips.", requires: [HOOKS] },
  { label: "Finisher · uppercut storm", spoken: "Finisher! Uppercuts, drive them up!", seconds: 30, sequence: ["lead-uppercut", "rear-uppercut"], tip: "Bend the knees, power from the legs.", requires: [UPPERCUTS] },
  { label: "Finisher · 1-2-3-2 nonstop", spoken: "Finisher! One two three two, as fast as you can!", seconds: 30, sequence: ["jab", "cross", "lead-hook", "cross"], tip: "Stay relaxed so you stay fast.", requires: [HOOKS] },
  { label: "Finisher · knee sprint", spoken: "Finisher! Knees, fast as you can!", seconds: 30, sequence: ["knee"], tip: "Pull the head down, drive the hips.", requires: [SWITCH_KNEE] },
  { label: "Finisher · teep sprint", spoken: "Finisher! Teeps, switch legs every kick!", seconds: 30, sequence: ["teep"], tip: "Chamber every kick, don't get sloppy.", requires: [TEEP] },
  { label: "Finisher · sprawl and 1-2", spoken: "Finisher! Sprawl, up, one two!", seconds: 30, sequence: ["sprawl", "jab", "cross"], tip: "Hips down fast, pop straight up.", requires: [SIDE_KICK_SPRAWL] },
  { label: "Finisher · elbow storm", spoken: "Finisher! Elbows, nonstop!", seconds: 30, sequence: ["rear-elbow", "lead-hook", "rising-elbow"], tip: "Elbow, hook, rising elbow. Short and sharp, other hand up.", requires: [ELBOWS, HOOKS] },
  { label: "Finisher · kick and 1-2", spoken: "Finisher! Kick, then one two, again and again!", seconds: 30, sequence: ["roundhouse", "jab", "cross"], tip: "Pivot every kick, hands up on the landing.", requires: [ROUNDHOUSE] },
  { label: "Finisher · speed punches", spoken: "Finisher! Speed punches, light and fast!", seconds: 30, sequence: ["shadow-boxing"], tip: "No power, all speed." },
];
