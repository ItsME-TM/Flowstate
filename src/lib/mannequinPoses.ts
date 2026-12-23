import { AnimPoseKey, ExerciseVariantKey } from "@/types/kickboxing";
import { EXERCISE_VARIANTS, type ExerciseVariantSpec } from "@/lib/fighterAnimationManifest";

export interface JointAngles {
  // Pelvis / Root position & orientation
  bodyX: number;
  bodyY: number;
  bodyZ: number;
  hipYaw: number;
  hipPitch: number;
  hipRoll: number;

  // Upper spine & head
  torsoYaw: number;
  torsoPitch: number;
  torsoRoll: number;
  headPitch: number;
  headYaw: number;

  // Lead arm (Left in Orthodox)
  leadShX: number;
  leadShY: number;
  leadShZ: number;
  leadElbX: number;

  // Rear arm (Right in Orthodox)
  rearShX: number;
  rearShY: number;
  rearShZ: number;
  rearElbX: number;

  // Lead leg (Left in Orthodox)
  leadHipX: number;
  leadHipY: number;
  leadHipZ: number;
  leadKneeX: number;
  leadAnkX: number;

  // Rear leg (Right in Orthodox)
  rearHipX: number;
  rearHipY: number;
  rearHipZ: number;
  rearKneeX: number;
  rearAnkX: number;
}

export interface OverlaySpec {
  badgeLabel: string;
  pivotFoot?: "lead" | "rear";
  pivotLabel?: string;
  hipRingLabel?: string;
  hipDirection?: 1 | -1;
  stepArc?: boolean;
  stepLabel?: string;
  headTrail?: boolean;
  centerLine?: boolean;
  strikeSide?: "lead-hand" | "rear-hand" | "lead-foot" | "rear-foot" | "rear-knee";
}

export const GUARD_JOINTS: JointAngles = {
  bodyX: 0,
  bodyY: 0,
  bodyZ: 0,
  hipYaw: -0.56,
  hipPitch: 0.05,
  hipRoll: 0,

  torsoYaw: -0.14,
  torsoPitch: 0.14, // chin tucked, slight forward athletic crunch
  torsoRoll: 0,
  headPitch: 0.14,
  headYaw: 0.42, // eyes locked forward toward target (+Z)

  // Tight high guard: hands protecting cheekbones, elbows tucked
  leadShX: -0.82,
  leadShY: 0.35,
  leadShZ: -0.1,
  leadElbX: -1.88,

  rearShX: -0.85,
  rearShY: 0.42,
  rearShZ: 0.12,
  rearElbX: -1.96,

  // Staggered athletic bend (lead foot flat, rear heel slightly up)
  leadHipX: -0.34,
  leadHipY: 0.08,
  leadHipZ: 0.06,
  leadKneeX: 0.52,
  leadAnkX: -0.18,

  rearHipX: -0.18,
  rearHipY: -0.12,
  rearHipZ: -0.06,
  rearKneeX: 0.42,
  rearAnkX: -0.32,
};

