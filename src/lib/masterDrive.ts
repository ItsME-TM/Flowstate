// Master Drive: shared rules for the server routes (src/app/api/master-drive) and the screen
// (src/components/drive). No secrets and no Node-only code here, so the browser can use it too.

/**
 * What Master Drive asks Google for, and why. These are the narrowest scopes that still let it show
 * every photo and file and add new ones:
 * - drive.readonly: see and download every file in the Drive. Can't change, move, share or delete
 *   anything. Needed because drive.file alone only sees files this app made.
 * - drive.file: add new files, and change or delete only the files this app added.
 * The full "drive" scope (change or delete anything) is never asked for.
 * openid/email/profile only tell the app which Google account signed in.
 */
export const DRIVE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/drive.file",
] as const;

export const REQUIRED_DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/drive.file",
] as const;

export const SCOPE_EXPLAINERS: { scope: string; label: string; allows: string }[] = [
  {
    scope: "drive.readonly",
    label: "See and download your Drive files",
    allows: "Lists and opens every file and photo. It can't change, move, share or delete anything.",
  },
  {
    scope: "drive.file",
    label: "Add files to your Drive",
    allows: "Uploads new files. It can only change or delete files Master Drive itself added.",
  },
  {
    scope: "email, profile",
    label: "Know which Google account this is",
    allows: "Reads the account's email address and name, to label its files.",
  },
];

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
