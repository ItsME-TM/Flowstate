// Master Drive: shared rules for the server routes (src/app/api/master-drive) and the screen
// (src/components/drive). No secrets and no Node-only code here, so the browser can use it too.

/** Google's full Drive scope: see, add, rename, move and delete any file in that Drive. */
export const FULL_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";

/**
 * What Master Drive asks Google for, and why.
 * - drive (full): see every file and photo, add new ones, and rename, move or delete them, so space
 *   can be freed from the phone. Delete always sends a file to Drive's trash (Google keeps it there
 *   for 30 days, and it can be restored); Master Drive never deletes anything for good.
 * openid/email/profile only tell the app which Google account signed in.
 * Accounts linked before this change hold drive.readonly + drive.file: they can still see and add
 * files, and are asked to reconnect once to turn on rename, move and delete.
 */
export const DRIVE_SCOPES = ["openid", "email", "profile", FULL_DRIVE_SCOPE] as const;

export const REQUIRED_DRIVE_SCOPES = [FULL_DRIVE_SCOPE] as const;

export const SCOPE_EXPLAINERS: { scope: string; label: string; allows: string }[] = [
  {
    scope: "drive",
    label: "See, add, rename, move and delete your Drive files",
    allows: "Shows every file and photo, uploads new ones, and lets you tidy up. Delete only moves a file to Drive's trash, where you can restore it for 30 days.",
  },
  {
    scope: "email, profile",
    label: "Know which Google account this is",
    allows: "Reads the account's email address and name, to label its files.",
  },
];

/** True when this account's sign-in lets Master Drive rename, move and delete (the full Drive scope). */
export function canManage(scopes: readonly string[] | null | undefined): boolean {
  return (scopes ?? []).includes(FULL_DRIVE_SCOPE);
}

/** What the screen can ask the server to do to one file. */
export type ManageAction = "trash" | "restore" | "rename" | "move";

/**
 * A new file or folder name, cleaned: no control characters or slashes, trimmed, at most 250
 * characters. Null when nothing usable is left.
 */
export function cleanFileName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/[\u0000-\u001f\u007f]/g, "").replace(/[\\/]/g, "-").trim().slice(0, 250).trim();
  if (!name || name === "." || name === "..") return null;
  return name;
}

/** Name of the folder each Drive gets for uploads from Master Drive. */
export const UPLOAD_FOLDER_NAME = "Master Drive uploads";

/** Which required Drive scopes the user didn't tick on Google's screen (Google lets them untick). */
export function missingScopes(granted: string | null | undefined): string[] {
  const have = new Set((granted ?? "").split(/\s+/).filter(Boolean));
  return REQUIRED_DRIVE_SCOPES.filter((s) => !have.has(s));
}

export interface DriveQuota {
  /** Bytes in use; null when Google didn't say. */
  usage: number | null;
  /** Total bytes; null for no limit. */
  limit: number | null;
}

export interface AccountSummary {
  id: string;
  email: string;
  name: string | null;
  status: "ok" | "reconnect";
  statusDetail: string | null;
  connectedAt: string;
  /** Rename, move and delete are on (linked with the full Drive scope). */
  canManage: boolean;
  quota: DriveQuota | null;
  /** Problem reading this Drive just now (e.g. Google said no). */
  error: string | null;
}

/** Free bytes: Infinity for no limit, null when unknown. */
export function freeBytes(quota: DriveQuota | null | undefined): number | null {
  if (!quota) return null;
  if (quota.limit === null) return Infinity;
  if (quota.usage === null) return null;
  return Math.max(0, quota.limit - quota.usage);
}

/**
 * The Drive to upload to when the user picks "Most free space": the working account with the most
 * room that still fits the file. Null when none fits.
 */
