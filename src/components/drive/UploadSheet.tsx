"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { CloudUpload, Loader2, RotateCw, X } from "lucide-react";
import { Portal } from "@/components/Portal";
import { KindIcon } from "@/components/drive/DriveBits";
import { driveApi, sendToGoogle } from "@/lib/masterDriveClient";
import {
  UPLOADS_AT_ONCE,
  UPLOAD_FOLDER_NAME,
  UPLOAD_START_BATCH,
  fileKind,
  formatBytes,
  freeBytes,
  type AccountSummary,
} from "@/lib/masterDrive";
import { cn } from "@/lib/utils";

/**
 * Master Drive's upload sheet: pick a Drive (or "Most free space"), then each file goes straight to
 * Google. The server only opens the upload addresses, ten files per call; the bytes never pass
 * through it. Three files send at the same time, and a file that fails can be tried again alone.
 * The title, the Drive choice and the button stay put; only the file list scrolls.
 */

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}

type JobState = "waiting" | "starting" | "uploading" | "done" | "failed";

interface UploadJob {
  key: string;
  file: File;
  progress: number;
  state: JobState;
  message: string | null;
}

type Opened = { uploadUrl: string; account: { id: string; email: string } } | { error: string };

/** Runs `work` over `items`, at most `limit` at a time. */
async function inPool<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await work(item);
    }
  });
  await Promise.all(runners);
}

