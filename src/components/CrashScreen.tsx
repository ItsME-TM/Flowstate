"use client";

import React, { useEffect } from "react";

/**
 * Shown instead of a blank page when something in the app crashes. Plain markup on purpose: it must
 * work even when the rest of the app doesn't.
 */
export function CrashScreen({ error, onRetry }: { error: Error; onRetry: () => void }) {
  useEffect(() => {
    console.error("Flow State crashed:", error);
  }, [error]);

  // A part of the app that couldn't be downloaded: no connection, or a new version just came out.
  const missingPart = error.name === "ChunkLoadError" || /loading (css )?chunk|dynamically imported module/i.test(error.message);

  return (
    <div className="fixed inset-0 bg-neutral-950 text-white flex items-center justify-center px-6">
      <div className="w-full max-w-sm text-center" role="alert">
        <h1 className="text-xl font-extrabold tracking-tight">
          {missingPart ? "This screen couldn't load" : "Something went wrong"}
        </h1>
        <p className="mt-1.5 text-sm text-neutral-400">
          {missingPart
            ? "Check your connection, then try again."
            : "This screen stopped working. What you saved on this device is still here."}
        </p>
        <div className="mt-6 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => (missingPart ? window.location.reload() : onRetry())}
            className="px-4 py-2.5 rounded-full bg-red-500 hover:bg-red-400 text-sm font-bold"
          >
            Try again
          </button>
          <button
            type="button"
            // A full load, not a route change: it clears whatever crashed.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            onClick={() => window.location.assign("/")}
            className="px-4 py-2.5 rounded-full bg-neutral-900 border border-neutral-800 text-sm font-semibold text-neutral-200 hover:text-white"
          >
            Back to your apps
          </button>
        </div>
      </div>
    </div>
  );
}
