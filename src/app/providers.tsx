"use client";

import React from "react";
import { AuthProvider } from "@/context/AuthContext";
import { AuthGate } from "@/components/AuthGate";
import { AccessProvider } from "@/context/AccessContext";
import { useStandaloneViewportFix } from "@/lib/useStandaloneViewportFix";
import { useServiceWorker } from "@/lib/useServiceWorker";
import { OfflineStatus } from "@/components/OfflineStatus";
import { MotionConfig } from "framer-motion";

/** Client providers shared by every route, so sign-in covers the whole app. */
export function Providers({ children }: { children: React.ReactNode }) {
  // Every screen (Tasks, Kickboxing, Games, Books, Songs, sign-in) needs this: it puts the page back
  // after iOS pans it up for the keyboard, and fixes the short home-screen viewport.
  useStandaloneViewportFix();
  // Offline support: the app shell is saved on the phone so it opens with no connection.
  useServiceWorker();
  return (
    // Reduce Motion on the phone turns off framer-motion's movement everywhere (fades still run).
    <MotionConfig reducedMotion="user">
    <AuthProvider>
      <OfflineStatus />
      <AuthGate>
        <AccessProvider>{children}</AccessProvider>
      </AuthGate>
    </AuthProvider>
    </MotionConfig>
  );
}
