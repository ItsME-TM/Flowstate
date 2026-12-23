// Shared rig helpers for scripts/build-exercise-variants.mjs: loads the fighter skeleton in Node,
// samples the packed mocap clips, and edits poses (blend, whole-body tilt, two-bone IK, extra bends).
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

console.warn = () => {};

export function loadRig(characterFile, clipsFile) {
  const buf = readFileSync(characterFile);
  const model = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "");
  const packed = JSON.parse(readFileSync(clipsFile, "utf8"));
  const bones = {};
  // Some FBX exports repeat a bone's name on an empty child; the animation drives the first one.
  model.traverse((o) => {
    const name = o.name.replace(/^mixamorig\d*[:_]?/, "");
    if (o.isBone && !bones[name]) bones[name] = o;
  });
  const hips = bones.Hips;
  const restPose = capture();

  function capture() {
    const pose = {};
    for (const [name, bone] of Object.entries(bones)) pose[name] = { q: bone.quaternion.clone(), p: bone.position.clone() };
    return pose;
  }
  function apply(pose) {
    for (const [name, bone] of Object.entries(bones)) {
      const s = pose[name];
      if (!s) continue;
      bone.quaternion.copy(s.q);
      bone.position.copy(s.p);
    }
    model.updateMatrixWorld(true);
  }
  function clipDuration(key) {
    const c = packed.clips[key];
    if (!c) throw new Error(`No clip "${key}" in ${clipsFile}`);
    return c.duration;
  }
  /** Pose of a base clip at time t (wrapped into the clip). Tracks are read directly, no mixer. */
  const parsedClips = new Map();
  function sample(key, t) {
    let entry = parsedClips.get(key);
    if (!entry) {
      if (!packed.clips[key]) throw new Error(`No clip "${key}"`);
      const clip = THREE.AnimationClip.parse(packed.clips[key]);
      entry = {
        clip,
        tracks: clip.tracks.map((track) => {
          const [boneName, prop] = track.name.replace(/^mixamorig/, "").split(".");
          return { bone: bones[boneName], prop, interp: track.createInterpolant() };
        }),
      };
      parsedClips.set(key, entry);
    }
    const d = entry.clip.duration;
    const tt = Math.min(((t % d) + d) % d, d);
    apply(restPose);
    for (const { bone, prop, interp } of entry.tracks) {
      if (!bone) continue;
      const v = interp.evaluate(tt);
      if (prop === "quaternion") bone.quaternion.set(v[0], v[1], v[2], v[3]).normalize();
      else if (prop === "position") bone.position.set(v[0], v[1], v[2]);
    }
    model.updateMatrixWorld(true);
    return capture();
  }
  function blend(a, b, w) {
    const out = {};
    for (const name of Object.keys(a)) {
      out[name] = { q: a[name].q.clone().slerp(b[name].q, w), p: a[name].p.clone().lerp(b[name].p, w) };
    }
    return out;
  }
  /** The same pose with left and right swapped (mirrored across the body's middle). */
  function mirror(pose) {
    const out = {};
    for (const name of Object.keys(pose)) {
      const other = name.startsWith("Left") ? "Right" + name.slice(4) : name.startsWith("Right") ? "Left" + name.slice(5) : name;
      const src = pose[other] ?? pose[name];
      out[name] = {
        q: new THREE.Quaternion(src.q.x, -src.q.y, -src.q.z, src.q.w),
        p: new THREE.Vector3(name === "Hips" ? -src.p.x : src.p.x, src.p.y, src.p.z),
      };
      if (name !== "Hips") out[name].p.copy(pose[name].p);
    }
    return out;
  }
  function world(name) {
    return bones[name].getWorldPosition(new THREE.Vector3());
  }
  function worldQuat(name) {
    return bones[name].getWorldQuaternion(new THREE.Quaternion());
  }
  /** Set a bone's world rotation, keeping its parent as it is. */
  function setWorldQuat(name, q) {
    const bone = bones[name];
    const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parentQ.invert().multiply(q));
    bone.updateMatrixWorld(true);
  }
  /** Rotate a bone (in world space) so that `child` moves from where it is towards `target`. */
  function aim(name, childName, target) {
    const from = world(childName).sub(world(name));
    const to = target.clone().sub(world(name));
    if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
    const r = new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
    setWorldQuat(name, r.multiply(worldQuat(name)));
  }
  /**
   * Two-bone IK (arm or leg) so the end bone reaches `target`. The middle joint keeps bending
   * towards where it pointed before (or towards `pole` when given). The end bone keeps its world rotation.
   */
  function twoBoneIK(upper, middle, end, target, pole) {
    const endQ = worldQuat(end);
    const A = world(upper);
    const B = world(middle);
    const C = world(end);
    const a = A.distanceTo(B);
    const b = B.distanceTo(C);
    const toT = target.clone().sub(A);
    const c = Math.min(Math.max(toT.length(), Math.abs(a - b) + 1e-3), a + b - 1e-3);
    const dir = toT.normalize();
    const bendRef = (pole ? pole.clone() : B.clone()).sub(A);
    const perp = bendRef.sub(dir.clone().multiplyScalar(bendRef.dot(dir)));
    if (perp.lengthSq() < 1e-8) perp.set(0, 1, 0);
    perp.normalize();
    const cosA = (a * a + c * c - b * b) / (2 * a * c);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const elbow = A.clone().add(dir.clone().multiplyScalar(a * cosA)).add(perp.multiplyScalar(a * sinA));
    aim(upper, middle, elbow);
    aim(middle, end, A.clone().add(dir.clone().multiplyScalar(c)));
    setWorldQuat(end, endQ);
  }
  function armIK(side, target, pole) {
    twoBoneIK(`${side}Arm`, `${side}ForeArm`, `${side}Hand`, target, pole);
  }
  function legIK(side, target, pole) {
    twoBoneIK(`${side}UpLeg`, `${side}Leg`, `${side}Foot`, target, pole);
  }
  /** Turn the whole body by `angle` (radians) about `axis` through the world point `pivot`. */
  function tiltBody(pivot, axis, angle) {
    const r = new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), angle);
    const hw = new THREE.Matrix4().copy(hips.matrixWorld);
    const T = new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z);
    const Ti = new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z);
    const R = new THREE.Matrix4().makeRotationFromQuaternion(r);
    const next = T.multiply(R).multiply(Ti).multiply(hw);
    const local = new THREE.Matrix4().copy(hips.parent.matrixWorld).invert().multiply(next);
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    local.decompose(p, q, s);
    hips.position.copy(p);
    hips.quaternion.copy(q);
    model.updateMatrixWorld(true);
  }
  /** Move the whole body by a world offset. */
  function shiftBody(offset) {
    const w = world("Hips").add(offset);
    const local = hips.parent.worldToLocal(w);
    hips.position.copy(local);
    model.updateMatrixWorld(true);
  }
  /** Extra local rotation on a bone, in degrees about its own x/y/z axes. */
  function bend(name, x = 0, y = 0, z = 0) {
    const e = new THREE.Euler(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z));
    bones[name].quaternion.multiply(new THREE.Quaternion().setFromEuler(e));
    model.updateMatrixWorld(true);
  }
  /** Extra rotation on a bone about a world axis (degrees). */
  function turnWorld(name, axis, degrees) {
    const r = new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), THREE.MathUtils.degToRad(degrees));
    setWorldQuat(name, r.multiply(worldQuat(name)));
    model.updateMatrixWorld(true);
  }
  /** World height of the floor under the model, so props and checks can use it. */
  const trackNames = packed.clips["push-up"].tracks.map((t) => t.name);

  /**
   * Drops keyframes that a straight blend between their neighbours already reproduces (within a
   * rounding step), so the packed file stays small. Rotations: 0.006, positions: 0.25 units.
   */
  function thinTrack(name, times, values) {
    const isPos = name.endsWith("position");
    const n = isPos ? 3 : 4;
    const tol = isPos ? 0.25 : 0.006;
    const count = times.length;
    const keep = [0];
    let last = 0;
    for (let i = 1; i < count - 1; i++) {
      // Can every key between `last` and i + 1 be rebuilt from those two?
      let ok = true;
      for (let j = last + 1; j <= i && ok; j++) {
        const f = (times[j] - times[last]) / (times[i + 1] - times[last]);
        for (let c = 0; c < n; c++) {
          const v = values[last * n + c] + (values[(i + 1) * n + c] - values[last * n + c]) * f;
          if (Math.abs(v - values[j * n + c]) > tol) {
            ok = false;
            break;
          }
        }
      }
      if (!ok) {
        keep.push(i);
        last = i;
      }
    }
    keep.push(count - 1);
    const outTimes = keep.map((i) => times[i]);
    const outValues = keep.flatMap((i) => values.slice(i * n, i * n + n));
    return { name, times: outTimes, values: outValues, type: isPos ? "vector" : "quaternion" };
  }

  /** Bake a variant: frame(t) must leave the rig posed for output time t. */
  function bake(key, duration, frame, fps = 30) {
    const frames = Math.max(2, Math.round(duration * fps));
    const times = [];
    const values = new Map(trackNames.map((n) => [n, []]));
    for (let i = 0; i <= frames; i++) {
      const t = (duration * i) / frames;
      frame(t);
      model.updateMatrixWorld(true);
      times.push(Math.round(t * 10000) / 10000);
      for (const name of trackNames) {
        const [boneName, prop] = name.replace(/^mixamorig/, "").split(".");
        const bone = bones[boneName];
        const v = prop === "position" ? bone.position.toArray().map((x) => Math.round(x * 100) / 100) : bone.quaternion.toArray().map((x) => Math.round(x * 1000) / 1000);
        values.get(name).push(...v);
      }
    }
    return {
      name: key,
      duration: Math.round(duration * 10000) / 10000,
      tracks: trackNames.map((name) => thinTrack(name, times, values.get(name))),
      uuid: `variant-${key}`,
      blendMode: 2500,
    };
  }

  return { model, bones, packed, sample, apply, blend, mirror, capture, world, worldQuat, setWorldQuat, armIK, legIK, tiltBody, shiftBody, bend, turnWorld, clipDuration, bake, restPose };
}

export { THREE };
