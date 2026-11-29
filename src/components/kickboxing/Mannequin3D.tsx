"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Loader2 } from "lucide-react";
import { AnimPoseKey, StanceMode } from "@/types/kickboxing";
import {
  FighterAnchorName,
  FighterFrameState,
  MocapFighterController,
  createMocapFighter,
} from "@/lib/fighterMocap";
import {
  JointAngles,
  OverlaySpec,
  POSE_OVERLAYS,
  copyJointsInto,
  createJointSpring,
  getPoseJoints,
  interpolateJointsInto,
  sampleJointLoopInto,
  stepJointSpring,
} from "@/lib/mannequinPoses";
import { cn } from "@/lib/utils";

export type CameraPreset = "studio" | "front" | "side";

interface Mannequin3DProps {
  sequence: AnimPoseKey[];
  stance: StanceMode;
  isPlaying: boolean;
  speed: number;
  cameraPreset: CameraPreset;
  externalActivePose?: AnimPoseKey;
  compact?: boolean;
  stepIndex: number;
  onStepChange?: (index: number) => void;
}

interface CameraOrbit {
  azimuth: number;
  elevation: number;
  distance: number;
}

// `distance` is a zoom factor applied to the auto-fit distance (1 = whole body just fits).
const CAMERA_PRESETS: Record<CameraPreset, CameraOrbit> = {
  studio: { azimuth: 0.62, elevation: 0.21, distance: 1 },
  front: { azimuth: 0.06, elevation: 0.16, distance: 0.98 },
  side: { azimuth: 1.44, elevation: 0.15, distance: 1.02 },
};

// Space the camera must always show: floor to raised hands / jumps (height) and kicks /
// lateral hops (width), plus a little breathing room. Fit is recomputed for every aspect ratio,
// so tall phone viewports and wide desktop panels both show the full fighter.
const CAMERA_FOV_DEG = 36;
const FRAME_HEIGHT_M = 2.35;
const FRAME_WIDTH_M = 1.9;
const MIN_CAMERA_DISTANCE = 2.6;

const LOOK_TARGET_Y = 1.0;
// While playing, motion follows one continuous looping curve (the reference video never stops).
// STEP_DURATION_MS is the time from one key pose to the next at 1x speed.
const STEP_DURATION_MS = 1000;
const STRIKE_HALO_WINDOW_STEPS = 0.18;
// Must exceed the largest kinetic-chain lag (0.16 steps) so trailing joints never reverse.
const FLOW_LAG_RAMP_STEPS = 0.6;
// Eased glide used only when pausing, picking a step, or showing a single external pose.
const TRANSITION_MS = 560;
const MANUAL_SNAP_MS = 480;
const HEAD_TRAIL_MAX = 24;

// Overlays fade in/out instead of popping (per-second exponential rate).
const OVERLAY_FADE_RATE = 7;
const OVERLAY_VISIBLE_THRESHOLD = 0.01;

// Cinematic camera: frame-rate independent easing plus a slow idle drift.
const CAMERA_EASE_RATE = 4.5;
const CAMERA_DRIFT_AZIMUTH = 0.08;
const CAMERA_DRIFT_ELEVATION = 0.015;
const CAMERA_DRIFT_SPEED = 0.35;
const CAMERA_DRIFT_BLEND_RATE = 1.5;

const HIP_RING_SPIN_SPEED = 1.4;
// If the skinned fighter has not loaded by then (slow network), show the built-in mannequin instead.
// The skinned fighter still replaces it if it arrives later.
const FIGHTER_LOAD_TIMEOUT_MS = 15000;

// Anatomical proportions (meters, total height ~1.76m)
const PELVIS_BASE_Y = 0.96;
const THIGH_LEN = 0.43;
const SHIN_LEN = 0.42;
const UPPER_ARM_LEN = 0.29;
const FOREARM_LEN = 0.26;
const SHOULDER_HALF_W = 0.205;
const SHOULDER_Y = 0.425;
const HIP_HALF_W = 0.105;

interface LimbRig {
  hipPivot: THREE.Group;
  kneePivot: THREE.Group;
  anklePivot: THREE.Group;
  soleMarker: THREE.Object3D;
}

interface ArmRig {
  shoulderPivot: THREE.Group;
  elbowPivot: THREE.Group;
  fistMarker: THREE.Object3D;
}

interface FighterRig {
  rootGroup: THREE.Group;
  pelvisPivot: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  headMarker: THREE.Object3D;
  leftArm: ArmRig;
  rightArm: ArmRig;
  leftLeg: LimbRig;
  rightLeg: LimbRig;
}

function createLatheProfile(points: Array<[number, number]>, segments = 24): THREE.LatheGeometry {
  const vecs = points.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  return new THREE.LatheGeometry(vecs, segments);
}

function createRadialFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 256, 12, 256, 256, 248);
    grad.addColorStop(0, "rgba(235, 138, 56, 0.36)");
    grad.addColorStop(0.28, "rgba(180, 92, 34, 0.18)");
    grad.addColorStop(0.62, "rgba(56, 30, 18, 0.08)");
    grad.addColorStop(1, "rgba(12, 9, 8, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createTextSprite(text: string, colorHex = "#f97316", bgAlpha = 0.72): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (bgAlpha > 0) {
      ctx.fillStyle = `rgba(18, 12, 9, ${bgAlpha})`;
      ctx.strokeStyle = colorHex;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(16, 16, canvas.width - 32, canvas.height - 32, 24);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = colorHex;
    ctx.font = "800 52px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.46, 0.115, 1);
  return sprite;
}

function buildDiamondFrame(radius: number, zDepth: number, opacity: number): THREE.Group {
  const group = new THREE.Group();
  const yCenter = 1.02;
  const corners = [
    new THREE.Vector3(0, yCenter + radius * 1.12, zDepth),
    new THREE.Vector3(radius, yCenter, zDepth),
    new THREE.Vector3(0, yCenter - radius * 1.12, zDepth),
    new THREE.Vector3(-radius, yCenter, zDepth),
  ];
  const loop = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(corners),
    new THREE.LineBasicMaterial({ color: 0xe68a2e, transparent: true, opacity })
  );
  group.add(loop);

  const nodeGeo = new THREE.PlaneGeometry(0.032, 0.032);
  const nodeMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: Math.min(0.65, opacity * 1.8),
  });
  corners.forEach((pt) => {
    const node = new THREE.Mesh(nodeGeo, nodeMat);
    node.position.copy(pt);
    group.add(node);
  });

  return group;
}