export const POSE_OVERRIDES: Partial<Record<AnimPoseKey, Partial<JointAngles>>> = {
  guard: {},
  jab: {
    bodyZ: 0.05,
    hipYaw: -0.62,
    torsoYaw: -0.18,
    torsoPitch: 0.18,
    headYaw: 0.68,
    // Lead hand snaps straight down centerline (+Z)
    leadShX: -1.62,
    leadShY: 0.62,
    leadShZ: 0.0,
    leadElbX: -0.06,
    // Rear hand glued to jaw
    rearShX: -0.88,
    rearShY: 0.45,
    rearShZ: 0.16,
    rearElbX: -2.02,
    leadHipX: -0.44,
    leadKneeX: 0.64,
  },
  cross: {
    bodyZ: 0.08,
    hipYaw: 0.34, // full rear-hip drive forward
    torsoYaw: 0.44,
    torsoPitch: 0.22,
    headYaw: -0.42,
    // Lead hand pulled tight to cheek
    leadShX: -0.88,
    leadShY: -0.35,
    leadShZ: -0.16,
    leadElbX: -2.0,
    // Rear straight fully extended down centerline (+Z)
    rearShX: -1.6,
    rearShY: -0.66,
    rearShZ: 0.0,
    rearElbX: -0.06,
    leadHipX: -0.48,
    leadKneeX: 0.72,
    rearHipX: -0.05,
    rearHipY: 0.48,
    rearKneeX: 0.32,
    rearAnkX: -0.58,
  },
  "lead-hook": {
    bodyZ: 0.04,
    hipYaw: -0.42,
    torsoYaw: -0.28,
    torsoPitch: 0.14,
    headYaw: 0.56,
    // Lead elbow raised parallel to floor sweeping 90-deg arc across chin
    leadShX: -0.08,
    leadShY: 0.68,
    leadShZ: 1.48,
    leadElbX: -1.55,
    rearShX: -0.88,
    rearShY: 0.4,
    rearShZ: 0.16,
    rearElbX: -2.04,
    leadHipY: -0.35,
    leadHipX: -0.42,
    leadKneeX: 0.62,
  },
  "rear-hook": {
    bodyZ: 0.06,
    hipYaw: 0.38,
    torsoYaw: 0.42,
    torsoPitch: 0.16,
    headYaw: -0.52,
    leadShX: -0.9,
    leadShY: -0.35,
    leadShZ: -0.16,
    leadElbX: -2.04,
    rearShX: -0.08,
    rearShY: -0.68,
    rearShZ: -1.48,
    rearElbX: -1.55,
    rearHipY: 0.44,
    rearAnkX: -0.55,
  },
  "lead-uppercut": {
    bodyY: -0.09,
    hipYaw: 0.12,
    torsoYaw: 0.24,
    torsoPitch: 0.08,
    headYaw: -0.12,
    leadShX: -1.05,
    leadShY: 0.08,
    leadShZ: 0.28,
    leadElbX: -1.62,
    rearShX: -0.88,
    rearElbX: -2.02,
    leadHipX: -0.54,
    leadKneeX: 0.86,
    rearHipX: -0.36,
    rearKneeX: 0.72,
  },
  "rear-uppercut": {
    bodyY: -0.08,
    hipYaw: 0.32,
    torsoYaw: 0.38,
    torsoPitch: 0.06,
    headYaw: -0.36,
    leadShX: -0.88,
    leadElbX: -2.02,
    rearShX: -1.12,
    rearShY: -0.08,
    rearShZ: -0.24,
    rearElbX: -1.58,
    leadHipX: -0.52,
    leadKneeX: 0.84,
    rearHipY: 0.38,
    rearAnkX: -0.52,
  },
  "slip-left": {
    bodyX: 0.12,
    bodyY: -0.07,
    hipYaw: -0.78,
    torsoYaw: -0.22,
    torsoPitch: 0.32,
    torsoRoll: -0.36,
    headYaw: 0.65,
    leadHipX: -0.48,
    leadKneeX: 0.78,
    rearHipX: -0.32,
    rearKneeX: 0.64,
  },
  "slip-right": {
    bodyX: -0.14,
    bodyY: -0.07,
    hipYaw: -0.22,
    torsoYaw: 0.28,
    torsoPitch: 0.28,
    torsoRoll: 0.38,
    headYaw: 0.08,
    leadHipX: -0.42,
    leadKneeX: 0.68,
    rearHipX: -0.44,
    rearKneeX: 0.78,
  },
  weave: {
    bodyY: -0.24,
    hipYaw: -0.42,
    torsoYaw: 0.1,
    torsoPitch: 0.42,
    torsoRoll: 0.18,
    headPitch: -0.18,
    headYaw: 0.26,
    leadHipX: -0.82,
    leadKneeX: 1.32,
    rearHipX: -0.74,
    rearKneeX: 1.24,
  },
  "parry-check": {
    bodyY: 0.02,
    hipYaw: -0.62,
    // Lead arm parries crisp in front, lead shin lifts 45 deg outward to check low kick
    leadShX: -1.25,
    leadShZ: 0.1,
    leadElbX: -1.45,
    leadHipX: -1.18,
    leadHipY: -0.45,
    leadHipZ: 0.32,
    leadKneeX: 1.48,
    leadAnkX: 0.28,
    rearHipX: -0.18,
    rearKneeX: 0.32,
  },
  teep: {
    bodyZ: -0.05,
    bodyY: 0.02,
    hipYaw: -0.52,
    torsoPitch: -0.14, // subtle counterbalance lean back
    headPitch: 0.18,
    leadHipX: -1.48,
    leadHipY: 0.52,
    leadHipZ: 0.04,
    leadKneeX: 0.12, // extended forward thrust
    leadAnkX: 0.42, // pull toes back to strike with ball of foot
    rearHipX: -0.12,
    rearKneeX: 0.22,
  },
  roundhouse: {
    bodyY: 0.04,
    hipYaw: 1.28, // hips turn over so right leg whips across centerline (+Z)
    hipRoll: -0.46,
    torsoYaw: 0.18,
    torsoPitch: -0.08,
    torsoRoll: -0.32,
    headYaw: -1.25,
    // Whipping rear arm down for torque, lead hand guards chin
    leadShX: -0.92,
    leadElbX: -1.95,
    rearShX: 0.38,
    rearShZ: -0.52,
    rearElbX: -0.35,
    // Base foot pivoted out, rear leg whips horizontally toward target
    leadHipX: -0.16,
    leadHipY: -0.68,
    leadHipZ: 0.16,
    leadKneeX: 0.24,
    rearHipX: -0.22,
    rearHipY: 0.14,
    rearHipZ: -1.64,
    rearKneeX: 0.14,
    rearAnkX: -0.52,
  },
  "switch-kick": {
    bodyY: 0.05,
    hipYaw: -1.28, // switched & turned hips over to whip lead leg toward target (+Z)
    hipRoll: 0.46,
    torsoYaw: -0.18,
    torsoPitch: -0.08,
    torsoRoll: 0.32,
    headYaw: 1.25,
    leadShX: 0.38,
    leadShZ: 0.52,
    leadElbX: -0.35,
    rearShX: -0.92,
    rearElbX: -1.95,
    leadHipX: -0.22,
    leadHipY: -0.14,
    leadHipZ: 1.64,
    leadKneeX: 0.14,
    leadAnkX: -0.52,
    rearHipX: -0.16,
    rearHipY: 0.68,
    rearHipZ: -0.16,
    rearKneeX: 0.24,
  },
  knee: {
    bodyZ: 0.08,
    bodyY: 0.06,
    hipYaw: -0.2,
    torsoPitch: -0.18,
    leadShX: -1.4,
    leadElbX: -1.25,
    rearShX: -1.42,
    rearElbX: -1.25,
    leadHipX: -0.15,
    leadKneeX: 0.24,
    leadAnkX: -0.42, // up on ball of base foot
    rearHipX: -1.62,
    rearKneeX: 1.95, // sharp spear knee angle
    rearAnkX: -0.55,
  },
  "squat-kick": {
    bodyY: -0.36,
    hipYaw: -0.35,
    torsoPitch: 0.28,
    leadHipX: -1.25,
    leadKneeX: 1.85,
    rearHipX: -1.25,
    rearKneeX: 1.85,
  },
  "plank-tap": {
    bodyY: -0.42,
    bodyZ: 0.1,
    hipYaw: 0,
    hipPitch: 1.14, // athletic plank posture aligned so feet & supporting hand touch floor
    torsoPitch: 0.02,
    headPitch: -0.4,
    headYaw: 0,
    leadShX: -1.16,
    leadShY: 0,
    leadShZ: 0,
    leadElbX: -0.05,
    rearShX: -0.82,
    rearShY: 0,
    rearShZ: -0.2,
    rearElbX: -1.85, // tapping opposite shoulder
    leadHipX: 0.06,
    leadKneeX: 0.06,
    rearHipX: 0.06,
    rearKneeX: 0.06,
  },
  "pivot-step": {
    // Matches Step 1 & 2 of video: front foot planted on PIVOT ring, hips & rear foot rotate around!
    bodyX: 0.1,
    bodyZ: 0.04,
    hipYaw: -1.52, // big clockwise/rearward pivot
    torsoYaw: -0.25,
    torsoPitch: 0.12,
    headYaw: 1.25,
    leadHipX: -0.36,
    leadHipY: 0.65,
    leadKneeX: 0.56,
    rearHipX: -0.24,
    rearHipZ: -0.18,
    rearKneeX: 0.48,
    rearAnkX: -0.38,
  },
  "hip-turn": {
    // Step 2 & 3: hands tucked near waist/stomach to highlight hip rotation driving the foot
    bodyX: 0.06,
    hipYaw: -1.38,
    torsoYaw: -0.22,
    headYaw: 1.1,
    leadShX: -0.45,
    leadShZ: -0.22,
    leadElbX: -1.45,
    rearShX: -0.45,
    rearShZ: 0.22,
    rearElbX: -1.45,
    leadHipX: -0.34,
    leadHipY: 0.58,
    leadKneeX: 0.52,
    rearHipX: -0.22,
    rearHipZ: -0.16,
    rearKneeX: 0.46,
  },
  "lean-off-line": {
    // Step 5: step in + lean upper body backward away from centerline
    bodyX: 0.14,
    bodyY: -0.06,
    bodyZ: -0.08,
    hipYaw: -1.45,
    torsoYaw: -0.28,
    torsoPitch: -0.26, // lean back off center line
    torsoRoll: -0.2,
    headPitch: 0.14,
    headYaw: 1.22,
    leadHipX: -0.44,
    leadHipY: 0.68,
    leadKneeX: 0.68,
    rearHipX: -0.28,
    rearKneeX: 0.54,
  },
};

