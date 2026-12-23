"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Loader2 } from "lucide-react";
import { AnimPoseKey, StanceMode } from "@/types/kickboxing";
import { FighterAnchorName, FighterFrameState, MocapFighterController, createMocapFighter } from "@/lib/fighterMocap";
import { FIGHTER_CLIPS } from "@/lib/fighterAnimationManifest";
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
import {
  createRadialFloorTexture,
  createTextSprite,
  buildDiamondFrame,
  buildMannequinRig,
  applyJointAngles,
  applyIdleBreathingInto,
  createFadingOverlay,
  updateOverlayFade,
  setLineEndpoints,
  getProceduralAnchor,
} from "@/components/kickboxing/mannequinRig";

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

// Paused or off screen: keep drawing this long after the last change so everything settles, then stop.
const SETTLE_MS = 2500;

const STRIKE_ANCHORS: Record<NonNullable<OverlaySpec["strikeSide"]>, FighterAnchorName> = {
  "lead-hand": "leadFist",
  "rear-hand": "rearFist",
  "lead-foot": "leadSole",
  "rear-foot": "rearSole",
  "rear-knee": "rearKnee",
};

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

  // Starts drawing again after the scene went to sleep (paused, or scrolled out of view).
  const wakeRef = useRef<() => void>(() => {});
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
    wakeRef.current();
  }, [sequence, stance, isPlaying, speed, externalActivePose, stepIndex, onStepChange]);

  const targetOrbitRef = useRef<CameraOrbit>({ ...CAMERA_PRESETS[cameraPreset] });
  const dragStateRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    targetOrbitRef.current = { ...CAMERA_PRESETS[cameraPreset] };
    wakeRef.current();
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

    // A low bench for exercises done with the hands or feet raised (incline, decline, split squat...).
    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x3a3631, roughness: 0.85, metalness: 0.05 })
    );
    bench.castShadow = true;
    bench.receiveShadow = true;
    bench.visible = false;
    scene.add(bench);
    const benchA = new THREE.Vector3();
    const benchB = new THREE.Vector3();
    const benchQuat = new THREE.Quaternion();
    const benchEuler = new THREE.Euler();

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
        wakeRef.current();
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
    let driftTime = 0;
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

    let isDrawing = true;
    let isOnScreen = true;
    let lastChangeMs = performance.now();
    const canSleep = (nowMs: number) => {
      // Also off screen: a fighter that just loaded gets into its first pose before the scene sleeps.
      if (!isFighterLoaded || nowMs - lastChangeMs < SETTLE_MS) return false;
      if (!isOnScreen) return true;
      const cfg = configRef.current;
      if (cfg.isPlaying || cfg.externalActivePose || dragStateRef.current.active) return false;
      return !mocapFighter || mocapFighter.isStill;
    };
    const wake = () => {
      lastChangeMs = performance.now();
      if (isDrawing || !isOnScreen || isUnmounted) return;
      isDrawing = true;
      lastTimeMs = lastChangeMs;
      animFrameId = window.requestAnimationFrame(animate);
    };
    wakeRef.current = wake;

    const animate = (nowMs: number) => {
      if (canSleep(nowMs)) {
        isDrawing = false; // the last frame stays on the canvas
        return;
      }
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

      const benchKind = isFighterLoaded && mocapFighter ? FIGHTER_CLIPS[activeKey]?.prop : undefined;
      bench.visible = Boolean(benchKind);
      if (benchKind && mocapFighter) {
        const onHands = benchKind === "hands";
        mocapFighter.getAnchor(onHands ? "leadFist" : "leadSole").getWorldPosition(benchA);
        mocapFighter.getAnchor(onHands ? "rearFist" : "rearSole").getWorldPosition(benchB);
        if (benchKind === "high-foot") {
          if (benchB.y > benchA.y) benchA.copy(benchB);
          benchB.copy(benchA);
        }
        // Wrist and toe bones sit a little above what rests on the bench.
        const top = Math.max(0.05, Math.min(benchA.y, benchB.y) - (onHands ? 0.035 : 0.025));
        mocapFighter.root.getWorldQuaternion(benchQuat);
        benchEuler.setFromQuaternion(benchQuat, "YXZ");
        bench.rotation.set(0, benchEuler.y, 0);
        bench.scale.set(onHands ? 0.78 : 0.55, top, 0.34);
        bench.position.set((benchA.x + benchB.x) / 2, top / 2, (benchA.z + benchB.z) / 2);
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
      driftTime += dtSec * CAMERA_DRIFT_SPEED; // own clock, so waking up doesn't make the camera jump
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
      wake(); // resizing clears the canvas
    });
    resizeObserver.observe(container);

    const visibilityObserver = new IntersectionObserver((entries) => {
      isOnScreen = entries[entries.length - 1].isIntersecting;
      if (isOnScreen) wake();
    });
    visibilityObserver.observe(container);

    return () => {
      window.cancelAnimationFrame(animFrameId);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      wakeRef.current = () => {};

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
    wakeRef.current();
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
    wakeRef.current(); // let the camera settle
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