function buildMannequinRig(): {
  rig: FighterRig;
  textures: THREE.Texture[];
} {
  const textures: THREE.Texture[] = [];

  // Cool satin-grey mannequin skin (video look), joints share the same tone so nothing reads as a seam.
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xa7acb5,
    roughness: 0.4,
    metalness: 0.08,
    clearcoat: 0.32,
    clearcoatRoughness: 0.42,
  });

  const jointMat = new THREE.MeshPhysicalMaterial({
    color: 0xa2a7b0,
    roughness: 0.42,
    metalness: 0.08,
    clearcoat: 0.28,
    clearcoatRoughness: 0.45,
  });

  const shortsMat = new THREE.MeshPhysicalMaterial({
    color: 0xe4751c,
    roughness: 0.35,
    metalness: 0.54,
    clearcoat: 0.24,
    clearcoatRoughness: 0.34,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xb65210,
    roughness: 0.38,
    metalness: 0.62,
  });

  const wrapMat = new THREE.MeshStandardMaterial({
    color: 0xf08628,
    roughness: 0.38,
    metalness: 0.42,
  });

  const addMesh = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1]
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const rootGroup = new THREE.Group();

  // PELVIS & METALLIC ORANGE FIGHT SHORTS
  const pelvisPivot = new THREE.Group();
  pelvisPivot.rotation.order = "YXZ";
  pelvisPivot.position.set(0, PELVIS_BASE_Y, 0);
  rootGroup.add(pelvisPivot);

  const shortsTrunkGeo = createLatheProfile(
    [
      [0.01, -0.09],
      [0.165, -0.08],
      [0.172, -0.02],
      [0.162, 0.055],
      [0.156, 0.11],
      [0.01, 0.112],
    ],
    28
  );
  addMesh(pelvisPivot, shortsTrunkGeo, shortsMat, [0, 0, 0], [0, 0, 0], [1.05, 1, 0.74]);
  addMesh(
    pelvisPivot,
    new THREE.CylinderGeometry(0.158, 0.162, 0.05, 24),
    trimMat,
    [0, 0.09, 0],
    [0, 0, 0],
    [1.04, 1, 0.74]
  );

  // SCULPTED ANATOMICAL TORSO (LATHE PROFILE + PEC / AB DEFINITION)
  const torsoPivot = new THREE.Group();
  torsoPivot.rotation.order = "YXZ";
  torsoPivot.position.set(0, 0.105, 0);
  pelvisPivot.add(torsoPivot);

  const torsoGeo = createLatheProfile(
    [
      [0.142, 0.0],
      [0.136, 0.06],
      [0.148, 0.13],
      [0.168, 0.22],
      [0.198, 0.32],
      [0.208, 0.39],
      [0.175, 0.44],
      [0.078, 0.475],
      [0.056, 0.515],
      [0.052, 0.545],
    ],
    28
  );
  addMesh(torsoPivot, torsoGeo, skinMat, [0, 0, 0], [0, 0, 0], [1.04, 1, 0.68]);

  // Subtle pectoral & ab muscle relief
  addMesh(
    torsoPivot,
    new THREE.SphereGeometry(0.096, 18, 14),
    skinMat,
    [0.082, 0.35, 0.072],
    [0.1, 0.14, 0],
    [1.06, 0.76, 0.66]
  );
  addMesh(
    torsoPivot,
    new THREE.SphereGeometry(0.096, 18, 14),
    skinMat,
    [-0.082, 0.35, 0.072],
    [0.1, -0.14, 0],
    [1.06, 0.76, 0.66]
  );
  addMesh(
    torsoPivot,
    new THREE.SphereGeometry(0.082, 16, 12),
    skinMat,
    [0.036, 0.15, 0.068],
    [0, 0, 0],
    [0.54, 1.35, 0.52]
  );
  addMesh(
    torsoPivot,
    new THREE.SphereGeometry(0.082, 16, 12),
    skinMat,
    [-0.036, 0.15, 0.068],
    [0, 0, 0],
    [0.54, 1.35, 0.52]
  );

  // HEAD GROUP (FEATURELESS SCULPTED STUDIO MANNEQUIN)
  const headPivot = new THREE.Group();
  headPivot.rotation.order = "YXZ";
  headPivot.position.set(0, 0.535, 0.01);
  torsoPivot.add(headPivot);

  // Smooth featureless egg head like the reference video: rounded cranium, a face plane
  // that tapers into a narrow chin, and no eyes / nose / brow details.
  addMesh(headPivot, new THREE.SphereGeometry(0.1, 32, 24), skinMat, [0, 0.122, -0.008], [0, 0, 0], [0.84, 1.02, 1.0]);
  addMesh(headPivot, new THREE.SphereGeometry(0.078, 32, 24), skinMat, [0, 0.078, 0.026], [0.32, 0, 0], [0.8, 1.12, 0.92]);
  addMesh(headPivot, new THREE.SphereGeometry(0.046, 24, 18), skinMat, [0, 0.032, 0.03], [0.2, 0, 0], [0.82, 0.8, 0.9]);

  const headMarker = new THREE.Object3D();
  headMarker.position.set(0, 0.118, 0.04);
  headPivot.add(headMarker);

  // SHARED LATHE GEOMETRIES FOR ORGANIC MUSCLE CURVES
  const upperArmGeo = createLatheProfile(
    [
      [0.044, -UPPER_ARM_LEN],
      [0.048, -UPPER_ARM_LEN * 0.78],
      [0.057, -UPPER_ARM_LEN * 0.46],
      [0.063, -UPPER_ARM_LEN * 0.16],
      [0.058, 0.0],
      [0.02, 0.025],
    ],
    20
  );

  const forearmGeo = createLatheProfile(
    [
      [0.031, -FOREARM_LEN],
      [0.036, -FOREARM_LEN * 0.7],
      [0.051, -FOREARM_LEN * 0.28],
      [0.045, 0.0],
      [0.02, 0.015],
    ],
    20
  );

  const shortsLegGeo = createLatheProfile(
    [
      [0.106, -0.235],
      [0.102, -0.15],
      [0.096, -0.05],
      [0.094, 0.02],
      [0.02, 0.03],
    ],
    22
  );

  const thighGeo = createLatheProfile(
    [
      [0.058, -THIGH_LEN],
      [0.068, -THIGH_LEN * 0.82],
      [0.084, -THIGH_LEN * 0.5],
      [0.09, -THIGH_LEN * 0.2],
      [0.082, 0.0],
    ],
    22
  );

  const shinGeo = createLatheProfile(
    [
      [0.035, -SHIN_LEN],
      [0.042, -SHIN_LEN * 0.72],
      [0.065, -SHIN_LEN * 0.34],
      [0.06, -SHIN_LEN * 0.1],
      [0.056, 0.0],
    ],
    22
  );

  const createArm = (side: 1 | -1): ArmRig => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.rotation.order = "YXZ";
    shoulderPivot.position.set(side * SHOULDER_HALF_W, SHOULDER_Y, 0);
    torsoPivot.add(shoulderPivot);

    addMesh(shoulderPivot, new THREE.SphereGeometry(0.066, 18, 14), skinMat, [0, 0.004, 0], [0, 0, 0], [1.02, 1.08, 0.98]);
    addMesh(shoulderPivot, upperArmGeo, skinMat);

    const elbowPivot = new THREE.Group();
    elbowPivot.rotation.order = "YXZ";
    elbowPivot.position.set(0, -UPPER_ARM_LEN, 0);
    shoulderPivot.add(elbowPivot);

    addMesh(elbowPivot, new THREE.SphereGeometry(0.044, 16, 12), jointMat);
    addMesh(elbowPivot, forearmGeo, skinMat);

    // Golden-Orange Athletic Hand Wraps
    addMesh(elbowPivot, new THREE.CylinderGeometry(0.037, 0.034, 0.072, 18), wrapMat, [0, -FOREARM_LEN + 0.015, 0]);
    addMesh(elbowPivot, new THREE.SphereGeometry(0.052, 18, 14), wrapMat, [0, -FOREARM_LEN - 0.044, 0.005], [0, 0, 0], [0.92, 1.05, 1.15]);
    addMesh(elbowPivot, new THREE.SphereGeometry(0.026, 12, 10), wrapMat, [-side * 0.036, -FOREARM_LEN - 0.034, 0.028], [0, 0, 0], [0.9, 1.2, 1.0]);

    const fistMarker = new THREE.Object3D();
    fistMarker.position.set(0, -FOREARM_LEN - 0.055, 0.02);
    elbowPivot.add(fistMarker);

    return { shoulderPivot, elbowPivot, fistMarker };
  };

  const createLeg = (side: 1 | -1): LimbRig => {
    const hipPivot = new THREE.Group();
    hipPivot.rotation.order = "YXZ";
    hipPivot.position.set(side * HIP_HALF_W, -0.02, 0);
    pelvisPivot.add(hipPivot);

    addMesh(hipPivot, shortsLegGeo, shortsMat);
    addMesh(hipPivot, thighGeo, skinMat);

    const kneePivot = new THREE.Group();
    kneePivot.rotation.order = "YXZ";
    kneePivot.position.set(0, -THIGH_LEN, 0);
    hipPivot.add(kneePivot);

    addMesh(kneePivot, new THREE.SphereGeometry(0.06, 18, 14), jointMat, [0, 0, 0.006]);
    addMesh(kneePivot, shinGeo, skinMat);

    const anklePivot = new THREE.Group();
    anklePivot.rotation.order = "YXZ";
    anklePivot.position.set(0, -SHIN_LEN, 0);
    kneePivot.add(anklePivot);

    addMesh(anklePivot, new THREE.SphereGeometry(0.037, 14, 12), jointMat);
    addMesh(anklePivot, new THREE.CylinderGeometry(0.036, 0.045, 0.065, 16), skinMat, [0, -0.042, 0.044], [Math.PI / 2, 0, 0], [1.0, 2.25, 0.62]);
    addMesh(anklePivot, new THREE.SphereGeometry(0.044, 14, 12), skinMat, [0, -0.056, 0.112], [0, 0, 0], [1.0, 0.42, 1.25]);
    addMesh(anklePivot, new THREE.SphereGeometry(0.038, 12, 10), skinMat, [0, -0.052, -0.018], [0, 0, 0], [0.95, 0.5, 1.0]);

    const soleMarker = new THREE.Object3D();
    soleMarker.position.set(0, -0.075, 0.045);
    anklePivot.add(soleMarker);

    return { hipPivot, kneePivot, anklePivot, soleMarker };
  };

  return {
    rig: {
      rootGroup,
      pelvisPivot,
      torsoPivot,
      headPivot,
      headMarker,
      leftArm: createArm(1),
      rightArm: createArm(-1),
      leftLeg: createLeg(1),
      rightLeg: createLeg(-1),
    },
    textures,
  };
}