export function pickDriveForUpload<T extends { id: string; status: string; quota: DriveQuota | null; error?: string | null }>(
  accounts: T[],
  sizeBytes: number
): T | null {
  let best: T | null = null;
  let bestFree = -1;
  for (const account of accounts) {
    if (account.status !== "ok" || account.error) continue;
    const free = freeBytes(account.quota);
    if (free === null || free < sizeBytes) continue;
    if (free > bestFree) {
      best = account;
      bestFree = free;
    }
  }
  return best;
}

export type FileKind = "folder" | "image" | "video" | "audio" | "pdf" | "doc" | "sheet" | "slides" | "archive" | "other";

export function fileKind(mimeType: string): FileKind {
  if (mimeType === "application/vnd.google-apps.folder") return "folder";
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  if (mimeType === "application/pdf") return "pdf";
  if (mimeType === "application/vnd.google-apps.document" || mimeType.includes("wordprocessing") || mimeType === "text/plain") return "doc";
  if (mimeType === "application/vnd.google-apps.spreadsheet" || mimeType.includes("spreadsheet") || mimeType === "text/csv") return "sheet";
  if (mimeType === "application/vnd.google-apps.presentation" || mimeType.includes("presentation")) return "slides";
  if (/zip|compressed|x-tar|x-7z|rar/.test(mimeType)) return "archive";
  return "other";
}

/** One file as the screen sees it (the server adds signed links; never a Google token). */
export interface DriveItem {
  accountId: string;
  id: string;
  name: string;
  mimeType: string;
  kind: FileKind;
  size: number | null;
  /** When the photo was taken if known, else when it was made in Drive (ISO). */
  time: string | null;
  modifiedTime: string | null;
  width: number | null;
  height: number | null;
  /** Signed link to a small picture (null when Google has none). */
  thumbUrl: string | null;
  /** Signed link to the file itself (photos and videos only). */
  fileUrl: string | null;
  /** Opens the file in Google Drive. */
  webViewLink: string | null;
  /** What Google lets this account do to the file (a file shared by someone else may say no). */
  canTrash: boolean;
  canRename: boolean;
  canMove: boolean;
}

/** Newest first across all Drives; ties keep a stable order by name. */
export function sortNewestFirst<T extends { time: string | null; name: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const ta = a.time ? Date.parse(a.time) : 0;
    const tb = b.time ? Date.parse(b.time) : 0;
    if (tb !== ta) return tb - ta;
    return a.name.localeCompare(b.name);
  });
}

/** Folders first, then by name (for the file browser). */
export function sortForBrowser<T extends { kind: FileKind; name: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const fa = a.kind === "folder" ? 0 : 1;
    const fb = b.kind === "folder" ? 0 : 1;
    if (fa !== fb) return fa - fb;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  });
}

/** "Load more" position: Google's next-page token for each Drive that has more. */
export type DriveCursor = Record<string, string>;

export function encodeCursor(cursor: DriveCursor): string | null {
  const entries = Object.entries(cursor).filter(([, token]) => !!token);
  if (entries.length === 0) return null;
  const json = JSON.stringify(Object.fromEntries(entries));
  return typeof btoa === "function"
    ? btoa(unescape(encodeURIComponent(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
    : Buffer.from(json, "utf8").toString("base64url");
}

export function decodeCursor(text: string | null | undefined): DriveCursor | null {
  if (!text) return null;
  try {
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const json = typeof atob === "function" ? decodeURIComponent(escape(atob(b64))) : Buffer.from(b64, "base64").toString("utf8");
    const value = JSON.parse(json);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const out: DriveCursor = {};
    for (const [key, token] of Object.entries(value)) {
      if (typeof token === "string" && token.length < 2000 && /^[0-9a-f-]{36}$/i.test(key)) out[key] = token;
    }
    return out;
  } catch {
    return null;
  }
}

/** Text safe to put inside a Drive search query ('...'): escapes backslashes and quotes. */
export function driveQueryText(text: string): string {
  return text.slice(0, 100).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/** Drive ids are letters, digits, - and _ (plus "root"). */
export function isDriveId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, "")} ${units[unit]}`;
}
