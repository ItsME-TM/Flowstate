import { AnimPoseKey, ExerciseVariantKey } from "@/types/kickboxing";

/**
 * Motion-capture asset manifest for the skinned 3D fighter.
 *
 * HOW TO ADD THE FILES (free, from https://www.mixamo.com — needs a free Adobe account):
 * 1. Characters tab -> pick "Y Bot" (smooth grey mannequin, closest to the reference video).
 *    Download: Format "FBX Binary (.fbx)", Pose "T-pose", save as
 *    public/models/fighter/character.fbx
 * 2. Animations tab (with Y Bot selected) -> search each term below, preview, pick the closest.
 *    Download each one: Format "FBX Binary (.fbx)", Skin "Without Skin", 30 fps,
 *    tick "In Place" when the option exists. Save with the file name shown below into
 *    public/models/fighter/clips/
 * Any move whose file is missing simply plays the guard idle, so you can add clips gradually.
 * If a clip leads with the wrong hand/foot (southpaw instead of orthodox), set `mirror: true`.
 */

export const FIGHTER_MODEL_BASE_PATH = "/models/fighter";
export const FIGHTER_CHARACTER_FILE = "character.fbx";
/** All clips packed into one file by `node scripts/build-fighter-clips.mjs <fbx-folder>`. */
export const FIGHTER_PACKED_CLIPS_FILE = "clips.json";

// Model files are stored in the browser's Cache Storage after the first visit.
// Bump the version whenever character.fbx or clips.json change, so browsers fetch the new files.
export const FIGHTER_ASSET_CACHE_PREFIX = "flowstate-fighter-";
export const FIGHTER_ASSET_CACHE_VERSION = 10;
export const FIGHTER_ASSET_CACHE_NAME = `${FIGHTER_ASSET_CACHE_PREFIX}v${FIGHTER_ASSET_CACHE_VERSION}`;

export interface FighterClipSpec {
  /** File inside public/models/fighter/clips/ (.fbx, .glb or .gltf). */
  file: string;
  /** Mixamo search term to find a matching animation. */
  mixamoSearch: string;
  /** Point in the clip (0-1) that shows the technique best; used when a step is picked while paused. */
  apexFraction?: number;
  /** Clip was captured in southpaw (right lead); mirror it so it matches orthodox. */
  mirror?: boolean;
  /** Loop continuously (idle / guard / exercise rep clips). */
  loop?: boolean;
  /**
   * Shrinks how far the hips travel across the floor (1 = as captured). Used for clips that
   * hop or crawl a long way, so the fighter stays inside the camera frame.
   */
  rootTravelScale?: number;
  /** Draws a bench under the hands, under both feet, or under the higher foot (incline, decline...). */
  prop?: ExercisePropKind;
}

export type ExercisePropKind = "hands" | "feet" | "high-foot";

type BaseClipKey = Exclude<AnimPoseKey, ExerciseVariantKey>;

export interface ExerciseVariantSpec {
  /** The mocap clip it was built from (also its stand-in when the procedural mannequin is used). */
  from: BaseClipKey;
  /** Name shown on the fighter while it plays. */
  label: string;
  prop?: ExercisePropKind;
}

