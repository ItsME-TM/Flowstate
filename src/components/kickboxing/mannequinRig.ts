import * as THREE from "three";
import { StanceMode } from "@/types/kickboxing";
import { FighterAnchorName } from "@/lib/fighterMocap";
import { JointAngles, copyJointsInto } from "@/lib/mannequinPoses";

/** Building blocks of the 3D scene: the fallback mannequin, its joints, and the coaching overlays. */

// Overlays fade in/out instead of popping (per-second exponential rate).
const OVERLAY_FADE_RATE = 7;

const OVERLAY_VISIBLE_THRESHOLD = 0.01;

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

export function createRadialFloorTexture(): THREE.CanvasTexture {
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

export function createTextSprite(text: string, colorHex = "#f97316", bgAlpha = 0.72): THREE.Sprite {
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

export function buildDiamondFrame(radius: number, zDepth: number, opacity: number): THREE.Group {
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

export function buildMannequinRig(): {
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

export function applyJointAngles(rig: FighterRig, joints: JointAngles, stance: StanceMode): void {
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
export function applyIdleBreathingInto(out: JointAngles, base: JointAngles, timeSec: number): JointAngles {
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

export function createFadingOverlay(object: THREE.Object3D): FadingOverlay {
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

export function updateOverlayFade(overlay: FadingOverlay, shouldShow: boolean, dtSec: number): void {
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
export function setLineEndpoints(geometry: THREE.BufferGeometry, start: THREE.Vector3, end: THREE.Vector3): void {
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

/** Resolves a lead/rear anchor on the procedural rig (orthodox: lead = left side). */
export function getProceduralAnchor(rig: FighterRig, stance: StanceMode, name: FighterAnchorName): THREE.Object3D {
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
