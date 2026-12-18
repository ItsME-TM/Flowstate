// Browser side of Master Drive: calls /api/master-drive with the owner's Flow State sign-in, and
// sends upload bytes straight to Google's one-file upload address.
import { supabase } from "@/lib/supabase";

export class DriveApiError extends Error {
  status: number;
  code: string | null;
  missing: string[];
  problem: string | null;
  constructor(status: number, body: { error?: string; code?: string; missing?: string[]; problem?: string | null }) {
    super(body.error || `Request failed (${status})`);
    this.status = status;
    this.code = body.code ?? null;
    this.missing = Array.isArray(body.missing) ? body.missing : [];
    this.problem = body.problem ?? null;
  }
}

export async function driveApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!supabase) throw new DriveApiError(503, { error: "Cloud sync isn't set up." });
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new DriveApiError(401, { error: "Sign in to Flow State first." });
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(`/api/master-drive${path}`, { ...init, headers, cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new DriveApiError(res.status, body);
  return body as T;
}

/** Sends one file to the upload address the server opened. Calls onProgress with 0..1. */
export function sendToGoogle(uploadUrl: string, file: File, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
      } else {
        reject(new Error(`Google Drive answered ${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new Error("The upload stopped. Check your connection and try again."));
    xhr.onabort = () => reject(new Error("Cancelled"));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(file);
  });
}
