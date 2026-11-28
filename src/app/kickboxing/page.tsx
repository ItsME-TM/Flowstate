"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { KickboxingApp } from "@/components/kickboxing/KickboxingApp";

export default function KickboxingRoutePage() {
  const router = useRouter();
  return (
    <MotionConfig reducedMotion="user">
      <KickboxingApp
        onOpenLauncher={() => router.push("/")}
        onSwitchToTasks={() => router.push("/?mode=tasks")}
      />
    </MotionConfig>
  );
}
