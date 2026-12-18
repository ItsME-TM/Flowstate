// Starts uploads to the linked Drives (owner only). The server picks the Drive for each file (the
// one chosen, or the one with the most free space left), makes sure its "Master Drive uploads"
// folder exists and opens a Google "resumable upload" per file. The browser then sends each file's
// bytes straight to that Google address, so big photos and videos never pass through Vercel (which
// caps request size) and no Google token reaches the browser: each address only accepts its one
// file, and stops working after it's sent or after about a week.
//
// One call can open up to UPLOAD_START_BATCH files at once ({ files: [...] }), so the Drive space and
// folder lookups happen once per batch instead of once per file. A single { name, mimeType, size }
// still works.
import { UPLOAD_START_BATCH, assignDrives } from "@/lib/masterDrive";
import {
  DRIVE_UPLOAD_API,
  KeyMismatchError,
  driveFetch,
  errorResponse,
  json,
  loadAccounts,
  requireOwner,
  summarizeAccounts,
  uploadFolderId,
  type LinkedAccount,
  type OwnerContext,
} from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";

/** Google Drive's own limit for one file. */
const MAX_BYTES = 5 * 1024 ** 4;

interface FileRequest {
  name: string;
  mimeType: string;
  size: number;
}

type Opened = { uploadUrl: string; account: { id: string; email: string } } | { error: string };

function readFile(raw: unknown): FileRequest | { error: string } {
  const body = (raw && typeof raw === "object" ? raw : {}) as { name?: unknown; mimeType?: unknown; size?: unknown };
  const name = typeof body.name === "string" ? body.name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 250) : "";
  const mimeType = typeof body.mimeType === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(body.mimeType) ? body.mimeType : "application/octet-stream";
  const size = typeof body.size === "number" && Number.isFinite(body.size) && body.size >= 0 ? Math.floor(body.size) : -1;
  if (!name) return { error: "The file needs a name." };
  if (size < 0 || size > MAX_BYTES) return { error: "That file is too big for Google Drive." };
  return { name, mimeType, size };
}

async function openSession(ctx: OwnerContext, account: LinkedAccount, folderId: string, file: FileRequest, origin: string): Promise<Opened> {
  const res = await driveFetch(
    ctx,
    account,
    `${DRIVE_UPLOAD_API}/files?uploadType=resumable&fields=${encodeURIComponent("id,name,mimeType,size,webViewLink")}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": file.mimeType,
        "X-Upload-Content-Length": String(file.size),
        // Lets this browser send the bytes to the upload address (CORS).
        Origin: origin,
      },
      body: JSON.stringify({ name: file.name, parents: [folderId] }),
    }
  );
  const location = res.headers.get("location");
  if (!res.ok || !location) {
    const detail = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (res.status === 403 && /storage|quota/i.test(detail.error?.message ?? "")) return { error: `${account.email} is full.` };
    return { error: detail.error?.message ?? `Google Drive answered ${res.status}` };
  }
  const uploadUrl = new URL(location);
  if (uploadUrl.protocol !== "https:" || uploadUrl.hostname !== "www.googleapis.com") return { error: "Unexpected upload address from Google" };
  return { uploadUrl: uploadUrl.toString(), account: { id: account.id, email: account.email } };
}

export async function POST(req: Request) {
  const ctx = await requireOwner(req);
  if (!("db" in ctx)) return ctx;
  const body = (await req.json().catch(() => ({}))) as { files?: unknown; target?: unknown };
  const batch = Array.isArray(body.files);
  const raw = batch ? (body.files as unknown[]) : [body];
  if (raw.length === 0) return json({ results: [] });
  if (raw.length > UPLOAD_START_BATCH) return json({ error: `Send at most ${UPLOAD_START_BATCH} files per call.` }, 400);
  const target = typeof body.target === "string" ? body.target : "auto";
  const files = raw.map(readFile);
  if (!batch && "error" in files[0]) return json({ error: files[0].error }, 400);

  try {
    const linked = (await loadAccounts(ctx)).filter((a) => a.status === "ok");
    // Which Drive each file goes to (null: none has room, or the chosen one isn't linked).
    let accountIds: (string | null)[];
    if (target === "auto") {
      const summaries = await summarizeAccounts(ctx, linked);
      const sizes = files.map((f) => ("error" in f ? 0 : f.size));
      accountIds = assignDrives(summaries, sizes);
    } else {
      const id = linked.find((a) => a.id === target)?.id ?? null;
      if (!id) return json({ error: "That Drive isn't linked, or needs reconnecting." }, 404);
      accountIds = files.map(() => id);
    }

    const origin = new URL(req.url).origin;
    const folders = new Map<string, Promise<string>>();
    const folderFor = (account: LinkedAccount) => {
      let folder = folders.get(account.id);
      if (!folder) {
        folder = uploadFolderId(ctx, account);
        folders.set(account.id, folder);
      }
      return folder;
    };

    const results: Opened[] = await Promise.all(
      files.map(async (file, i): Promise<Opened> => {
        if ("error" in file) return file;
        const account = linked.find((a) => a.id === accountIds[i]);
        if (!account) return { error: "None of your Drives has room for this file." };
        try {
          return await openSession(ctx, account, await folderFor(account), file, origin);
        } catch (e) {
          if (e instanceof KeyMismatchError) throw e;
          return { error: e instanceof Error ? e.message : "Couldn't start this upload" };
        }
      })
    );

    if (batch) return json({ results });
    const only = results[0];
    if ("error" in only) return json({ error: only.error }, /room|full/.test(only.error) ? 409 : 502);
    return json(only);
  } catch (e) {
    return errorResponse(e);
  }
}