function applyJointAngles(rig: FighterRig, joints: JointAngles, stance: StanceMode): void {
  const s = stance === "southpaw" ? -1 : 1;

  rig.rootGroup.position.set(s * joints.bodyX, joints.bodyY, joints.bodyZ);

  rig.pelvisPivot.rotation.set(joints.hipPitch, s * joints.hipYaw, s * joints.hipRoll);
  rig.torsoPivot.rotation.set(joints.torsoPitch, s * joints.torsoYaw, s * joints.torsoRoll);
  rig.headPivot.rotation.set(joints.headPitch, s * joints.headYaw, 0);

  const leftArmAngles =
    stance === "orthodox"
      ? { shX: joints.leadShX, shY: joints.leadShY, shZ: joints.leadShZ, elbX: joints.leadElbX }
      : { shX: joints.rearShX, shY: -joints.rearShY, shZ: -joints.rearShZ, elbX: joints.rearElbX };

  const rightArmAngles =
    stance === "orthodox"
      ? { shX: joints.rearShX, shY: joints.rearShY, shZ: joints.rearShZ, elbX: joints.rearElbX }
      : { shX: joints.leadShX, shY: -joints.leadShY, shZ: -joints.leadShZ, elbX: joints.leadElbX };

  rig.leftArm.shoulderPivot.rotation.set(leftArmAngles.shX, leftArmAngles.shY, leftArmAngles.shZ);
  rig.leftArm.elbowPivot.rotation.set(leftArmAngles.elbX, 0, 0);

  rig.rightArm.shoulderPivot.rotation.set(rightArmAngles.shX, rightArmAngles.shY, rightArmAngles.shZ);
  rig.rightArm.elbowPivot.rotation.set(rightArmAngles.elbX, 0, 0);

  const leftLegAngles =
    stance === "orthodox"
      ? {
          hipX: joints.leadHipX,
          hipY: joints.leadHipY,
          hipZ: joints.leadHipZ,
          kneeX: joints.leadKneeX,
          ankX: joints.leadAnkX,
        }
      : {
          hipX: joints.rearHipX,
          hipY: -joints.rearHipY,
          hipZ: -joints.rearHipZ,
          kneeX: joints.rearKneeX,
          ankX: joints.rearAnkX,
        };

  const rightLegAngles =
    stance === "orthodox"
      ? {
          hipX: joints.rearHipX,
          hipY: joints.rearHipY,
          hipZ: joints.rearHipZ,
          kneeX: joints.rearKneeX,
          ankX: joints.rearAnkX,
        }
      : {
          hipX: joints.leadHipX,
          hipY: -joints.leadHipY,
          hipZ: -joints.leadHipZ,
          kneeX: joints.leadKneeX,
          ankX: joints.leadAnkX,
        };

  rig.leftLeg.hipPivot.rotation.set(leftLegAngles.hipX, leftLegAngles.hipY, leftLegAngles.hipZ);
  rig.leftLeg.kneePivot.rotation.set(leftLegAngles.kneeX, 0, 0);
  rig.leftLeg.anklePivot.rotation.set(leftLegAngles.ankX, 0, 0);

  rig.rightLeg.hipPivot.rotation.set(rightLegAngles.hipX, rightLegAngles.hipY, rightLegAngles.hipZ);
  rig.rightLeg.kneePivot.rotation.set(rightLegAngles.kneeX, 0, 0);
  rig.rightLeg.anklePivot.rotation.set(rightLegAngles.ankX, 0, 0);
}

