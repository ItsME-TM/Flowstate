// Builds extra exercise clips from the Mixamo mocap clips, so each exercise variation moves the way
// it should (wide hands, knees down, slow tempo, a hand lifting...) instead of sharing one clip.
//
// Usage: node scripts/build-exercise-variants.mjs [public/models/fighter/clips.json]
// Run it again after rebuilding clips.json with build-fighter-clips.mjs (and compose-parry-check.py).
// It only reads the base clips and (re)writes the variant clips listed in VARIANT_BUILDERS.
//
// Coordinates (the character as loaded from character.fbx): y is up, the floor is y = 0, units are
// about a centimetre. For floor exercises the head points to +z and the fighter's left hand is at +x.

import { readFileSync, writeFileSync } from "node:fs";
import { loadRig, THREE } from "./exercise-variant-rig.mjs";

const CLIPS_FILE = process.argv[2] ?? "public/models/fighter/clips.json";
const rig = loadRig("public/models/fighter/character.fbx", CLIPS_FILE);
const { sample, apply, blend, world, armIK, legIK, tiltBody, shiftBody, bend, turnWorld } = rig;

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const mid = (a, b) => world(a).add(world(b)).multiplyScalar(0.5);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** 0 -> 1 -> 0 bump over [a, b]. */
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));


/** Time in a base clip where score() (read from the posed rig) is highest. */
function findTime(key, score, steps = 80) {
  const d = rig.clipDuration(key);
  let best = 0;
  let bestScore = -Infinity;
  for (let i = 0; i <= steps; i++) {
    const t = (d * i) / steps;
    apply(sample(key, t));
    const v = score();
    if (v > bestScore) {
      bestScore = v;
      best = t;
    }
  }
  return best;
}
/** Pose of a clip at time t, played back and forth between a and b with the given period. */
function pingPong(key, a, b, period, t) {
  const k = (1 - Math.cos((2 * Math.PI * t) / period)) / 2;
  apply(sample(key, a + (b - a) * k));
}
/** A frozen frame with a slow breath (the chest rises and falls a little). */
function holdWithBreath(key, at, t, breath = 1.2) {
  apply(sample(key, at));
  const k = Math.sin((2 * Math.PI * t) / 3);
  bend("Spine1", breath * k);
  bend("Spine2", breath * k);
}
const HOLD_D = 3;
/** Speed a whole base clip up or down. */
const speedUp = (key, speed) => ({ duration: rig.clipDuration(key) / speed, frame: (t) => apply(sample(key, t * speed)) });
/** Two reps: the clip, then the same clip mirrored (the other side). */
function bothSides(key, edit) {
  const d = rig.clipDuration(key);
  return {
    duration: d * 2,
    frame(t) {
      const second = t >= d;
      const pose = sample(key, second ? t - d : t);
      apply(second ? rig.mirror(pose) : pose);
      if (edit) edit(second ? -1 : 1, second ? t - d : t);
    },
  };
}

// ---------------------------------------------------------------------------
// Timelines: play pieces of base clips one after another, with short cross-fades.
// ---------------------------------------------------------------------------

/**
 * segments: [{ key, from, to, speed?, hold? }] (hold = seconds frozen on `from`).
 * Each piece is shifted on the floor so the fighter doesn't slide where pieces meet.
 */
function timeline(segments, fade = 0.12) {
  const pieces = [];
  let start = 0;
  let offset = v3(0, 0, 0);
  for (const seg of segments) {
    const speed = seg.speed ?? 1;
    const length = seg.hold ?? Math.abs(seg.to - seg.from) / speed;
    const timeAt = (local) => (seg.hold ? seg.from : seg.from + Math.sign(seg.to - seg.from) * local * speed);
    if (pieces.length) {
      const prev = pieces[pieces.length - 1];
      apply(sample(prev.key, prev.timeAt(prev.length)));
      shiftBody(prev.offset);
      const endFeet = mid("LeftToeBase", "RightToeBase");
      apply(sample(seg.key, timeAt(0)));
      const startFeet = mid("LeftToeBase", "RightToeBase");
      offset = v3(endFeet.x - startFeet.x, 0, endFeet.z - startFeet.z);
    }
    pieces.push({ key: seg.key, start, length, timeAt, offset: offset.clone() });
    start += length;
  }
  const duration = start;
  function poseOf(piece, local) {
    apply(sample(piece.key, piece.timeAt(Math.min(Math.max(local, 0), piece.length))));
    shiftBody(piece.offset);
    return rig.capture();
  }
  function frame(t) {
    const i = Math.max(0, pieces.findIndex((p) => t < p.start + p.length));
    const piece = pieces[i === -1 ? pieces.length - 1 : i];
    const local = t - piece.start;
    let pose = poseOf(piece, local);
    // The first piece fades in from the end of the last one, so the loop has no jump.
    const prev = pieces[pieces.indexOf(piece) - 1] ?? (pieces.length > 1 ? pieces[pieces.length - 1] : null);
    if (prev && local < fade) {
      const w = smooth(local / fade);
      pose = blend(poseOf(prev, prev.length), pose, w);
    }
    apply(pose);
  }
  return { duration, frame, pieces };
}

// ---------------------------------------------------------------------------
// Push-ups. The base clip starts at the bottom, is at the top at ~0.83 s and back down at 1.53 s.
// ---------------------------------------------------------------------------

const PUSH = "push-up";
const PUSH_D = rig.clipDuration(PUSH);
const PUSH_TOP = 0.83;
const CHEST_LOW = 19;
const CHEST_HIGH = 58;
/** How far up the push-up is right now (0 = chest down, 1 = arms straight). */
const pushHeight = () => clamp01((world("Spine2").y - CHEST_LOW) / (CHEST_HIGH - CHEST_LOW));

/** Planted hand positions of the base push-up (they barely move). */
apply(sample(PUSH, 0));
const PUSH_LH = world("LeftHand");
const PUSH_RH = world("RightHand");

/** Put both hands on new floor spots, keeping elbows bending the way they did. */
function plantHands(lh, rh) {
  armIK("Left", lh);
  armIK("Right", rh);
}

function kneesDown() {
  // Knees bend so the shins point up, then the body turns about the hands until the knees touch the floor.
  bend("LeftLeg", -105);
  bend("RightLeg", -105);
  bend("LeftUpLeg", 8);
  bend("RightUpLeg", 8);
  const hands = mid("LeftHand", "RightHand");
  const kneeTarget = 6;
  let lo = -60;
  let hi = 60;
  const base = rig.capture();
  const kneeAt = (deg) => {
    apply(base);
    tiltBody(hands, X, THREE.MathUtils.degToRad(deg));
    return mid("LeftLeg", "RightLeg").y;
  };
  // Knee height falls as the angle grows (feet end goes down), find where it meets the floor.
  const dirSign = kneeAt(10) < kneeAt(-10) ? 1 : -1;
  for (let k = 0; k < 30; k++) {
    const m = (lo + hi) / 2;
    if ((kneeAt(m) > kneeTarget) === dirSign > 0) lo = m;
    else hi = m;
  }
  kneeAt((lo + hi) / 2);
  plantHands(PUSH_LH, PUSH_RH);
}

