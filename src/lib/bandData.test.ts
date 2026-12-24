import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAmount, parseTime, readBandData } from "./bandData.ts";

const RUN = "2026-12-24T18:00:00+05:30|2026-12-24T18:31:00+05:30|Outdoor Run|301.4 kcal|HUAWEI Health";
const day = (body: object) => readBandData(body)?.days[0];

test("reads a time with the day it was on the phone", () => {
  assert.deepEqual(parseTime("2026-12-24T01:05:00+05:30"), { ms: Date.parse("2026-12-23T19:35:00Z"), day: "2026-12-24", hour: 1 });
  assert.equal(parseTime("2026-12-24T18:05:00+0530")?.ms, Date.parse("2026-12-24T12:35:00Z"));
  assert.equal(parseTime("2026-12-24T12:35:00Z")?.day, "2026-12-24");
  for (const bad of [undefined, "", "24 Dec 2026 at 18:05", "2026-12-24", "2026-12-24T18:05:00", "2026-13-40T18:05:00Z"]) assert.equal(parseTime(bad), null);
});

test("reads numbers the way a phone writes them", () => {
  assert.equal(parseAmount("1,234.5"), 1234.5);
  assert.equal(parseAmount("12,345 count"), 12345);
  assert.equal(parseAmount("61,5"), 61.5);
  for (const bad of [undefined, "", "none", "-5", "999999999"]) assert.equal(parseAmount(bad), null);
});

test("reads workouts", () => {
  const run = { start: "2026-12-24T12:30:00.000Z", end: "2026-12-24T13:01:00.000Z", name: "Outdoor Run", minutes: 31, kcal: 301 };
  assert.deepEqual(readBandData({ workouts: RUN }), { workouts: [run], days: [], otherSource: 0, unreadable: 0 });
  // As a list, with capitals, twice, in kilojoules, or with how long it took instead of the end.
  assert.deepEqual(readBandData({ " Workouts": [RUN, RUN] })?.workouts, [run]);
  assert.equal(readBandData({ workouts: RUN.replace("301.4 kcal", "1,255 kJ") })?.workouts[0].kcal, 300);
  assert.deepEqual(readBandData({ workouts: RUN.replace("2026-12-24T18:31:00+05:30", "0:31:00") })?.workouts, [run]);
});

test("a workout without calories or a type still counts", () => {
  for (const kcal of ["", "0 kcal"]) {
    const got = readBandData({ workouts: `2026-12-24T18:00:00+05:30 | 2026-12-24T18:31:00+05:30 | | ${kcal} | Huawei Health` });
    assert.equal(got?.workouts[0].kcal, null);
    assert.equal(got?.workouts[0].name, "Workout");
  }
});

test("leaves out workouts from other apps and impossible lines", () => {
  const got = readBandData({ workouts: [RUN, RUN.replace("HUAWEI Health", "Strava"), RUN.replace("|HUAWEI Health", ""), "nonsense",
    RUN.replace("T18:31", "T17:31")].join("\n") });
  assert.equal(got?.workouts.length, 1);
  assert.equal(got?.otherSource, 2);
  assert.equal(got?.unreadable, 2);
});

test("adds up steps and energy by day, and averages heart rate", () => {
  const got = readBandData({
    steps: "2026-12-23T00:00:00+05:30|8,000\n2026-12-24T08:00:00+05:30|1000\n2026-12-24T09:00:00+05:30|500",
    energy: "2026-12-24T00:00:00+05:30|418.4 kJ", heart: "2026-12-24T00:00:00+05:30|60\n2026-12-24T01:00:00+05:30|70", sleep: "",
  });
  assert.deepEqual(got?.days, [
    { day: "2026-12-23", steps: 8000, activeKcal: null, avgHr: null, avgSpo2: null, sleepMinutes: null },
    { day: "2026-12-24", steps: 1500, activeKcal: 100, avgHr: 65, avgSpo2: null, sleepMinutes: null },
  ]);
  assert.equal(readBandData({ heart: "2026-12-24T00:00:00+05:30|900" })?.unreadable, 1);
});

test("averages blood oxygen, as a percentage or a fraction", () => {
  const at = "2026-12-24T00:00:00+05:30";
  assert.equal(day({ oxygen: `${at}|97\n${at}|96 %\n${at}|0.98` })?.avgSpo2, 97);
  assert.equal(day({ oxygen: `${at}|0.965` })?.avgSpo2, 96.5);
  const bad = readBandData({ oxygen: `${at}|0\n${at}|12\n${at}|140` });
  assert.deepEqual([bad?.days, bad?.unreadable], [[], 3]);
});

test("a night counts once, for the morning it ends on", () => {
  const row = day({ sleep: [
    "2026-12-23T22:00:00+05:30|2026-12-23T23:00:00+05:30|Core",
    "2026-12-23T23:00:00+05:30|2026-12-24T01:00:00+05:30|Deep",
    "2026-12-23T22:00:00+05:30|2026-12-24T05:00:00+05:30|Asleep", // the same night again, as one entry
    "2026-12-24T05:00:00+05:30|2026-12-24T05:30:00+05:30|Awake",
    "2026-12-23T21:30:00+05:30|2026-12-24T06:00:00+05:30|In Bed",
  ] });
  assert.equal(row?.day, "2026-12-24");
  assert.equal(row?.sleepMinutes, 420);
});

test("refuses anything that isn't from the Shortcut", () => {
  for (const body of [null, [], "x", {}, { data: "x" }]) assert.equal(readBandData(body), null);
  assert.deepEqual(readBandData({ workouts: "" }), { workouts: [], days: [], otherSource: 0, unreadable: 0 });
});