/** Writes base pose + breathing + a slow weight shift into `out` (no allocation per frame). */
function applyIdleBreathingInto(out: JointAngles, base: JointAngles, timeSec: number): JointAngles {
  copyJointsInto(out, base);
  const pulse = Math.sin(timeSec * 3.1);
  const bob = Math.sin(timeSec * 6.2) * 0.008;
  const weightShift = Math.sin(timeSec * 1.3);
  out.bodyY += bob;
  out.bodyX += weightShift * 0.006;
  out.hipYaw += weightShift * 0.012;
  out.torsoPitch += pulse * 0.015;
  out.torsoYaw -= weightShift * 0.008;
  out.leadShX += pulse * 0.018;
  out.rearShX -= pulse * 0.014;
  return out;
}

interface FadeTarget {
  material: THREE.Material;
  baseOpacity: number;
}

interface FadingOverlay {
  object: THREE.Object3D;
  targets: FadeTarget[];
  fade: number;
}

function createFadingOverlay(object: THREE.Object3D): FadingOverlay {
  const targets: FadeTarget[] = [];
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Sprite)) {
      return;
    }
    const material = child.material as THREE.Material;
    material.transparent = true;
    targets.push({ material, baseOpacity: material.opacity });
  });
  object.visible = false;
  return { object, targets, fade: 0 };
}

function updateOverlayFade(overlay: FadingOverlay, shouldShow: boolean, dtSec: number): void {
  const targetFade = shouldShow ? 1 : 0;
  overlay.fade += (targetFade - overlay.fade) * (1 - Math.exp(-OVERLAY_FADE_RATE * dtSec));
  if (!shouldShow && overlay.fade < OVERLAY_VISIBLE_THRESHOLD) {
    overlay.fade = 0;
  }
  for (const target of overlay.targets) {
    target.material.opacity = target.baseOpacity * overlay.fade;
  }
  overlay.object.visible = overlay.fade > 0;
}

/** Updates a 2-point line in place (avoids setFromPoints allocations every frame). */
function setLineEndpoints(geometry: THREE.BufferGeometry, start: THREE.Vector3, end: THREE.Vector3): void {
  const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
  positions.setXYZ(0, start.x, start.y, start.z);
  positions.setXYZ(1, end.x, end.y, end.z);
  positions.needsUpdate = true;

  const lineDistances = geometry.getAttribute("lineDistance") as THREE.BufferAttribute | undefined;
  if (lineDistances) {
    lineDistances.setX(1, start.distanceTo(end));
    lineDistances.needsUpdate = true;
  }
}

const STRIKE_ANCHORS: Record<NonNullable<OverlaySpec["strikeSide"]>, FighterAnchorName> = {
  "lead-hand": "leadFist",
  "rear-hand": "rearFist",
  "lead-foot": "leadSole",
  "rear-foot": "rearSole",
  "rear-knee": "rearKnee",
};

/** Resolves a lead/rear anchor on the procedural rig (orthodox: lead = left side). */
function getProceduralAnchor(rig: FighterRig, stance: StanceMode, name: FighterAnchorName): THREE.Object3D {
  const leadIsLeft = stance === "orthodox";
  const leadArm = leadIsLeft ? rig.leftArm : rig.rightArm;
  const rearArm = leadIsLeft ? rig.rightArm : rig.leftArm;
  const leadLeg = leadIsLeft ? rig.leftLeg : rig.rightLeg;
  const rearLeg = leadIsLeft ? rig.rightLeg : rig.leftLeg;

  switch (name) {
    case "leadSole":
      return leadLeg.soleMarker;
    case "rearSole":
      return rearLeg.soleMarker;
    case "leadFist":
      return leadArm.fistMarker;
    case "rearFist":
      return rearArm.fistMarker;
    case "leadKnee":
      return leadLeg.kneePivot;
    case "rearKnee":
      return rearLeg.kneePivot;
    case "head":
      return rig.headMarker;
    case "pelvis":
      return rig.pelvisPivot;
  }
}

function expandPlaybackSequence(sequence: AnimPoseKey[]): AnimPoseKey[] {
  if (sequence.length === 0) return ["guard"];
  if (sequence.length === 1 && sequence[0] !== "guard") {
    return ["guard", sequence[0]];
  }
  return sequence;
}

/** Camera distance at which the whole fighter frame fits this viewport's aspect ratio. */
function getFitCameraDistance(aspect: number): number {
  const halfVerticalFov = THREE.MathUtils.degToRad(CAMERA_FOV_DEG) / 2;
  const halfHorizontalFov = Math.atan(Math.tan(halfVerticalFov) * aspect);
  const distanceForHeight = FRAME_HEIGHT_M / 2 / Math.tan(halfVerticalFov);
  const distanceForWidth = FRAME_WIDTH_M / 2 / Math.tan(halfHorizontalFov);
  return Math.max(MIN_CAMERA_DISTANCE, distanceForHeight, distanceForWidth);
}