const VARIANT_BUILDERS = {
  "push-up-wide": () => ({
    duration: PUSH_D,
    frame(t) {
      apply(sample(PUSH, t));
      plantHands(PUSH_LH.clone().add(v3(20, 0, -2)), PUSH_RH.clone().add(v3(-20, 0, -2)));
    },
  }),

  "push-up-diamond": () => ({
    duration: PUSH_D,
    frame(t) {
      apply(sample(PUSH, t));
      const c = PUSH_LH.clone().add(PUSH_RH).multiplyScalar(0.5);
      // Elbows stay back by the ribs: bend them towards the feet.
      const tuckL = world("LeftArm").add(v3(12, 0, -30));
      const tuckR = world("RightArm").add(v3(-12, 0, -30));
      armIK("Left", c.clone().add(v3(5, 0, -6)), tuckL);
      armIK("Right", c.clone().add(v3(-5, 0, -6)), tuckR);
      turnWorld("LeftHand", Y, -35);
      turnWorld("RightHand", Y, 35);
    },
  }),

  "push-up-incline": () => ({
    duration: PUSH_D,
    frame(t) {
      apply(sample(PUSH, t));
      // Hands on a bench: the whole body turns up about the toes.
      tiltBody(mid("LeftToeBase", "RightToeBase"), X, THREE.MathUtils.degToRad(-24));
    },
  }),

  "push-up-decline": () => ({
    duration: PUSH_D,
    frame(t) {
      apply(sample(PUSH, t));
      // Feet on a bench: the body turns about the hands so the feet are up.
      tiltBody(mid("LeftHand", "RightHand"), X, THREE.MathUtils.degToRad(17));
      plantHands(PUSH_LH, PUSH_RH);
    },
  }),

  "push-up-knee": () => ({
    duration: PUSH_D,
    frame(t) {
      apply(sample(PUSH, t));
      kneesDown();
    },
  }),

  "push-up-archer": () => ({
    // Two reps: weight over the left arm, then the right. The other arm stays long.
    duration: PUSH_D * 2,
    frame(t) {
      const rep = t < PUSH_D ? 0 : 1;
      apply(sample(PUSH, t - rep * PUSH_D));
      const low = 1 - pushHeight();
      const side = rep === 0 ? 1 : -1;
      shiftBody(v3(side * 22 * smooth(low * 1.2), 0, 0));
      plantHands(PUSH_LH.clone().add(v3(34, 0, -4)), PUSH_RH.clone().add(v3(-34, 0, -4)));
    },
  }),

  "push-up-pseudo-planche": () => ({
    duration: PUSH_D,
    frame(t) {
      apply(sample(PUSH, t));
      // Shoulders lean forward past the hands: hands sit back by the lower ribs, fingers turned out.
      shiftBody(v3(0, 0, 12));
      plantHands(PUSH_LH.clone().add(v3(-4, 0, -20)), PUSH_RH.clone().add(v3(4, 0, -20)));
      turnWorld("LeftHand", Y, 70);
      turnWorld("RightHand", Y, -70);
    },
  }),

  "push-up-staggered": () => ({
    duration: PUSH_D,
    frame(t) {
      apply(sample(PUSH, t));
      plantHands(PUSH_LH.clone().add(v3(0, 0, 18)), PUSH_RH.clone().add(v3(0, 0, -12)));
    },
  }),

  "push-up-tempo": () => {
    // 1 s up, 3 s down, a beat held at the bottom.
    const tl = timeline([
      { key: PUSH, from: 0, to: PUSH_TOP, speed: 1 },
      { key: PUSH, from: PUSH_TOP, to: PUSH_D, speed: (PUSH_D - PUSH_TOP) / 3 },
      { key: PUSH, from: 0.06, to: 0.06, hold: 0.6 },
    ], 0.05);
    return tl;
  },

  "push-up-hand-release": () => {
    const UP = PUSH_TOP;
    const LIFT = 0.9; // seconds at the bottom with the hands up
    return {
      duration: PUSH_D + LIFT,
      frame(t) {
        const bottomStart = PUSH_D - 0.05;
        if (t < bottomStart) {
          apply(sample(PUSH, t < UP ? t : t));
          return;
        }
        apply(sample(PUSH, PUSH_D - 0.001));
        // Chest on the floor: the body sinks a little, then the hands lift and come back down.
        const k = (t - bottomStart) / (LIFT + 0.05);
        tiltBody(mid("LeftToeBase", "RightToeBase"), X, THREE.MathUtils.degToRad(4 * bump(k, 0, 1)));
        const lift = 9 * bump(k, 0.12, 0.88);
        plantHands(PUSH_LH.clone().add(v3(4 + lift, lift, -lift / 2)), PUSH_RH.clone().add(v3(-4 - lift, lift, -lift / 2)));
      },
    };
  },

  "push-up-spiderman": () => ({
    // On the way down one knee comes out to the same-side elbow; legs switch every rep.
    duration: PUSH_D * 2,
    frame(t) {
      const rep = t < PUSH_D ? 0 : 1;
      apply(sample(PUSH, t - rep * PUSH_D));
      const side = rep === 0 ? "Left" : "Right";
      const s = side === "Left" ? 1 : -1;
      const w = smooth((1 - pushHeight()) * 1.5 - 0.25);
      if (w > 0) {
        const hips = world("Hips");
        const foot = world(`${side}Foot`);
        const target = foot.clone().lerp(v3(s * 44, Math.max(19, hips.y), hips.z - 12), w);
        const pole = v3(s * 70, hips.y + 10, hips.z + 40);
        legIK(side, target, pole);
      }
      plantHands(PUSH_LH, PUSH_RH);
    },
  }),

  "push-up-shoulder-tap": () => {
    // One push-up up to the top, the shoulder taps from the plank clip, then back down.
    const TAP = "plank-tap";
    return timeline([
      { key: PUSH, from: 0, to: PUSH_TOP },
      { key: TAP, from: 0, to: rig.clipDuration(TAP) },
      { key: PUSH, from: PUSH_TOP, to: PUSH_D },
    ], 0.18);
  },

  "push-up-one-two": () => {
    // Push-up, jump the feet in and stand (burpee), throw a 1-2 from the stance, drop back down (burpee).
    return timeline([
      { key: PUSH, from: 0, to: PUSH_D },
      { key: "burpee", from: 0.35, to: 1.15 },
      { key: "jab", from: 0.1, to: rig.clipDuration("jab") - 0.15 },
      { key: "cross", from: 0.05, to: rig.clipDuration("cross") - 0.1 },
      { key: "burpee", from: 2.0, to: 3.13 },
    ], 0.16);
  },

  "push-up-clap": () => {
    const J = "jump-push-up";
    return {
      duration: rig.clipDuration(J),
      frame(t) {
        apply(sample(J, t));
        const lh = world("LeftHand");
        const rh = world("RightHand");
        const air = smooth((Math.min(lh.y, rh.y) - 6) / 12);
        if (air <= 0) return;
        const c = lh.clone().add(rh).multiplyScalar(0.5);
        armIK("Left", lh.clone().lerp(c.clone().add(v3(3, 2, 0)), air));
        armIK("Right", rh.clone().lerp(c.clone().add(v3(-3, 2, 0)), air));
      },
    };
  },
};


// ---------------------------------------------------------------------------
// Planks, squats, holds, tempo and punch drills.
// ---------------------------------------------------------------------------

const TAP = "plank-tap";
const SQUAT = "squat-kick";
const SQUAT_D = rig.clipDuration(SQUAT);
const SQUAT_BOTTOM = findTime(SQUAT, () => -world("Hips").y);
const handsDown = () => -Math.max(world("LeftHand").y, world("RightHand").y);
const PLANK_AT = findTime(TAP, handsDown);

function plankFrozen(t) {
  holdWithBreath(TAP, PLANK_AT, t);
}

