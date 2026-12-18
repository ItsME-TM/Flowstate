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
export type ManageAction = "trash" | "restore" | "delete" | "rename" | "move";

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
  /** Bytes held by files in Drive's trash (they still count until the trash is emptied). */
  trash?: number | null;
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

/**
 * "Most free space" for a whole batch: gives each file (by size, in order) the working Drive with the
 * most room left after the files already given to it. Null for a file that fits nowhere.
 */
export function assignDrives<T extends { id: string; status: string; quota: DriveQuota | null; error?: string | null }>(
  accounts: T[],
  sizes: number[]
): (string | null)[] {
  const left = new Map<string, number>();
  for (const account of accounts) {
    if (account.status !== "ok" || account.error) continue;
    const free = freeBytes(account.quota);
    if (free !== null) left.set(account.id, free);
  }
  return sizes.map((size) => {
    let best: string | null = null;
    let bestFree = -1;
    for (const [id, free] of left) {
      if (free >= size && free > bestFree) {
        best = id;
        bestFree = free;
      }
    }
    if (best !== null) left.set(best, bestFree - size);
    return best;
  });
}

/** How many uploads the sheet runs at the same time, and how many it opens in one server call. */
export const UPLOADS_AT_ONCE = 3;
export const UPLOAD_START_BATCH = 10;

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
  /** Signed link to a small picture through Flow State's server (null when Google has none). */
  thumbUrl: string | null;
  /** Google's own short-lived link to the same small picture, loaded straight from Google (faster);
   * the server link above is the backup if it fails. */
  thumbDirect: string | null;
  /** A large picture (photos only) straight from Google, shown in the viewer before the original. */
  previewDirect: string | null;
  /** Signed link to the file itself (photos and videos only). */
  fileUrl: string | null;
  /** Signed link that saves the file to the phone (null for folders and Google Docs/Sheets/Slides). */
  downloadUrl: string | null;
  /** Google's fingerprint of the file's bytes (null for folders and Google Docs/Sheets/Slides). */
  md5: string | null;
  /** Opens the file in Google Drive. */
  webViewLink: string | null;
  /** What Google lets this account do to the file (a file shared by someone else may say no). */
  canTrash: boolean;
  canRename: boolean;
  canMove: boolean;
  /** In the trash and can be brought back. */
  canRestore: boolean;
  /** Can be deleted for good (only offered for files in the trash). */
  canDelete: boolean;
  /** When it went to the trash (ISO), for the Trash view; null otherwise. */
  trashedTime: string | null;
}

/** Newest first across all Drives; ties keep a stable order by name. */
/** Sizes, in pixels on the longest side, asked of Google for thumbnails and viewer previews. */
export const THUMB_SIZE = 480;
export const PREVIEW_SIZE = 1600;

/**
 * Turns Google Drive's thumbnailLink into one at the given size, or null when the link isn't a
 * Google picture link we recognise (then the page uses the server link instead). The phone may
 * load googleusercontent.com links itself; with `server` set, docs.google.com thumbnails (Docs,
 * Sheets, Slides) are allowed too, because only the server can load those (they need a sign-in).
 */
export function googleThumbSize(link: string | null | undefined, size: number, options: { server?: boolean } = {}): string | null {
  if (typeof link !== "string" || !Number.isInteger(size) || size < 16 || size > 4096) return null;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname;
  if (!host.endsWith(".googleusercontent.com") && !(options.server && host.endsWith(".google.com"))) return null;
  // The server can still use a link with no size on the end, as Google gave it.
  if (!/=s\d+$/.test(link)) return options.server ? link : null;
  return link.replace(/=s\d+$/, `=s${size}`);
}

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

// ---------------------------------------------------------------------------
// Storage across every Drive
// ---------------------------------------------------------------------------

export interface CombinedQuota {
  /** Bytes in use across the Drives that reported it. */
  usage: number;
  /** Total bytes; null when any Drive has no limit. */
  limit: number | null;
  /** Free bytes (null when there's no limit). */
  free: number | null;
  /** Bytes in the trash across those Drives. */
  trash: number;
  /** How many Drives counted (working, with storage known). */
  counted: number;
}

/** One storage figure for all linked Drives together. Null when no Drive reported its storage. */
export function combineQuota(accounts: { status: string; quota: DriveQuota | null; error?: string | null }[]): CombinedQuota | null {
  let usage = 0;
  let limit: number | null = 0;
  let counted = 0;
  let trash = 0;
  for (const account of accounts) {
    if (account.status !== "ok" || account.error || !account.quota || account.quota.usage === null) continue;
    counted += 1;
    usage += account.quota.usage;
    trash += account.quota.trash ?? 0;
    if (account.quota.limit === null) limit = null;
    else if (limit !== null) limit += account.quota.limit;
  }
  if (counted === 0) return null;
  return { usage, limit, free: limit === null ? null : Math.max(0, limit - usage), trash, counted };
}

