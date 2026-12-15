"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { KickboxingApp } from "@/components/kickboxing/KickboxingApp";
import { subAppHref } from "@/lib/subApps";

export default function KickboxingRoutePage() {
  const router = useRouter();
  return (
    <MotionConfig reducedMotion="user">
      <KickboxingApp onSwitchApp={(app) => router.push(subAppHref(app))} />
    </MotionConfig>
  );
}