const MORE_BUILDERS = {
  "plank-hold": () => ({ duration: HOLD_D, frame: (t) => plankFrozen(t) }),

  "plank-jab-reach": () => ({
    // From the plank, one hand reaches straight forward like a jab, then the other.
    duration: 2.4,
    frame(t) {
      plankFrozen(t);
      const side = t < 1.2 ? "Left" : "Right";
      const w = bump(t % 1.2, 0.1, 1.1);
      const shoulder = world(`${side}Arm`);
      const hand = world(`${side}Hand`);
      const reach = v3(shoulder.x * 0.6, shoulder.y + 4, shoulder.z + 52);
      armIK(side, hand.clone().lerp(reach, smooth(w * 1.3)), shoulder.clone().add(v3(0, 30, 0)));
    },
  }),

  "plank-jacks": () => ({
    // High plank, the feet jump wide and back together.
    duration: 0.9,
    frame(t) {
      plankFrozen(0);
      const k = (1 - Math.cos((2 * Math.PI * t) / 0.9)) / 2;
      const hop = 5 * Math.abs(Math.sin((2 * Math.PI * t) / 0.9));
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const foot = world(`${side}Foot`);
        legIK(side, foot.clone().add(v3(s * 26 * k, hop, 0)));
      }
    },
  }),

  "plank-up-down": () => {
    // Forearm plank up to a high plank one arm at a time, then back down.
    const FA = "forearm-plank";
    const faAt = findTime(FA, () => -Math.abs(world("Hips").y - 40), 40);
    const faPose = sample(FA, faAt);
    apply(faPose);
    const faToes = mid("LeftToeBase", "RightToeBase");
    const hiPose = sample(TAP, PLANK_AT);
    apply(hiPose);
    const hiToes = mid("LeftToeBase", "RightToeBase");
    apply(faPose);
    shiftBody(v3(hiToes.x - faToes.x, 0, hiToes.z - faToes.z));
    const fa = rig.capture();
    const D = 3.2;
    return {
      duration: D,
      frame(t) {
        const k = t / D;
        // 0-0.15 down, left arm up 0.15-0.3, right 0.3-0.45, hold, left down 0.6-0.75, right down 0.75-0.9
        const left = smooth((k - 0.15) / 0.15) * (1 - smooth((k - 0.6) / 0.15));
        const right = smooth((k - 0.3) / 0.15) * (1 - smooth((k - 0.75) / 0.15));
        const pose = blend(fa, hiPose, (left + right) / 2);
        for (const part of ["Shoulder", "Arm", "ForeArm", "Hand"]) {
          pose["Left" + part].q.copy(fa["Left" + part].q.clone().slerp(hiPose["Left" + part].q, left));
          pose["Right" + part].q.copy(fa["Right" + part].q.clone().slerp(hiPose["Right" + part].q, right));
        }
        apply(pose);
      },
    };
  },

  "bear-shoulder-tap": () => ({
    // Bear hold: knees bent under the hips, hovering just off the floor, while the hands tap.
    duration: rig.clipDuration(TAP),
    frame(t) {
      apply(sample(TAP, t));
      const hips = world("Hips");
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        legIK(side, v3(s * 14, 12, hips.z - 38), v3(s * 16, 0, hips.z + 30));
      }
    },
  }),

  "squat-sumo": () => ({
    duration: SQUAT_D,
    frame(t) {
      apply(sample(SQUAT, t));
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const foot = world(`${side}Foot`);
        legIK(side, v3(foot.x + s * 22, foot.y, foot.z), v3(s * 80, 40, 40));
        turnWorld(`${side}Foot`, Y, s * 35);
      }
    },
  }),

  "wall-sit": () => ({ duration: HOLD_D, frame: (t) => holdWithBreath(SQUAT, SQUAT_BOTTOM, t, 0.8) }),

  "squat-pulse": () => ({
    duration: 1.8,
    frame: (t) => pingPong(SQUAT, SQUAT_BOTTOM, SQUAT_BOTTOM - 0.22, 0.6, t),
  }),

  "squat-tempo": () =>
    timeline([
      { key: SQUAT, from: 0, to: SQUAT_BOTTOM, speed: SQUAT_BOTTOM / 3 },
      { key: SQUAT, from: SQUAT_BOTTOM, to: SQUAT_D, speed: (SQUAT_D - SQUAT_BOTTOM) / 1 },
    ], 0.05),

  "squat-cossack": () => ({
    // Very wide stance, sitting deep over one leg while the other stays long, side to side.
    duration: SQUAT_D * 2,
    frame(t) {
      const rep = t < SQUAT_D ? 0 : 1;
      const local = t - rep * SQUAT_D;
      apply(sample(SQUAT, local));
      const low = smooth((80 - world("Hips").y) / 25);
      const s = rep === 0 ? 1 : -1;
      apply(sample(SQUAT, 0));
      const feet = { Left: world("LeftFoot"), Right: world("RightFoot") };
      apply(sample(SQUAT, local));
      shiftBody(v3(s * 26 * low, -8 * low, -6 * low));
      for (const [side, sx] of [["Left", 1], ["Right", -1]]) {
        legIK(side, v3(feet[side].x + sx * 32, feet[side].y, feet[side].z), v3(sx * 90, 50, 40));
        turnWorld(`${side}Foot`, Y, sx * 30);
      }
    },
  }),

  "squat-hindu": () => ({
    // The arms swing back as the hips go down and forward as you stand up.
    duration: SQUAT_D,
    frame(t) {
      apply(sample(SQUAT, t));
      const low = smooth((world("Hips").y > 0 ? (95 - world("Hips").y) / 35 : 0));
      apply(sample(SQUAT, 0));
      const stand = rig.capture();
      apply(sample(SQUAT, t));
      const pose = rig.capture();
      for (const part of ["Shoulder", "Arm", "ForeArm", "Hand"])
        for (const side of ["Left", "Right"]) pose[side + part].q.copy(stand[side + part].q);
      apply(pose);
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const shoulder = world(`${side}Arm`);
        const back = v3(shoulder.x + s * 6, shoulder.y - 45, shoulder.z - 30);
        const front = v3(shoulder.x, shoulder.y, shoulder.z + 55);
        armIK(side, front.clone().lerp(back, low), shoulder.clone().add(v3(s * 20, 0, 0)));
      }
    },
  }),

  "squat-front-kick": () =>
    timeline([
      { key: SQUAT, from: 0, to: SQUAT_D },
      { key: "teep", from: 0.15, to: rig.clipDuration("teep") - 0.2 },
    ], 0.2),

  "calf-raise": () => ({
    duration: 1.6,
    frame(t) {
      apply(sample(SQUAT, 0));
      const k = (1 - Math.cos((2 * Math.PI * t) / 1.6)) / 2;
      const lift = 9 * k;
      shiftBody(v3(0, lift, 0));
      for (const side of ["Left", "Right"]) {
        const foot = world(`${side}Foot`);
        legIK(side, foot.clone().add(v3(0, lift * 0.6, -lift * 0.4)));
        turnWorld(`${side}Foot`, X, 32 * k);
      }
    },
  }),

  "jump-rope-sprint": () => speedUp("jump-rope", 1.5),
  "high-knee-sprint": () => speedUp("high-knees", 1.4),
  "climber-sprint": () => speedUp("mountain-climbers", 1.5),

  "punch-straight-burnout": () =>
    timeline([
      { key: "jab", from: 0.25, to: 0.95, speed: 1.4 },
      { key: "cross", from: 0.3, to: 1.1, speed: 1.4 },
    ], 0.1),
  "punch-hook-burnout": () =>
    timeline([
      { key: "lead-hook", from: 0.2, to: 1.1, speed: 1.3 },
      { key: "rear-hook", from: 0.3, to: 1.3, speed: 1.3 },
    ], 0.12),
  "punch-uppercut-burnout": () =>
    timeline([
      { key: "lead-uppercut", from: 0.4, to: 1.4, speed: 1.3 },
      { key: "rear-uppercut", from: 0.3, to: 1.3, speed: 1.3 },
    ], 0.12),
  "punch-speed": () =>
    timeline([
      { key: "jab", from: 0.3, to: 0.8, speed: 1.7 },
      { key: "cross", from: 0.35, to: 0.95, speed: 1.7 },
      { key: "jab", from: 0.3, to: 0.8, speed: 1.7 },
      { key: "cross", from: 0.35, to: 0.95, speed: 1.7 },
    ], 0.08),
  "teep-alternating": () => bothSides("teep"),
  "kickboxing-shadow-round": () =>
    timeline([
      { key: "shadow-boxing", from: 0, to: 2.0 },
      { key: "roundhouse", from: 0.2, to: rig.clipDuration("roundhouse") - 0.2 },
      { key: "shadow-boxing", from: 2.0, to: 3.9 },
      { key: "teep", from: 0.15, to: rig.clipDuration("teep") - 0.2 },
    ], 0.2),
  "sprawl-one-two-three": () =>
    timeline([
      { key: "sprawl", from: 0, to: rig.clipDuration("sprawl") },
      { key: "jab", from: 0.2, to: 0.95 },
      { key: "cross", from: 0.3, to: 1.15 },
      { key: "lead-hook", from: 0.2, to: 1.3 },
    ], 0.18),
};
Object.assign(VARIANT_BUILDERS, MORE_BUILDERS);


// ---------------------------------------------------------------------------
// Lying core work (sit-up clip: lying on the back, head towards -z, feet towards +z).
// ---------------------------------------------------------------------------

const SIT = "sit-up";
const SIT_TOP = findTime(SIT, () => world("Head").y);
const LEG_LEN = 83;

/** Straight legs raised `deg` off the floor (lying on the back). `spread` moves the feet sideways. */
function straightLegs(degLeft, degRight = degLeft, spread = 0) {
  for (const [side, s, deg] of [["Left", 1, degLeft], ["Right", -1, degRight]]) {
    const hip = world(`${side}UpLeg`);
    const r = THREE.MathUtils.degToRad(deg);
    const foot = hip.clone().add(v3(s * spread, Math.sin(r) * LEG_LEN, Math.cos(r) * LEG_LEN));
    legIK(side, foot, hip.clone().add(v3(0, 60, 30)));
  }
}
/** Lying on the back, shoulders `lift` (0-1) of the way to a full sit-up. */
function lying(lift) {
  apply(sample(SIT, SIT_TOP * lift));
}
function armsOverhead() {
  for (const [side, s] of [["Left", 1], ["Right", -1]]) {
    const sh = world(`${side}Arm`);
    armIK(side, sh.clone().add(v3(s * 6, 6, -52)), sh.clone().add(v3(s * 30, 20, 0)));
  }
}
function handsTo(target, sideFilter) {
  for (const [side, s] of [["Left", 1], ["Right", -1]]) {
    if (sideFilter && side !== sideFilter) continue;
    armIK(side, target.clone().add(v3(s * 6, 0, 0)), world(`${side}Arm`).add(v3(s * 30, 0, 0)));
  }
}
const wave = (t, period) => (1 - Math.cos((2 * Math.PI * t) / period)) / 2;

