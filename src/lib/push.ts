"use client";

// Phone notifications (web push) for this device: asking the phone for permission, saving its push
// address for the signed-in account, and the account's settings. The database decides what is due and
// the /api/push/send route sends it (see supabase/push_notifications.sql).
import { supabase } from "@/lib/supabase";

/** Why notifications can't be turned on here, or "ok". */
export type PushSupport = "ok" | "dev" | "not-configured" | "install-first" | "unsupported";

export interface PushStatus {
  this_device: boolean;
  devices: number;
  timezone: string | null;
  tasks: boolean;
  morning_hour: number;
  kickboxing: boolean;
  training_hour: number;
  ufc: boolean;
  can_tasks: boolean;
  can_kickboxing: boolean;
  can_ufc: boolean;
}

export interface PushSettingsChange {
  tasks?: boolean;
  morningHour?: number;
  kickboxing?: boolean;
  trainingHour?: number;
  ufc?: boolean;
}

// Referenced literally so Next.js puts it in the page at build time.
const VAPID_PUBLIC_KEY = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim().replace(/^["']+|["']+$/g, "");
/** `serviceWorker.ready` never settles if the worker failed to start: give up after this long. */
const WORKER_READY_TIMEOUT_MS = 5000;

function client() {
  if (!supabase) throw new Error("Cloud sync isn't set up, so phone notifications aren't available.");
  return supabase;
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches
  );
}

export function pushSupport(): PushSupport {
  if (process.env.NODE_ENV !== "production") return "dev"; // the service worker only runs in production builds
  if (!VAPID_PUBLIC_KEY) return "not-configured";
  // iPhone only allows notifications for apps opened from the Home Screen icon.
  if (isIos() && !isStandalone()) return "install-first";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return "ok";
}

async function workerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), WORKER_READY_TIMEOUT_MS));
  return Promise.race([navigator.serviceWorker.ready, timeout]);
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await workerRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function timeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iphone/i.test(ua)) return "iPhone";
  if (/ipad/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iPad";
  if (/android/i.test(ua)) return "Android phone";
  if (/macintosh/i.test(ua)) return "Mac";
  if (/windows/i.test(ua)) return "Windows computer";
  return "Browser";
}

/** The account's settings, and whether this device has notifications on. */
export async function getPushStatus(): Promise<PushStatus> {
  const subscription = pushSupport() === "ok" ? await currentSubscription() : null;
  const { data, error } = await client().rpc("push_my_status", { p_endpoint: subscription?.endpoint ?? null });
  if (error) throw error;
  return data as PushStatus;
}

/** Asks the phone for permission and saves it for this account. Throws a readable message on failure. */
export async function enablePush(): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notifications are blocked for Flow State. Allow them in your phone's Settings → Notifications → Flow State.");
  }
  const registration = await workerRegistration();
  if (!registration) throw new Error("The app's background worker isn't running. Close and reopen Flow State, then try again.");

  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(VAPID_PUBLIC_KEY) }));
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("This browser gave an incomplete push address. Try again.");

  const { error } = await client().rpc("push_subscribe", {
    p_endpoint: json.endpoint,
    p_p256dh: json.keys.p256dh,
    p_auth: json.keys.auth,
    p_device: deviceName(),
    p_timezone: timeZone(),
  });
  if (error) throw new Error("Couldn't save notifications for this phone. Try again.");
}

/** Turns notifications off on this device only. */
export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  const { error } = await client().rpc("push_unsubscribe", { p_endpoint: subscription.endpoint });
  if (error) throw error;
  await subscription.unsubscribe();
}

export async function updatePushSettings(change: PushSettingsChange): Promise<void> {
  const { error } = await client().rpc("push_update_my_settings", {
    p_tasks: change.tasks ?? null,
    p_morning_hour: change.morningHour ?? null,
    p_kickboxing: change.kickboxing ?? null,
    p_training_hour: change.trainingHour ?? null,
    p_ufc: change.ufc ?? null,
    p_timezone: timeZone(),
  });
  if (error) throw error;
}

/** Sends a test notification to every phone of this account. Returns how many phones. */
export async function sendPushTest(): Promise<number> {
  const { data, error } = await client().rpc("push_send_my_test");
  if (error) throw new Error(error.message);
  return data as number;
}

/** VAPID keys are URL-safe base64; the browser wants raw bytes. */
function urlBase64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
