// Packs the Mixamo FBX move clips into one compact JSON file the browser loads in a single request.
//
// Usage:
//   node scripts/build-fighter-clips.mjs <fbx-folder> [more-fbx-folders...] [output.json]
// Example:
//   node scripts/build-fighter-clips.mjs "C:/Users/me/Downloads/animations" "C:/Users/me/Downloads/animations/exercises"
// The output defaults to public/models/fighter/clips.json.
//
// Each <move>.fbx becomes the clip for pose key "<move>" (e.g. jab.fbx -> "jab").
// Keyframes that change nothing are dropped and values are rounded (rotations 3 dp, positions 2 dp),
// which keeps the motion visually identical while making the file far smaller.

import { readFileSync, readdirSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

const ROTATION_DECIMALS = 3;
const POSITION_DECIMALS = 2;
const CLIPS_FORMAT_VERSION = 1;

const DEFAULT_OUTPUT_FILE = "public/models/fighter/clips.json";
const args = process.argv.slice(2);
const outputFile = args.find((arg) => arg.toLowerCase().endsWith(".json")) ?? DEFAULT_OUTPUT_FILE;
const inputDirs = args.filter((arg) => !arg.toLowerCase().endsWith(".json"));
if (inputDirs.length === 0) {
  console.error("Usage: node scripts/build-fighter-clips.mjs <fbx-folder> [more-fbx-folders...] [output.json]");
  process.exit(1);
}

// FBXLoader warns about missing textures in animation-only files; those warnings are noise here.
console.warn = () => {};

// FBXLoader decides where the file ends by guessing the footer size. Some valid Mixamo exports have
// a few extra footer padding bytes, the guess misses, and it reads garbage ("Unknown property type").
// Cutting the file right after the last top-level node makes the guess land correctly.
const FBX_HEADER_BYTES = 27;
const FBX_64BIT_VERSION = 7500;
const FBX_FOOTER_GUESS_BYTES = 176;

function trimFbxFooter(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const version = view.getUint32(23, true);
  const is64Bit = version >= FBX_64BIT_VERSION;
  let offset = FBX_HEADER_BYTES;
  while (offset < arrayBuffer.byteLength) {
    const nodeEnd = is64Bit ? Number(view.getBigUint64(offset, true)) : view.getUint32(offset, true);
    if (nodeEnd === 0) break; // null record = end of the node list
    offset = nodeEnd;
  }
  return arrayBuffer.slice(0, offset + FBX_FOOTER_GUESS_BYTES);
}

function parseFbxGroup(arrayBuffer) {
  try {
    return new FBXLoader().parse(arrayBuffer, "");
  } catch {
    return new FBXLoader().parse(trimFbxFooter(arrayBuffer), "");
  }
}

function loadClip(filePath) {
  const fileBuffer = readFileSync(filePath);
  const arrayBuffer = fileBuffer.buffer.slice(fileBuffer.byteOffset, fileBuffer.byteOffset + fileBuffer.byteLength);
  const group = parseFbxGroup(arrayBuffer);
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

const clipFiles = inputDirs.flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith(".fbx"))
    .sort()
    .map((name) => ({ fileName: name, filePath: path.join(dir, name) }))
);
const clips = {};
let sourceBytes = 0;

for (const { fileName, filePath } of clipFiles) {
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
