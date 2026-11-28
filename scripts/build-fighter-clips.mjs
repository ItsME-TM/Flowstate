// Packs the Mixamo FBX move clips into one compact JSON file the browser loads in a single request.
//
// Usage:
//   node scripts/build-fighter-clips.mjs <folder-with-fbx-clips> [output-file]
// Example:
//   node scripts/build-fighter-clips.mjs "C:/Users/me/Downloads/animations" public/models/fighter/clips.json
//
// Each <move>.fbx becomes the clip for pose key "<move>" (e.g. jab.fbx -> "jab").
// Keyframes that change nothing are dropped and values are rounded (rotations 4 dp, positions 2 dp),
// which keeps the motion visually identical while making the file far smaller.

import { readFileSync, readdirSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

const ROTATION_DECIMALS = 4;
const POSITION_DECIMALS = 2;
const CLIPS_FORMAT_VERSION = 1;

const [inputDir, outputFile = "public/models/fighter/clips.json"] = process.argv.slice(2);
if (!inputDir) {
  console.error("Usage: node scripts/build-fighter-clips.mjs <folder-with-fbx-clips> [output-file]");
  process.exit(1);
}

// FBXLoader warns about missing textures in animation-only files; those warnings are noise here.
console.warn = () => {};

function loadClip(filePath) {
  const fileBuffer = readFileSync(filePath);
  const arrayBuffer = fileBuffer.buffer.slice(fileBuffer.byteOffset, fileBuffer.byteOffset + fileBuffer.byteLength);
  const group = new FBXLoader().parse(arrayBuffer, "");
  return group.animations.find((clip) => clip.tracks.length > 0) ?? null;
}

function roundValues(values, decimals) {
  const factor = 10 ** decimals;
  return values.map((value) => Math.round(value * factor) / factor);
}

function compactClip(clip) {
  clip.optimize();
  const json = THREE.AnimationClip.toJSON(clip);
  for (const track of json.tracks) {
    const isPosition = track.name.endsWith(".position");
    track.times = roundValues(track.times, 4);
    track.values = roundValues(track.values, isPosition ? POSITION_DECIMALS : ROTATION_DECIMALS);
  }
  // Scale tracks never change on Mixamo rigs; dropping them saves space and avoids drift.
  json.tracks = json.tracks.filter((track) => !track.name.endsWith(".scale"));
  return json;
}

const clipFiles = readdirSync(inputDir).filter((name) => name.toLowerCase().endsWith(".fbx")).sort();
const clips = {};
let sourceBytes = 0;

for (const fileName of clipFiles) {
  const filePath = path.join(inputDir, fileName);
  const poseKey = path.basename(fileName, path.extname(fileName));
  const clip = loadClip(filePath);
  if (!clip) {
    console.log(`skip ${fileName}: no animation`);
    continue;
  }
  clip.name = poseKey;
  clips[poseKey] = compactClip(clip);
  sourceBytes += statSync(filePath).size;
}

const output = JSON.stringify({ version: CLIPS_FORMAT_VERSION, clips });
writeFileSync(outputFile, output);
const outputKb = Math.round(output.length / 1024);
console.log(`Packed ${Object.keys(clips).length} clips: ${Math.round(sourceBytes / 1024)} KB of FBX -> ${outputKb} KB JSON (${outputFile})`);