const CORE_BUILDERS = {
  crunch: () => ({ duration: 1.4, frame: (t) => pingPong(SIT, 0.02, SIT_TOP * 0.33, 1.4, t) }),

  "sit-up-punches": () => {
    const PUNCH = 1.2;
    return {
      duration: SIT_TOP + PUNCH + (rig.clipDuration(SIT) - SIT_TOP),
      frame(t) {
        if (t < SIT_TOP) return apply(sample(SIT, t));
        if (t > SIT_TOP + PUNCH) return apply(sample(SIT, t - PUNCH));
        apply(sample(SIT, SIT_TOP));
        const k = t - SIT_TOP;
        for (const [side, s, start] of [["Left", 1, 0.05], ["Right", -1, 0.6]]) {
          const sh = world(`${side}Arm`);
          const w = bump(k, start, start + 0.5);
          const hand = world(`${side}Hand`);
          armIK(side, hand.clone().lerp(v3(sh.x * 0.3, sh.y + 2, sh.z + 55), w), sh.clone().add(v3(s * 25, 0, 0)));
        }
      },
    };
  },

  "sit-up-twist": () => {
    const HOLD = 1.0;
    return {
      duration: rig.clipDuration(SIT) + HOLD,
      frame(t) {
        if (t < SIT_TOP) return apply(sample(SIT, t));
        if (t > SIT_TOP + HOLD) return apply(sample(SIT, t - HOLD));
        apply(sample(SIT, SIT_TOP));
        const k = (t - SIT_TOP) / HOLD;
        const twist = 32 * Math.sin(k * 2 * Math.PI);
        turnWorld("Spine1", Y, twist * 0.6);
        turnWorld("Spine2", Y, twist * 0.4);
      },
    };
  },

  "heel-taps": () => ({
    duration: 1.4,
    frame(t) {
      lying(0.22);
      const side = t < 0.7 ? "Left" : "Right";
      const s = side === "Left" ? 1 : -1;
      const w = bump(t % 0.7, 0, 0.7);
      turnWorld("Spine1", Y, -s * 14 * w);
      const heel = world(`${side}Foot`).add(v3(s * 4, 4, -6));
      const hand = world(`${side}Hand`);
      armIK(side, hand.clone().lerp(heel, 0.35 + 0.5 * w), world(`${side}Arm`).add(v3(s * 30, 0, 0)));
    },
  }),

  "hollow-hold": () => ({
    duration: HOLD_D,
    frame(t) {
      lying(0.16);
      straightLegs(22 + Math.sin((2 * Math.PI * t) / 3));
      armsOverhead();
    },
  }),

  "hollow-rocks": () => ({
    duration: 1.2,
    frame(t) {
      lying(0.16);
      straightLegs(22);
      armsOverhead();
      tiltBody(world("Hips"), X, THREE.MathUtils.degToRad(12 * Math.sin((2 * Math.PI * t) / 1.2)));
      shiftBody(v3(0, Math.max(0, 6 - world("Hips").y + 8), 0));
    },
  }),

  "toe-touches": () => ({
    duration: 1.4,
    frame(t) {
      const w = wave(t, 1.4);
      lying(0.12 + 0.28 * w);
      straightLegs(84);
      const toes = mid("LeftToeBase", "RightToeBase");
      const sh = mid("LeftArm", "RightArm");
      handsTo(sh.clone().add(v3(0, 45, 10)).lerp(toes, 0.25 + 0.6 * w));
    },
  }),

  "v-up": () => ({
    duration: 1.8,
    frame(t) {
      const w = wave(t, 1.8);
      lying(0.05 + 0.55 * w);
      straightLegs(10 + 55 * w);
      const toes = mid("LeftToeBase", "RightToeBase");
      const sh = mid("LeftArm", "RightArm");
      handsTo(sh.clone().add(v3(0, 10, -50)).lerp(toes, smooth(w * 1.1)));
    },
  }),

  "leg-raises": () => ({
    duration: 2.2,
    frame(t) {
      lying(0);
      straightLegs(8 + 78 * wave(t, 2.2));
    },
  }),

  "flutter-kicks": () => ({
    duration: 0.8,
    frame(t) {
      lying(0.06);
      const k = Math.sin((2 * Math.PI * t) / 0.8);
      straightLegs(18 + 9 * k, 18 - 9 * k);
    },
  }),

  "windshield-wipers": () => ({
    duration: 2.6,
    frame(t) {
      lying(0);
      const phi = THREE.MathUtils.degToRad(60 * Math.sin((2 * Math.PI * t) / 2.6));
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const hip = world(`${side}UpLeg`);
        const foot = hip.clone().add(v3(Math.sin(phi) * LEG_LEN + s * 4, Math.cos(phi) * LEG_LEN * 0.98, 8));
        legIK(side, foot, hip.clone().add(v3(Math.sin(phi) * 60, 40, 40)));
        const sh = world(`${side}Arm`);
        armIK(side, sh.clone().add(v3(s * 62, -sh.y + 4, 0)));
      }
    },
  }),

  "dead-bug": () => ({
    duration: 2.4,
    frame(t) {
      lying(0);
      const k = (t % 1.2) / 1.2;
      const w = bump(k, 0.05, 0.95);
      const armSide = t < 1.2 ? "Left" : "Right";
      const legSide = armSide === "Left" ? "Right" : "Left";
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const hip = world(`${side}UpLeg`);
        const tabletop = hip.clone().add(v3(0, 42, 40));
        const long = hip.clone().add(v3(0, 14, LEG_LEN - 2));
        legIK(side, side === legSide ? tabletop.lerp(long, w) : tabletop, hip.clone().add(v3(0, 80, 10)));
        const sh = world(`${side}Arm`);
        const up = sh.clone().add(v3(0, 55, 4));
        const over = sh.clone().add(v3(s * 4, 10, -54));
        armIK(side, side === armSide ? up.lerp(over, w) : up, sh.clone().add(v3(s * 30, 0, 0)));
      }
    },
  }),

  "seated-knee-tuck": () => ({
    duration: 1.4,
    frame(t) {
      holdWithBreath("russian-twist", 0, t);
      const w = wave(t, 1.4);
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const hip = world(`${side}UpLeg`);
        legIK(side, hip.clone().add(v3(s * 8, 22, 30)).lerp(hip.clone().add(v3(s * 8, 18, 78)), w), hip.clone().add(v3(0, 60, 20)));
      }
    },
  }),

  "v-sit-hold": () => ({
    duration: HOLD_D,
    frame(t) {
      holdWithBreath("russian-twist", 0, t);
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const hip = world(`${side}UpLeg`);
        legIK(side, hip.clone().add(v3(s * 6, 52, 64)), hip.clone().add(v3(0, 80, 20)));
      }
    },
  }),

  "glute-bridge-single": () => ({
    duration: rig.clipDuration("glute-bridge"),
    frame(t) {
      apply(sample("glute-bridge", t));
      const hip = world("LeftUpLeg");
      const knee = world("LeftLeg");
      legIK("Left", hip.clone().add(knee.sub(hip).normalize().multiplyScalar(LEG_LEN)), hip.clone().add(v3(0, 80, 0)));
    },
  }),

  "glute-bridge-march": () => {
    const TOP = findTime("glute-bridge", () => world("Hips").y);
    return {
      duration: 1.6,
      frame(t) {
        apply(sample("glute-bridge", TOP));
        const side = t < 0.8 ? "Left" : "Right";
        const w = bump(t % 0.8, 0.05, 0.75);
        const foot = world(`${side}Foot`);
        legIK(side, foot.clone().add(v3(0, 30 * w, -18 * w)), world(`${side}UpLeg`).add(v3(0, 60, 40)));
      },
    };
  },
};
Object.assign(VARIANT_BUILDERS, CORE_BUILDERS);


// ---------------------------------------------------------------------------
// Forearm planks, climbers, lunges, jumps, burpees, pikes, one-leg squats and knees.
// ---------------------------------------------------------------------------

const FA = "forearm-plank";
const LUNGE = "reverse-lunge";
const LUNGE_BOTTOM = findTime(LUNGE, () => -world("Hips").y);
const JS = "jump-squat";
const JS_D = rig.clipDuration(JS);
const STAND_HIPS = (() => {
  apply(sample(SQUAT, 0));
  return world("Hips").y;
})();

