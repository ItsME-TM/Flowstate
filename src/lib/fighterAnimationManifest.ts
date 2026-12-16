import { AnimPoseKey } from "@/types/kickboxing";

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
export const FIGHTER_ASSET_CACHE_VERSION = 7;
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
}

// mixamoSearch = the exact Mixamo animation description that was downloaded (Y Bot, 30 fps, no skin).
// Punches come from Mixamo's matched "Boxing" set so they share one stance and blend cleanly.
// apexFraction values were measured headlessly (moment the striking hand/foot is furthest forward).
export const FIGHTER_CLIPS: Record<AnimPoseKey, FighterClipSpec> = {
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
