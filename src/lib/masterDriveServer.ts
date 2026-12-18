// Server side of Master Drive: who may call, the linked Google accounts, and Google Drive calls.
// Used only by the routes in src/app/api/master-drive. Google tokens live only here, in memory,
// for the length of a request (plus a short cache of access tokens); the browser never gets one.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { supabasePublicKey, supabaseUrl } from "@/lib/supabase";
import { dbProof, decryptToken, readMasterKey, sign } from "@/lib/masterDriveCrypto";
import {
  PREVIEW_SIZE,
  THUMB_SIZE,
  UPLOAD_FOLDER_NAME,
  canManage,
  fileKind,
  googleThumbSize,
  type AccountSummary,
  type DriveItem,
  type DriveQuota,
} from "@/lib/masterDrive";

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const DRIVE_API = "https://www.googleapis.com/drive/v3";
export const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";

/** Holds the PKCE verifier and nonce between ../connect and ../callback. */
export const OAUTH_COOKIE = "md_oauth";

/** Signed thumbnail and file links work for this long. */
export const MEDIA_LINK_SECONDS = 2 * 60 * 60;

export interface ServerConfig {
  clientId: string;
  clientSecret: string;
  master: Buffer;
  proof: string;
}

/** The Vercel settings Master Drive needs; `missing` names the ones that aren't there (names only). */
export function readConfig(): ServerConfig | { missing: string[]; problem?: string } {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  const master = readMasterKey(process.env);
  const missing: string[] = [];
  if (!clientId) missing.push("GOOGLE_DRIVE_CLIENT_ID");
  if (!clientSecret) missing.push("GOOGLE_DRIVE_CLIENT_SECRET");
  if (!Buffer.isBuffer(master)) {
    if (!process.env.MASTER_DRIVE_KEY?.trim()) missing.push("MASTER_DRIVE_KEY");
    else return { missing, problem: master.error };
  }
  if (missing.length > 0 || !clientId || !clientSecret || !Buffer.isBuffer(master)) return { missing };
  return { clientId, clientSecret, master, proof: dbProof(master) };
}

/** Where Google sends the user back. Must be listed exactly in the Google Cloud OAuth client. */
export function redirectUriFor(req: Request): string {
  const fixed = process.env.MASTER_DRIVE_REDIRECT_URI?.trim();
  if (fixed) return fixed;
  return `${new URL(req.url).origin}/api/master-drive/callback`;
}

export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** A database client acting as the caller (their Supabase sign-in), or as nobody. */
export function dbClient(accessToken?: string): SupabaseClient | null {
  if (!supabaseUrl || !supabasePublicKey) return null;
  return createClient(supabaseUrl, supabasePublicKey, {
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined,
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export interface OwnerContext {
  db: SupabaseClient;
  userId: string;
  config: ServerConfig;
}

/**
 * Checks the caller is the Master Drive owner (the database pins one account; app_access can't
 * change it). Returns the context, or a response to send back.
 */
export async function requireOwner(req: Request): Promise<OwnerContext | NextResponse> {
  const token = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token) return json({ error: "Sign in to Flow State first." }, 401);
  const db = dbClient(token);
  if (!db) return json({ error: "Cloud sync isn't set up." }, 503);
  const { data: userData, error: userError } = await db.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "Your sign-in has ended. Sign in again." }, 401);
  const { data: isOwner, error: ownerError } = await db.rpc("master_drive_is_owner");
  if (ownerError) {
    const notSetUp = ownerError.code === "PGRST202" || /master_drive_is_owner/.test(ownerError.message ?? "");
    return json(
      { error: notSetUp ? "Master Drive's database tables aren't added yet." : `Couldn't check access: ${ownerError.message}`, code: notSetUp ? "no_tables" : "db" },
      notSetUp ? 503 : 500
    );
  }
  if (isOwner !== true) return json({ error: "Master Drive is only for its owner." }, 403);
  const config = readConfig();
  if ("missing" in config) {
    return json({ error: "Master Drive isn't set up in Vercel yet.", code: "not_configured", missing: config.missing, problem: config.problem ?? null }, 503);
  }
  return { db, userId: userData.user.id, config };
}

/** Registers the server's proof the first time; "mismatch" means MASTER_DRIVE_KEY changed. */
export async function registerProof(ctx: OwnerContext): Promise<"registered" | "ok" | "mismatch"> {
  const { data, error } = await ctx.db.rpc("master_drive_register", { p_proof: ctx.config.proof });
  if (error) throw new Error(`Couldn't check the server key: ${error.message}`);
  return data as "registered" | "ok" | "mismatch";
}

export interface LinkedAccount {
  id: string;
  googleSub: string;
  email: string;
  name: string | null;
  sealed: string;
  scopes: string[];
  status: "ok" | "reconnect";
  statusDetail: string | null;
  connectedAt: string;
}