/** Quadruped: hands under shoulders (from the plank), knees on the floor under the hips. */
function quadruped(t, kneeHeight = 4) {
  plankFrozen(t);
  const hips = world("Hips");
  for (const [side, s] of [["Left", 1], ["Right", -1]]) {
    legIK(side, v3(s * 12, kneeHeight + 4, hips.z - 46), v3(s * 12, -60, hips.z + 6));
  }
}
/** Knee towards an elbow from the plank: `w` 0-1, `cross` drives it to the opposite elbow. */
function kneeToElbow(side, w, cross = false) {
  if (w <= 0) return;
  const s = side === "Left" ? 1 : -1;
  const hips = world("Hips");
  const foot = world(`${side}Foot`);
  const target = cross
    ? v3(-s * 10, Math.max(19, hips.y - 18), hips.z - 8)
    : v3(s * 44, Math.max(19, hips.y - 10), hips.z - 12);
  const pole = cross ? v3(-s * 20, hips.y - 60, hips.z + 60) : v3(s * 70, hips.y + 10, hips.z + 40);
  legIK(side, foot.clone().lerp(target, w), pole);
}
/**
 * Side plank on the left forearm: the forearm plank rolled onto its side about the feet, then lifted
 * so the left shoulder sits over the elbow and the body makes one line from the feet to the head.
 */
function sidePlank(t, dip = 0) {
  holdWithBreath(FA, 0, t, 0.6);
  const feet0 = mid("LeftFoot", "RightFoot");
  tiltBody(feet0, Z, THREE.MathUtils.degToRad(-90));
  if (world("RightArm").y < world("LeftArm").y) tiltBody(feet0, Z, THREE.MathUtils.degToRad(180));
  // Lift about the feet until the bottom shoulder is about an upper arm above the floor.
  const base = rig.capture();
  const shoulderAt = (deg) => {
    apply(base);
    tiltBody(mid("LeftFoot", "RightFoot"), X, THREE.MathUtils.degToRad(deg));
    return world("LeftArm").y;
  };
  const up = shoulderAt(-10) > shoulderAt(10) ? -1 : 1;
  let lo = 0;
  let hi = 40;
  for (let k = 0; k < 24; k++) {
    const m = (lo + hi) / 2;
    if (shoulderAt(up * m) < 34) lo = m;
    else hi = m;
  }
  shoulderAt((up * (lo + hi)) / 2);
  const lowFoot = Math.min(world("LeftFoot").y, world("RightFoot").y);
  shiftBody(v3(0, 8 - lowFoot, 0));
  const feet = { Left: world("LeftFoot"), Right: world("RightFoot") };
  if (dip) {
    shiftBody(v3(0, -dip, 0));
    for (const side of ["Left", "Right"]) legIK(side, feet[side], world(`${side}Leg`).add(v3(0, 0, 40)));
  }
  // Bottom forearm flat on the floor, elbow under the shoulder; top hand on the hip.
  const sh = world("LeftArm");
  armIK("Left", v3(sh.x, 4, sh.z + 26), sh.clone().add(v3(0, -100, 0)));
  const hip = world("Hips");
  armIK("Right", v3(hip.x, hip.y + 10, hip.z + 4), world("RightArm").add(v3(0, 30, -10)));
}

