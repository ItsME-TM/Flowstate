// Asking the admin for an app (supabase/app_requests.sql). New sign-ups start with the starter
// apps; the others show on their home screen as small locked tiles with "Request access". The
// admin answers in Admin > Requests. Kept free of app imports so node's test runner can load it.

export type RequestableApp = "songs" | "kickboxing" | "drive";
export type RequestStatus = "pending" | "approved" | "rejected";

/** What a new sign-up gets (the database's default; keep in step with app_requests.sql). */
export const STARTER_APPS = ["tasks", "games", "books", "links"] as const;

/** Apps people can ask for, in the order their tiles show. */
export const REQUESTABLE_APPS: RequestableApp[] = ["songs", "kickboxing", "drive"];

/** Short names for the small tiles and the admin's list. */
export const REQUESTABLE_LABELS: Record<RequestableApp, string> = {
  songs: "Trending",
  kickboxing: "Kickboxing",
  drive: "Master Drive",
};

export interface AppRequest {
  id: string;
  user_id: string;
  email: string | null;
  app: RequestableApp;
  status: RequestStatus;
  created_at: string;
  decided_at: string | null;
}

/** How a locked tile looks: nothing asked yet, waiting for the admin, or turned down. */
export type TileState = "none" | "pending" | "rejected";

export function isRequestableApp(value: unknown): value is RequestableApp {
  return typeof value === "string" && (REQUESTABLE_APPS as string[]).includes(value);
}

function isStatus(value: unknown): value is RequestStatus {
  return value === "pending" || value === "approved" || value === "rejected";
}

/** Rows from the database, with anything unexpected dropped. */
export function normalizeRequests(rows: unknown): AppRequest[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row): AppRequest[] => {
    const r = row as Record<string, unknown> | null;
    if (!r || typeof r.id !== "string" || typeof r.user_id !== "string") return [];
    if (!isRequestableApp(r.app) || !isStatus(r.status) || typeof r.created_at !== "string") return [];
    return [
      {
        id: r.id,
        user_id: r.user_id,
        email: typeof r.email === "string" ? r.email : null,
        app: r.app,
        status: r.status,
        created_at: r.created_at,
        decided_at: typeof r.decided_at === "string" ? r.decided_at : null,
      },
    ];
  });
}

/**
 * The state of one locked tile from this account's own requests. Only the newest request for the
 * app counts. An approved request whose app was later switched off in Users reads as "none", so
 * the person can ask again.
 */
export function tileState(app: RequestableApp, requests: AppRequest[]): TileState {
  let newest: AppRequest | null = null;
  for (const request of requests) {
    if (request.app !== app) continue;
    if (request.status === "pending") return "pending";
    if (!newest || request.created_at > newest.created_at) newest = request;
  }
  return newest?.status === "rejected" ? "rejected" : "none";
}

/** Requests waiting for the admin, oldest first (the one asked longest ago is answered first). */
export function pendingRequests(requests: AppRequest[]): AppRequest[] {
  return requests
    .filter((r) => r.status === "pending")
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** Answered requests, newest answer first, at most `limit`. */
export function answeredRequests(requests: AppRequest[], limit = 30): AppRequest[] {
  return requests
    .filter((r) => r.status !== "pending")
    .sort((a, b) => (b.decided_at ?? b.created_at).localeCompare(a.decided_at ?? a.created_at))
    .slice(0, limit);
}

/**
 * Master Drive shows its one owner's own Google Drives (supabase/master_drive.sql), so it can't be
 * given to anyone else yet. The database refuses it too.
 */
export function canApprove(app: RequestableApp): boolean {
  return app !== "drive";
}

/** A plain sentence for an error from request_app or decide_app_request. */
export function requestErrorMessage(error: unknown): string {
  const e = error as { code?: string; message?: string } | null;
  if (e?.code === "54000") return "You've asked a lot today. Try again tomorrow.";
  if (e?.code === "0A000") return "Master Drive can't be shared yet: it only shows your own Google Drives.";
  if (e?.code === "PGRST202" || /request_app|decide_app_request/.test(e?.message ?? "")) {
    return "Requests aren't set up in the database yet.";
  }
  return e?.message || "Something went wrong. Try again.";
}