export class KeyMismatchError extends Error {
  constructor() {
    super("MASTER_DRIVE_KEY changed since your accounts were linked. Use Forget all accounts, then link them again.");
  }
}

/** The owner's linked accounts (with their sealed tokens, which stay on the server). */
export async function loadAccounts(ctx: OwnerContext): Promise<LinkedAccount[]> {
  const read = () => ctx.db.rpc("master_drive_accounts_for_server", { p_proof: ctx.config.proof });
  let { data, error } = await read();
  if (error && error.code === "42501") {
    // First use (no proof saved yet) or a changed key.
    const result = await registerProof(ctx);
    if (result === "mismatch") throw new KeyMismatchError();
    ({ data, error } = await read());
  }
  if (error) throw new Error(`Couldn't read your linked accounts: ${error.message}`);
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    googleSub: String(row.google_sub),
    email: String(row.email),
    name: (row.name as string | null) ?? null,
    sealed: String(row.token_ciphertext),
    scopes: (row.scopes as string[] | null) ?? [],
    status: row.status === "reconnect" ? "reconnect" : "ok",
    statusDetail: (row.status_detail as string | null) ?? null,
    connectedAt: String(row.connected_at),
  }));
}

export class ReconnectNeeded extends Error {}

// Access tokens last about an hour; keep them for the life of this server instance.
const accessCache = new Map<string, { token: string; expiresAt: number }>();

async function refreshAccessToken(ctx: OwnerContext, account: LinkedAccount): Promise<string> {
  const cacheKey = `${account.id}:${account.sealed.slice(-16)}`;
  const cached = accessCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  let refreshToken: string;
  try {
    refreshToken = decryptToken(ctx.config.master, account.sealed, account.googleSub);
  } catch {
    throw new KeyMismatchError();
  }
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: ctx.config.clientId,
      client_secret: ctx.config.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) {
    if (body.error === "invalid_grant" || body.error === "unauthorized_client") {
      const detail = "Google ended this sign-in (in testing mode that happens after 7 days). Reconnect it.";
      await ctx.db.rpc("master_drive_set_status", { p_proof: ctx.config.proof, p_id: account.id, p_status: "reconnect", p_detail: detail });
      throw new ReconnectNeeded(detail);
    }
    throw new Error(`Google didn't give a sign-in for ${account.email} (${body.error ?? res.status}).`);
  }
  accessCache.set(cacheKey, { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3000) * 1000 });
  return body.access_token;
}

/** Calls the Drive API as one linked account. */
export async function driveFetch(ctx: OwnerContext, account: LinkedAccount, url: string, init: RequestInit = {}): Promise<Response> {
  if (account.status === "reconnect") throw new ReconnectNeeded(account.statusDetail ?? "Reconnect this account.");
  const token = await refreshAccessToken(ctx, account);
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(url, { ...init, headers, cache: "no-store" });
}

