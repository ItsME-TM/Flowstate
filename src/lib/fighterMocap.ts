import * as THREE from "three";
import { AnimPoseKey, StanceMode } from "@/types/kickboxing";
import {
  FIGHTER_ASSET_CACHE_NAME,
  FIGHTER_ASSET_CACHE_PREFIX,
  FIGHTER_CHARACTER_FILE,
  FIGHTER_CLIPS,
  FIGHTER_MODEL_BASE_PATH,
  FIGHTER_PACKED_CLIPS_FILE,
  FighterClipSpec,
} from "@/lib/fighterAnimationManifest";

/**
 * Skinned motion-capture fighter.
 * Loads a rigged character (e.g. Mixamo "Y Bot") plus one mocap clip per move, restyles it to the
 * reference video look (satin grey body, orange shorts + wraps) and plays clips with cross-fades.
 * Returns null from the loader when the files are not present, so the caller can keep the
 * procedural mannequin as a fallback.
 */

export type FighterAnchorName =
  | "leadSole"
  | "rearSole"
  | "leadFist"
  | "rearFist"
  | "leadKnee"
  | "rearKnee"
  | "head"
  | "pelvis";

export interface FighterFrameState {
  activeKey: AnimPoseKey;
  isAtKeyPose: boolean;
}

export interface MocapPlaybackInput {
  sequence: AnimPoseKey[];
  externalActivePose?: AnimPoseKey;
  isPlaying: boolean;
  speed: number;
  stance: StanceMode;
  stepIndex: number;
  onStepChange?: (index: number) => void;
}

interface FighterAssets {
  template: THREE.Object3D;
  clips: Map<AnimPoseKey, THREE.AnimationClip>;
}

const TARGET_HEIGHT_M = 1.76;
const CROSSFADE_SEC = 0.32;
const GUARD_STEP_SEC = 0.9;
const COMBO_RECOVERY_SEC = 0.7;
const DEFAULT_APEX_FRACTION = 0.5;
const KEY_POSE_WINDOW_FRACTION = 0.14;

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

let assetsPromise: Promise<FighterAssets | null> | null = null;

/** Loads (once per session) the character + clips. Resolves null if the character file is missing. */
export function loadFighterAssets(): Promise<FighterAssets | null> {
  if (!assetsPromise) {
    assetsPromise = loadFighterAssetsUncached().catch((error: unknown) => {
      console.warn("[fighter] mocap assets failed to load, using procedural mannequin.", error);
      return null;
    });
  }
  return assetsPromise;
}

/**
 * Fetches a model file through the browser's Cache Storage, so after the first visit the fighter
 * loads from disk with no network. Bump FIGHTER_ASSET_CACHE_VERSION whenever the files change.
 * Falls back to a plain fetch when Cache Storage is unavailable (private mode, http, old browsers).
 * Returns null when the file does not exist.
 */
async function fetchCachedArrayBuffer(url: string): Promise<ArrayBuffer | null> {
  let cache: Cache | null = null;
  try {
    if (typeof caches !== "undefined") {
      cache = await caches.open(FIGHTER_ASSET_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached) return await cached.arrayBuffer();
    }
  } catch {
    cache = null;
  }

  // "no-cache" makes the browser check with the server instead of reusing its HTTP-cached copy.
  // Without it, a new cache version could store the *old* file (the server sends max-age=7 days).
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) return null;
  if (cache) {
    try {
      await cache.put(url, response.clone());
    } catch {
      // Storage full or blocked: the fighter still works, it just reloads next visit.
    }
  }
  return response.arrayBuffer();
}

/** Removes caches left by older asset versions so the browser never keeps stale copies. */
async function deleteOldAssetCaches(): Promise<void> {
  try {
    if (typeof caches === "undefined") return;
    const cacheNames = await caches.keys();
    const staleNames = cacheNames.filter(
      (name) => name.startsWith(FIGHTER_ASSET_CACHE_PREFIX) && name !== FIGHTER_ASSET_CACHE_NAME
    );
    await Promise.all(staleNames.map((name) => caches.delete(name)));
  } catch {
    // Best effort only.
  }
}

async function parseFbx(buffer: ArrayBuffer): Promise<THREE.Group> {
  const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
  return new FBXLoader().parse(buffer, "");
}

