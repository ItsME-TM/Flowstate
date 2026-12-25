import assert from "node:assert/strict";
import { test } from "node:test";
import { LOG_DAYS, recentLogs } from "./activityLog.ts";

const now = Date.parse("2028-03-01T00:00:00Z");
const daysAgo = (days: number) => ({ createdAt: new Date(now - days * 86_400_000).toISOString() });

test("drops only entries older than the limit", () => {
  const logs = [daysAgo(0), daysAgo(LOG_DAYS - 1), daysAgo(LOG_DAYS + 1)];
  assert.deepEqual(recentLogs(logs, now), logs.slice(0, 2));
});

test("gives the same list back when nothing is old, and keeps unreadable dates", () => {
  const logs = [daysAgo(3), { createdAt: "?" }];
  assert.equal(recentLogs(logs, now), logs);
});
