// Run: node --experimental-strip-types --test src/lib/pushSend.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { failureText, isGone, payloadFor, readVapidKeys, sendItems, summarize } from "./pushSend.ts";
import type { PushDevice, PushItem } from "./pushSend.ts";

const phone = (name: string): PushDevice => ({ endpoint: `https://push.example.com/${name}`, p256dh: "p", auth: "a" });
const item = (id: number, devices: PushDevice[], extra: Partial<PushItem> = {}): PushItem => ({
  id,
  title: `Title ${id}`,
  body: "Body",
  url: "/",
  tag: null,
  devices,
  ...extra,
});
const httpError = (statusCode: number, body = "") => Object.assign(new Error(`HTTP ${statusCode}`), { statusCode, body });

test("payload keeps the notification and only opens paths inside the app", () => {
  assert.deepEqual(JSON.parse(payloadFor({ title: "T", body: "B", url: "/kickboxing", tag: "kickboxing" })), {
    title: "T",
    body: "B",
    url: "/kickboxing",
    tag: "kickboxing",
  });
  assert.equal(JSON.parse(payloadFor({ title: "T", body: "", url: "https://evil.example", tag: null })).url, "/");
  assert.equal(JSON.parse(payloadFor({ title: "T", body: "", url: "//evil.example", tag: null })).url, "/");
});

test("sends each notification to every phone of its account", async () => {
  const sent: string[] = [];
  const results = await sendItems([item(1, [phone("a"), phone("b")]), item(2, [phone("c")])], async (d, payload) => {
    sent.push(`${d.endpoint} ${JSON.parse(payload).title}`);
  });
  assert.deepEqual(sent.sort(), [
    "https://push.example.com/a Title 1",
    "https://push.example.com/b Title 1",
    "https://push.example.com/c Title 2",
  ]);
  assert.deepEqual(results.map((r) => [r.id, r.delivered, r.error]), [
    [1, 2, undefined],
    [2, 1, undefined],
  ]);
});

test("gone phones are reported to forget; other failures are retried with a reason", async () => {
  const results = await sendItems(
    [item(1, [phone("ok"), phone("gone")]), item(2, [phone("down")]), item(3, [phone("gone2")]), item(4, [])],
    async (d) => {
      if (d.endpoint.endsWith("/gone") || d.endpoint.endsWith("/gone2")) throw httpError(410, "expired");
      if (d.endpoint.endsWith("/down")) throw httpError(500, " Internal\n error ");
    },
  );
  const [one, two, three, four] = results;
  assert.equal(one.delivered, 1);
  assert.deepEqual(one.ok, ["https://push.example.com/ok"]);
  assert.deepEqual(one.gone, ["https://push.example.com/gone"]);
  assert.equal(one.error, undefined);
  assert.equal(two.delivered, 0);
  assert.equal(two.error, "Push service answered 500: Internal error");
  assert.equal(three.error, "Every phone had turned notifications off");
  assert.equal(four.error, "No phone to send to");
  assert.deepEqual(summarize(results), { sent: 1, failed: 3, phones: 1, gone: 2 });
});

test("never sends more than a few at a time", async () => {
  let running = 0;
  let most = 0;
  const devices = Array.from({ length: 30 }, (_, i) => phone(String(i)));
  await sendItems([item(1, devices)], async () => {
    running++;
    most = Math.max(most, running);
    await new Promise((r) => setTimeout(r, 2));
    running--;
  });
  assert.ok(most <= 8, `ran ${most} at once`);
});

test("failure text never shows the phone's address", () => {
  assert.equal(failureText(new Error("getaddrinfo ENOTFOUND")), "Couldn't reach the push service: getaddrinfo ENOTFOUND");
  assert.ok(isGone(httpError(404)));
  assert.ok(!isGone(httpError(429)));
  assert.ok(!isGone(new Error("x")));
});

test("VAPID keys: all three needed, subject must be mailto: or https://", () => {
  assert.deepEqual(readVapidKeys({}), { missing: ["NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"] });
  assert.deepEqual(
    readVapidKeys({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: " pub ", VAPID_PRIVATE_KEY: '"priv"', VAPID_SUBJECT: "https://flow.example.com" }),
    { publicKey: "pub", privateKey: "priv", subject: "https://flow.example.com" },
  );
  assert.deepEqual(readVapidKeys({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b", VAPID_SUBJECT: "me@example.com" }), {
    missing: ["VAPID_SUBJECT"],
  });
});
