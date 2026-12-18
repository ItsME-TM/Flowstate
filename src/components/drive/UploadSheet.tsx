"use client";

import React, { useRef, useState } from "react";
import { motion } from "framer-motion";
import { CloudUpload, X } from "lucide-react";
import { Portal } from "@/components/Portal";
import { driveApi, sendToGoogle } from "@/lib/masterDriveClient";
import { UPLOAD_FOLDER_NAME, formatBytes, freeBytes, type AccountSummary } from "@/lib/masterDrive";
import { cn } from "@/lib/utils";

/** Master Drive's upload sheet: pick a Drive (or "Most free space"), then each file goes straight to Google. */

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}

interface UploadJob {
  key: string;
  file: File;
  progress: number;
  state: "waiting" | "uploading" | "done" | "failed";
  message: string | null;
}

export function UploadSheet({
  files,
  accounts,
  onClose,
  onDone,
}: {
  files: File[];
  accounts: AccountSummary[];
  onClose: () => void;
  onDone: () => void;
}) {
  const usable = accounts.filter((a) => a.status === "ok" && !a.error);
  const [target, setTarget] = useState<string>("auto");
  const [jobs, setJobs] = useState<UploadJob[]>(() =>
    files.map((file, i) => ({ key: `${i}:${file.name}:${file.size}`, file, progress: 0, state: "waiting", message: null }))
  );
  const [running, setRunning] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const total = files.reduce((sum, f) => sum + f.size, 0);
  const finished = jobs.every((j) => j.state === "done" || j.state === "failed");
  // Whole-batch progress, by bytes sent.
  const sent = jobs.reduce((sum, j) => sum + (j.state === "done" ? j.file.size : j.state === "uploading" ? j.file.size * j.progress : 0), 0);
  const overall = total > 0 ? Math.round((sent / total) * 100) : 0;
  const doneCount = jobs.filter((j) => j.state === "done").length;
  const started = jobs.some((j) => j.state !== "waiting");

  const update = (key: string, patch: Partial<UploadJob>) => setJobs((list) => list.map((j) => (j.key === key ? { ...j, ...patch } : j)));

  const start = async () => {
    setRunning(true);
    abort.current = new AbortController();
    let anyDone = false;
    for (const job of jobs) {
      if (job.state === "done") continue;
      if (abort.current.signal.aborted) break;
      update(job.key, { state: "uploading", progress: 0, message: null });
      try {
        const opened = await driveApi<{ uploadUrl: string; account: { id: string; email: string } }>("/upload", {
          method: "POST",
          body: JSON.stringify({ name: job.file.name, mimeType: job.file.type || "application/octet-stream", size: job.file.size, target }),
        });
        await sendToGoogle(opened.uploadUrl, job.file, (p) => update(job.key, { progress: p }), abort.current.signal);
        update(job.key, { state: "done", progress: 1, message: opened.account.email });
        anyDone = true;
      } catch (e) {
        update(job.key, { state: "failed", message: errorText(e) });
      }
    }
    setRunning(false);
    if (anyDone) onDone();
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[70] bg-black/70 flex items-end sm:items-center justify-center" onClick={() => !running && onClose()}>
        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="w-full sm:max-w-md max-h-[85vh] overflow-y-auto bg-neutral-900 border border-neutral-800 rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] text-white"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold">
              Upload {files.length} {files.length === 1 ? "file" : "files"} · {formatBytes(total)}
            </h2>
            <button type="button" disabled={running} onClick={onClose} className="p-1.5 rounded-full text-neutral-400 hover:text-white disabled:opacity-40" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>

          {!started && (
            <div className="mt-4 space-y-2">
              <p className="text-xs text-neutral-400">Which Drive? Files go into a &ldquo;{UPLOAD_FOLDER_NAME}&rdquo; folder there.</p>
              <label className={cn("flex items-center gap-3 p-3 rounded-2xl border cursor-pointer", target === "auto" ? "border-blue-500/60 bg-blue-500/10" : "border-neutral-800")}>
                <input type="radio" name="target" checked={target === "auto"} onChange={() => setTarget("auto")} className="accent-blue-500" />
                <span className="text-sm font-semibold">Most free space</span>
                <span className="text-[11px] text-neutral-400 ml-auto">picked for each file</span>
              </label>
              {usable.map((a) => {
                const free = freeBytes(a.quota);
                return (
                  <label key={a.id} className={cn("flex items-center gap-3 p-3 rounded-2xl border cursor-pointer", target === a.id ? "border-blue-500/60 bg-blue-500/10" : "border-neutral-800")}>
                    <input type="radio" name="target" checked={target === a.id} onChange={() => setTarget(a.id)} className="accent-blue-500" />
                    <span className="text-sm truncate">{a.email}</span>
                    <span className="text-[11px] text-neutral-400 ml-auto flex-shrink-0">{free === Infinity ? "no limit" : free !== null ? `${formatBytes(free)} free` : ""}</span>
                  </label>
                );
              })}
            </div>
          )}

          {started && (
            <div className="mt-3" role="status" aria-live="polite">
              <div className="flex justify-between text-[11px] text-neutral-400">
                <span>
                  {doneCount} of {jobs.length} uploaded
                </span>
                <span>{overall}%</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-neutral-800 overflow-hidden">
                <div className="h-full bg-blue-500 transition-[width]" style={{ width: `${overall}%` }} />
              </div>
            </div>
          )}

          <ul className="mt-4 space-y-2">
            {jobs.map((job) => (
              <li key={job.key} className="p-2.5 rounded-xl bg-neutral-950/60 border border-neutral-800">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate">{job.file.name}</span>
                  <span
                    className={cn(
                      "flex-shrink-0 font-semibold",
                      job.state === "done" ? "text-emerald-300" : job.state === "failed" ? "text-red-300" : "text-neutral-400"
                    )}
                  >
                    {job.state === "done" ? "Done" : job.state === "failed" ? "Failed" : job.state === "uploading" ? `${Math.round(job.progress * 100)}%` : formatBytes(job.file.size)}
                  </span>
                </div>
                {job.state === "uploading" && (
                  <div className="mt-1.5 h-1 rounded-full bg-neutral-800 overflow-hidden">
                    <div className="h-full bg-blue-500 transition-[width]" style={{ width: `${Math.round(job.progress * 100)}%` }} />
                  </div>
                )}
                {job.message && <p className={cn("mt-1 text-[11px]", job.state === "failed" ? "text-red-300" : "text-neutral-500")}>{job.state === "done" ? `In ${job.message}` : job.message}</p>}
              </li>
            ))}
          </ul>

          <div className="mt-4 flex gap-2">
            {running ? (
              <button type="button" onClick={() => abort.current?.abort()} className="flex-1 py-2.5 rounded-full bg-neutral-800 text-sm font-semibold">
                Stop after this file
              </button>
            ) : finished && started ? (
              <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 text-sm font-bold">
                Close
              </button>
            ) : (
              <button
                type="button"
                disabled={usable.length === 0}
                onClick={() => void start()}
                className="flex-1 py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-sm font-bold flex items-center justify-center gap-1.5"
              >
                <CloudUpload className="w-4 h-4" /> {started ? "Retry failed" : "Upload"}
              </button>
            )}
          </div>
          {usable.length === 0 && <p className="mt-2 text-[11px] text-amber-300">Link a Google account first, on the Accounts tab.</p>}
        </motion.div>
      </div>
    </Portal>
  );
}