const VARIANT_OVERLAYS = Object.fromEntries(
  (Object.entries(EXERCISE_VARIANTS) as Array<[ExerciseVariantKey, ExerciseVariantSpec]>).map(([key, spec]) => [
    key,
    { badgeLabel: spec.label },
  ])
) as Record<ExerciseVariantKey, OverlaySpec>;

export const POSE_OVERLAYS: Record<AnimPoseKey, OverlaySpec> = {
  guard: { badgeLabel: "High Guard" },
  jab: { badgeLabel: "1 · Jab", strikeSide: "lead-hand" },
  cross: {
    badgeLabel: "2 · Cross",
    pivotFoot: "rear",
    pivotLabel: "PIVOT",
    hipRingLabel: "ROTATE",
    hipDirection: 1,
    strikeSide: "rear-hand",
  },
  "lead-hook": {
    badgeLabel: "3 · Lead Hook",
    pivotFoot: "lead",
    pivotLabel: "PIVOT",
    hipRingLabel: "TURN",
    hipDirection: 1,
    strikeSide: "lead-hand",
  },
  "rear-hook": {
    badgeLabel: "4 · Rear Hook",
    pivotFoot: "rear",
    pivotLabel: "PIVOT",
    hipRingLabel: "TURN",
    hipDirection: 1,
    strikeSide: "rear-hand",
  },
  "lead-uppercut": { badgeLabel: "5 · Lead Uppercut", strikeSide: "lead-hand" },
  "rear-uppercut": {
    badgeLabel: "6 · Rear Uppercut",
    pivotFoot: "rear",
    pivotLabel: "PIVOT",
    strikeSide: "rear-hand",
  },
  "slip-left": { badgeLabel: "Slip Lead", headTrail: true, centerLine: true },
  "slip-right": { badgeLabel: "Slip Rear", headTrail: true, centerLine: true },
  weave: { badgeLabel: "Bob & Weave", headTrail: true, centerLine: true },
  parry: { badgeLabel: "Parry" },
  "parry-check": { badgeLabel: "Parry & Check", pivotFoot: "rear", pivotLabel: "BASE" },
  teep: { badgeLabel: "TK · Teep Kick", strikeSide: "lead-foot" },
  roundhouse: {
    badgeLabel: "RK · Roundhouse",
    pivotFoot: "lead",
    pivotLabel: "PIVOT",
    hipRingLabel: "TURN HIP",
    hipDirection: -1,
    strikeSide: "rear-foot",
  },
  "switch-kick": {
    badgeLabel: "SK · Switch Kick",
    pivotFoot: "rear",
    pivotLabel: "PIVOT",
    hipRingLabel: "TURN HIP",
    hipDirection: 1,
    strikeSide: "lead-foot",
  },
  knee: { badgeLabel: "KN · Spear Knee", strikeSide: "rear-knee" },
  "squat-kick": { badgeLabel: "Squat + Kick" },
  "plank-tap": { badgeLabel: "Plank Shoulder Tap" },
  "pivot-step": {
    badgeLabel: "Step + Rotate",
    pivotFoot: "lead",
    pivotLabel: "PIVOT",
    hipRingLabel: "ROTATE",
    hipDirection: -1,
    stepArc: true,
    stepLabel: "STEP IN",
  },
  "hip-turn": {
    badgeLabel: "Hips Lead",
    pivotFoot: "lead",
    pivotLabel: "PIVOT",
    hipRingLabel: "HIPS LEAD",
    hipDirection: -1,
    stepArc: true,
  },
  "lean-off-line": {
    badgeLabel: "Head Off The Line",
    pivotFoot: "lead",
    pivotLabel: "PIVOT",
    headTrail: true,
    centerLine: true,
    stepArc: true,
    stepLabel: "STEP IN",
  },  "push-up": { badgeLabel: "Push-Up" },
  "jump-push-up": { badgeLabel: "Jump Push-Up" },
  burpee: { badgeLabel: "Burpee" },
  "jumping-jacks": { badgeLabel: "Jumping Jacks" },
  "jump-rope": { badgeLabel: "Jump Rope" },
  "sit-up": { badgeLabel: "Sit-Up" },
  "bicycle-crunch": { badgeLabel: "Bicycle Crunch" },
  "cross-jumps": { badgeLabel: "Cross Jumps" },
  "pistol-squat": { badgeLabel: "Pistol Squat" },
  "boxing-warmup": { badgeLabel: "Boxing Warm-Up" },
  "pike-walk": { badgeLabel: "Inchworm Walk" },
  "side-jumps": { badgeLabel: "Lateral Hops" },
  "rear-elbow": { badgeLabel: "E2 · Horizontal Elbow", strikeSide: "rear-hand" },
  "rising-elbow": { badgeLabel: "Rising Elbow", strikeSide: "rear-hand" },
  "low-kick": { badgeLabel: "LK · Low Kick", pivotFoot: "lead", pivotLabel: "PIVOT", strikeSide: "rear-foot" },
  "side-kick": { badgeLabel: "Side Kick", strikeSide: "lead-foot" },
  "shin-check": { badgeLabel: "Shin Check" },
  sprawl: { badgeLabel: "Sprawl" },
  "shadow-boxing": { badgeLabel: "Shadow Boxing" },
  "high-knees": { badgeLabel: "High Knees" },
  "jump-squat": { badgeLabel: "Jump Squat" },
  "reverse-lunge": { badgeLabel: "Reverse Lunge" },
  "glute-bridge": { badgeLabel: "Glute Bridge" },
  "forearm-plank": { badgeLabel: "Forearm Plank" },
  "russian-twist": { badgeLabel: "Russian Twist" },
  "mountain-climbers": { badgeLabel: "Mountain Climbers" },
  ...VARIANT_OVERLAYS,
};