async function driveJson<T>(ctx: OwnerContext, account: LinkedAccount, path: string, init: RequestInit = {}): Promise<T> {
  const res = await driveFetch(ctx, account, path.startsWith("http") ? path : `${DRIVE_API}${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (body as { error?: { message?: string } })?.error?.message ?? `Google Drive answered ${res.status}`;
    throw new Error(message);
  }
  return body as T;
}

export async function getQuota(ctx: OwnerContext, account: LinkedAccount): Promise<DriveQuota> {
  const body = await driveJson<{ storageQuota?: { limit?: string; usage?: string; usageInDriveTrash?: string } }>(
    ctx,
    account,
    "/about?fields=storageQuota(limit,usage,usageInDriveTrash)"
  );
  const limit = body.storageQuota?.limit;
  const usage = body.storageQuota?.usage;
  const trash = body.storageQuota?.usageInDriveTrash;
  return { limit: limit ? Number(limit) : null, usage: usage ? Number(usage) : null, trash: trash ? Number(trash) : null };
}

/** Accounts with their storage, for the screen. Never includes a token. */
export async function summarizeAccounts(ctx: OwnerContext, accounts: LinkedAccount[]): Promise<AccountSummary[]> {
  return Promise.all(
    accounts.map(async (account) => {
      const base = {
        id: account.id,
        email: account.email,
        name: account.name,
        status: account.status,
        statusDetail: account.statusDetail,
        connectedAt: account.connectedAt,
        canManage: canManage(account.scopes),
      };
      if (account.status !== "ok") return { ...base, quota: null, error: null };
      try {
        return { ...base, quota: await getQuota(ctx, account), error: null };
      } catch (e) {
        if (e instanceof ReconnectNeeded) return { ...base, status: "reconnect" as const, statusDetail: e.message, quota: null, error: null };
        if (e instanceof KeyMismatchError) throw e;
        return { ...base, quota: null, error: e instanceof Error ? e.message : "Couldn't read this Drive" };
      }
    })
  );
}

const FILE_FIELDS =
  "id,name,mimeType,size,createdTime,modifiedTime,thumbnailLink,webViewLink,imageMediaMetadata(width,height),videoMediaMetadata(width,height),capabilities(canTrash,canUntrash,canDelete,canRename,canMoveItemWithinDrive),md5Checksum,trashedTime,explicitlyTrashed";

interface GoogleFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
  webViewLink?: string;
  imageMediaMetadata?: { width?: number; height?: number };
  videoMediaMetadata?: { width?: number; height?: number };
  capabilities?: { canTrash?: boolean; canUntrash?: boolean; canDelete?: boolean; canRename?: boolean; canMoveItemWithinDrive?: boolean };
  md5Checksum?: string;
  trashedTime?: string;
  explicitlyTrashed?: boolean;
  parents?: string[];
  trashed?: boolean;
}

export type MediaKind = "thumb" | "file" | "download";

export function mediaLink(ctx: OwnerContext, accountId: string, fileId: string, kind: MediaKind, thumbnailLink?: string | null): string {
  // The end time is rounded up to the next 6 hours, so the same file gets the same link for up to
  // 6 hours and the phone can reuse the picture it already has. Links last 2 to 8 hours.
  const block = 6 * 60 * 60;
  const exp = Math.ceil(Date.now() / 1000 / block) * block + MEDIA_LINK_SECONDS;
  const payload: Record<string, unknown> & { exp: number } = { o: ctx.userId, a: accountId, f: fileId, k: kind, exp };
  // A thumbnail link carries Google's picture address, so the server can skip asking Drive for it.
  const sized = kind === "thumb" ? googleThumbSize(thumbnailLink, THUMB_SIZE, { server: true }) : null;
  if (sized) payload.u = sized;
  return `/api/master-drive/media?t=${encodeURIComponent(sign(ctx.config.master, "media", payload))}`;
}

function toItem(ctx: OwnerContext, account: LinkedAccount, file: GoogleFile): DriveItem {
  const kind = fileKind(file.mimeType);
  const meta = file.imageMediaMetadata ?? file.videoMediaMetadata;
  return {
    accountId: account.id,
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    kind,
    size: file.size ? Number(file.size) : null,
    time: file.createdTime ?? file.modifiedTime ?? null,
    modifiedTime: file.modifiedTime ?? null,
    width: meta?.width ?? null,
    height: meta?.height ?? null,
    thumbUrl: file.thumbnailLink ? mediaLink(ctx, account.id, file.id, "thumb", file.thumbnailLink) : null,
    thumbDirect: kind !== "folder" ? googleThumbSize(file.thumbnailLink, THUMB_SIZE) : null,
    previewDirect: kind === "image" ? googleThumbSize(file.thumbnailLink, PREVIEW_SIZE) : null,
    fileUrl: kind === "image" || kind === "video" ? mediaLink(ctx, account.id, file.id, "file") : null,
    // Google Docs, Sheets and Slides have no bytes to download; they open in Drive instead.
    downloadUrl: kind !== "folder" && !file.mimeType.startsWith("application/vnd.google-apps.") ? mediaLink(ctx, account.id, file.id, "download") : null,
    md5: typeof file.md5Checksum === "string" && /^[0-9a-f]{32}$/i.test(file.md5Checksum) ? file.md5Checksum.toLowerCase() : null,
    webViewLink: file.webViewLink && file.webViewLink.startsWith("https://") ? file.webViewLink : null,
    canTrash: file.capabilities?.canTrash === true,
    canRename: file.capabilities?.canRename === true,
    canMove: file.capabilities?.canMoveItemWithinDrive === true,
    canRestore: file.capabilities?.canUntrash === true,
    canDelete: file.capabilities?.canDelete === true,
    trashedTime: file.trashedTime ?? null,
  };
}

/** One page of files from one Drive. */
export async function listFiles(
  ctx: OwnerContext,
  account: LinkedAccount,
  options: { q: string; orderBy: string; pageSize: number; pageToken?: string; onlyExplicitlyTrashed?: boolean }
): Promise<{ items: DriveItem[]; nextPageToken: string | null }> {
  const params = new URLSearchParams({
    q: options.q,
    orderBy: options.orderBy,
    pageSize: String(options.pageSize),
    fields: `nextPageToken,files(${FILE_FIELDS})`,
    spaces: "drive",
    corpora: "user",
  });
  if (options.pageToken) params.set("pageToken", options.pageToken);
  const body = await driveJson<{ files?: GoogleFile[]; nextPageToken?: string }>(ctx, account, `/files?${params}`);
  // In the trash, files inside a trashed folder come back too; show only what was put there.
  const files = (body.files ?? []).filter((f) => !options.onlyExplicitlyTrashed || f.explicitlyTrashed !== false);
  return { items: files.map((f) => toItem(ctx, account, f)), nextPageToken: body.nextPageToken ?? null };
}

export async function getFileMeta(ctx: OwnerContext, account: LinkedAccount, fileId: string): Promise<GoogleFile> {
  return driveJson<GoogleFile>(ctx, account, `/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent("id,name,mimeType,size,thumbnailLink")}`);
}

export class ManageNotAllowed extends Error {}

/**
 * Renames, moves, trashes or restores one file in one Drive, or deletes it for good. "trash" only
 * moves the file to Drive's trash (Google keeps it 30 days). "delete" is permanent and only works on
 * a file that is already in the trash, so nothing can skip the trash by mistake. Moving stays inside
 * the same Drive. Returns the file as the screen sees it (null after a permanent delete).
 */
export async function manageFile(
  ctx: OwnerContext,
  account: LinkedAccount,
  fileId: string,
  change: { action: "trash" } | { action: "restore" } | { action: "delete" } | { action: "rename"; name: string } | { action: "move"; folderId: string }
): Promise<DriveItem | null> {
  if (!canManage(account.scopes)) throw new ManageNotAllowed(`Reconnect ${account.email} on the Accounts tab to turn on rename, move and delete.`);
  const fields = encodeURIComponent(FILE_FIELDS);
  const path = `/files/${encodeURIComponent(fileId)}`;
  const patch = (query: string, body: Record<string, unknown>) =>
    driveJson<GoogleFile>(ctx, account, `${path}?fields=${fields}${query}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  if (change.action === "delete") {
    const current = await driveJson<GoogleFile>(ctx, account, `${path}?fields=trashed`);
    if (current.trashed !== true) throw new ManageNotAllowed("Only files in the trash can be deleted for good. Delete it first.");
    const res = await driveFetch(ctx, account, `${DRIVE_API}${path}`, { method: "DELETE" });
    if (!res.ok && res.status !== 404) {
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(body.error?.message ?? `Google Drive answered ${res.status}`);
    }
    return null;
  }

  let file: GoogleFile;
  if (change.action === "trash") file = await patch("", { trashed: true });
  else if (change.action === "restore") file = await patch("", { trashed: false });
  else if (change.action === "rename") file = await patch("", { name: change.name });
  else {
    if (change.folderId === fileId) throw new ManageNotAllowed("A folder can't go inside itself.");
    const current = await driveJson<GoogleFile>(ctx, account, `${path}?fields=parents`);
    const parents = (current.parents ?? []).filter((p) => p !== change.folderId);
    const query = `&addParents=${encodeURIComponent(change.folderId)}${parents.length ? `&removeParents=${encodeURIComponent(parents.join(","))}` : ""}`;
    file = await patch(query, {});
  }
  return toItem(ctx, account, file);
}

