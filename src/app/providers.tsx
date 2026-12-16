"use client";

import React from "react";
import { AuthProvider } from "@/context/AuthContext";
import { AuthGate } from "@/components/AuthGate";
import { AccessProvider } from "@/context/AccessContext";
import { useStandaloneViewportFix } from "@/lib/useStandaloneViewportFix";

/** Client providers shared by every route, so sign-in covers the whole app. */
export function Providers({ children }: { children: React.ReactNode }) {
  // Every screen (Tasks, Kickboxing, Games, Books, Songs, sign-in) needs this: it puts the page back
  // after iOS pans it up for the keyboard, and fixes the short home-screen viewport.
  useStandaloneViewportFix();
  return (
    <AuthProvider>
      <AuthGate>
        <AccessProvider>{children}</AccessProvider>
      </AuthGate>
    </AuthProvider>
  );
}