export function Mannequin3D({
  sequence,
  stance,
  isPlaying,
  speed,
  cameraPreset,
  externalActivePose,
  compact = false,
  stepIndex,
  onStepChange,
}: Mannequin3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [isFighterLoading, setIsFighterLoading] = useState(true);

  const configRef = useRef({
    sequence,
    stance,
    isPlaying,
    speed,
    externalActivePose,
    stepIndex,
    onStepChange,
  });

  useEffect(() => {
    configRef.current = {
      sequence,
      stance,
      isPlaying,
      speed,
      externalActivePose,
      stepIndex,
      onStepChange,
    };
  }, [sequence, stance, isPlaying, speed, externalActivePose, stepIndex, onStepChange]);

  const targetOrbitRef = useRef<CameraOrbit>({ ...CAMERA_PRESETS[cameraPreset] });
  const dragStateRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    targetOrbitRef.current = { ...CAMERA_PRESETS[cameraPreset] };
  }, [cameraPreset]);

  const activePoseKey: AnimPoseKey =
    externalActivePose ?? sequence[Math.min(stepIndex, Math.max(0, sequence.length - 1))] ?? "guard";
  const overlay = POSE_OVERLAYS[activePoseKey];

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      window.requestAnimationFrame(() => setWebglUnavailable(true));
      return;
    }

    const width = Math.max(container.clientWidth, 240);
    const height = Math.max(container.clientHeight, 180);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, width / height, 0.1, 30);

    // High-contrast 3-Point Warm Studio Lighting matching video
    const hemiLight = new THREE.HemisphereLight(0xf6ede4, 0x20130c, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1df, 2.45);
    keyLight.position.set(2.2, 3.9, 3.1);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 10;
    keyLight.shadow.camera.left = -1.6;
    keyLight.shadow.camera.right = 1.6;
    keyLight.shadow.camera.top = 2.2;
    keyLight.shadow.camera.bottom = -0.6;
    keyLight.shadow.bias = -0.0008;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xb6ceff, 1.35);
    rimLight.position.set(-2.7, 2.4, -2.5);
    scene.add(rimLight);

    const warmBounce = new THREE.PointLight(0xea7a26, 0.7, 4.5);
    warmBounce.position.set(0.15, 0.25, 0.75);
    scene.add(warmBounce);

    // Studio Floor Spotlight Disc + Grounding Shadow Receiver
    const spotTexture = createRadialFloorTexture();
    const floorSpot = new THREE.Mesh(
      new THREE.PlaneGeometry(3.3, 3.3),
      new THREE.MeshBasicMaterial({ map: spotTexture, transparent: true, depthWrite: false })
    );
    floorSpot.rotation.x = -Math.PI / 2;
    floorSpot.position.y = 0.001;
    scene.add(floorSpot);

    const shadowFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(3.5, 3.5),
      new THREE.ShadowMaterial({ opacity: 0.48 })
    );
    shadowFloor.rotation.x = -Math.PI / 2;
    shadowFloor.receiveShadow = true;
    scene.add(shadowFloor);

    // Double Concentric Gold Studio Diamonds matching video backdrop
    scene.add(buildDiamondFrame(0.74, -0.88, 0.26));
    scene.add(buildDiamondFrame(0.52, -0.88, 0.16));

    const { rig, textures: rigTextures } = buildMannequinRig();
    scene.add(rig.rootGroup);

    // The built-in mannequin is only a fallback: keep it hidden while the skinned motion-capture
    // fighter loads, so the user never sees one figure swap into another.
    rig.rootGroup.visible = false;
    let mocapFighter: MocapFighterController | null = null;
    let isFighterLoaded = false;
    let isUnmounted = false;

    const showProceduralFallback = () => {
      if (isUnmounted || mocapFighter) return;
      isFighterLoaded = true;
      rig.rootGroup.visible = true;
      setIsFighterLoading(false);
    };
    const loadTimeoutId = window.setTimeout(showProceduralFallback, FIGHTER_LOAD_TIMEOUT_MS);

    createMocapFighter()
      .then((fighter) => {
        if (!fighter) {
          showProceduralFallback();
          return;
        }
        if (isUnmounted) {
          fighter.dispose();
          return;
        }
        mocapFighter = fighter;
        isFighterLoaded = true;
        scene.add(fighter.root);
        rig.rootGroup.visible = false;
        setIsFighterLoading(false);
      })
      .catch((error: unknown) => {
        console.warn("[fighter] could not start mocap fighter", error);
        showProceduralFallback();
      })
      .finally(() => window.clearTimeout(loadTimeoutId));

    // OVERLAY 1: PIVOT Double Ring + Label
    const pivotGroup = new THREE.Group();
    const pivotOuterRing = new THREE.Mesh(
      new THREE.RingGeometry(0.145, 0.175, 40),
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
      })
    );
    pivotOuterRing.rotation.x = -Math.PI / 2;
    const pivotInnerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.085, 0.11, 36),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.68,
      })
    );
    pivotInnerRing.rotation.x = -Math.PI / 2;
    const pivotSprite = createTextSprite("PIVOT", "#fb923c", 0.78);
    pivotSprite.position.set(0.24, 0.08, 0.06);
    pivotGroup.add(pivotOuterRing, pivotInnerRing, pivotSprite);
    pivotGroup.visible = false;
    scene.add(pivotGroup);

    // OVERLAY 2: Waist ROTATE / HIPS LEAD Orbit Ring + Dashed Hip-to-Foot Guide
    const hipRingGroup = new THREE.Group();
    const arcRadius = 0.28;
    const hipArcMesh = new THREE.Mesh(
      new THREE.TorusGeometry(arcRadius, 0.01, 10, 44, Math.PI * 1.18),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.92 })
    );
    hipArcMesh.rotation.x = Math.PI / 2;
    hipArcMesh.rotation.z = -0.35;
    const hipOrbitFine = new THREE.Mesh(
      new THREE.TorusGeometry(arcRadius + 0.032, 0.004, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 })
    );
    hipOrbitFine.rotation.x = Math.PI / 2;
    const arrowCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.028, 0.068, 12),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    const tipAngle = Math.PI * 1.18 - 0.35;
    arrowCone.position.set(Math.cos(tipAngle) * arcRadius, 0, Math.sin(tipAngle) * arcRadius);
    arrowCone.rotation.set(Math.PI / 2, 0, -tipAngle);
    const hipLabelRotate = createTextSprite("ROTATE", "#fdba74", 0.78);
    hipLabelRotate.position.set(0, 0.14, 0.25);
    const hipLabelHipsLead = createTextSprite("HIPS LEAD", "#fdba74", 0.78);
    hipLabelHipsLead.position.set(0, 0.14, 0.25);
    hipLabelHipsLead.visible = false;
    // Arc + arrow spin together so the ring "orbits" in the turn direction like the video
    const hipSpinGroup = new THREE.Group();
    hipSpinGroup.add(hipArcMesh, arrowCone);
    hipRingGroup.add(hipSpinGroup, hipOrbitFine, hipLabelRotate, hipLabelHipsLead);
    hipRingGroup.visible = false;
    scene.add(hipRingGroup);

    const hipFootGuideGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.9, 0),
      new THREE.Vector3(0, 0.02, 0),
    ]);
    hipFootGuideGeo.setAttribute("lineDistance", new THREE.Float32BufferAttribute([0, 0.88], 1));
    const hipFootGuideLine = new THREE.Line(
      hipFootGuideGeo,
      new THREE.LineDashedMaterial({
        color: 0xf97316,
        dashSize: 0.06,
        gapSize: 0.04,
        transparent: true,
        opacity: 0.75,
      })
    );
    hipFootGuideLine.frustumCulled = false;
    hipFootGuideLine.visible = false;
    scene.add(hipFootGuideLine);

    // OVERLAY 3: STEP IN Curved Floor Sweep
    const stepArcGroup = new THREE.Group();
    const stepCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.24, 0.01, -0.22),
      new THREE.Vector3(-0.34, 0.01, 0.04),
      new THREE.Vector3(-0.18, 0.01, 0.28),
    ]);
    const stepTube = new THREE.Mesh(
      new THREE.TubeGeometry(stepCurve, 24, 0.009, 8, false),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.9 })
    );
    const stepCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.025, 0.062, 12),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    stepCone.position.set(-0.18, 0.01, 0.28);
    stepCone.rotation.set(Math.PI / 2, 0, -0.55);
    const stepSprite = createTextSprite("STEP IN", "#fb923c", 0.78);
    stepSprite.position.set(-0.38, 0.08, 0.06);
    stepArcGroup.add(stepTube, stepCone, stepSprite);
    stepArcGroup.visible = false;
    scene.add(stepArcGroup);

    // OVERLAY 4: CENTER LINE Dashed Vertical + OFF THE LINE Tether & Head Trail
    const centerLineGroup = new THREE.Group();
    const centerGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.01, 0.14),
      new THREE.Vector3(0, 1.84, 0.14),
    ]);
    const centerDashedLine = new THREE.Line(
      centerGeo,
      new THREE.LineDashedMaterial({
        color: 0xf97316,
        dashSize: 0.07,
        gapSize: 0.045,
        transparent: true,
        opacity: 0.85,
      })
    );
    centerDashedLine.computeLineDistances();

    const offLineTetherGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 1.6, 0.14),
      new THREE.Vector3(0.2, 1.6, 0.14),
    ]);
    const offLineTether = new THREE.Line(
      offLineTetherGeo,
      new THREE.LineBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.85 })
    );
    offLineTether.frustumCulled = false;
    const centerLabel = createTextSprite("CENTER LINE", "#fb923c", 0.75);
    centerLabel.position.set(0, 1.9, 0.14);
    centerLineGroup.add(centerDashedLine, offLineTether, centerLabel);
    centerLineGroup.visible = false;
    scene.add(centerLineGroup);

    const headBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xf97316 })
    );
    headBeacon.visible = false;
    scene.add(headBeacon);

    // Preallocated ring of head positions (no per-frame Vector3 clones)
    const trailBuffer = new Float32Array(HEAD_TRAIL_MAX * 3);
    const trailAttribute = new THREE.BufferAttribute(trailBuffer, 3);
    trailAttribute.setUsage(THREE.DynamicDrawUsage);
    const trailGeometry = new THREE.BufferGeometry();
    trailGeometry.setAttribute("position", trailAttribute);
    trailGeometry.setDrawRange(0, 0);
    let trailCount = 0;
    const trailLine = new THREE.Line(
      trailGeometry,
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.85 })
    );
    trailLine.frustumCulled = false;
    trailLine.visible = false;
    scene.add(trailLine);

    const pushTrailPoint = (point: THREE.Vector3) => {
      if (trailCount > 0) {
        const lastIndex = (trailCount - 1) * 3;
        const dx = trailBuffer[lastIndex] - point.x;
        const dy = trailBuffer[lastIndex + 1] - point.y;
        const dz = trailBuffer[lastIndex + 2] - point.z;
        if (dx * dx + dy * dy + dz * dz < 0.012 * 0.012) return;
      }
      if (trailCount === HEAD_TRAIL_MAX) {
        trailBuffer.copyWithin(0, 3);
        trailCount -= 1;
      }
      const writeIndex = trailCount * 3;
      trailBuffer[writeIndex] = point.x;
      trailBuffer[writeIndex + 1] = point.y;
      trailBuffer[writeIndex + 2] = point.z;
      trailCount += 1;
      trailGeometry.setDrawRange(0, trailCount);
      trailAttribute.needsUpdate = true;
    };

    const clearTrail = () => {
      trailCount = 0;
      trailGeometry.setDrawRange(0, 0);
    };

    // Strike Apex Ember Halo
    const strikeHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.055, 0.088, 28),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
      })
    );
    strikeHalo.visible = false;
    scene.add(strikeHalo);

    // Faded overlays (opacity eases in/out instead of popping)
    const pivotFade = createFadingOverlay(pivotGroup);
    const hipRingFade = createFadingOverlay(hipRingGroup);
    const hipGuideFade = createFadingOverlay(hipFootGuideLine);
    const stepArcFade = createFadingOverlay(stepArcGroup);
    const centerLineFade = createFadingOverlay(centerLineGroup);
    const headBeaconFade = createFadingOverlay(headBeacon);
    const trailFade = createFadingOverlay(trailLine);
    const strikeHaloFade = createFadingOverlay(strikeHalo);

    // 60fps Playback State
    let animFrameId = 0;
    let lastTimeMs = performance.now();
    let phaseElapsedMs = 0;
    let inHoldPhase = false;

    const initialLoop = expandPlaybackSequence(configRef.current.sequence);
    const initialTargetKey: AnimPoseKey =
      configRef.current.externalActivePose ?? initialLoop[0] ?? "guard";
    // Pose pipeline: keyframe timeline -> spring follower -> idle breathing -> rig
    const fromJoints: JointAngles = getPoseJoints("guard");
    let toJoints: JointAngles = getPoseJoints(initialTargetKey);
    const keyframeJoints: JointAngles = { ...fromJoints };
    const displayJoints: JointAngles = { ...fromJoints };
    const jointSpring = createJointSpring(fromJoints);

    let lastObservedExternal = configRef.current.externalActivePose;
    // Last stepIndex prop we saw, and the last step we reported upward via onStepChange.
    let lastObservedStep = configRef.current.stepIndex;
    let lastReportedStep = -1;
    let lastObservedSequence = configRef.current.sequence;
    let internalStep = 0;
    let manualDurationMs = TRANSITION_MS;

    // Continuous playback state: a looping cursor (in steps) over precomputed poses.
    let loopPoses: JointAngles[] = initialLoop.map((poseKey) => getPoseJoints(poseKey));
    let isFlowing = false;
    let flowCursor = 0;
    let flowLagScale = 1;

    const currentOrbit: CameraOrbit = { ...targetOrbitRef.current };
    let cameraDriftWeight = 1;
    let hipSpinAngle = 0;

    const startTransition = (nextKey: AnimPoseKey, durationMs: number) => {
      isFlowing = false;
      copyJointsInto(fromJoints, keyframeJoints);
      toJoints = getPoseJoints(nextKey);
      phaseElapsedMs = 0;
      inHoldPhase = false;
      manualDurationMs = durationMs;
    };

    const leadSolePos = new THREE.Vector3();
    const rearSolePos = new THREE.Vector3();
    const leadFistPos = new THREE.Vector3();
    const rearFistPos = new THREE.Vector3();
    const headWorldPos = new THREE.Vector3();
    const pelvisWorldPos = new THREE.Vector3();
    const strikeTargetPos = new THREE.Vector3();
    const lineStartPos = new THREE.Vector3();

    // Procedural mannequin playback (fallback when no mocap assets are installed)
    const proceduralFrame: FighterFrameState = { activeKey: "guard", isAtKeyPose: false };
    const updateProceduralFighter = (
      dtMs: number,
      dtSec: number,
      nowMs: number,
      cfg: typeof configRef.current
    ): FighterFrameState => {
      const playSequence = expandPlaybackSequence(cfg.sequence);
      const isSingleMoveAutoLoop = cfg.sequence.length === 1 && cfg.sequence[0] !== "guard";

      if (cfg.sequence !== lastObservedSequence) {
        lastObservedSequence = cfg.sequence;
        loopPoses = playSequence.map((poseKey) => getPoseJoints(poseKey));
        internalStep = isSingleMoveAutoLoop ? 1 : 0;
        lastObservedStep = cfg.stepIndex;
        startTransition(cfg.externalActivePose ?? playSequence[internalStep], MANUAL_SNAP_MS);
        clearTrail();
      }

      if (cfg.externalActivePose !== lastObservedExternal) {
        lastObservedExternal = cfg.externalActivePose;
        startTransition(
          cfg.externalActivePose ?? playSequence[internalStep % playSequence.length],
          MANUAL_SNAP_MS
        );
      }

      // Only a *new* stepIndex prop that we did not report ourselves is a user step pick.
      // (React delivers our own onStepChange value a frame or two late; treating that stale
      // value as a jump made the fighter snap back and forth on every step.)
      if (!cfg.externalActivePose && !isSingleMoveAutoLoop && cfg.stepIndex !== lastObservedStep) {
        lastObservedStep = cfg.stepIndex;
        const isOwnReport = cfg.stepIndex === lastReportedStep;
        if (!isOwnReport && cfg.stepIndex !== internalStep) {
          internalStep = cfg.stepIndex;
          startTransition(playSequence[internalStep % playSequence.length] ?? "guard", MANUAL_SNAP_MS);
        }
      }

      const activeKey: AnimPoseKey =
        cfg.externalActivePose ?? playSequence[internalStep % playSequence.length] ?? "guard";

      const playbackSpeed = Math.max(0.25, cfg.speed);
      const transitionTime = (manualDurationMs || TRANSITION_MS) / playbackSpeed;
      const canFlow = cfg.isPlaying && !cfg.externalActivePose && playSequence.length > 1;

      // Paused mid-flow: glide softly onto the nearest key pose.
      if (isFlowing && !canFlow) {
        startTransition(playSequence[internalStep % playSequence.length] ?? "guard", MANUAL_SNAP_MS);
      }
      // Settled on a pose while playing: start the continuous loop from that pose.
      if (!isFlowing && canFlow && inHoldPhase) {
        isFlowing = true;
        flowCursor = internalStep % playSequence.length;
        flowLagScale = 0;
      }

      if (isFlowing) {
        const stepAdvance = (dtMs * playbackSpeed) / STEP_DURATION_MS;
        flowCursor += stepAdvance;
        if (flowCursor >= loopPoses.length) {
          flowCursor -= loopPoses.length;
        }
        // Lag grows slower than the cursor advances, so trailing groups still move forward.
        flowLagScale = Math.min(1, flowLagScale + stepAdvance / FLOW_LAG_RAMP_STEPS);
        sampleJointLoopInto(keyframeJoints, loopPoses, flowCursor, flowLagScale);

        const nearestStep = Math.round(flowCursor) % loopPoses.length;
        if (nearestStep !== internalStep) {
          internalStep = nearestStep;
          if (!isSingleMoveAutoLoop) {
            lastReportedStep = internalStep;
            cfg.onStepChange?.(internalStep);
          }
        }
      } else if (!inHoldPhase) {
        phaseElapsedMs += dtMs;
        const t = Math.min(1, phaseElapsedMs / transitionTime);
        interpolateJointsInto(keyframeJoints, fromJoints, toJoints, t);
        if (t >= 1) {
          inHoldPhase = true;
          phaseElapsedMs = 0;
          manualDurationMs = TRANSITION_MS;
        }
      } else {
        copyJointsInto(keyframeJoints, toJoints);
      }

      const flowDistanceToPose = Math.abs(flowCursor - Math.round(flowCursor));
      const isAtKeyPose = isFlowing ? flowDistanceToPose < STRIKE_HALO_WINDOW_STEPS : inHoldPhase;

      // Spring follow-through keeps momentum between keyframes; slow-mo stays soft.
      const springResponsiveness = Math.min(1.15, Math.max(0.7, Math.sqrt(playbackSpeed)));
      stepJointSpring(jointSpring, keyframeJoints, dtSec, springResponsiveness);
      applyIdleBreathingInto(displayJoints, jointSpring.position, nowMs * 0.001);
      applyJointAngles(rig, displayJoints, cfg.stance);

      // Ground lowest point onto studio floor (y = 0)
      rig.rootGroup.updateMatrixWorld(true);
      rig.leftLeg.soleMarker.getWorldPosition(leadSolePos);
      rig.rightLeg.soleMarker.getWorldPosition(rearSolePos);

      let lowestY = Math.min(leadSolePos.y, rearSolePos.y);
      if (activeKey === "plank-tap") {
        rig.leftArm.fistMarker.getWorldPosition(leadFistPos);
        rig.rightArm.fistMarker.getWorldPosition(rearFistPos);
        lowestY = Math.min(lowestY, leadFistPos.y, rearFistPos.y);
      }
      rig.rootGroup.position.y -= lowestY;
      rig.rootGroup.updateMatrixWorld(true);

      proceduralFrame.activeKey = activeKey;
      proceduralFrame.isAtKeyPose = isAtKeyPose;
      return proceduralFrame;
    };

    const animate = (nowMs: number) => {
      animFrameId = window.requestAnimationFrame(animate);
      const dtMs = Math.min(nowMs - lastTimeMs, 64);
      const dtSec = dtMs * 0.001;
      lastTimeMs = nowMs;

      const cfg = configRef.current;
      const frame = mocapFighter
        ? mocapFighter.update(dtSec, cfg)
        : updateProceduralFighter(dtMs, dtSec, nowMs, cfg);
      // While the fighter loads, behave like guard so no technique overlays float in an empty stage.
      const activeKey: AnimPoseKey = isFighterLoaded ? frame.activeKey : "guard";
      const isAtKeyPose = isFighterLoaded && frame.isAtKeyPose;
      const playbackSpeed = Math.max(0.25, cfg.speed);
      if (mocapFighter) {
        mocapFighter.root.updateMatrixWorld(true);
      }
      const anchor = (name: FighterAnchorName): THREE.Object3D =>
        mocapFighter ? mocapFighter.getAnchor(name) : getProceduralAnchor(rig, cfg.stance, name);

      const poseOverlay = POSE_OVERLAYS[activeKey];
      const sSign = cfg.stance === "southpaw" ? -1 : 1;

      const showPivot = Boolean(poseOverlay.pivotFoot);
      if (showPivot) {
        const pivotAnchor = anchor(poseOverlay.pivotFoot === "lead" ? "leadSole" : "rearSole");
        pivotAnchor.getWorldPosition(leadSolePos);
        pivotGroup.position.set(leadSolePos.x, 0.008, leadSolePos.z);
        const pulseScale = 1 + Math.sin(nowMs * 0.007) * 0.06;
        pivotOuterRing.scale.set(pulseScale, pulseScale, 1);
      }
      updateOverlayFade(pivotFade, showPivot, dtSec);

      const showHipRing = Boolean(poseOverlay.hipRingLabel);
      const showHipGuide = poseOverlay.hipRingLabel === "HIPS LEAD";
      if (showHipRing) {
        anchor("pelvis").getWorldPosition(pelvisWorldPos);
        hipRingGroup.position.set(pelvisWorldPos.x, pelvisWorldPos.y + 0.02, pelvisWorldPos.z);
        const dirSign = (poseOverlay.hipDirection ?? 1) * sSign;
        hipRingGroup.scale.x = dirSign >= 0 ? 1 : -1;
        hipLabelRotate.visible = !showHipGuide;
        hipLabelHipsLead.visible = showHipGuide;
        hipSpinAngle -= HIP_RING_SPIN_SPEED * playbackSpeed * dtSec;
        hipSpinGroup.rotation.y = hipSpinAngle;

        if (showHipGuide) {
          anchor("rearSole").getWorldPosition(rearSolePos);
          rearSolePos.y = 0.015;
          setLineEndpoints(hipFootGuideGeo, pelvisWorldPos, rearSolePos);
        }
      }
      updateOverlayFade(hipRingFade, showHipRing, dtSec);
      updateOverlayFade(hipGuideFade, showHipGuide, dtSec);

      const showStepArc = Boolean(poseOverlay.stepArc);
      if (showStepArc) {
        stepArcGroup.scale.x = sSign;
      }
      updateOverlayFade(stepArcFade, showStepArc, dtSec);

      const showCenterLine = Boolean(poseOverlay.centerLine);
      const showHeadTrail = Boolean(poseOverlay.headTrail);
      if (showCenterLine || showHeadTrail) {
        anchor("head").getWorldPosition(headWorldPos);
      }

      if (showCenterLine) {
        lineStartPos.set(0, headWorldPos.y, 0.14);
        setLineEndpoints(offLineTetherGeo, lineStartPos, headWorldPos);
      }
      updateOverlayFade(centerLineFade, showCenterLine, dtSec);

      if (showHeadTrail) {
        headBeacon.position.copy(headWorldPos);
        pushTrailPoint(headWorldPos);
      }
      updateOverlayFade(headBeaconFade, showHeadTrail, dtSec);
      updateOverlayFade(trailFade, showHeadTrail && trailCount >= 2, dtSec);
      if (!showHeadTrail && trailFade.fade === 0 && trailCount > 0) {
        clearTrail();
      }

      const showStrikeHalo = Boolean(poseOverlay.strikeSide) && isAtKeyPose;
      if (showStrikeHalo) {
        anchor(STRIKE_ANCHORS[poseOverlay.strikeSide ?? "lead-hand"]).getWorldPosition(strikeTargetPos);
        strikeHalo.position.copy(strikeTargetPos);
        strikeHalo.lookAt(camera.position);
        const haloPulse = 0.85 + Math.sin(nowMs * 0.014) * 0.25;
        strikeHalo.scale.set(haloPulse, haloPulse, 1);
      }
      updateOverlayFade(strikeHaloFade, showStrikeHalo, dtSec);

      // Frame-rate independent camera easing + slow cinematic drift (fades out while dragging)
      const cameraEase = 1 - Math.exp(-CAMERA_EASE_RATE * dtSec);
      const tgt = targetOrbitRef.current;
      currentOrbit.azimuth += (tgt.azimuth - currentOrbit.azimuth) * cameraEase;
      currentOrbit.elevation += (tgt.elevation - currentOrbit.elevation) * cameraEase;
      currentOrbit.distance += (tgt.distance - currentOrbit.distance) * cameraEase;

      const driftTarget = dragStateRef.current.active ? 0 : 1;
      cameraDriftWeight +=
        (driftTarget - cameraDriftWeight) * (1 - Math.exp(-CAMERA_DRIFT_BLEND_RATE * dtSec));
      const driftTime = nowMs * 0.001 * CAMERA_DRIFT_SPEED;
      const azimuth = currentOrbit.azimuth + Math.sin(driftTime) * CAMERA_DRIFT_AZIMUTH * cameraDriftWeight;
      const elevation =
        currentOrbit.elevation + Math.sin(driftTime * 0.7) * CAMERA_DRIFT_ELEVATION * cameraDriftWeight;

      const cameraDistance = getFitCameraDistance(camera.aspect) * currentOrbit.distance;
      const cosElev = Math.cos(elevation);
      camera.position.set(
        Math.sin(azimuth) * cosElev * cameraDistance,
        LOOK_TARGET_Y + Math.sin(elevation) * cameraDistance,
        Math.cos(azimuth) * cosElev * cameraDistance
      );
      camera.lookAt(0, LOOK_TARGET_Y, 0);

      renderer.render(scene, camera);
    };

    animFrameId = window.requestAnimationFrame(animate);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.round(entry.contentRect.width), 200);
        const h = Math.max(Math.round(entry.contentRect.height), 160);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    return () => {
      window.cancelAnimationFrame(animFrameId);
      resizeObserver.disconnect();

      // Mocap geometry/materials are shared across viewports (cached template), so detach them
      // before the scene-wide dispose below.
      isUnmounted = true;
      window.clearTimeout(loadTimeoutId);
      mocapFighter?.dispose();
      mocapFighter = null;

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Sprite) {
          obj.geometry?.dispose();
          const mat = obj.material;
          if (Array.isArray(mat)) {
            mat.forEach((m) => m.dispose());
          } else if (mat) {
            if ("map" in mat && mat.map instanceof THREE.Texture) {
              mat.map.dispose();
            }
            mat.dispose();
          }
        }
      });
      spotTexture.dispose();
      rigTextures.forEach((t) => t.dispose());
      renderer.dispose();
      container.innerHTML = "";
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStateRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const dx = e.clientX - dragStateRef.current.lastX;
    const dy = e.clientY - dragStateRef.current.lastY;
    dragStateRef.current.lastX = e.clientX;
    dragStateRef.current.lastY = e.clientY;

    targetOrbitRef.current.azimuth -= dx * 0.011;
    targetOrbitRef.current.elevation = Math.max(
      0.04,
      Math.min(0.85, targetOrbitRef.current.elevation + dy * 0.008)
    );
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  if (webglUnavailable) {
    return (
      <div
        className={cn(
          "w-full flex flex-col items-center justify-center bg-neutral-950 text-neutral-400 text-xs px-4 text-center",
          compact ? "h-80 sm:h-80" : "h-96 sm:h-[26rem]"
        )}
      >
        <p className="font-semibold text-neutral-200">{overlay.badgeLabel}</p>
        <p className="mt-1">3D WebGL view is unavailable on this browser context.</p>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden select-none cursor-grab active:cursor-grabbing",
        compact ? "h-80 sm:h-80" : "h-96 sm:h-[26rem]"
      )}
      style={{
        background:
          "radial-gradient(circle at 50% 62%, #3a2112 0%, #1d120c 46%, #0b0807 100%)",
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Three.js Canvas Mount */}
      <div ref={mountRef} className="w-full h-full" />

      {isFighterLoading && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-amber-200/70">
          <Loader2 className="w-6 h-6 animate-spin text-orange-400" />
          <span className="text-[11px] font-semibold tracking-wide">Loading fighter…</span>
        </div>
      )}

      {/* Subtle Bottom-Right Drag Orbit Hint */}
      <div className="pointer-events-none absolute bottom-2 right-2.5 flex items-center gap-1.5 text-[10px] font-medium text-amber-200/55">
        {overlay.headTrail && (
          <span className="px-1.5 py-0.5 rounded bg-orange-500/15 border border-orange-500/30 text-orange-300 font-semibold">
            OFF THE LINE
          </span>
        )}
        <span>Drag to rotate 3D</span>
      </div>
    </div>
  );
}
