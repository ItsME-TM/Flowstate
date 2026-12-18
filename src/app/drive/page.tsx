"use client";

import React from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { AccessSplash, AppGate } from "@/components/AccessScreens";
import { subAppHref } from "@/lib/subApps";

const MasterDriveApp = dynamic(() => import("@/components/drive/MasterDriveApp").then((m) => m.MasterDriveApp), {
  ssr: false,
  loading: () => <AccessSplash />,
});

export default function DriveRoutePage() {
  return (
    <MotionConfig reducedMotion="user">
      <DriveRouteInner />
    </MotionConfig>
  );
}

function DriveRouteInner() {
  const router = useRouter();
  return (
    <AppGate app="drive" onHome={() => router.push(subAppHref("home"))}>
      <MasterDriveApp onSwitchApp={(app) => router.push(subAppHref(app))} />
    </AppGate>
  );
}