const BODY_BUILDERS = {
  "side-plank": () => ({ duration: HOLD_D, frame: (t) => sidePlank(t) }),
  "side-plank-hip-dips": () => ({ duration: 1.6, frame: (t) => sidePlank(t, 14 * wave(t, 1.6)) }),

  "long-lever-plank": () => ({
    duration: HOLD_D,
    frame(t) {
      holdWithBreath(FA, 0, t, 0.6);
      const lh = world("LeftHand");
      const rh = world("RightHand");
      const le = world("LeftForeArm");
      const re = world("RightForeArm");
      shiftBody(v3(0, 0, -14));
      // Elbows a little in front of the shoulders: forearms stay where they were.
      armIK("Left", lh, le);
      armIK("Right", rh, re);
    },
  }),

  "bird-dog": () => ({
    duration: 3.0,
    frame(t) {
      quadruped(t);
      const armSide = t < 1.5 ? "Left" : "Right";
      const legSide = armSide === "Left" ? "Right" : "Left";
      const w = smooth(bump(t % 1.5, 0.1, 1.4) * 1.4);
      const sh = world(`${armSide}Arm`);
      const hand = world(`${armSide}Hand`);
      armIK(armSide, hand.clone().lerp(v3(sh.x * 0.8, sh.y + 2, sh.z + 55), w), sh.clone().add(v3(0, 30, 0)));
      const hip = world(`${legSide}UpLeg`);
      const foot = world(`${legSide}Foot`);
      legIK(legSide, foot.clone().lerp(v3(hip.x, hip.y + 2, hip.z - LEG_LEN + 2), w), hip.clone().add(v3(0, 40, -30)));
    },
  }),

  "bear-crawl": () => ({
    // Knees hovering, opposite hand and foot step a little forward and back in place.
    duration: 1.6,
    frame(t) {
      quadruped(t, 12);
      const pair = t < 0.8 ? ["Left", "Right"] : ["Right", "Left"];
      const w = bump(t % 0.8, 0, 0.8);
      const hand = world(`${pair[0]}Hand`);
      armIK(pair[0], hand.clone().add(v3(0, 9 * w, 10 * w)));
      const foot = world(`${pair[1]}Foot`);
      legIK(pair[1], foot.clone().add(v3(0, 9 * w, 10 * w)));
    },
  }),

  "spiderman-plank": () => ({
    duration: 1.8,
    frame(t) {
      plankFrozen(t);
      const side = t < 0.9 ? "Left" : "Right";
      kneeToElbow(side, smooth(bump(t % 0.9, 0.05, 0.85) * 1.5));
    },
  }),

  "plank-knee-to-elbow": () => ({
    duration: 3.0,
    frame(t) {
      plankFrozen(t);
      const side = t < 1.5 ? "Left" : "Right";
      // Slow and controlled, a short squeeze when the knee arrives.
      kneeToElbow(side, smooth(bump(t % 1.5, 0.1, 1.4) * 1.6));
    },
  }),

  "cross-body-climbers": () => ({
    duration: 1.1,
    frame(t) {
      plankFrozen(t);
      const side = t < 0.55 ? "Left" : "Right";
      kneeToElbow(side, smooth(bump(t % 0.55, 0, 0.55) * 1.4), true);
    },
  }),

  "lunge-alternating": () => bothSides(LUNGE),

  "lunge-curtsy": () =>
    bothSides(LUNGE, (sign) => {
      // The stepping foot crosses behind the standing one.
      const side = sign > 0 ? "Left" : "Right";
      const other = sign > 0 ? "Right" : "Left";
      const foot = world(`${side}Foot`);
      const stand = world(`${other}Foot`);
      const back = smooth((stand.z - foot.z - 10) / 40);
      legIK(side, foot.clone().add(v3(-sign * 34 * back, 0, 8 * back)), world(`${side}Leg`).add(v3(-sign * 20, 0, 0)));
      turnWorld("Hips", Y, -sign * 12 * back);
    }),

  "lunge-lateral": () => ({
    duration: SQUAT_D * 2,
    frame(t) {
      const rep = t < SQUAT_D ? 0 : 1;
      const local = t - rep * SQUAT_D;
      apply(sample(SQUAT, local));
      const low = smooth((88 - world("Hips").y) / 28);
      const s = rep === 0 ? 1 : -1;
      apply(sample(SQUAT, 0));
      const feet = { Left: world("LeftFoot"), Right: world("RightFoot") };
      apply(sample(SQUAT, local));
      shiftBody(v3(s * 34 * low, 6 * low, 4 * low));
      for (const [side, sx] of [["Left", 1], ["Right", -1]]) {
        // The stepping leg reaches wide; the other foot stays and its leg goes long.
        const wide = sx === s ? 46 * low + 8 : 8;
        legIK(side, v3(feet[side].x + sx * wide, feet[side].y, feet[side].z), v3(sx * 90, 50, 40));
      }
    },
  }),

  "jumping-lunge": () => {
    apply(sample(LUNGE, LUNGE_BOTTOM));
    const bottom = rig.capture();
    const other = rig.mirror(bottom);
    return {
      duration: 1.4,
      frame(t) {
        const k = t / 1.4;
        // hold, jump-switch, hold, jump-switch back
        const sw1 = smooth((k - 0.3) / 0.2);
        const sw2 = smooth((k - 0.8) / 0.2);
        const w = sw1 - sw2;
        apply(blend(bottom, other, w));
        shiftBody(v3(0, 34 * (bump(k, 0.27, 0.53) + bump(k, 0.77, 1.03)), 0));
      },
    };
  },

  "split-squat": () => ({
    duration: 1.8,
    frame: (t) => pingPong(LUNGE, LUNGE_BOTTOM, LUNGE_BOTTOM - 0.45, 1.8, t + 0.9),
  }),
  "split-squat-pulse": () => ({
    duration: 1.2,
    frame: (t) => pingPong(LUNGE, LUNGE_BOTTOM, LUNGE_BOTTOM - 0.18, 0.6, t),
  }),

  "bulgarian-split-squat": () => ({
    // Split squat with the back foot up on a couch or chair behind.
    duration: 2.0,
    frame(t) {
      pingPong(LUNGE, LUNGE_BOTTOM, LUNGE_BOTTOM - 0.4, 2.0, t + 1.0);
      const hips = world("Hips");
      shiftBody(v3(0, 4, 6));
      legIK("Left", v3(12, 40, hips.z - 62), v3(12, -40, hips.z - 20));
      turnWorld("LeftFoot", X, -50);
    },
  }),

  "tuck-jump": () => ({
    duration: JS_D,
    frame(t) {
      apply(sample(JS, t));
      const air = smooth((world("Hips").y - STAND_HIPS - 4) / 20);
      if (air <= 0) return;
      const hips = world("Hips");
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const foot = world(`${side}Foot`);
        legIK(side, foot.clone().lerp(v3(s * 12, hips.y - 40, hips.z - 8), air), v3(s * 10, hips.y, hips.z + 80));
      }
    },
  }),

  "pop-squats": () => ({
    duration: JS_D,
    frame(t) {
      apply(sample(JS, t));
      const low = smooth((STAND_HIPS - world("Hips").y - 10) / 25);
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const foot = world(`${side}Foot`);
        legIK(side, foot.clone().add(v3(s * 22 * low, 0, 0)), v3(s * 80, 40, 40));
      }
    },
  }),

  "frog-jump": () => ({
    duration: JS_D,
    frame(t) {
      apply(sample(JS, t));
      const low = smooth((STAND_HIPS - world("Hips").y - 20) / 20);
      shiftBody(v3(0, -10 * low, 0));
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const foot = world(`${side}Foot`);
        legIK(side, foot.clone().add(v3(s * 8 * low, 0, 0)), v3(s * 80, 40, 40));
      }
      if (low > 0) {
        const feet = mid("LeftFoot", "RightFoot");
        for (const [side, s] of [["Left", 1], ["Right", -1]]) {
          const hand = world(`${side}Hand`);
          armIK(side, hand.clone().lerp(v3(s * 9, 4, feet.z + 22), low));
        }
      }
    },
  }),

  "broad-jump": () => ({
    duration: JS_D,
    frame(t) {
      apply(sample(JS, t));
      // Jump forward in the air; the run-time drift fix brings the fighter back to the spot.
      const air = smooth((world("Hips").y - STAND_HIPS) / 25);
      const k = clamp01((t - 0.5) / 0.5);
      shiftBody(v3(0, 0, 45 * smooth(k)));
      const hand = 25 * air;
      for (const side of ["Left", "Right"]) armIK(side, world(`${side}Hand`).add(v3(0, hand, hand)));
    },
  }),

  "seal-jacks": () => ({
    duration: rig.clipDuration("jumping-jacks"),
    frame(t) {
      apply(sample("jumping-jacks", t));
      const spread = clamp01((world("LeftFoot").x - world("RightFoot").x - 30) / 45);
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const sh = world(`${side}Arm`);
        const open = v3(sh.x + s * 62, sh.y - 4, sh.z);
        const clap = v3(s * 4, sh.y - 6, sh.z + 52);
        armIK(side, clap.lerp(open, spread), sh.clone().add(v3(0, -30, 0)));
      }
    },
  }),

  "star-jump": () => ({
    duration: JS_D,
    frame(t) {
      apply(sample(JS, t));
      const air = smooth((world("Hips").y - STAND_HIPS - 2) / 18);
      if (air <= 0) return;
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const sh = world(`${side}Arm`);
        armIK(side, world(`${side}Hand`).lerp(sh.clone().add(v3(s * 50, 45, 6)), air));
        const foot = world(`${side}Foot`);
        legIK(side, foot.clone().add(v3(s * 30 * air, 4 * air, 0)), world(`${side}UpLeg`).add(v3(s * 40, 0, 40)));
      }
    },
  }),

  "butt-kicks": () => ({
    duration: rig.clipDuration("high-knees"),
    frame(t) {
      apply(sample("high-knees", t));
      for (const side of ["Left", "Right"]) {
        const lift = clamp01((world(`${side}Foot`).y - 13) / 37);
        const hip = world(`${side}UpLeg`);
        // Heel comes up behind towards the glutes; the thigh stays under the hips.
        legIK(side, v3(hip.x, 12 + 58 * lift, hip.z - 6 - 30 * lift), v3(hip.x, -60, hip.z + 30));
      }
    },
  }),

  "fast-feet": () => {
    apply(sample(SQUAT, 0));
    const stand = rig.capture();
    const D = rig.clipDuration("high-knees") / 1.7;
    return {
      duration: D,
      frame(t) {
        apply(blend(sample("high-knees", t * 1.7), stand, 0.62));
        shiftBody(v3(0, -6, 0));
        for (const side of ["Left", "Right"]) {
          const foot = world(`${side}Foot`);
          if (foot.y < 11) legIK(side, v3(foot.x, 11, foot.z));
        }
      },
    };
  },

  "single-leg-hops": () => ({
    duration: rig.clipDuration("jump-rope"),
    frame(t) {
      apply(sample("jump-rope", t));
      const hip = world("LeftUpLeg");
      legIK("Left", v3(hip.x, world("RightFoot").y + 26, hip.z - 30), v3(hip.x, -60, hip.z + 30));
    },
  }),

  "skipping-knees": () => {
    const d = rig.clipDuration("high-knees");
    return {
      duration: d,
      frame(t) {
        apply(sample("high-knees", t));
        shiftBody(v3(0, 7 * Math.abs(Math.sin((2 * Math.PI * t) / d)), 0));
      },
    };
  },

  "skater-jump": () => ({
    duration: rig.clipDuration("side-jumps"),
    frame(t) {
      apply(sample("side-jumps", t));
      const hips = world("Hips");
      const lf = world("LeftFoot");
      const rf = world("RightFoot");
      // Land on the outside foot; the other one swings behind it.
      const movingLeft = lf.x - rf.x > 0 ? hips.x < (lf.x + rf.x) / 2 : false;
      const trail = movingLeft ? "Left" : "Right";
      const plant = trail === "Left" ? rf : lf;
      legIK(trail, v3(plant.x + (trail === "Left" ? 6 : -6), plant.y + 22, plant.z - 32), v3(plant.x, -60, plant.z + 30));
    },
  }),

  "lateral-shuffle": () => ({
    duration: rig.clipDuration("side-jumps"),
    frame(t) {
      apply(sample("side-jumps", t));
      const feet = { Left: world("LeftFoot"), Right: world("RightFoot") };
      const rise = Math.max(0, world("Hips").y - STAND_HIPS);
      shiftBody(v3(0, -16 - rise * 0.75, 0));
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        const f = feet[side];
        legIK(side, v3(f.x + s * 8, Math.min(f.y, 16), f.z), v3(s * 60, 40, 60));
      }
    },
  }),

  "squat-thrust": () =>
    timeline([
      { key: "burpee", from: 0.39, to: 1.0 },
      { key: "burpee", from: 2.22, to: 2.87 },
    ], 0.2),
  "half-burpee": () =>
    timeline([
      { key: "burpee", from: 0.39, to: 0.8 },
      { key: "burpee", from: 2.48, to: 2.87 },
    ], 0.15),
  "burpee-tuck-jump": () => ({
    duration: rig.clipDuration("burpee"),
    frame(t) {
      apply(sample("burpee", t));
      const air = smooth((world("Hips").y - STAND_HIPS - 6) / 18);
      if (air <= 0 || t < 1 || t > 2.2) return;
      const hips = world("Hips");
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        legIK(side, world(`${side}Foot`).lerp(v3(s * 12, hips.y - 40, hips.z - 8), air), v3(s * 10, hips.y, hips.z + 80));
      }
    },
  }),
  "burpee-push-up": () =>
    timeline([
      { key: PUSH, from: 0, to: PUSH_D },
      { key: "burpee", from: 0, to: rig.clipDuration("burpee") },
    ], 0.1),
  "fighter-burpee": () =>
    timeline([
      { key: "burpee", from: 0, to: 1.96 },
      { key: "jab", from: 0.15, to: 0.95 },
      { key: "cross", from: 0.2, to: 1.15 },
      { key: "burpee", from: 2.0, to: rig.clipDuration("burpee") },
    ], 0.18),
  "burpee-broad-jump": () => ({
    duration: rig.clipDuration("burpee"),
    frame(t) {
      apply(sample("burpee", t));
      shiftBody(v3(0, 0, 50 * smooth((t - 1.2) / 0.6)));
    },
  }),

  "pike-push-up": () => {
    const AT = 3.0;
    return {
      duration: 1.8,
      frame(t) {
        apply(sample("pike-walk", AT));
        const lh = world("LeftHand");
        const rh = world("RightHand");
        const w = wave(t, 1.8);
        const toes = mid("LeftToeBase", "RightToeBase");
        // Head lowers towards the floor between the hands while the hips stay high.
        tiltBody(toes, X, THREE.MathUtils.degToRad(13 * w));
        if (world("Head").y > 49) tiltBody(toes, X, THREE.MathUtils.degToRad(-26 * w));
        shiftBody(v3(0, 0, -6 * w));
        armIK("Left", lh, world("LeftArm").add(v3(30, 0, 0)));
        armIK("Right", rh, world("RightArm").add(v3(-30, 0, 0)));
      },
    };
  },

  "pike-push-up-elevated": () => {
    const AT = 3.0;
    return {
      duration: 1.8,
      frame(t) {
        apply(sample("pike-walk", AT));
        const lh = world("LeftHand");
        const rh = world("RightHand");
        // Feet up on a chair: turn the body about the hands so the toes rise.
        tiltBody(lh.clone().add(rh).multiplyScalar(0.5), X, THREE.MathUtils.degToRad(-24));
        if (mid("LeftToeBase", "RightToeBase").y < 10) tiltBody(lh.clone().add(rh).multiplyScalar(0.5), X, THREE.MathUtils.degToRad(48));
        const w = wave(t, 1.8);
        const toes = mid("LeftToeBase", "RightToeBase");
        const before = world("Head").y;
        tiltBody(toes, X, THREE.MathUtils.degToRad(11 * w));
        if (world("Head").y > before) tiltBody(toes, X, THREE.MathUtils.degToRad(-22 * w));
        armIK("Left", lh, world("LeftArm").add(v3(30, 0, 0)));
        armIK("Right", rh, world("RightArm").add(v3(-30, 0, 0)));
      },
    };
  },
};
Object.assign(VARIANT_BUILDERS, BODY_BUILDERS);


