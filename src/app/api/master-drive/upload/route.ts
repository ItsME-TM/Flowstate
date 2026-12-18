// Starts an upload to one linked Drive (owner only). The server picks the Drive (the one chosen, or
// the one with the most free space that fits the file), makes sure its "Master Drive uploads"
// folder exists and opens a Google "resumable upload" for this one file. The browser then sends the
// file's bytes straight to that Google address, so big photos and videos don't pass through Vercel
// (which caps request size) and no Google token reaches the browser: the address only accepts this
// one file, and stops working after it's sent or after about a week.
import { pickDriveForUpload } from "@/lib/masterDrive";
import {
  DRIVE_UPLOAD_API,
  driveFetch,
  errorResponse,
  json,
  loadAccounts,
  requireOwner,
  summarizeAccounts,
  uploadFolderId,
} from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";

/** Google Drive's own limit for one file. */
const MAX_BYTES = 5 * 1024 ** 4;

export async function POST(req: Request) {
  const ctx = await requireOwner(req);
  if (!("db" in ctx)) return ctx;
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; mimeType?: unknown; size?: unknown; target?: unknown };
  const name = typeof body.name === "string" ? body.name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 250) : "";
  const mimeType = typeof body.mimeType === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(body.mimeType) ? body.mimeType : "application/octet-stream";
  const size = typeof body.size === "number" && Number.isFinite(body.size) && body.size >= 0 ? Math.floor(body.size) : -1;
  const target = typeof body.target === "string" ? body.target : "auto";
  if (!name) return json({ error: "The file needs a name." }, 400);
  if (size < 0 || size > MAX_BYTES) return json({ error: "That file is too big for Google Drive." }, 400);

  try {
    const linked = (await loadAccounts(ctx)).filter((a) => a.status === "ok");
    let accountId: string | null = null;
    if (target === "auto") {
      const summaries = await summarizeAccounts(ctx, linked);
      accountId = pickDriveForUpload(summaries, size)?.id ?? null;
      if (!accountId) return json({ error: "None of your Drives has room for this file." }, 409);
    } else {
      accountId = linked.find((a) => a.id === target)?.id ?? null;
      if (!accountId) return json({ error: "That Drive isn't linked, or needs reconnecting." }, 404);
    }
    const account = linked.find((a) => a.id === accountId)!;
    const folderId = await uploadFolderId(ctx, account);

    const origin = new URL(req.url).origin;
    const res = await driveFetch(
      ctx,
      account,
      `${DRIVE_UPLOAD_API}/files?uploadType=resumable&fields=${encodeURIComponent("id,name,mimeType,size,webViewLink")}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": mimeType,
          "X-Upload-Content-Length": String(size),
          // Lets this browser send the bytes to the upload address (CORS).
          Origin: origin,
        },
        body: JSON.stringify({ name, parents: [folderId] }),
      }
    );
    const location = res.headers.get("location");
    if (!res.ok || !location) {
      const detail = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (res.status === 403 && /storage|quota/i.test(detail.error?.message ?? "")) return json({ error: `${account.email} is full.` }, 409);
      return json({ error: detail.error?.message ?? `Google Drive answered ${res.status}` }, 502);
    }
    const uploadUrl = new URL(location);
    if (uploadUrl.protocol !== "https:" || uploadUrl.hostname !== "www.googleapis.com") return json({ error: "Unexpected upload address from Google" }, 502);
    return json({ uploadUrl: uploadUrl.toString(), account: { id: account.id, email: account.email } });
  } catch (e) {
    return errorResponse(e);
  }
}
