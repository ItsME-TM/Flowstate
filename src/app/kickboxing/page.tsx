"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { KickboxingApp } from "@/components/kickboxing/KickboxingApp";
import { AppGate } from "@/components/AccessScreens";
import { subAppHref } from "@/lib/subApps";

export default function KickboxingRoutePage() {
  const router = useRouter();
  return (
    <MotionConfig reducedMotion="user">
      <AppGate app="kickboxing" onHome={() => router.push(subAppHref("home"))}>
        <KickboxingApp onSwitchApp={(app) => router.push(subAppHref(app))} />
      </AppGate>
    </MotionConfig>
  );
}