/**
 * Exercises only have mocap clips. When the procedural mannequin is used (no mocap files),
 * they borrow the closest hand-made pose instead.
 */
const PROCEDURAL_POSE_FALLBACK: Partial<Record<AnimPoseKey, AnimPoseKey>> = {
  "push-up": "plank-tap",
  "jump-push-up": "plank-tap",
  burpee: "squat-kick",
  "jumping-jacks": "guard",
  "jump-rope": "guard",
  "sit-up": "plank-tap",
  "bicycle-crunch": "plank-tap",
  "cross-jumps": "guard",
  "pistol-squat": "squat-kick",
  "boxing-warmup": "guard",
  "pike-walk": "plank-tap",
  "side-jumps": "guard",
  "rising-elbow": "rear-uppercut",
  "rear-elbow": "rear-hook",
  "low-kick": "roundhouse",
  "side-kick": "teep",
  "shin-check": "parry-check",
  parry: "parry-check",
  sprawl: "squat-kick",
  "shadow-boxing": "guard",
  "high-knees": "knee",
  "jump-squat": "squat-kick",
  "reverse-lunge": "squat-kick",
  "glute-bridge": "plank-tap",
  "forearm-plank": "plank-tap",
  "russian-twist": "plank-tap",
  "mountain-climbers": "plank-tap",
};