// ---------------------------------------------------------------------------
// Swooping push-ups, one-leg squats and oblique knees.
// ---------------------------------------------------------------------------

/** Blend through a list of key poses: [{ pose, at }] with `at` in seconds. */
function keyPoses(list, duration) {
  return {
    duration,
    frame(t) {
      let i = 0;
      while (i < list.length - 2 && t > list[i + 1].at) i++;
      const a = list[i];
      const b = list[i + 1];
      const w = smooth((t - a.at) / (b.at - a.at));
      apply(blend(a.pose, b.pose, w));
    },
  };
}
function swoopPoses() {
  apply(sample("pike-walk", 3.0));
  const pikeToes = mid("LeftToeBase", "RightToeBase");
  const pike = rig.capture();
  apply(sample(PUSH, 0.08));
  const toes = mid("LeftToeBase", "RightToeBase");
  shiftBody(v3(pikeToes.x - toes.x, 0, pikeToes.z - toes.z));
  // Chest skims the floor, low and forward.
  const bottom = rig.capture();
  apply(sample(PUSH, PUSH_TOP));
  shiftBody(v3(pikeToes.x - toes.x, 0, pikeToes.z - toes.z));
  // Cobra: arms long, hips sink towards the floor, chest up and back arched.
  tiltBody(mid("LeftHand", "RightHand"), X, THREE.MathUtils.degToRad(9));
  bend("Spine", -14);
  bend("Spine1", -10);
  bend("Neck", -12);
  const cobra = rig.capture();
  return { pike, bottom, cobra };
}

const MORE_BODY_BUILDERS = {
  "hindu-push-up": () => {
    const { pike, bottom, cobra } = swoopPoses();
    // Swoop down and forward into the cobra, then push the hips straight back to the pike.
    return keyPoses([
      { pose: pike, at: 0 },
      { pose: bottom, at: 0.9 },
      { pose: cobra, at: 1.6 },
      { pose: cobra, at: 1.9 },
      { pose: pike, at: 2.8 },
    ], 2.8);
  },
  "dive-bomber-push-up": () => {
    const { pike, bottom, cobra } = swoopPoses();
    // Swoop down into the cobra, then reverse the same path back to the pike.
    return keyPoses([
      { pose: pike, at: 0 },
      { pose: bottom, at: 0.9 },
      { pose: cobra, at: 1.6 },
      { pose: bottom, at: 2.3 },
      { pose: pike, at: 3.2 },
    ], 3.2);
  },

  "shrimp-squat": () => ({
    // One-leg squat with the free foot held behind in the same-side hand.
    duration: rig.clipDuration("pistol-squat"),
    frame(t) {
      apply(sample("pistol-squat", t));
      const free = world("LeftFoot").y > world("RightFoot").y + 4 ? "Left" : world("RightFoot").y > world("LeftFoot").y + 4 ? "Right" : null;
      if (!free) return;
      const s = free === "Left" ? 1 : -1;
      const hip = world(`${free}UpLeg`);
      const lift = clamp01((world(`${free}Foot`).y - 14) / 8);
      const foot = world(`${free}Foot`);
      const behind = v3(hip.x, Math.max(16, hip.y - 30), hip.z - 32);
      legIK(free, foot.clone().lerp(behind, lift), v3(hip.x, -60, hip.z + 30));
      const heel = world(`${free}Foot`).add(v3(s * 4, 4, -4));
      armIK(free, world(`${free}Hand`).lerp(heel, lift), world(`${free}Arm`).add(v3(s * 30, 0, -10)));
    },
  }),

  "skater-squat": () => ({
    // One-leg squat with the free knee bent behind, hovering, arms forward for balance.
    duration: rig.clipDuration("pistol-squat"),
    frame(t) {
      apply(sample("pistol-squat", t));
      const free = world("LeftFoot").y > world("RightFoot").y + 4 ? "Left" : world("RightFoot").y > world("LeftFoot").y + 4 ? "Right" : null;
      if (!free) return;
      const hip = world(`${free}UpLeg`);
      const lift = clamp01((world(`${free}Foot`).y - 14) / 8);
      const foot = world(`${free}Foot`);
      legIK(free, foot.clone().lerp(v3(hip.x, Math.max(14, hip.y - 52), hip.z - 40), lift), v3(hip.x, -60, hip.z + 40));
    },
  }),

  "oblique-knees": () =>
    bothSides("knee", () => {
      // Hands behind the head; the knee comes up and out to the side towards the elbow.
      const head = world("Head");
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        armIK(side, head.clone().add(v3(s * 8, 2, -12)), world(`${side}Arm`).add(v3(s * 40, 10, 0)));
      }
      for (const side of ["Left", "Right"]) {
        const knee = world(`${side}Leg`);
        const lift = clamp01((knee.y - world("Hips").y + 30) / 30);
        if (lift > 0.2) turnWorld(`${side}UpLeg`, Z, (side === "Left" ? -1 : 1) * 35 * lift);
      }
    }),
};
Object.assign(VARIANT_BUILDERS, MORE_BODY_BUILDERS);


// ---------------------------------------------------------------------------
// Drills that used to share a Move Lab technique's clip, and the last two shared exercises.
// ---------------------------------------------------------------------------

/** The clip on one side, then mirrored on the other, each sped up by `speed`. */
function bothSidesFaster(key, speed) {
  const d = rig.clipDuration(key) / speed;
  return {
    duration: d * 2,
    frame(t) {
      const second = t >= d;
      const pose = sample(key, (second ? t - d : t) * speed);
      apply(second ? rig.mirror(pose) : pose);
    },
  };
}