interface PackedClipsFile {
  version: number;
  clips: Record<string, THREE.AnimationClipJSON>;
}

/** Preferred path: all clips packed into one JSON file by scripts/build-fighter-clips.mjs. */
async function loadPackedClips(): Promise<Map<AnimPoseKey, THREE.AnimationClip> | null> {
  const buffer = await fetchCachedArrayBuffer(`${FIGHTER_MODEL_BASE_PATH}/${FIGHTER_PACKED_CLIPS_FILE}`);
  if (!buffer) return null;

  const packed = JSON.parse(new TextDecoder().decode(buffer)) as PackedClipsFile;
  const clips = new Map<AnimPoseKey, THREE.AnimationClip>();
  for (const poseKey of Object.keys(FIGHTER_CLIPS) as AnimPoseKey[]) {
    const clipJson = packed.clips[poseKey];
    if (!clipJson) continue;
    const clip = THREE.AnimationClip.parse(clipJson);
    clip.name = poseKey;
    removeRootDrift(clip, FIGHTER_CLIPS[poseKey].rootTravelScale);
    clips.set(poseKey, clip);
  }
  return clips;
}

/** Fallback path: one FBX per move in public/models/fighter/clips/ (e.g. while adding new clips). */
async function loadFbxClips(): Promise<Map<AnimPoseKey, THREE.AnimationClip>> {
  const clips = new Map<AnimPoseKey, THREE.AnimationClip>();
  const entries = Object.entries(FIGHTER_CLIPS) as Array<[AnimPoseKey, FighterClipSpec]>;
  const results = await Promise.allSettled(
    entries.map(async ([poseKey, spec]) => {
      const buffer = await fetchCachedArrayBuffer(`${FIGHTER_MODEL_BASE_PATH}/clips/${spec.file}`);
      if (!buffer) return null;
      const clip = (await parseFbx(buffer)).animations.find((anim) => anim.tracks.length > 0);
      if (!clip) return null;
      clip.name = poseKey;
      removeRootDrift(clip, FIGHTER_CLIPS[poseKey].rootTravelScale);
      return [poseKey, clip] as const;
    })
  );

  for (const result of results) {
    if (result.status === "fulfilled" && result.value) {
      clips.set(result.value[0], result.value[1]);
    }
  }
  return clips;
}

async function loadFighterAssetsUncached(): Promise<FighterAssets | null> {
  void deleteOldAssetCaches();

  const characterUrl = `${FIGHTER_MODEL_BASE_PATH}/${FIGHTER_CHARACTER_FILE}`;
  const characterBuffer = await fetchCachedArrayBuffer(characterUrl);
  if (!characterBuffer) {
    console.info("[fighter] No mocap character found at public" + characterUrl + " — using procedural mannequin.");
    return null;
  }

  const template = await parseFbx(characterBuffer);
  if (!findBone(template, "hips")) {
    console.warn("[fighter] Character has no Hips bone (not a humanoid rig) — using procedural mannequin.");
    return null;
  }

  const clips = (await loadPackedClips()) ?? (await loadFbxClips());
  if (clips.size === 0) {
    console.info("[fighter] Character found but no clips — using procedural mannequin.");
    return null;
  }

  prepareTemplate(template);
  return { template, clips };
}

/**
 * Keeps the fighter on the spot without killing natural weight shift.
 * Most strike clips step in and return to where they started, so their hip travel is kept
 * untouched (feet stay planted). Clips that end somewhere else (advancing dodges, pivots) get
 * that net drift removed gradually over the clip, so the loop closes without a jump.
 */
function removeRootDrift(clip: THREE.AnimationClip, travelScale = 1): void {
  for (const track of clip.tracks) {
    if (!/hips\.position$/i.test(track.name)) continue;
    const values = track.values;
    const times = track.times;
    const lastIndex = times.length - 1;
    if (lastIndex <= 0) continue;

    const driftX = values[lastIndex * 3] - values[0];
    const driftZ = values[lastIndex * 3 + 2] - values[2];
    const duration = times[lastIndex] - times[0];
    const startX = values[0];
    const startZ = values[2];
    for (let key = 0; key <= lastIndex; key++) {
      const progress = (times[key] - times[0]) / duration;
      const inPlaceX = values[key * 3] - driftX * progress;
      const inPlaceZ = values[key * 3 + 2] - driftZ * progress;
      values[key * 3] = startX + (inPlaceX - startX) * travelScale;
      values[key * 3 + 2] = startZ + (inPlaceZ - startZ) * travelScale;
    }
  }
}