export function getPoseJoints(poseKey: AnimPoseKey): JointAngles {
  // A built exercise variation borrows the pose of the clip it was made from.
  const key: AnimPoseKey = (EXERCISE_VARIANTS as Partial<Record<AnimPoseKey, ExerciseVariantSpec>>)[poseKey]?.from ?? poseKey;
  const fallbackKey = PROCEDURAL_POSE_FALLBACK[key];
  const overrides = POSE_OVERRIDES[key] ?? (fallbackKey ? POSE_OVERRIDES[fallbackKey] : undefined) ?? {};
  return { ...GUARD_JOINTS, ...overrides };
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export const JOINT_KEYS: ReadonlyArray<keyof JointAngles> = Object.keys(GUARD_JOINTS) as Array<
  keyof JointAngles
>;

/**
 * Body segments used to stagger motion along the kinetic chain.
 * Real fighters (and the reference video) move hips first, then legs and torso,
 * with arms and head arriving last. Staggering these groups is what removes the
 * "every joint moves at once" robot look.
 */
export type JointGroup = "root" | "hips" | "legs" | "torso" | "arms" | "head";

const JOINT_GROUP: Record<keyof JointAngles, JointGroup> = {
  bodyX: "root",
  bodyY: "root",
  bodyZ: "root",
  hipYaw: "hips",
  hipPitch: "hips",
  hipRoll: "hips",
  torsoYaw: "torso",
  torsoPitch: "torso",
  torsoRoll: "torso",
  headPitch: "head",
  headYaw: "head",
  leadShX: "arms",
  leadShY: "arms",
  leadShZ: "arms",
  leadElbX: "arms",
  rearShX: "arms",
  rearShY: "arms",
  rearShZ: "arms",
  rearElbX: "arms",
  leadHipX: "legs",
  leadHipY: "legs",
  leadHipZ: "legs",
  leadKneeX: "legs",
  leadAnkX: "legs",
  rearHipX: "legs",
  rearHipY: "legs",
  rearHipZ: "legs",
  rearKneeX: "legs",
  rearAnkX: "legs",
};

// Fraction of the transition each group waits before it starts moving.
const KINETIC_CHAIN_DELAY: Record<JointGroup, number> = {
  root: 0.02,
  hips: 0,
  legs: 0.05,
  torso: 0.1,
  arms: 0.16,
  head: 0.22,
};

// Spring frequency (Hz) per group: lower = more trailing / follow-through.
const SPRING_FREQUENCY_HZ: Record<JointGroup, number> = {
  root: 4.2,
  hips: 5.2,
  legs: 5.6,
  torso: 4.6,
  arms: 6.2,
  head: 3.6,
};

// Slightly under-damped so moves settle with a soft, natural overshoot.
const SPRING_DAMPING_RATIO = 0.8;
const SPRING_MAX_SUBSTEP_SEC = 1 / 120;

export function createJoints(): JointAngles {
  return { ...GUARD_JOINTS };
}

export function copyJointsInto(out: JointAngles, source: JointAngles): JointAngles {
  for (const key of JOINT_KEYS) {
    out[key] = source[key];
  }
  return out;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Interpolates two poses into `out` without allocating.
 * Each body group starts slightly later than the hips (kinetic chain) and all groups
 * still arrive together at t = 1, so the pose lands on time but flows like the video.
 */
export function interpolateJointsInto(
  out: JointAngles,
  from: JointAngles,
  to: JointAngles,
  rawT: number
): JointAngles {
  const t = clamp01(rawT);
  for (const key of JOINT_KEYS) {
    const delay = KINETIC_CHAIN_DELAY[JOINT_GROUP[key]];
    const localT = clamp01((t - delay) / (1 - delay));
    out[key] = lerp(from[key], to[key], easeInOutCubic(localT));
  }
  return out;
}

// Continuous playback: how far (in steps) each group trails the hips along the motion curve.
const KINETIC_CHAIN_LAG_STEPS: Record<JointGroup, number> = {
  root: 0.03,
  hips: 0,
  legs: 0.05,
  torso: 0.08,
  arms: 0.12,
  head: 0.16,
};

// 0 = constant speed, 1 = full stop at each pose. The video lingers on poses but never freezes.
const POSE_DWELL_STRENGTH = 0.6;

/** Slows the motion near each key pose without ever reaching zero speed. */
function dwellWarp(fraction: number): number {
  return fraction - (POSE_DWELL_STRENGTH * Math.sin(2 * Math.PI * fraction)) / (2 * Math.PI);
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3)
  );
}