// ---------------------------------------------------------------------------
// Search filters and sorting
// ---------------------------------------------------------------------------

export type TypeFilter = "all" | "photos" | "videos" | "docs" | "other";
export type SortOrder = "newest" | "oldest" | "largest" | "name";

export interface FileFilters {
  /** Words in the file name ("" for any name). */
  text: string;
  type: TypeFilter;
  /** One Drive only, or null for every Drive. */
  accountId: string | null;
  /** Made on or after this day (YYYY-MM-DD), or null. */
  after: string | null;
  /** Made on or before this day (YYYY-MM-DD), or null. */
  before: string | null;
  /** At least this many bytes, or null. */
  minSize: number | null;
  sort: SortOrder;
}

export const DEFAULT_FILTERS: FileFilters = { text: "", type: "all", accountId: null, after: null, before: null, minSize: null, sort: "newest" };

export const TYPE_LABELS: Record<TypeFilter, string> = { all: "Everything", photos: "Photos", videos: "Videos", docs: "Docs", other: "Other" };
export const SORT_LABELS: Record<SortOrder, string> = { newest: "Newest", oldest: "Oldest", largest: "Largest", name: "Name" };
/** Size choices in the filter sheet. */
export const SIZE_STEPS: { label: string; bytes: number }[] = [
  { label: "10 MB+", bytes: 10 * 1024 * 1024 },
  { label: "100 MB+", bytes: 100 * 1024 * 1024 },
  { label: "500 MB+", bytes: 500 * 1024 * 1024 },
  { label: "1 GB+", bytes: 1024 * 1024 * 1024 },
];

const TYPE_VALUES: readonly TypeFilter[] = ["all", "photos", "videos", "docs", "other"];
const SORT_VALUES: readonly SortOrder[] = ["newest", "oldest", "largest", "name"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function validDay(value: string | null | undefined): string | null {
  if (!value || !DAY.test(value)) return null;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== value ? null : value;
}

/** Reads filters from a web address's query (anything odd falls back to the default). */
export function parseFilters(params: URLSearchParams): FileFilters {
  const type = params.get("type") as TypeFilter | null;
  const sort = params.get("sort") as SortOrder | null;
  const account = params.get("account");
  const min = Number(params.get("minSize"));
  return {
    text: (params.get("q") ?? "").trim().slice(0, 100),
    type: type && TYPE_VALUES.includes(type) ? type : "all",
    accountId: account && /^[0-9a-f-]{36}$/i.test(account) ? account : null,
    after: validDay(params.get("after")),
    before: validDay(params.get("before")),
    minSize: Number.isFinite(min) && min > 0 ? Math.floor(min) : null,
    sort: sort && SORT_VALUES.includes(sort) ? sort : "newest",
  };
}

/** The query part for these filters (only what differs from the default). */
export function filtersToParams(filters: FileFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.text.trim()) params.set("q", filters.text.trim());
  if (filters.type !== "all") params.set("type", filters.type);
  if (filters.accountId) params.set("account", filters.accountId);
  if (filters.after) params.set("after", filters.after);
  if (filters.before) params.set("before", filters.before);
  if (filters.minSize) params.set("minSize", String(filters.minSize));
  if (filters.sort !== "newest") params.set("sort", filters.sort);
  return params;
}

/** How many filters are on, besides the name and the sort (for the Filters button's badge). */
export function activeFilterCount(filters: FileFilters): number {
  return [filters.type !== "all", !!filters.accountId, !!filters.after || !!filters.before, !!filters.minSize].filter(Boolean).length;
}

/** True when the filters ask for anything at all (so the Files tab shows results, not the Drives). */
export function hasSearch(filters: FileFilters): boolean {
  return filters.text.trim().length >= 2 || activeFilterCount(filters) > 0 || filters.sort !== "newest";
}

const DOC_MIME_QUERY =
  "mimeType = 'application/pdf' or mimeType contains 'document' or mimeType contains 'spreadsheet' or mimeType contains 'presentation' or mimeType contains 'text/' or mimeType contains 'wordprocessing'";