// ---------------------------------------------------------------------------
// Bones, restyle and outfit
// ---------------------------------------------------------------------------

function normalizeBoneName(name: string): string {
  return name.replace(/^mixamorig\d*[:_]?/i, "").toLowerCase();
}

function findBone(root: THREE.Object3D, normalizedName: string): THREE.Bone | null {
  let found: THREE.Bone | null = null;
  root.traverse((child) => {
    if (found || !(child instanceof THREE.Bone)) return;
    if (normalizeBoneName(child.name) === normalizedName) {
      found = child;
    }
  });
  return found;
}

function firstChildBone(bone: THREE.Bone, preferredName?: string): THREE.Bone | null {
  const childBones = bone.children.filter((child): child is THREE.Bone => child instanceof THREE.Bone);
  if (preferredName) {
    const preferred = childBones.find((child) => normalizeBoneName(child.name).includes(preferredName));
    if (preferred) return preferred;
  }
  return childBones[0] ?? null;
}

function prepareTemplate(template: THREE.Object3D): void {
  // Normalise height and stand the feet on the floor (Mixamo FBX is in centimetres).
  template.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(template);
  const height = Math.max(box.max.y - box.min.y, 0.001);
  template.scale.multiplyScalar(TARGET_HEIGHT_M / height);
  template.updateMatrixWorld(true);
  box.setFromObject(template);
  template.position.y -= box.min.y;
  template.updateMatrixWorld(true);

  restyleBody(template);
}

// Outfit regions are painted onto the character's own surface by skin weights, so the shorts
// (pelvis + thigh segments) and wraps (hands) follow the body exactly instead of floating primitives.
const SHORTS_BONES = new Set(["hips", "leftupleg", "rightupleg"]);

const BODY_MATERIAL_INDEX = 0;
const SHORTS_MATERIAL_INDEX = 1;
const WRAP_MATERIAL_INDEX = 2;

interface OutfitMaterials {
  body: THREE.Material;
  joint: THREE.Material;
  shorts: THREE.Material;
  wrap: THREE.Material;
}

function createOutfitMaterials(): OutfitMaterials {
  // Satin grey mannequin like the reference video; joints a touch darker so limbs still read.
  return {
    body: new THREE.MeshPhysicalMaterial({
      color: 0xa7acb5,
      roughness: 0.4,
      metalness: 0.08,
      clearcoat: 0.32,
      clearcoatRoughness: 0.42,
    }),
    joint: new THREE.MeshPhysicalMaterial({
      color: 0x969ba4,
      roughness: 0.42,
      metalness: 0.08,
      clearcoat: 0.28,
      clearcoatRoughness: 0.45,
    }),
    shorts: new THREE.MeshPhysicalMaterial({
      color: 0xe4751c,
      roughness: 0.32,
      metalness: 0.5,
      clearcoat: 0.35,
      clearcoatRoughness: 0.3,
    }),
    wrap: new THREE.MeshStandardMaterial({ color: 0xf08628, roughness: 0.45, metalness: 0.3 }),
  };
}

function dominantBoneName(mesh: THREE.SkinnedMesh, vertexIndex: number): string {
  const skinIndex = mesh.geometry.getAttribute("skinIndex");
  const skinWeight = mesh.geometry.getAttribute("skinWeight");
  let bestBone = 0;
  let bestWeight = -1;
  for (let component = 0; component < 4; component++) {
    const weight = skinWeight.getComponent(vertexIndex, component);
    if (weight > bestWeight) {
      bestWeight = weight;
      bestBone = skinIndex.getComponent(vertexIndex, component);
    }
  }
  return normalizeBoneName(mesh.skeleton.bones[bestBone]?.name ?? "");
}