const DRILL_BUILDERS = {
  "slip-bob-pivot": () =>
    timeline([
      { key: "slip-right", from: 0.1, to: rig.clipDuration("slip-right") - 0.2 },
      { key: "weave", from: 0.1, to: rig.clipDuration("weave") - 0.2 },
      { key: "pivot-step", from: 0.1, to: rig.clipDuration("pivot-step") - 0.2 },
      { key: "lean-off-line", from: 0.1, to: rig.clipDuration("lean-off-line") - 0.2 },
    ], 0.2),
  "roundhouse-reps": () => bothSides("roundhouse"),
  "low-kick-reps": () => bothSides("low-kick"),
  "side-kick-reps": () => bothSides("side-kick"),
  "switch-kick-burnout": () => speedUp("switch-kick", 1.3),
  "weave-twists": () => bothSides("weave"),
  "knee-drill": () => bothSidesFaster("knee", 1.3),

  "boxer-shuffle": () => {
    // Bounce in the stance with small quick shuffles side to side.
    const d = rig.clipDuration("guard") / 1.3;
    return {
      duration: d,
      frame(t) {
        apply(sample("guard", t * 1.3));
        const feet = { Left: world("LeftFoot"), Right: world("RightFoot") };
        const sway = 9 * Math.sin((2 * Math.PI * t) / d);
        shiftBody(v3(sway, 0, 0));
        for (const [side, lag] of [["Left", 0.6], ["Right", 0.6]]) {
          const f = feet[side];
          legIK(side, v3(f.x + sway * lag, f.y, f.z));
        }
      },
    };
  },

  "ski-jumps": () => {
    const d = rig.clipDuration("side-jumps") / 1.25;
    return {
      duration: d,
      frame(t) {
        apply(sample("side-jumps", t * 1.25));
        // Feet stay together, as if jumping over a line.
        const c = mid("LeftFoot", "RightFoot");
        for (const [side, s] of [["Left", 1], ["Right", -1]]) {
          const f = world(`${side}Foot`);
          legIK(side, v3(c.x + s * 7, f.y, f.z), world(`${side}UpLeg`).add(v3(0, 0, 60)));
        }
      },
    };
  },

  "cross-crunch": () => ({
    // Knees bent, feet flat; one shoulder at a time curls up towards the opposite knee.
    duration: 2.0,
    frame(t) {
      const k = (t % 1.0) / 1.0;
      const w = bump(k, 0, 1);
      lying(0.05 + 0.25 * w);
      const s = t < 1.0 ? 1 : -1;
      turnWorld("Spine1", Z, s * 16 * w);
      turnWorld("Spine2", Z, s * 12 * w);
      const head = world("Head");
      for (const [side, sx] of [["Left", 1], ["Right", -1]]) {
        armIK(side, head.clone().add(v3(sx * 9, 2, -2)), world(`${side}Arm`).add(v3(sx * 40, 10, 0)));
      }
    },
  }),
};
Object.assign(VARIANT_BUILDERS, DRILL_BUILDERS);

// ---------------------------------------------------------------------------
// Back exercises: lying face down (head towards +z), plus a standing hip hinge.
// ---------------------------------------------------------------------------

const PRONE_HIPS = 11;
/**
 * Lying face down, the chest lifted `chest` degrees and each straight leg lifted by its own amount
 * (degrees). Built from the bottom of the push-up; the hips stay on the floor.
 */
function prone(chest, leftLeg = 0, rightLeg = leftLeg) {
  apply(sample(PUSH, 0));
  // Level the body: hips and chest at the same height.
  const hips = world("Hips");
  const chestAt = world("Spine2");
  tiltBody(hips, X, Math.atan2(chestAt.y - hips.y, chestAt.z - hips.z));
  shiftBody(v3(0, PRONE_HIPS - hips.y, 0));
  for (const spine of ["Spine", "Spine1", "Spine2"]) turnWorld(spine, X, -chest / 3);
  for (const [side, s, deg] of [["Left", 1, leftLeg], ["Right", -1, rightLeg]]) {
    const hip = world(`${side}UpLeg`);
    const r = THREE.MathUtils.degToRad(deg);
    const foot = v3(s * 11, hip.y - 1 + Math.sin(r) * LEG_LEN, hip.z - Math.cos(r) * LEG_LEN);
    legIK(side, foot, hip.clone().add(v3(0, -60, -30)));
    turnWorld(`${side}Foot`, X, 62); // toes point away, not tucked under
  }
}
/**
 * A straight-ish arm in the floor plane: `angle` 0 = overhead, 90 = out to the side, 180 = by the
 * hips. `lift` raises the hand above the shoulder, `reach` is the distance from shoulder to hand.
 */
function proneArm(side, angle, lift, reach = 52) {
  const s = side === "Left" ? 1 : -1;
  const sh = world(`${side}Arm`);
  const r = THREE.MathUtils.degToRad(angle);
  const hand = sh.clone().add(v3(s * Math.sin(r) * reach, lift, Math.cos(r) * reach));
  hand.y = Math.max(hand.y, 4);
  // Elbows bend outwards and a little up, never through the floor.
  armIK(side, hand, sh.clone().add(v3(s * 40, 14, -10)));
}
const SIDES = ["Left", "Right"];

const BACK_BUILDERS = {
  "superman-hold": () => ({
    duration: HOLD_D,
    frame(t) {
      const breath = Math.sin((2 * Math.PI * t) / HOLD_D);
      prone(24 + breath, 13 + breath);
      for (const side of SIDES) proneArm(side, 8, 6);
    },
  }),

  "superman-pull": () => ({
    // Chest stays up; the elbows pull from overhead down to the ribs, like a pull-up.
    duration: 2.2,
    frame(t) {
      const w = wave(t, 2.2);
      prone(22 + 4 * w, 9);
      for (const side of SIDES) proneArm(side, 8 + 62 * w, 5, 52 - 24 * w);
    },
  }),

  "reverse-snow-angel": () => ({
    // Straight arms sweep from overhead to the hips and back, hands off the floor.
    duration: 3.0,
    frame(t) {
      const w = wave(t, 3.0);
      prone(18, 3);
      for (const side of SIDES) proneArm(side, 10 + 155 * w, 4);
    },
  }),

  "prone-y-t-raise": () => ({
    // One raise with the arms in a Y, one with the arms in a T.
    duration: 3.2,
    frame(t) {
      const rep = t < 1.6 ? 0 : 1;
      const w = bump(t % 1.6, 0.1, 1.5);
      const toT = smooth((t - 1.4) / 0.4) * (1 - smooth((t - 2.9) / 0.3));
      prone(8 + 10 * w, 2);
      for (const side of SIDES) proneArm(side, 35 + 55 * toT, -8 + (rep ? 18 : 20) * w);
    },
  }),

  "prone-one-two": () => ({
    // Chest up, guard by the chin, then punch forward: left, right.
    duration: 1.4,
    frame(t) {
      prone(24, 7);
      for (const side of SIDES) {
        const start = side === "Left" ? 0 : 0.7;
        const w = smooth(bump(t - start, 0.05, 0.65) * 1.3);
        proneArm(side, 38 - 34 * w, 2 + 3 * w, 24 + 29 * w);
      }
    },
  }),

  swimmers: () => ({
    // Opposite arm and leg lift, then switch, without a stop.
    duration: 1.4,
    frame(t) {
      const w = wave(t, 1.4);
      prone(17, 4 + 13 * w, 17 - 13 * w);
      proneArm("Left", 8, -4 + 20 * (1 - w));
      proneArm("Right", 8, -4 + 20 * w);
    },
  }),

  "good-morning": () => ({
    // Hands behind the head, soft knees, flat back: the hips push back and the chest comes forward.
    duration: 2.6,
    frame(t) {
      apply(sample(SQUAT, 0));
      const feet = { Left: world("LeftFoot"), Right: world("RightFoot") };
      const w = wave(t, 2.6);
      tiltBody(world("Hips"), X, THREE.MathUtils.degToRad(68 * w));
      shiftBody(v3(0, -4 - 5 * w, -20 * w));
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        legIK(side, feet[side], v3(feet[side].x + s * 4, 45, feet[side].z + 60));
        turnWorld(`${side}Foot`, X, -68 * w); // the feet stay flat while the body tips
      }
      const up = world("Head").sub(world("Neck")).normalize();
      const front = v3(0, -Math.sin(THREE.MathUtils.degToRad(68 * w)), Math.cos(THREE.MathUtils.degToRad(68 * w)));
      const behindHead = world("Head").addScaledVector(up, 5).addScaledVector(front, -9);
      for (const [side, s] of [["Left", 1], ["Right", -1]]) {
        armIK(side, behindHead.clone().add(v3(s * 8, 0, 0)), world(`${side}Arm`).add(v3(s * 40, 0, 0)).addScaledVector(up, 15));
      }
    },
  }),

  "superman-rocks": () => ({
    // The arched body rocks from the chest to the thighs like a boat.
    duration: 1.4,
    frame(t) {
      prone(26, 17);
      for (const side of SIDES) proneArm(side, 8, 8);
      const deg = 9 * Math.sin((2 * Math.PI * t) / 1.4);
      tiltBody(v3(0, 0, world("Hips").z), X, THREE.MathUtils.degToRad(deg));
    },
  }),
};
Object.assign(VARIANT_BUILDERS, BACK_BUILDERS);

// ---------------------------------------------------------------------------

const packed = JSON.parse(readFileSync(CLIPS_FILE, "utf8"));
const only = process.argv.slice(3);
for (const [key, build] of Object.entries(VARIANT_BUILDERS)) {
  if (only.length && !only.includes(key)) continue;
  const { duration, frame } = build();
  packed.clips[key] = rig.bake(key, duration, frame);
  console.log(`built ${key} (${duration.toFixed(2)} s)`);
}
writeFileSync(CLIPS_FILE, JSON.stringify(packed));