// mixamoSearch = the exact Mixamo animation description that was downloaded (Y Bot, 30 fps, no skin).
// Punches come from Mixamo's matched "Boxing" set so they share one stance and blend cleanly.
// apexFraction values were measured headlessly (moment the striking hand/foot is furthest forward).
const BASE_CLIPS: Record<BaseClipKey, FighterClipSpec> = {
  guard: { file: "guard.fbx", mixamoSearch: "Bouncing Boxing Idle", loop: true },
  jab: { file: "jab.fbx", mixamoSearch: "Boxing Leading Hand Jab", apexFraction: 0.28 },
  cross: { file: "cross.fbx", mixamoSearch: "Back Hand Cross", apexFraction: 0.3 },
  "lead-hook": { file: "lead-hook.fbx", mixamoSearch: "Boxing Lead Hand Hook", apexFraction: 0.25 },
  "rear-hook": { file: "rear-hook.fbx", mixamoSearch: "Boxing Back Hand Hook", apexFraction: 0.33 },
  "lead-uppercut": { file: "lead-uppercut.fbx", mixamoSearch: "Boxing Lead Hand Uppercut", apexFraction: 0.4 },
  "rear-uppercut": { file: "rear-uppercut.fbx", mixamoSearch: "Boxing Back Hand Uppercut", apexFraction: 0.33 },
  "slip-left": { file: "slip-left.fbx", mixamoSearch: "Dodging To The Right In Place (Mirror on)", apexFraction: 0.4 },
  "slip-right": { file: "slip-right.fbx", mixamoSearch: "Dodging To The Right In Place", apexFraction: 0.4 },
  weave: { file: "weave.fbx", mixamoSearch: "Boxing Dodge Advance", apexFraction: 0.45 },
  parry: { file: "parry.fbx", mixamoSearch: "Body Block", apexFraction: 0.3 },
  // Built in clips.json from two clips: the arms and torso of "Body Block" (the parry) on the legs of
  // "shin-check", so the lead knee comes up for the check. "Body Block" alone never lifted the leg.
  // After rebuilding clips.json, run scripts/compose-parry-check.py again to rebuild this clip.
  "parry-check": { file: "parry-check.fbx", mixamoSearch: "Body Block + Lead shin check", apexFraction: 0.4 },
  teep: { file: "teep.fbx", mixamoSearch: "Male Thrust Kick With The Lead Foot", apexFraction: 0.45 },
  roundhouse: { file: "roundhouse.fbx", mixamoSearch: "Roundhouse Kick With The Rear Foot", apexFraction: 0.5 },
  "switch-kick": { file: "switch-kick.fbx", mixamoSearch: "Roundhouse Kick With Front Foot Advancing", apexFraction: 0.55 },
  knee: { file: "knee.fbx", mixamoSearch: "Boxing Illegal Knee", apexFraction: 0.45 },
  "squat-kick": { file: "squat-kick.fbx", mixamoSearch: "Air Squat Workout", apexFraction: 0.5 },
  "plank-tap": { file: "plank-tap.fbx", mixamoSearch: "Plank Position", apexFraction: 0.5, loop: true },
  "pivot-step": { file: "pivot-step.fbx", mixamoSearch: "Low Left Boxing Pivot", apexFraction: 0.6 },
  "hip-turn": { file: "hip-turn.fbx", mixamoSearch: "Low Right Boxing Pivot", apexFraction: 0.6 },
  "lean-off-line": { file: "lean-off-line.fbx", mixamoSearch: "Boxing Dodge Retreat", apexFraction: 0.5 },

  // Fighter-body exercises: rep clips that loop for the whole interval.
  "push-up": { file: "push-up.fbx", mixamoSearch: "Basic Push Up", loop: true },
  "jump-push-up": { file: "jump-push-up.fbx", mixamoSearch: "Jump Push Up", loop: true },
  burpee: { file: "burpee.fbx", mixamoSearch: "Burpee Workout", loop: true },
  "jumping-jacks": { file: "jumping-jacks.fbx", mixamoSearch: "Standard Jumping Jacks", loop: true },
  "jump-rope": { file: "jump-rope.fbx", mixamoSearch: "Jumping Rope", loop: true },
  "sit-up": { file: "sit-up.fbx", mixamoSearch: "Situps", loop: true },
  "bicycle-crunch": { file: "bicycle-crunch.fbx", mixamoSearch: "Crunch Position With Cycling Legs", loop: true },
  "cross-jumps": { file: "cross-jumps.fbx", mixamoSearch: "Cross Jumps", loop: true },
  "pistol-squat": { file: "pistol-squat.fbx", mixamoSearch: "Pistol Workout", loop: true },
  "boxing-warmup": { file: "boxing-warmup.fbx", mixamoSearch: "Boxing Warm Up Exercise", loop: true },
  "pike-walk": { file: "pike-walk.fbx", mixamoSearch: "Pike Walk", loop: true, rootTravelScale: 0.5 },
  "side-jumps": { file: "side-jumps.fbx", mixamoSearch: "Sideways Jumps", loop: true, rootTravelScale: 0.3 },

  // Second batch. Strikes are Mixamo mocap (the first, hand-keyed versions moved wrong).
  // Mixamo has no lead-arm elbow, so the elbow pair is rear horizontal + rear rising elbow.
  // Apex values measured headlessly: elbow/foot furthest out or highest, hips lowest (sprawl).
  "rear-elbow": { file: "rear-elbow.fbx", mixamoSearch: "Illegal Elbow To The Head", apexFraction: 0.33 },
  "rising-elbow": { file: "rising-elbow.fbx", mixamoSearch: "Illegal Elbow Uppercut", apexFraction: 0.34 },
  "low-kick": { file: "low-kick.fbx", mixamoSearch: "Mma Low Kick", apexFraction: 0.4 },
  "side-kick": { file: "side-kick.fbx", mixamoSearch: "Mma Side Kick", apexFraction: 0.4 },
  // Checked by hand (stick-figure + in-app renders) and kept from the user-supplied batch:
  "shin-check": { file: "shin-check.fbx", mixamoSearch: "Lead shin check", apexFraction: 0.37 },
  sprawl: { file: "sprawl.fbx", mixamoSearch: "Sprawl", apexFraction: 0.39 },
  "shadow-boxing": { file: "shadow-boxing.fbx", mixamoSearch: "Shadow boxing", loop: true },
  "high-knees": { file: "high-knees.fbx", mixamoSearch: "High knees", loop: true },
  "jump-squat": { file: "jump-squat.fbx", mixamoSearch: "Jump squat", loop: true },
  "reverse-lunge": { file: "reverse-lunge.fbx", mixamoSearch: "Reverse lunge", loop: true },
  "glute-bridge": { file: "glute-bridge.fbx", mixamoSearch: "Glute bridge", loop: true },
  "forearm-plank": { file: "forearm-plank.fbx", mixamoSearch: "Forearm plank", loop: true },
  "russian-twist": { file: "russian-twist.fbx", mixamoSearch: "Russian twist", loop: true },
  "mountain-climbers": { file: "mountain-climbers.fbx", mixamoSearch: "Mountain climbers", loop: true },
};