function wrapIndex(index: number, count: number): number {
  return ((index % count) + count) % count;
}

/**
 * Samples a looping sequence of poses at `cursor` (in steps, e.g. 1.5 = halfway from pose 1 to 2).
 * Uses a Catmull-Rom spline so velocity stays continuous through every pose, which is what makes
 * the reference video read as one flowing movement instead of pose -> stop -> pose.
 * Each body group samples slightly behind the hips (overlapping action). Allocation-free.
 */
export function sampleJointLoopInto(
  out: JointAngles,
  poses: JointAngles[],
  cursor: number,
  lagScale = 1
): JointAngles {
  const count = poses.length;
  if (count === 0) return out;
  if (count === 1) return copyJointsInto(out, poses[0]);

  for (const key of JOINT_KEYS) {
    // lagScale ramps 0 -> 1 when flow starts from a held pose, so trailing groups never jump backward.
    const groupCursor = cursor - KINETIC_CHAIN_LAG_STEPS[JOINT_GROUP[key]] * lagScale;
    const baseIndex = Math.floor(groupCursor);
    const fraction = dwellWarp(groupCursor - baseIndex);

    const p0 = poses[wrapIndex(baseIndex - 1, count)][key];
    const p1 = poses[wrapIndex(baseIndex, count)][key];
    const p2 = poses[wrapIndex(baseIndex + 1, count)][key];
    const p3 = poses[wrapIndex(baseIndex + 2, count)][key];
    out[key] = catmullRom(p0, p1, p2, p3, fraction);
  }
  return out;
}

