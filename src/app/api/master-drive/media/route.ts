// A thumbnail or a photo/video from one linked Drive, for <img> and <video> tags, which can't send
// a sign-in. The link itself is the permission: signed by the server for one file of one account,
// for 2 hours (see mediaLink in src/lib/masterDriveServer.ts). Videos stream with Range requests.
// Files are served with a locked-down Content-Security-Policy and never as HTML, so a file in a
// Drive can't run code on Flow State's site. k=download sends any file (not Google Docs) as a
// download to save on the phone.
import { NextResponse } from "next/server";
import { verify } from "@/lib/masterDriveCrypto";
import { dbClient, driveFetch, getFileMeta, readConfig, type LinkedAccount, type OwnerContext } from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface MediaPayload {
  o: string;
  a: string;
  f: string;
  k: "thumb" | "file" | "download";
  exp: number;
}

const SAFE_HEADERS = {
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
};

function fail(status: number, message: string) {
  return new NextResponse(message, { status, headers: { ...SAFE_HEADERS, "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });
}

export async function GET(req: Request) {
  const config = readConfig();
  if ("missing" in config) return fail(503, "Not set up");
  const payload = verify<MediaPayload>(config.master, "media", new URL(req.url).searchParams.get("t"));
  if (!payload || !/^[0-9a-f-]{36}$/i.test(payload.a) || !/^[A-Za-z0-9_-]{1,200}$/.test(payload.f)) {
    return fail(403, "This link has expired. Refresh Master Drive.");
  }

  const db = dbClient();
  if (!db) return fail(503, "Not set up");
  const { data, error } = await db.rpc("master_drive_account_for_media", { p_proof: config.proof, p_owner: payload.o, p_id: payload.a });
  const row = Array.isArray(data) ? (data[0] as Record<string, string> | undefined) : undefined;
  if (error || !row) return fail(404, "That account isn't linked any more.");

  const account: LinkedAccount = {
    id: row.id,
    googleSub: row.google_sub,
    email: row.email,
    name: null,
    sealed: row.token_ciphertext,
    scopes: [],
    status: row.status === "reconnect" ? "reconnect" : "ok",
    statusDetail: null,
    connectedAt: "",
  };
  const ctx: OwnerContext = { db, userId: payload.o, config };

  try {
    if (payload.k === "thumb") {
      const meta = await getFileMeta(ctx, account, payload.f);
      if (!meta.thumbnailLink) return fail(404, "No thumbnail");
      const thumbUrl = new URL(meta.thumbnailLink);
      if (!thumbUrl.hostname.endsWith(".googleusercontent.com") && !thumbUrl.hostname.endsWith(".google.com")) return fail(502, "Unexpected thumbnail host");
      // Ask for a sharper picture than Google's default 220 px.
      const sized = meta.thumbnailLink.replace(/=s\d+$/, "=s480");
      const upstream = await driveFetch(ctx, account, sized);
      if (!upstream.ok || !upstream.body) return fail(502, "Couldn't load the thumbnail");
      const type = upstream.headers.get("content-type") ?? "";
      return new NextResponse(upstream.body, {
        status: 200,
        headers: {
          ...SAFE_HEADERS,
          "Content-Type": type.startsWith("image/") && !type.includes("svg") ? type : "image/jpeg",
          "Cache-Control": "private, max-age=3600",
        },
      });
    }

    const meta = await getFileMeta(ctx, account, payload.f);
    if (payload.k === "download") {
      if (meta.mimeType.startsWith("application/vnd.google-apps.")) return fail(415, "Google Docs, Sheets and Slides open in Google Drive");
      const upstream = await driveFetch(ctx, account, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(payload.f)}?alt=media`);
      if (!upstream.ok || !upstream.body) return fail(502, "Couldn't download the file");
      const out = new Headers(SAFE_HEADERS);
      // Always a download, never shown on this site.
      out.set("Content-Type", "application/octet-stream");
      out.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(meta.name)}`);
      out.set("Cache-Control", "private, no-store");
      const length = upstream.headers.get("content-length");
      if (length) out.set("Content-Length", length);
      return new NextResponse(upstream.body, { status: 200, headers: out });
    }
    const isMedia = meta.mimeType.startsWith("image/") || meta.mimeType.startsWith("video/");
    if (!isMedia) return fail(415, "Only photos and videos open here");
    const headers = new Headers();
    const range = req.headers.get("range");
    if (range && /^bytes=\d*-\d*$/.test(range)) headers.set("Range", range);
    const upstream = await driveFetch(ctx, account, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(payload.f)}?alt=media`, { headers });
    if (!(upstream.ok || upstream.status === 206) || !upstream.body) return fail(502, "Couldn't load the file");

    const out = new Headers(SAFE_HEADERS);
    // SVG can carry script: send it as a download, never shown on this site.
    const svg = meta.mimeType.includes("svg");
    out.set("Content-Type", svg ? "application/octet-stream" : meta.mimeType);
    out.set("Content-Disposition", `${svg ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(meta.name)}`);
    out.set("Cache-Control", "private, max-age=3600");
    out.set("Accept-Ranges", "bytes");
    for (const name of ["content-length", "content-range"]) {
      const value = upstream.headers.get(name);
      if (value) out.set(name, value);
    }
    return new NextResponse(upstream.body, { status: upstream.status, headers: out });
  } catch (e) {
    return fail(e instanceof Error && /Reconnect|sign-in/.test(e.message) ? 409 : 502, "Couldn't load this from Google Drive");
  }
}