function classifyVertex(mesh: THREE.SkinnedMesh, vertexIndex: number): number {
  const boneName = dominantBoneName(mesh, vertexIndex);

  const isHandBone = boneName.startsWith("lefthand") || boneName.startsWith("righthand");
  if (isHandBone) return WRAP_MATERIAL_INDEX;

  // Whole pelvis + thigh segments: their edges sit on the mannequin's own seams, so no jagged hem.
  if (SHORTS_BONES.has(boneName)) return SHORTS_MATERIAL_INDEX;

  return BODY_MATERIAL_INDEX;
}

/**
 * Splits a non-indexed skinned mesh into material groups (body / shorts / wraps) by reordering
 * its triangles through an index buffer. A triangle takes the region most of its vertices are in.
 */
function paintOutfitRegions(mesh: THREE.SkinnedMesh): void {
  const geometry = mesh.geometry;
  if (geometry.index || geometry.groups.length > 0) return;

  const vertexCount = geometry.getAttribute("position").count;
  const triangleCount = Math.floor(vertexCount / 3);
  const trianglesByRegion: number[][] = [[], [], []];

  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const votes = [0, 0, 0];
    for (let corner = 0; corner < 3; corner++) {
      votes[classifyVertex(mesh, triangle * 3 + corner)] += 1;
    }
    let region = BODY_MATERIAL_INDEX;
    if (votes[WRAP_MATERIAL_INDEX] >= 2) region = WRAP_MATERIAL_INDEX;
    else if (votes[SHORTS_MATERIAL_INDEX] >= 2) region = SHORTS_MATERIAL_INDEX;
    trianglesByRegion[region].push(triangle);
  }

  const index = new Uint32Array(triangleCount * 3);
  let writeOffset = 0;
  trianglesByRegion.forEach((triangles, materialIndex) => {
    const groupStart = writeOffset;
    for (const triangle of triangles) {
      index[writeOffset++] = triangle * 3;
      index[writeOffset++] = triangle * 3 + 1;
      index[writeOffset++] = triangle * 3 + 2;
    }
    geometry.addGroup(groupStart, writeOffset - groupStart, materialIndex);
  });
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
}

function restyleBody(template: THREE.Object3D): void {
  const materials = createOutfitMaterials();

  template.traverse((child) => {
    if (!(child instanceof THREE.SkinnedMesh)) return;
    const originalMaterial = Array.isArray(child.material) ? child.material[0] : child.material;
    const isJointMesh = /joint/i.test(child.name) || /joint/i.test(originalMaterial?.name ?? "");

    paintOutfitRegions(child);
    child.material = [isJointMesh ? materials.joint : materials.body, materials.shorts, materials.wrap];
    child.castShadow = true;
    child.receiveShadow = true;
    // Skinned bounds are computed in bind pose; kicks would get culled without this.
    child.frustumCulled = false;
  });
}

// ---------------------------------------------------------------------------
// Playback controller
// ---------------------------------------------------------------------------

/** Creates a controller for one viewport, or null if the assets are unavailable. */
export async function createMocapFighter(): Promise<MocapFighterController | null> {
  const assets = await loadFighterAssets();
  if (!assets) return null;
  const { clone } = await import("three/examples/jsm/utils/SkeletonUtils.js");
  return new MocapFighterController(clone(assets.template), assets.clips);
}

export class MocapFighterController {
  readonly root = new THREE.Group();

  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<AnimPoseKey, THREE.AnimationAction>();
  private readonly fallbackAction: THREE.AnimationAction;
  private readonly bones: Record<string, THREE.Object3D | null>;
  private readonly frameState: FighterFrameState = { activeKey: "guard", isAtKeyPose: false };

  private playlist: AnimPoseKey[] = ["guard"];
  private stepIndex = 0;
  private stepElapsedSec = 0;
  private inRecovery = false;
  private recoveryElapsedSec = 0;
  private currentAction: THREE.AnimationAction | null = null;
  private currentKey: AnimPoseKey = "guard";
  private frozen = false;
  private freezeAtApex = false;

  private lastSequence: AnimPoseKey[] | null = null;
  private lastExternal: AnimPoseKey | undefined = undefined;
  private lastObservedStepProp = -1;
  private lastReportedStep = -1;