export interface JointSpring {
  position: JointAngles;
  velocity: JointAngles;
}

export function createJointSpring(start: JointAngles): JointSpring {
  const velocity = createJoints();
  for (const key of JOINT_KEYS) {
    velocity[key] = 0;
  }
  return { position: { ...start }, velocity };
}

/**
 * Moves the spring toward `target` (critically-ish damped second-order follower).
 * This smooths every velocity jump between keyframes, so motion keeps its momentum
 * and settles gently instead of stopping dead. `responsiveness` scales all frequencies
 * (used to keep slow-motion playback soft).
 */
export function stepJointSpring(
  spring: JointSpring,
  target: JointAngles,
  dtSec: number,
  responsiveness = 1
): JointAngles {
  const substeps = Math.max(1, Math.ceil(dtSec / SPRING_MAX_SUBSTEP_SEC));
  const stepSec = dtSec / substeps;

  for (const key of JOINT_KEYS) {
    const omega = 2 * Math.PI * SPRING_FREQUENCY_HZ[JOINT_GROUP[key]] * responsiveness;
    const stiffness = omega * omega;
    const damping = 2 * SPRING_DAMPING_RATIO * omega;
    let position = spring.position[key];
    let velocity = spring.velocity[key];

    for (let i = 0; i < substeps; i++) {
      const acceleration = stiffness * (target[key] - position) - damping * velocity;
      velocity += acceleration * stepSec;
      position += velocity * stepSec;
    }

    spring.position[key] = position;
    spring.velocity[key] = velocity;
  }
  return spring.position;
}

