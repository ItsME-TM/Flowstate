import { test } from "node:test";
import assert from "node:assert/strict";
import { aiDailyLimit, aiLimitMessage, DEFAULT_AI_DAILY_LIMIT, readAiTakeCall } from "./aiLimit.ts";

test("the daily limit comes from AI_DAILY_LIMIT, else 30", () => {
  assert.equal(aiDailyLimit(undefined), DEFAULT_AI_DAILY_LIMIT);
  assert.equal(aiDailyLimit(""), 30);
  assert.equal(aiDailyLimit(" 50 "), 50);
  assert.equal(aiDailyLimit("0"), 0);
  assert.equal(aiDailyLimit("-5"), 30);
  assert.equal(aiDailyLimit("12.5"), 30);
  assert.equal(aiDailyLimit("lots"), 30);
  assert.equal(aiDailyLimit("5000"), 30);
});

test("the database's answer decides whether the call goes ahead", () => {
  assert.deepEqual(readAiTakeCall({ allowed: true, used: 3, limit: 30 }, null), { kind: "allowed" });
  assert.deepEqual(readAiTakeCall({ allowed: true, used: 99, limit: null }, null), { kind: "allowed" });
  assert.deepEqual(readAiTakeCall({ allowed: false, used: 30, limit: 30 }, null), { kind: "limited", limit: 30 });
});

test("before the database file is run, the helper keeps working", () => {
  assert.deepEqual(readAiTakeCall(null, { code: "PGRST202", message: "Could not find the function" }), { kind: "not_set_up" });
  assert.deepEqual(readAiTakeCall(null, { code: "42883" }), { kind: "not_set_up" });
});

test("any other problem uses the on-device helper instead", () => {
  assert.deepEqual(readAiTakeCall(null, { code: "08006", message: "connection failure" }), { kind: "unavailable" });
  assert.deepEqual(readAiTakeCall(null, null), { kind: "unavailable" });
  assert.deepEqual(readAiTakeCall("yes", null), { kind: "unavailable" });
  assert.deepEqual(readAiTakeCall({}, null), { kind: "unavailable" });
});

test("the message names the limit", () => {
  assert.match(aiLimitMessage(30), /today's 30 AI helps/);
  assert.match(aiLimitMessage(0), /switched off/);
});
