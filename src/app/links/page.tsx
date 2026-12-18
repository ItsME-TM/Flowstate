"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { LinksApp } from "@/components/links/LinksApp";
import { AppGate } from "@/components/AccessScreens";
import { subAppHref } from "@/lib/subApps";

export default function LinksRoutePage() {
  return (
    <MotionConfig reducedMotion="user">
      <LinksRouteInner />
    </MotionConfig>
  );
}

function LinksRouteInner() {
  const router = useRouter();
  return (
    <AppGate app="links" onHome={() => router.push(subAppHref("home"))}>
      <LinksApp onSwitchApp={(app) => router.push(subAppHref(app))} />
    </AppGate>
  );
}
