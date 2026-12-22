"use client";

import { CrashScreen } from "@/components/CrashScreen";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return <CrashScreen error={error} onRetry={reset} />;
}
