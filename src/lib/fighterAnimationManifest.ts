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
export const FIGHTER_ASSET_CACHE_VERSION = 1;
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
  /** Loop continuously (idle / guard style clips). */
  loop?: boolean;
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
  "parry-check": { file: "parry-check.fbx", mixamoSearch: "Body Block", apexFraction: 0.3 },
  teep: { file: "teep.fbx", mixamoSearch: "Male Thrust Kick With The Lead Foot", apexFraction: 0.45 },
  roundhouse: { file: "roundhouse.fbx", mixamoSearch: "Roundhouse Kick With The Rear Foot", apexFraction: 0.5 },
  "switch-kick": { file: "switch-kick.fbx", mixamoSearch: "Roundhouse Kick With Front Foot Advancing", apexFraction: 0.55 },
  knee: { file: "knee.fbx", mixamoSearch: "Boxing Illegal Knee", apexFraction: 0.45 },
  "squat-kick": { file: "squat-kick.fbx", mixamoSearch: "Air Squat Workout", apexFraction: 0.5 },
  "plank-tap": { file: "plank-tap.fbx", mixamoSearch: "Plank Position", apexFraction: 0.5, loop: true },
  "pivot-step": { file: "pivot-step.fbx", mixamoSearch: "Low Left Boxing Pivot", apexFraction: 0.6 },
  "hip-turn": { file: "hip-turn.fbx", mixamoSearch: "Low Right Boxing Pivot", apexFraction: 0.6 },
  "lean-off-line": { file: "lean-off-line.fbx", mixamoSearch: "Boxing Dodge Retreat", apexFraction: 0.5 },
};
