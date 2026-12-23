import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Every exercise must point at a clip that is in the packed clips file, and the push-up variations
// must each have their own clip (they used to all play the same one).

const exercises = JSON.parse(readFileSync("src/data/exercises.json", "utf8")) as Array<{ id: string; name: string; animKey: string }>;
const clips = JSON.parse(readFileSync("public/models/fighter/clips.json", "utf8")).clips as Record<
  string,
  { duration: number; tracks: Array<{ name: string; times: number[]; values: number[] }> }
>;
const manifest = readFileSync("src/lib/fighterAnimationManifest.ts", "utf8");

test("every exercise has a clip in clips.json and the manifest", () => {
  for (const exercise of exercises) {
    assert.ok(clips[exercise.animKey], `${exercise.name}: no clip "${exercise.animKey}" in clips.json`);
    assert.ok(manifest.includes(`"${exercise.animKey}"`) || manifest.includes(`${exercise.animKey}:`), `${exercise.name}: "${exercise.animKey}" missing from the manifest`);
  }
});

test("push-up variations each have their own animation", () => {
  const pushUps = exercises.filter((e) => /push-up/i.test(e.name));
  const keys = pushUps.map((e) => e.animKey);
  assert.ok(pushUps.length >= 14);
  assert.equal(new Set(keys).size, keys.length, `shared: ${keys.filter((k, i) => keys.indexOf(k) !== i).join(", ")}`);
});

test("no two exercises share an animation", () => {
  const byKey = new Map<string, string[]>();
  for (const e of exercises) byKey.set(e.animKey, [...(byKey.get(e.animKey) ?? []), e.name]);
  const shared = [...byKey.values()].filter((names) => names.length > 1);
  assert.equal(shared.length, 0, `shared clips: ${shared.map((n) => n.join(" + ")).join("; ")}`);
});

test("no two entries in the Move & Combo Lab play the same animation", () => {
  // The lab lists the techniques from kickboxingData plus every exercise it doesn't already cover.
  const data = readFileSync("src/lib/kickboxingData.ts", "utf8");
  const movesPart = data.slice(0, data.indexOf("\n};\n"));
  const moves = [...movesPart.matchAll(/name: "([^"]+)",[\s\S]*?animKey: "([^"]+)"/g)].map((m) => ({ name: m[1], animKey: m[2] }));
  assert.ok(moves.length >= 20);
  const fighter = readFileSync("src/lib/fighterExercises.ts", "utf8");
  const hidden = JSON.parse(/EXERCISES_ALREADY_IN_MOVES = (\[[^\]]*\])/.exec(fighter)![1]) as string[];
  const lab = [...moves, ...exercises.filter((e) => !hidden.includes(e.id))];
  const byKey = new Map<string, string[]>();
  for (const e of lab) byKey.set(e.animKey, [...(byKey.get(e.animKey) ?? []), e.name]);
  const shared = [...byKey.values()].filter((names) => names.length > 1);
  assert.equal(shared.length, 0, `shared in the lab: ${shared.map((n) => n.join(" + ")).join("; ")}`);
});

test("built clips are well formed", () => {
  const variantKeys = [...manifest.matchAll(/^ {2}"([a-z0-9-]+)": \{ from: "/gm)].map((m) => m[1]);
  assert.ok(variantKeys.length > 80);
  for (const key of variantKeys) {
    const clip = clips[key];
    assert.ok(clip, `no built clip "${key}"`);
    assert.ok(clip.duration > 0.3, `${key} is too short`);
    for (const track of clip.tracks) {
      const size = track.name.endsWith(".position") ? 3 : 4;
      assert.equal(track.values.length, track.times.length * size, `${key} ${track.name}`);
      assert.ok(track.values.every(Number.isFinite), `${key} ${track.name} has a bad number`);
    }
  }
});