/** A small square picture of the file: the photo itself, a video's first frame, or its kind's icon. */
function UploadThumb({ file }: { file: File }) {
  const kind = fileKind(file.type || "");
  const canShow = kind === "image" || kind === "video";
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!canShow) return;
    const made = URL.createObjectURL(file);
    const frame = window.requestAnimationFrame(() => setUrl(made));
    return () => {
      window.cancelAnimationFrame(frame);
      URL.revokeObjectURL(made);
    };
  }, [file, canShow]);

  return (
    <div className="w-10 h-10 flex-shrink-0 rounded-lg overflow-hidden bg-neutral-800 flex items-center justify-center">
      {url && !failed && kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="w-full h-full object-cover" />
      ) : url && !failed && kind === "video" ? (
        // "#t=0.1" makes iPhones draw the first frame instead of a blank box.
        <video src={`${url}#t=0.1`} muted playsInline preload="metadata" onError={() => setFailed(true)} className="w-full h-full object-cover pointer-events-none" />
      ) : (
        <KindIcon kind={kind} className="w-5 h-5 text-neutral-400" />
      )}
    </div>
  );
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
  const [batchRunning, setBatchRunning] = useState(false);
  // Every upload in flight, so Stop can cancel them all (the batch and any single Try again).
  const controllers = useRef(new Set<AbortController>());
  useEffect(() => {
    const live = controllers.current;
    return () => live.forEach((c) => c.abort());
  }, []);

  const total = files.reduce((sum, f) => sum + f.size, 0);
  const busy = batchRunning || jobs.some((j) => j.state === "starting" || j.state === "uploading");
  const started = jobs.some((j) => j.state !== "waiting");
  const finished = jobs.every((j) => j.state === "done" || j.state === "failed");
  // Whole-batch progress, by bytes sent.
  const sent = jobs.reduce((sum, j) => sum + (j.state === "done" ? j.file.size : j.state === "uploading" ? j.file.size * j.progress : 0), 0);
  const overall = total > 0 ? Math.round((sent / total) * 100) : 0;
  const doneCount = jobs.filter((j) => j.state === "done").length;
  const failedCount = jobs.filter((j) => j.state === "failed").length;
  const waitingCount = jobs.filter((j) => j.state === "waiting").length;

  const update = (key: string, patch: Partial<UploadJob>) => setJobs((list) => list.map((j) => (j.key === key ? { ...j, ...patch } : j)));
  const setMany = (keys: string[], patch: Partial<UploadJob>) => {
    const wanted = new Set(keys);
    setJobs((list) => list.map((j) => (wanted.has(j.key) ? { ...j, ...patch } : j)));
  };

  /** Asks the server for upload addresses for up to ten files in one call. */
  const open = async (list: UploadJob[]): Promise<Opened[]> => {
    try {
      const res = await driveApi<{ results: Opened[] }>("/upload", {
        method: "POST",
        body: JSON.stringify({
          target,
          files: list.map((j) => ({ name: j.file.name, mimeType: j.file.type || "application/octet-stream", size: j.file.size })),
        }),
      });
      return list.map((_, i) => res.results?.[i] ?? { error: "Couldn't start this upload" });
    } catch (e) {
      return list.map(() => ({ error: errorText(e) }));
    }
  };

  /** Sends one file to the address it was given. True when it reached Google. */
  const send = async (job: UploadJob, opened: Opened, signal: AbortSignal): Promise<boolean> => {
    if (signal.aborted) {
      update(job.key, { state: "waiting", progress: 0, message: null });
      return false;
    }
    if ("error" in opened) {
      update(job.key, { state: "failed", progress: 0, message: opened.error });
      return false;
    }
    update(job.key, { state: "uploading", progress: 0, message: null });
    try {
      await sendToGoogle(opened.uploadUrl, job.file, (p) => update(job.key, { progress: p }), signal);
      update(job.key, { state: "done", progress: 1, message: opened.account.email });
      return true;
    } catch (e) {
      // Stopped by the user: back in the queue, not a failure.
      if (signal.aborted) update(job.key, { state: "waiting", progress: 0, message: null });
      else update(job.key, { state: "failed", message: errorText(e) });
      return false;
    }
  };

  /** Uploads every file that isn't done: ten addresses per server call, three files sending at once. */
  const start = async () => {
    const list = jobs.filter((j) => j.state === "waiting" || j.state === "failed");
    if (list.length === 0) return;
    const controller = new AbortController();
    controllers.current.add(controller);
    setBatchRunning(true);
    setMany(
      list.map((j) => j.key),
      { state: "waiting", progress: 0, message: null }
    );
    let anyDone = false;
    const chunks: UploadJob[][] = [];
    for (let i = 0; i < list.length; i += UPLOAD_START_BATCH) chunks.push(list.slice(i, i + UPLOAD_START_BATCH));
    // The next ten addresses are fetched while the current ten upload.
    let nextOpen: Promise<Opened[]> | null = open(chunks[0]);
    for (let c = 0; c < chunks.length; c++) {
      if (controller.signal.aborted || !nextOpen) break;
      const chunk = chunks[c];
      const keys = chunk.map((j) => j.key);
      setMany(keys, { state: "starting" });
      const opened = await nextOpen;
      nextOpen = c + 1 < chunks.length && !controller.signal.aborted ? open(chunks[c + 1]) : null;
      // Opened and queued: each turns to "uploading" when one of the three slots frees up.
      setMany(keys, { state: "waiting" });
      await inPool(
        chunk.map((job, i) => ({ job, opened: opened[i] })),
        UPLOADS_AT_ONCE,
        async ({ job, opened: one }) => {
          if (await send(job, one, controller.signal)) anyDone = true;
        }
      );
    }
    controllers.current.delete(controller);
    setBatchRunning(false);
    if (anyDone) onDone();
  };

  /** Tries one failed file again, with a fresh upload address. */
  const retryOne = async (job: UploadJob) => {
    const controller = new AbortController();
    controllers.current.add(controller);
    update(job.key, { state: "starting", progress: 0, message: null });
    const [opened] = await open([job]);
    const ok = await send(job, opened, controller.signal);
    controllers.current.delete(controller);
    if (ok) onDone();
  };

  const stopAll = () => controllers.current.forEach((c) => c.abort());

  const mainLabel = !started ? "Upload" : waitingCount > 0 ? `Upload ${waitingCount} left` : `Try ${failedCount} failed again`;

  return (
    <Portal>
      <div className="fixed inset-0 z-[70] bg-black/70 flex items-end sm:items-center justify-center" onClick={() => !busy && onClose()}>
        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="w-full sm:max-w-md max-h-[85dvh] flex flex-col overflow-hidden bg-neutral-900 border border-neutral-800 rounded-t-3xl sm:rounded-3xl text-white"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Stays put: title, then the Drive choice or the overall progress. */}
          <div className="flex-shrink-0 px-5 pt-5 pb-3 border-b border-neutral-800">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold">
                Upload {files.length} {files.length === 1 ? "file" : "files"} · {formatBytes(total)}
              </h2>
              <button type="button" disabled={busy} onClick={onClose} className="p-1.5 rounded-full text-neutral-400 hover:text-white disabled:opacity-40" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>

            {!started && (
              <div className="mt-3">
                <p className="text-xs text-neutral-400">Which Drive? Files go into a &ldquo;{UPLOAD_FOLDER_NAME}&rdquo; folder there.</p>
                <div className="mt-2 flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="radiogroup" aria-label="Drive">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={target === "auto"}
                    onClick={() => setTarget("auto")}
                    className={cn(
                      "flex-shrink-0 px-3 py-2 rounded-2xl border text-left",
                      target === "auto" ? "border-blue-500/60 bg-blue-500/10" : "border-neutral-800"
                    )}
                  >
                    <span className="block text-xs font-semibold">Most free space</span>
                    <span className="block text-[10px] text-neutral-400">picked for each file</span>
                  </button>
                  {usable.map((a) => {
                    const free = freeBytes(a.quota);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        role="radio"
                        aria-checked={target === a.id}
                        onClick={() => setTarget(a.id)}
                        className={cn(
                          "flex-shrink-0 max-w-[13rem] px-3 py-2 rounded-2xl border text-left",
                          target === a.id ? "border-blue-500/60 bg-blue-500/10" : "border-neutral-800"
                        )}
                      >
                        <span className="block text-xs font-semibold truncate">{a.email}</span>
                        <span className="block text-[10px] text-neutral-400">
                          {free === Infinity ? "no limit" : free !== null ? `${formatBytes(free)} free` : "\u00a0"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {started && (
              <div className="mt-3" role="status" aria-live="polite">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>
                    {doneCount} of {jobs.length} uploaded{failedCount > 0 ? ` · ${failedCount} failed` : ""}
                  </span>
                  <span>{overall}%</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-neutral-800 overflow-hidden">
                  <div className="h-full bg-blue-500 transition-[width]" style={{ width: `${overall}%` }} />
                </div>
              </div>
            )}
          </div>

          {/* The only part that scrolls. */}
          <ul className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-3 space-y-2">
            {jobs.map((job) => (
              <li key={job.key} className="flex items-center gap-3 p-2 rounded-xl bg-neutral-950/60 border border-neutral-800">
                <UploadThumb file={job.file} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate">{job.file.name}</span>
                    <span
                      className={cn(
                        "flex-shrink-0 font-semibold",
                        job.state === "done" ? "text-emerald-300" : job.state === "failed" ? "text-red-300" : "text-neutral-400"
                      )}
                    >
                      {job.state === "done"
                        ? "Done"
                        : job.state === "failed"
                          ? "Failed"
                          : job.state === "uploading"
                            ? `${Math.round(job.progress * 100)}%`
                            : job.state === "starting"
                              ? "Starting"
                              : formatBytes(job.file.size)}
                    </span>
                  </div>
                  {job.state === "uploading" && (
                    <div className="mt-1.5 h-1 rounded-full bg-neutral-800 overflow-hidden">
                      <div className="h-full bg-blue-500 transition-[width]" style={{ width: `${Math.round(job.progress * 100)}%` }} />
                    </div>
                  )}
                  {job.message && (
                    <p className={cn("mt-1 text-[11px] break-words", job.state === "failed" ? "text-red-300" : "text-neutral-500")}>
                      {job.state === "done" ? `In ${job.message}` : job.message}
                    </p>
                  )}
                </div>
                {job.state === "failed" && (
                  <button
                    type="button"
                    onClick={() => void retryOne(job)}
                    className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-[11px] font-semibold"
                    aria-label={`Try ${job.file.name} again`}
                  >
                    <RotateCw className="w-3 h-3" /> Try again
                  </button>
                )}
                {job.state === "starting" && <Loader2 className="w-4 h-4 flex-shrink-0 animate-spin text-neutral-500" />}
              </li>
            ))}
          </ul>

          {/* Stays put: the button. */}
          <div className="flex-shrink-0 px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] border-t border-neutral-800">
            <div className="flex gap-2">
              {busy ? (
                <button type="button" onClick={stopAll} className="flex-1 py-2.5 rounded-full bg-neutral-800 text-sm font-semibold">
                  Stop
                </button>
              ) : finished && started && failedCount === 0 ? (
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
                  {started ? <RotateCw className="w-4 h-4" /> : <CloudUpload className="w-4 h-4" />} {mainLabel}
                </button>
              )}
            </div>
            {usable.length === 0 && <p className="mt-2 text-[11px] text-amber-300">Link a Google account first, on the Accounts tab.</p>}
          </div>
        </motion.div>
      </div>
    </Portal>
  );
}
