"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { BooksApp } from "@/components/books/BooksApp";
import { AppGate } from "@/components/AccessScreens";
import { subAppHref } from "@/lib/subApps";

export default function BooksRoutePage() {
  return (
    <MotionConfig reducedMotion="user">
      <BooksRouteInner />
    </MotionConfig>
  );
}

function BooksRouteInner() {
  const router = useRouter();
  return (
    <AppGate app="books" onHome={() => router.push(subAppHref("home"))}>
      <BooksApp onSwitchApp={(app) => router.push(subAppHref(app))} />
    </AppGate>
  );
}
