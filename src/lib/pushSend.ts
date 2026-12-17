// Sending phone notifications that the database queued (supabase/push_notifications.sql).
// The /api/push/send route claims a batch, sends each one to every phone of its account through the
// injected `send` (web-push in the route, a fake in tests) and reports back how each went.

export interface PushDevice {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** One queued notification, as public.push_claim() returns it. */
export interface PushItem {
  id: number;
  title: string;
  body: string;
  url: string;
  tag: string | null;
  devices: PushDevice[];
}

/** What public.push_report() takes for one notification. */
export interface PushResult {
  id: number;
  /** Phones it reached. 0 = try again later (up to 3 tries within an hour). */
  delivered: number;
  error?: string;
  /** Phones that took it. */
  ok: string[];
  /** Phones that no longer exist (app removed, notifications turned off): the database forgets them. */
  gone: string[];
}

/** Sends one payload to one phone; throws (web-push's WebPushError has statusCode and body) on failure. */
export type SendOne = (device: PushDevice, payload: string) => Promise<void>;

/** Push services answer these for subscriptions that are gone for good. */
const GONE_STATUSES = new Set([404, 410]);
/** Phones sent to at the same time. */
const CONCURRENCY = 8;

/** What the service worker (public/sw.js) reads in its "push" handler. */
export function payloadFor(item: Pick<PushItem, "title" | "body" | "url" | "tag">): string {
  return JSON.stringify({
    title: item.title,
    body: item.body,
    // Only paths inside the app: a notification never opens another site.
    url: item.url.startsWith("/") && !item.url.startsWith("//") ? item.url : "/",
    tag: item.tag ?? undefined,
  });
}

function statusOf(err: unknown): number | null {
  const status = (err as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" ? status : null;
}

export function isGone(err: unknown): boolean {
  const status = statusOf(err);
  return status !== null && GONE_STATUSES.has(status);
}

/** A short reason for the admin's Automations screen. Never includes the phone's address or keys. */
export function failureText(err: unknown): string {
  const status = statusOf(err);
  if (status !== null) {
    const body = String((err as { body?: unknown }).body ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    return `Push service answered ${status}${body ? `: ${body}` : ""}`;
  }
  const message = err instanceof Error ? err.message : String(err);
  return `Couldn't reach the push service: ${message.slice(0, 160)}`;
}

/** Runs `fn` over `items`, at most `limit` at a time. */
async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

/** Sends every item to all of its phones. Never throws: failures are in the results. */
export async function sendItems(items: PushItem[], send: SendOne): Promise<PushResult[]> {
  const results = new Map<number, PushResult & { errors: string[] }>();
  const jobs: { item: PushItem; device: PushDevice; payload: string }[] = [];
  for (const item of items) {
    results.set(item.id, { id: item.id, delivered: 0, ok: [], gone: [], errors: [] });
    const payload = payloadFor(item);
    for (const device of item.devices ?? []) jobs.push({ item, device, payload });
  }

  await eachLimited(jobs, CONCURRENCY, async ({ item, device, payload }) => {
    const result = results.get(item.id)!;
    try {
      await send(device, payload);
      result.delivered += 1;
      result.ok.push(device.endpoint);
    } catch (err) {
      if (isGone(err)) result.gone.push(device.endpoint);
      else result.errors.push(failureText(err));
    }
  });

  return items.map((item) => {
    const { errors, ...result } = results.get(item.id)!;
    if (errors.length > 0) return { ...result, error: [...new Set(errors)].join("; ").slice(0, 400) };
    if (result.delivered === 0 && result.gone.length > 0) return { ...result, error: "Every phone had turned notifications off" };
    if (result.delivered === 0) return { ...result, error: "No phone to send to" };
    return result;
  });
}

export interface PushRunSummary {
  sent: number;
  failed: number;
  phones: number;
  gone: number;
}

export function summarize(results: PushResult[]): PushRunSummary {
  return results.reduce<PushRunSummary>(
    (s, r) => ({
      sent: s.sent + (r.delivered > 0 ? 1 : 0),
      failed: s.failed + (r.delivered > 0 ? 0 : 1),
      phones: s.phones + r.delivered,
      gone: s.gone + r.gone.length,
    }),
    { sent: 0, failed: 0, phones: 0, gone: 0 },
  );
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** Trims whitespace and stray quotes pasted along with a value. */
function clean(value: string | undefined): string {
  return (value ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
}

/** The VAPID keys from the environment, or the names of the missing ones. */
export function readVapidKeys(env: Record<string, string | undefined>): VapidKeys | { missing: string[] } {
  const keys = {
    publicKey: clean(env.NEXT_PUBLIC_VAPID_PUBLIC_KEY),
    privateKey: clean(env.VAPID_PRIVATE_KEY),
    subject: clean(env.VAPID_SUBJECT),
  };
  const missing = [
    !keys.publicKey && "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
    !keys.privateKey && "VAPID_PRIVATE_KEY",
    !/^(mailto:|https:\/\/)/.test(keys.subject) && "VAPID_SUBJECT",
  ].filter((name): name is string => !!name);
  return missing.length ? { missing } : keys;
}