/** Deletes everything in this Drive's trash for good (only files this account owns). */
export async function emptyTrash(ctx: OwnerContext, account: LinkedAccount): Promise<void> {
  if (!canManage(account.scopes)) throw new ManageNotAllowed(`Reconnect ${account.email} on the Accounts tab to turn on emptying the trash.`);
  const res = await driveFetch(ctx, account, `${DRIVE_API}/files/trash`, { method: "DELETE" });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(body.error?.message ?? `Google Drive answered ${res.status}`);
  }
}

const folderCache = new Map<string, string>();

/** The "Master Drive uploads" folder at the top of this Drive, made the first time it's needed. */
export async function uploadFolderId(ctx: OwnerContext, account: LinkedAccount): Promise<string> {
  const cached = folderCache.get(account.id);
  if (cached) return cached;
  const q = `name='${UPLOAD_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false`;
  const found = await driveJson<{ files?: { id: string }[] }>(
    ctx,
    account,
    `/files?${new URLSearchParams({ q, fields: "files(id)", pageSize: "1", spaces: "drive" })}`
  );
  let id = found.files?.[0]?.id;
  if (!id) {
    const made = await driveJson<{ id: string }>(ctx, account, "/files?fields=id", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: UPLOAD_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder", parents: ["root"] }),
    });
    id = made.id;
  }
  folderCache.set(account.id, id);
  return id;
}

/** Turns a thrown error into a response for the screen. */
export function errorResponse(e: unknown): NextResponse {
  if (e instanceof KeyMismatchError) return json({ error: e.message, code: "key_mismatch" }, 409);
  if (e instanceof ReconnectNeeded) return json({ error: e.message, code: "reconnect" }, 409);
  if (e instanceof ManageNotAllowed) return json({ error: e.message, code: "not_allowed" }, 409);
  console.error("Master Drive:", e);
  return json({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
}
