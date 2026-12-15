"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { GamesApp } from "@/components/games/GamesApp";
import { subAppHref } from "@/lib/subApps";

export default function GamesRoutePage() {
  return (
    <MotionConfig reducedMotion="user">
      <GamesRouteInner />
    </MotionConfig>
  );
}

function GamesRouteInner() {
  const router = useRouter();
  return <GamesApp onSwitchApp={(app) => router.push(subAppHref(app))} />;
}
