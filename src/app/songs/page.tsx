"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { TrendingApp } from "@/components/trending/TrendingApp";
import { AppGate } from "@/components/AccessScreens";
import { subAppHref } from "@/lib/subApps";

export default function SongsRoutePage() {
  return (
    <MotionConfig reducedMotion="user">
      <SongsRouteInner />
    </MotionConfig>
  );
}

function SongsRouteInner() {
  const router = useRouter();
  return (
    <AppGate app="songs" onHome={() => router.push(subAppHref("home"))}>
      <TrendingApp onSwitchApp={(app) => router.push(subAppHref(app))} />
    </AppGate>
  );
}