  constructor(model: THREE.Object3D, clips: Map<AnimPoseKey, THREE.AnimationClip>) {
    this.root.add(model);
    this.mixer = new THREE.AnimationMixer(model);

    for (const [poseKey, clip] of clips) {
      const action = this.mixer.clipAction(clip);
      const isLoop = FIGHTER_CLIPS[poseKey].loop === true;
      action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = true;
      this.actions.set(poseKey, action);
    }
    this.fallbackAction = this.actions.get("guard") ?? this.actions.values().next().value!;

    const headMarker = new THREE.Object3D();
    const headBone = findBone(model, "head");
    const headTop = headBone ? firstChildBone(headBone, "headtop") : null;
    if (headBone) {
      if (headTop) headMarker.position.copy(headTop.position).multiplyScalar(0.55);
      headBone.add(headMarker);
    }

    this.bones = {
      leftSole: findBone(model, "lefttoebase") ?? findBone(model, "leftfoot"),
      rightSole: findBone(model, "righttoebase") ?? findBone(model, "rightfoot"),
      leftFist: findBone(model, "lefthand"),
      rightFist: findBone(model, "righthand"),
      leftKnee: findBone(model, "leftleg"),
      rightKnee: findBone(model, "rightleg"),
      head: headBone ? headMarker : null,
      pelvis: findBone(model, "hips"),
    };
  }

  /** World anchor for overlays; lead/rear already account for stance mirroring. */
  getAnchor(name: FighterAnchorName): THREE.Object3D {
    const clipIsMirrored = FIGHTER_CLIPS[this.currentKey].mirror === true;
    const leadSide = clipIsMirrored ? "right" : "left";
    const rearSide = clipIsMirrored ? "left" : "right";
    let boneKey: string = name;
    if (name === "leadSole") boneKey = `${leadSide}Sole`;
    if (name === "rearSole") boneKey = `${rearSide}Sole`;
    if (name === "leadFist") boneKey = `${leadSide}Fist`;
    if (name === "rearFist") boneKey = `${rearSide}Fist`;
    if (name === "leadKnee") boneKey = `${leadSide}Knee`;
    if (name === "rearKnee") boneKey = `${rearSide}Knee`;
    return this.bones[boneKey] ?? this.root;
  }

  update(dtSec: number, input: MocapPlaybackInput): FighterFrameState {
    this.syncPlaylist(input);
    this.syncManualStepPick(input);

    const isExternal = Boolean(input.externalActivePose);
    if (!input.isPlaying && !isExternal) {
      if (!this.freezeAtApex) this.frozen = true;
    } else {
      this.frozen = false;
      this.freezeAtApex = false;
    }

    const speed = Math.max(0.25, input.speed);
    const scaledDt = this.frozen ? 0 : dtSec * speed;
    this.mixer.update(scaledDt);

    if (this.freezeAtApex && this.currentAction) {
      if (this.currentAction.time >= this.apexTime(this.currentKey)) {
        this.frozen = true;
        this.freezeAtApex = false;
      }
    }

    if (!this.frozen) {
      this.advancePlaylist(scaledDt, input);
    }

    const stanceSign = input.stance === "southpaw" ? -1 : 1;
    const clipMirrorSign = FIGHTER_CLIPS[this.currentKey].mirror ? -1 : 1;
    this.root.scale.x = stanceSign * clipMirrorSign;

    this.frameState.activeKey = this.inRecovery ? "guard" : this.currentKey;    this.frameState.isAtKeyPose = this.isNearApex();
    return this.frameState;
  }

  /** True while paused on a still pose: another frame would look the same. */
  get isStill(): boolean {
    return this.frozen;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
    this.root.removeFromParent();
  }

  private syncPlaylist(input: MocapPlaybackInput): void {
    const sequenceChanged = input.sequence !== this.lastSequence;
    const externalChanged = input.externalActivePose !== this.lastExternal;
    if (!sequenceChanged && !externalChanged) return;

    this.lastSequence = input.sequence;
    this.lastExternal = input.externalActivePose;
    if (input.externalActivePose) {
      this.playlist = [input.externalActivePose];
    } else {
      this.playlist = input.sequence.length > 0 ? input.sequence : ["guard"];
    }
    this.lastObservedStepProp = input.stepIndex;
    this.lastReportedStep = -1;
    this.stepIndex = 0;
    this.inRecovery = false;
    this.startStep(this.playlist[0]);
  }