/**
 * Exercise variations, built in clips.json by `node scripts/build-exercise-variants.mjs` from the clips
 * above (wider hands, knees down, slower tempo, a hand lifting...). Run it again after rebuilding clips.json.
 */
export const EXERCISE_VARIANTS: Record<ExerciseVariantKey, ExerciseVariantSpec> = {
  "push-up-wide": { from: "push-up", label: "Wide Push-Up" },
  "push-up-diamond": { from: "push-up", label: "Diamond Push-Up" },
  "push-up-incline": { from: "push-up", label: "Incline Push-Up", prop: "hands" },
  "push-up-decline": { from: "push-up", label: "Decline Push-Up", prop: "feet" },
  "push-up-knee": { from: "push-up", label: "Knee Push-Up" },
  "push-up-archer": { from: "push-up", label: "Archer Push-Up" },
  "push-up-pseudo-planche": { from: "push-up", label: "Pseudo-Planche Push-Up" },
  "push-up-staggered": { from: "push-up", label: "Staggered Push-Up" },
  "push-up-tempo": { from: "push-up", label: "Tempo Push-Up" },
  "push-up-hand-release": { from: "push-up", label: "Hand-Release Push-Up" },
  "push-up-spiderman": { from: "push-up", label: "Spiderman Push-Up" },
  "push-up-shoulder-tap": { from: "push-up", label: "Push-Up + Shoulder Tap" },
  "push-up-one-two": { from: "push-up", label: "Push-Up + 1-2" },
  "push-up-clap": { from: "jump-push-up", label: "Clap Push-Up" },
  "plank-hold": { from: "plank-tap", label: "Plank Hold" },
  "plank-jab-reach": { from: "plank-tap", label: "Plank Jab Reach" },
  "plank-jacks": { from: "plank-tap", label: "Plank Jacks" },
  "plank-up-down": { from: "plank-tap", label: "Plank Up-Downs" },
  "bear-shoulder-tap": { from: "plank-tap", label: "Bear Hold Shoulder Taps" },
  "squat-sumo": { from: "squat-kick", label: "Sumo Squat" },
  "wall-sit": { from: "squat-kick", label: "Wall Sit" },
  "squat-pulse": { from: "squat-kick", label: "Squat Pulses" },
  "squat-tempo": { from: "squat-kick", label: "Tempo Squat" },
  "squat-cossack": { from: "squat-kick", label: "Cossack Squat" },
  "squat-hindu": { from: "squat-kick", label: "Hindu Squat" },
  "squat-front-kick": { from: "squat-kick", label: "Squat + Front Kick" },
  "calf-raise": { from: "guard", label: "Calf Raises" },
  "jump-rope-sprint": { from: "jump-rope", label: "Jump Rope Sprints" },
  "high-knee-sprint": { from: "high-knees", label: "High Knee Sprint" },
  "climber-sprint": { from: "mountain-climbers", label: "Mountain Climber Sprint" },
  "punch-straight-burnout": { from: "cross", label: "Straight Punch Burnout" },
  "punch-hook-burnout": { from: "lead-hook", label: "Hook Burnout" },
  "punch-uppercut-burnout": { from: "rear-uppercut", label: "Uppercut Burnout" },
  "punch-speed": { from: "jab", label: "Speed Punches" },
  "teep-alternating": { from: "teep", label: "Alternating Teeps" },
  "kickboxing-shadow-round": { from: "shadow-boxing", label: "Kickboxing Shadow Round" },
  "sprawl-one-two-three": { from: "sprawl", label: "Sprawl + 1-2-3" },
  "crunch": { from: "sit-up", label: "Crunch" },
  "sit-up-punches": { from: "sit-up", label: "Sit-Up Punches" },
  "sit-up-twist": { from: "sit-up", label: "Sit-Up Twist" },
  "heel-taps": { from: "sit-up", label: "Heel Taps" },
  "hollow-hold": { from: "sit-up", label: "Hollow Body Hold" },
  "hollow-rocks": { from: "sit-up", label: "Hollow Rocks" },
  "toe-touches": { from: "sit-up", label: "Toe Touch Crunch" },
  "v-up": { from: "sit-up", label: "V-Ups" },
  "leg-raises": { from: "bicycle-crunch", label: "Lying Leg Raises" },
  "flutter-kicks": { from: "bicycle-crunch", label: "Flutter Kicks" },
  "windshield-wipers": { from: "bicycle-crunch", label: "Windshield Wipers" },
  "dead-bug": { from: "bicycle-crunch", label: "Dead Bug" },
  "seated-knee-tuck": { from: "russian-twist", label: "Seated Knee Tucks" },
  "v-sit-hold": { from: "russian-twist", label: "V-Sit Hold" },
  "glute-bridge-single": { from: "glute-bridge", label: "Single-Leg Glute Bridge" },
  "glute-bridge-march": { from: "glute-bridge", label: "Glute Bridge March" },
  "side-plank": { from: "forearm-plank", label: "Side Plank" },
  "side-plank-hip-dips": { from: "forearm-plank", label: "Side Plank Hip Dips" },
  "long-lever-plank": { from: "forearm-plank", label: "Long-Lever Plank" },
  "bird-dog": { from: "forearm-plank", label: "Bird Dog" },
  "bear-crawl": { from: "pike-walk", label: "Bear Crawl" },
  "spiderman-plank": { from: "mountain-climbers", label: "Spiderman Plank" },
  "plank-knee-to-elbow": { from: "mountain-climbers", label: "Plank Knee-to-Elbow" },
  "cross-body-climbers": { from: "mountain-climbers", label: "Cross-Body Mountain Climbers" },
  "lunge-alternating": { from: "reverse-lunge", label: "Alternating Forward Lunge" },
  "lunge-curtsy": { from: "reverse-lunge", label: "Curtsy Lunge" },
  "lunge-lateral": { from: "reverse-lunge", label: "Lateral Lunge" },
  "jumping-lunge": { from: "reverse-lunge", label: "Jumping Lunges" },
  "split-squat": { from: "reverse-lunge", label: "Split Squat" },
  "split-squat-pulse": { from: "reverse-lunge", label: "Split Squat Pulses" },
  "bulgarian-split-squat": { from: "reverse-lunge", label: "Bulgarian Split Squat", prop: "high-foot" },
  "tuck-jump": { from: "jump-squat", label: "Tuck Jumps" },
  "pop-squats": { from: "jump-squat", label: "Pop Squats" },
  "frog-jump": { from: "jump-squat", label: "Frog Jumps" },
  "broad-jump": { from: "jump-squat", label: "Broad Jump" },
  "seal-jacks": { from: "jumping-jacks", label: "Seal Jacks" },
  "star-jump": { from: "jumping-jacks", label: "Star Jumps" },
  "butt-kicks": { from: "high-knees", label: "Butt Kicks" },
  "fast-feet": { from: "high-knees", label: "Fast Feet Shuffle" },
  "single-leg-hops": { from: "jump-rope", label: "Single-Leg Hops" },
  "skipping-knees": { from: "high-knees", label: "Skipping Knees" },
  "skater-jump": { from: "side-jumps", label: "Skater Jumps" },
  "lateral-shuffle": { from: "side-jumps", label: "Lateral Shuffle" },
  "squat-thrust": { from: "burpee", label: "Squat Thrusts" },
  "half-burpee": { from: "burpee", label: "Half Burpee" },
  "burpee-tuck-jump": { from: "burpee", label: "Burpee Tuck Jump" },
  "burpee-push-up": { from: "burpee", label: "Burpee with Push-Up" },
  "fighter-burpee": { from: "burpee", label: "Fighter Burpee" },
  "burpee-broad-jump": { from: "burpee", label: "Burpee Broad Jump" },
  "pike-push-up": { from: "pike-walk", label: "Pike Push-Up" },
  "pike-push-up-elevated": { from: "pike-walk", label: "Feet-Up Pike Push-Up", prop: "feet" },
  "hindu-push-up": { from: "pike-walk", label: "Hindu Push-Up" },
  "dive-bomber-push-up": { from: "pike-walk", label: "Dive-Bomber Push-Up" },
  "shrimp-squat": { from: "pistol-squat", label: "Shrimp Squat" },
  "skater-squat": { from: "pistol-squat", label: "Skater Squat" },
  "oblique-knees": { from: "knee", label: "Standing Oblique Knees" },
  "slip-bob-pivot": { from: "slip-right", label: "Slip + Bob & Pivot" },
  "roundhouse-reps": { from: "roundhouse", label: "Roundhouse Kick Reps" },
  "low-kick-reps": { from: "low-kick", label: "Low Kick Reps" },
  "side-kick-reps": { from: "side-kick", label: "Side Kick Reps" },
  "switch-kick-burnout": { from: "switch-kick", label: "Switch Kick Burnout" },
  "weave-twists": { from: "weave", label: "Bob & Weave Twists" },
  "knee-drill": { from: "knee", label: "Knee Strike Drill" },
  "boxer-shuffle": { from: "guard", label: "Boxer Shuffle" },
  "ski-jumps": { from: "side-jumps", label: "Ski Jumps" },
  "cross-crunch": { from: "bicycle-crunch", label: "Cross-Body Crunch" },
  "superman-hold": { from: "push-up", label: "Superman Hold" },
  "superman-pull": { from: "push-up", label: "Superman Pull" },
  "reverse-snow-angel": { from: "push-up", label: "Reverse Snow Angel" },
  "prone-y-t-raise": { from: "push-up", label: "Prone Y-T Raises" },
  "prone-one-two": { from: "push-up", label: "Prone 1-2 Punches" },
  "swimmers": { from: "push-up", label: "Swimmers" },
  "good-morning": { from: "squat-kick", label: "Good Morning (hip hinge)" },
  "superman-rocks": { from: "push-up", label: "Superman Rocks" },
};

const VARIANT_CLIPS = Object.fromEntries(
  (Object.entries(EXERCISE_VARIANTS) as Array<[ExerciseVariantKey, ExerciseVariantSpec]>).map(([key, spec]) => [
    key,
    {
      file: `${key}.fbx`,
      mixamoSearch: `Built from ${spec.from} by scripts/build-exercise-variants.mjs`,
      loop: true,
      rootTravelScale: BASE_CLIPS[spec.from].rootTravelScale,
      prop: spec.prop,
    } satisfies FighterClipSpec,
  ])
) as Record<ExerciseVariantKey, FighterClipSpec>;

export const FIGHTER_CLIPS: Record<AnimPoseKey, FighterClipSpec> = { ...BASE_CLIPS, ...VARIANT_CLIPS };
