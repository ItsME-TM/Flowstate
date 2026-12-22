"use client";

import "./globals.css";
import { CrashScreen } from "@/components/CrashScreen";

/** The last resort, when the layout itself crashes: it replaces the whole page. */
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body className="bg-[#0a0a0a]">
        <CrashScreen error={error} onRetry={reset} />
      </body>
    </html>
  );
}
