// Sends the phone notifications the database queued (supabase/push_notifications.sql).
// The database wakes this route through pg_net with "Authorization: Bearer <push_send_secret>" when
// something is waiting. The database checks the secret itself (public.push_claim / push_report), so
// this route holds no database key; it only holds the VAPID keys that sign the notifications.
// Each run is logged on the admin's Automations screen (job "push-send").
import { NextResponse } from "next/server";
import webpush from "web-push";
import { supabase } from "@/lib/supabase";
import { readVapidKeys, sendItems, summarize, type PushItem, type PushResult, type VapidKeys } from "@/lib/pushSend";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Stop taking new batches after this long, so the route finishes well inside maxDuration. */
const TIME_BUDGET_MS = 40_000;
const BATCH_SIZE = 100;
/** A notification that can't be delivered within this many seconds isn't worth showing late. */
const TTL_SECONDS = 4 * 60 * 60;

function isDenied(error: { code?: string; message?: string }) {
  return error.code === "42501" || /not allowed/i.test(error.message ?? "");
}

export async function POST(req: Request) {
  const secret = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!secret) return NextResponse.json({ error: "Missing secret" }, { status: 401 });
  if (!supabase) return NextResponse.json({ error: "Cloud sync isn't set up" }, { status: 503 });
  const db = supabase;

  const keys = readVapidKeys(process.env);
  if ("missing" in keys) {
    const error = `Phone notification keys missing in Vercel: ${keys.missing.join(", ")}`;
    const { error: logError } = await db.rpc("push_report", { p_secret: secret, p_results: [], p_error: error });
    if (logError && isDenied(logError)) return NextResponse.json({ error: "Wrong secret" }, { status: 401 });
    return NextResponse.json({ error }, { status: 503 });
  }

  const send = (vapid: VapidKeys) => async (device: PushItem["devices"][number], payload: string) => {
    await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, {
      vapidDetails: vapid,
      TTL: TTL_SECONDS,
      urgency: "high",
      timeout: 10_000,
    });
  };

  const started = Date.now();
  const all: PushResult[] = [];
  while (Date.now() - started < TIME_BUDGET_MS) {
    const { data, error } = await db.rpc("push_claim", { p_secret: secret, p_limit: BATCH_SIZE });
    if (error) {
      if (isDenied(error)) return NextResponse.json({ error: "Wrong secret" }, { status: 401 });
      return NextResponse.json({ error: `Couldn't read the waiting notifications: ${error.message}` }, { status: 500 });
    }
    const items = (data ?? []) as PushItem[];
    if (items.length === 0) break;

    const results = await sendItems(items, send(keys));
    all.push(...results);
    const { error: reportError } = await db.rpc("push_report", { p_secret: secret, p_results: results });
    if (reportError) {
      // They stay "sending" and are taken again after 5 minutes (up to 3 tries).
      return NextResponse.json({ error: `Sent, but couldn't save how it went: ${reportError.message}`, ...summarize(all) }, { status: 500 });
    }
    if (items.length < BATCH_SIZE) break;
  }

  return NextResponse.json(summarize(all));
}