/** Google Drive's search text for these filters. Folders are left out unless no type is picked. */
export function buildDriveQuery(filters: FileFilters): string {
  const parts = ["trashed=false"];
  const text = filters.text.trim();
  if (text) parts.push(`name contains '${driveQueryText(text)}'`);
  if (filters.type === "photos") parts.push("mimeType contains 'image/'");
  else if (filters.type === "videos") parts.push("mimeType contains 'video/'");
  else if (filters.type === "docs") parts.push(`(${DOC_MIME_QUERY})`);
  else if (filters.type === "other") {
    parts.push(
      "not mimeType contains 'image/'",
      "not mimeType contains 'video/'",
      "mimeType != 'application/vnd.google-apps.folder'",
      `not (${DOC_MIME_QUERY})`
    );
  }
  if (filters.minSize || filters.sort === "largest") parts.push("mimeType != 'application/vnd.google-apps.folder'");
  if (filters.after) parts.push(`createdTime >= '${filters.after}T00:00:00'`);
  if (filters.before) {
    const next = new Date(Date.parse(`${filters.before}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    parts.push(`createdTime < '${next}T00:00:00'`);
  }
  return [...new Set(parts)].join(" and ");
}

/** Google Drive's orderBy for a sort. */
export function orderByFor(sort: SortOrder): string {
  return sort === "oldest" ? "createdTime" : sort === "largest" ? "quotaBytesUsed desc" : sort === "name" ? "name_natural" : "createdTime desc";
}

/** Puts results from several Drives in one order (each Drive's page is already in that order). */
export function sortItems<T extends { time: string | null; name: string; size: number | null }>(items: T[], sort: SortOrder): T[] {
  if (sort === "newest") return sortNewestFirst(items);
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  return [...items].sort((a, b) => {
    if (sort === "oldest") {
      const ta = a.time ? Date.parse(a.time) : Infinity;
      const tb = b.time ? Date.parse(b.time) : Infinity;
      return ta !== tb ? ta - tb : byName(a, b);
    }
    if (sort === "largest") {
      const sa = a.size ?? -1;
      const sb = b.size ?? -1;
      return sb !== sa ? sb - sa : byName(a, b);
    }
    return byName(a, b);
  });
}

/** Drive can't search by size, so the size filter runs on each page that comes back. */
export function passesSize<T extends { size: number | null }>(item: T, minSize: number | null): boolean {
  return !minSize || (item.size ?? 0) >= minSize;
}

// ---------------------------------------------------------------------------
// Duplicates and selection
// ---------------------------------------------------------------------------

export interface DuplicateGroup<T> {
  key: string;
  /** Oldest copy first: that one is kept when "select extra copies" is used. */
  items: T[];
  size: number;
  /** Space the extra copies take. */
  wasted: number;
}

/**
 * Files that are the same, across every Drive: same fingerprint (md5), or, when Google gave none,
 * same name and size. Groups with the most wasted space come first.
 */
export function groupDuplicates<T extends { name: string; size: number | null; md5: string | null; time: string | null; kind: FileKind }>(
  items: T[]
): DuplicateGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    if (item.kind === "folder" || !item.size || item.size <= 0) continue;
    const key = item.md5 ? `md5:${item.md5}` : `name:${item.name.toLowerCase()}|${item.size}`;
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  const out: DuplicateGroup<T>[] = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    const when = (item: T) => (item.time ? Date.parse(item.time) : Number.MAX_SAFE_INTEGER);
    const ordered = [...list].sort((a, b) => when(a) - when(b));
    const size = ordered[0].size ?? 0;
    out.push({ key, items: ordered, size, wasted: size * (ordered.length - 1) });
  }
  return out.sort((a, b) => b.wasted - a.wasted || a.key.localeCompare(b.key));
}

/** The keys from one item to another in a list, both ends included (for selecting a range). */
export function keysBetween(keys: string[], from: string, to: string): string[] {
  const a = keys.indexOf(from);
  const b = keys.indexOf(to);
  if (a < 0 || b < 0) return b >= 0 ? [to] : [];
  return keys.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** Photos grouped by the month they were taken or made, newest month first within the list order. */
export function groupByMonth<T extends { time: string | null }>(items: T[], locale?: string): { key: string; label: string; items: T[] }[] {
  const groups: { key: string; label: string; items: T[] }[] = [];
  const byKey = new Map<string, { key: string; label: string; items: T[] }>();
  for (const item of items) {
    const t = item.time ? new Date(item.time) : null;
    const valid = t && !Number.isNaN(t.getTime());
    const key = valid ? `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}` : "unknown";
    let group = byKey.get(key);
    if (!group) {
      const label = valid ? t.toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC" }) : "No date";
      group = { key, label, items: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

/** A folder's contents: folders first, then files in the chosen order. */
export function sortForFolder<T extends { kind: FileKind; name: string; time: string | null; size: number | null }>(items: T[], sort: SortOrder | "name"): T[] {
  const folders = sortForBrowser(items.filter((i) => i.kind === "folder"));
  const files = items.filter((i) => i.kind !== "folder");
  return [...folders, ...(sort === "name" ? sortForBrowser(files) : sortItems(files, sort))];
}