  /** A new stepIndex prop that we did not report ourselves means the user picked a step. */
  private syncManualStepPick(input: MocapPlaybackInput): void {
    if (input.externalActivePose || input.stepIndex === this.lastObservedStepProp) return;
    this.lastObservedStepProp = input.stepIndex;
    const isOwnReport = input.stepIndex === this.lastReportedStep;
    if (isOwnReport || input.stepIndex === this.stepIndex) return;

    this.stepIndex = input.stepIndex % this.playlist.length;
    this.inRecovery = false;
    this.startStep(this.playlist[this.stepIndex]);
    if (!input.isPlaying) {
      // Paused step pick: play into the technique and hold at its clearest moment.
      this.frozen = false;
      this.freezeAtApex = true;
    }
  }

  private advancePlaylist(scaledDt: number, input: MocapPlaybackInput): void {
    if (this.inRecovery) {
      this.recoveryElapsedSec += scaledDt;
      if (this.recoveryElapsedSec >= COMBO_RECOVERY_SEC) {
        this.inRecovery = false;
        this.goToStep(0, input);
      }
      return;
    }

    this.stepElapsedSec += scaledDt;
    const isOnlyGuard = this.playlist.length === 1 && this.playlist[0] === "guard";
    if (isOnlyGuard) return;
    // A single exercise (push-ups, jumping jacks...) keeps repping for the whole interval.
    const isSingleLoopingMove = this.playlist.length === 1 && FIGHTER_CLIPS[this.playlist[0]].loop === true;
    if (isSingleLoopingMove) return;

    if (!this.isStepFinished()) return;

    const nextIndex = this.stepIndex + 1;
    if (nextIndex < this.playlist.length) {
      this.goToStep(nextIndex, input);
      return;
    }
    // End of combo (or single move): settle back into guard briefly, then repeat.
    this.inRecovery = true;
    this.recoveryElapsedSec = 0;
    this.fadeTo(this.actions.get("guard") ?? this.fallbackAction, true);
  }

  private isStepFinished(): boolean {
    const spec = FIGHTER_CLIPS[this.currentKey];
    const action = this.currentAction;
    const isGuardStep = !action || action === this.fallbackAction || this.currentKey === "guard";
    if (isGuardStep) {
      return this.stepElapsedSec >= GUARD_STEP_SEC;
    }
    if (spec.loop === true) {
      // Looping exercise inside a combo: one full rep, then move on.
      return this.stepElapsedSec >= action.getClip().duration;
    }
    const duration = action.getClip().duration;
    return action.time >= duration - CROSSFADE_SEC;
  }

  private goToStep(index: number, input: MocapPlaybackInput): void {
    this.stepIndex = index;
    this.startStep(this.playlist[index]);
    if (!input.externalActivePose) {
      this.lastReportedStep = index;
      input.onStepChange?.(index);
    }
  }

  private startStep(poseKey: AnimPoseKey): void {
    this.currentKey = poseKey;
    this.stepElapsedSec = 0;
    const action = this.actions.get(poseKey) ?? this.fallbackAction;
    this.fadeTo(action, false);
  }

  private fadeTo(action: THREE.AnimationAction, keepTimeIfSame: boolean): void {
    if (action === this.currentAction) {
      if (!keepTimeIfSame && action.loop === THREE.LoopOnce) {
        action.reset().play();
      }
      return;
    }
    action.reset();
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    action.fadeIn(CROSSFADE_SEC);
    action.play();
    this.currentAction?.fadeOut(CROSSFADE_SEC);
    this.currentAction = action;
  }

  private apexTime(poseKey: AnimPoseKey): number {
    const action = this.actions.get(poseKey);
    if (!action) return 0;
    const fraction = FIGHTER_CLIPS[poseKey].apexFraction ?? DEFAULT_APEX_FRACTION;
    return action.getClip().duration * fraction;
  }

  private isNearApex(): boolean {
    if (this.inRecovery || !this.currentAction || this.currentAction === this.fallbackAction) {
      return false;
    }
    const duration = this.currentAction.getClip().duration;
    if (duration <= 0) return false;
    const distance = Math.abs(this.currentAction.time - this.apexTime(this.currentKey)) / duration;
    return distance < KEY_POSE_WINDOW_FRACTION;
  }
}
