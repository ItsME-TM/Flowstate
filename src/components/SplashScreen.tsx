"use client";

import React, { useEffect, useState } from "react";

/** Total length of the intro, matching the CSS timeline in globals.css (.fs-splash). */
const SPLASH_MS = 1750;
const REDUCED_MOTION_MS = 700;
const WORD = ["F", "l", "o", "w", "S", "t", "a", "t", "e"];

/**
 * Animated intro shown over the app while it loads. It is server-rendered and driven by CSS, so it
 * starts on the very first frame (before React loads) and the app keeps loading underneath it.
 * Its first frame matches the iPhone launch image: the mark alone, centred on #0a0a0a.
 * Tap anywhere to skip. With "Reduce Motion" on, it is a short, still fade.
 */
export function SplashScreen() {
  const [state, setState] = useState<"playing" | "leaving" | "gone">("playing");

  useEffect(() => {
    const alreadySeen = document.documentElement.getAttribute("data-splash") === "off";
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const delay = alreadySeen ? 0 : reduced ? REDUCED_MOTION_MS : SPLASH_MS;
    const timer = window.setTimeout(() => setState("gone"), delay);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (state !== "leaving") return;
    const timer = window.setTimeout(() => setState("gone"), 260);
    return () => window.clearTimeout(timer);
  }, [state]);

  if (state === "gone") return null;

  return (
    <div
      id="fs-splash"
      className="fs-splash"
      data-leaving={state === "leaving" ? "" : undefined}
      aria-hidden="true"
      onPointerDown={() => setState((current) => (current === "playing" ? "leaving" : current))}
    >
      <div className="fs-splash-glow" />
      <div className="fs-splash-group">
        <div className="fs-splash-mark">
          <span className="fs-splash-ring" />
          <span className="fs-splash-ring fs-splash-ring-2" />
          <svg viewBox="40 40 112 112" width="112" height="112" className="fs-splash-svg">
            <defs>
              <linearGradient id="fs-splash-shine" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#fff" stopOpacity="0" />
                <stop offset="0.5" stopColor="#fff" stopOpacity="1" />
                <stop offset="1" stopColor="#ffd2cc" stopOpacity="0" />
              </linearGradient>
            </defs>
            <g className="fs-splash-diamond">
              <path
                d="M48 96 L96 48 L144 96 L96 144 Z"
                fill="none"
                stroke="#E44332"
                strokeWidth="8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                className="fs-splash-shine"
                d="M48 96 L96 48 L144 96 L96 144 Z"
                fill="none"
                stroke="url(#fs-splash-shine)"
                strokeWidth="8"
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength="100"
              />
            </g>
            <circle className="fs-splash-dot" cx="96" cy="96" r="20" fill="#E44332" />
          </svg>
        </div>
        <div className="fs-splash-word">
          {WORD.map((letter, index) => (
            <span
              key={index}
              className={index >= 4 ? "fs-splash-letter fs-splash-accent" : "fs-splash-letter"}
              style={{ animationDelay: `${560 + index * 38}ms` }}
            >
              {letter}
            </span>
          ))}
        </div>
        <p className="fs-splash-tagline">Tasks · Training · Games · Books</p>
      </div>
    </div>
  );
}