export function interpolateJoints(from: JointAngles, to: JointAngles, rawT: number): JointAngles {
  const t = easeInOutCubic(Math.max(0, Math.min(1, rawT)));
  return {
    bodyX: lerp(from.bodyX, to.bodyX, t),
    bodyY: lerp(from.bodyY, to.bodyY, t),
    bodyZ: lerp(from.bodyZ, to.bodyZ, t),
    hipYaw: lerp(from.hipYaw, to.hipYaw, t),
    hipPitch: lerp(from.hipPitch, to.hipPitch, t),
    hipRoll: lerp(from.hipRoll, to.hipRoll, t),
    torsoYaw: lerp(from.torsoYaw, to.torsoYaw, t),
    torsoPitch: lerp(from.torsoPitch, to.torsoPitch, t),
    torsoRoll: lerp(from.torsoRoll, to.torsoRoll, t),
    headPitch: lerp(from.headPitch, to.headPitch, t),
    headYaw: lerp(from.headYaw, to.headYaw, t),
    leadShX: lerp(from.leadShX, to.leadShX, t),
    leadShY: lerp(from.leadShY, to.leadShY, t),
    leadShZ: lerp(from.leadShZ, to.leadShZ, t),
    leadElbX: lerp(from.leadElbX, to.leadElbX, t),
    rearShX: lerp(from.rearShX, to.rearShX, t),
    rearShY: lerp(from.rearShY, to.rearShY, t),
    rearShZ: lerp(from.rearShZ, to.rearShZ, t),
    rearElbX: lerp(from.rearElbX, to.rearElbX, t),
    leadHipX: lerp(from.leadHipX, to.leadHipX, t),
    leadHipY: lerp(from.leadHipY, to.leadHipY, t),
    leadHipZ: lerp(from.leadHipZ, to.leadHipZ, t),
    leadKneeX: lerp(from.leadKneeX, to.leadKneeX, t),
    leadAnkX: lerp(from.leadAnkX, to.leadAnkX, t),
    rearHipX: lerp(from.rearHipX, to.rearHipX, t),
    rearHipY: lerp(from.rearHipY, to.rearHipY, t),
    rearHipZ: lerp(from.rearHipZ, to.rearHipZ, t),
    rearKneeX: lerp(from.rearKneeX, to.rearKneeX, t),
    rearAnkX: lerp(from.rearAnkX, to.rearAnkX, t),
  };
}
