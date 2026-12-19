"use client";

// Small reusable effects used in a few chosen places across Flow State. Each one is built for a
// phone first: nothing depends on hover (hover-only effects switch themselves off on touch
// screens), only transform and opacity are animated, and framer-motion's MotionConfig in
// providers.tsx turns the movement off when Reduce Motion is on.

import React, { useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "framer-motion";
import { Search, X } from "lucide-react";
import { IOS_EASE } from "@/lib/animations";
import { canHover } from "@/lib/effects";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Checkbox check: the tick draws itself in, with a soft ring that pops out once.
// ---------------------------------------------------------------------------

export function DrawnCheck({
  checked,
  className,
  strokeWidth = 3.2,
  animateIn = false,
}: {
  checked: boolean;
  className?: string;
  strokeWidth?: number;
  /** Draw the tick in when it first appears (leave off for rows that load already ticked). */
  animateIn?: boolean;
}) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <motion.path
        d="M5 12.5l4.5 4.5L19 7.5"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={animateIn ? { pathLength: 0, opacity: 0 } : false}
        animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
        transition={{ pathLength: { duration: checked ? 0.32 : 0.12, ease: IOS_EASE, delay: checked ? 0.06 : 0 }, opacity: { duration: 0.1 } }}
      />
    </svg>
  );
}

/** One ring that grows and fades from behind a checkbox when it gets ticked. */
export function SuccessRing({ show, className }: { show: boolean; className?: string }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.span
          aria-hidden="true"
          className={cn("pointer-events-none absolute inset-0 rounded-full border-2 border-emerald-400", className)}
          initial={{ scale: 0.6, opacity: 0.9 }}
          animate={{ scale: 2.1, opacity: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.5, ease: IOS_EASE }}
        />
      )}
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------------------
// Number pop-in: when the value changes, the new number rolls in from below.
// ---------------------------------------------------------------------------

export function PopNumber({ value, className }: { value: number | string; className?: string }) {
  // AnimatePresence's initial={false} keeps the first number still; only changes pop in.
  return (
    <span className={cn("relative inline-flex overflow-hidden align-bottom tabular-nums", className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={String(value)}
          className="inline-block"
          initial={{ y: "70%", opacity: 0, scale: 0.7 }}
          animate={{ y: "0%", opacity: 1, scale: 1 }}
          exit={{ y: "-70%", opacity: 0, scale: 0.8 }}
          transition={{ type: "spring", stiffness: 420, damping: 26, mass: 0.7 }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Icon swap and text state swap: the old one blurs out as the new one comes in.
// ---------------------------------------------------------------------------

export function Swap({ swapKey, children, className }: { swapKey: string; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("relative inline-flex items-center justify-center", className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={swapKey}
          className="inline-flex items-center justify-center"
          initial={{ opacity: 0, scale: 0.6, filter: "blur(3px)" }}
          animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
          exit={{ opacity: 0, scale: 0.6, filter: "blur(3px)" }}
          transition={{ duration: 0.2, ease: IOS_EASE }}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Like button: the heart pops and throws a few sparks the moment it turns on.
// ---------------------------------------------------------------------------

const SPARKS = [0, 60, 120, 180, 240, 300];

export function LikeBurst({ active, children, sparkClassName = "bg-red-400" }: { active: boolean; children: React.ReactNode; sparkClassName?: string }) {
  const [burst, setBurst] = useState(0);
  const prev = useRef(active);
  useEffect(() => {
    if (active && !prev.current) setBurst((n) => n + 1);
    prev.current = active;
  }, [active]);

  return (
    <span className="relative inline-flex items-center justify-center">
      <motion.span
        key={burst}
        className="inline-flex"
        initial={burst ? { scale: 0.4 } : false}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 520, damping: 14 }}
      >
        {children}
      </motion.span>
      <AnimatePresence>
        {burst > 0 && (
          <motion.span key={`b${burst}`} className="pointer-events-none absolute inset-0" aria-hidden="true" exit={{ opacity: 0 }}>
            {SPARKS.map((deg) => (
              <motion.span
                key={deg}
                className={cn("absolute left-1/2 top-1/2 w-1 h-1 -ml-0.5 -mt-0.5 rounded-full", sparkClassName)}
                initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                animate={{
                  x: Math.cos((deg * Math.PI) / 180) * 14,
                  y: Math.sin((deg * Math.PI) / 180) * 14,
                  opacity: 0,
                  scale: 0.4,
                }}
                transition={{ duration: 0.45, ease: IOS_EASE }}
              />
            ))}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Search box whose clear (×) button dissolves the old text away instead of just wiping it.
// ---------------------------------------------------------------------------

export function SearchField({
  value,
  onChange,
  placeholder,
  focusClass = "focus:border-violet-500",
  className,
  inputClassName,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Tailwind focus border colour for this app (each app has its own accent). */
  focusClass?: string;
  className?: string;
  inputClassName?: string;
  ariaLabel?: string;
}) {
  const [ghost, setGhost] = useState<{ id: number; text: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const clear = () => {
    if (value) setGhost({ id: Date.now(), text: value });
    onChange("");
    inputRef.current?.focus();
  };

  return (
    <div className={cn("relative flex-1", className)}>
      <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        enterKeyHint="search"
        className={cn(
          // 16px text on phones so iPhone Safari doesn't zoom the page when the box is tapped.
          "w-full pl-8 pr-9 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-base sm:text-xs text-white placeholder:text-neutral-600 focus:outline-none transition-colors",
          focusClass,
          // Hide the placeholder while the cleared text dissolves over it.
          ghost && "placeholder:text-transparent",
          inputClassName
        )}
      />
      <AnimatePresence>
        {ghost && (
          <motion.span
            key={ghost.id}
            aria-hidden="true"
            className="pointer-events-none absolute left-8 right-9 top-1/2 -translate-y-1/2 truncate text-base sm:text-xs text-white origin-left"
            initial={{ opacity: 1, filter: "blur(0px)", x: 0 }}
            animate={{ opacity: 0, filter: "blur(6px)", x: 10 }}
            transition={{ duration: 0.32, ease: IOS_EASE }}
            onAnimationComplete={() => setGhost((g) => (g?.id === ghost.id ? null : g))}
          >
            {ghost.text}
          </motion.span>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {value && (
          <motion.button
            type="button"
            onClick={clear}
            initial={{ opacity: 0, scale: 0.5, rotate: -90 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            exit={{ opacity: 0, scale: 0.5, rotate: 90 }}
            transition={{ duration: 0.18, ease: IOS_EASE }}
            className="absolute right-1 top-1/2 -mt-[18px] w-9 h-9 flex items-center justify-center rounded-full text-neutral-500 hover:text-white"
            aria-label="Clear search"
          >
            <span className="w-5 h-5 rounded-full bg-neutral-800 flex items-center justify-center">
              <X className="w-3 h-3" />
            </span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3D tilt for covers: follows the mouse on a computer. On a phone or tablet there is no hover, so
// it stays flat and the card just presses in slightly when tapped.
// ---------------------------------------------------------------------------

export function TiltCard({ children, className, maxTilt = 9 }: { children: React.ReactNode; className?: string; maxTilt?: number }) {
  const reduce = useReducedMotion();
  const [hoverable, setHoverable] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setHoverable(canHover()));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const spring = { stiffness: 260, damping: 22, mass: 0.6 };
  const rotateX = useSpring(useTransform(py, [0, 1], [maxTilt, -maxTilt]), spring);
  const rotateY = useSpring(useTransform(px, [0, 1], [-maxTilt, maxTilt]), spring);
  const glareX = useTransform(px, [0, 1], [0, 100]);
  const glareY = useTransform(py, [0, 1], [0, 100]);
  const glare = useMotionTemplate`radial-gradient(circle at ${glareX}% ${glareY}%, rgba(255,255,255,0.18), transparent 55%)`;
  const glareOpacity = useMotionValue(0);
  const glareFade = useSpring(glareOpacity, { stiffness: 200, damping: 30 });

  const tilt = hoverable && !reduce;

  return (
    <motion.div
      className={cn("relative", className)}
      style={tilt ? { rotateX, rotateY, transformPerspective: 700 } : undefined}
      whileTap={{ scale: 0.97 }}
      transition={{ type: "spring", stiffness: 400, damping: 28 }}
      onPointerMove={
        tilt
          ? (e) => {
              if (e.pointerType !== "mouse") return;
              const r = e.currentTarget.getBoundingClientRect();
              px.set((e.clientX - r.left) / r.width);
              py.set((e.clientY - r.top) / r.height);
              glareOpacity.set(1);
            }
          : undefined
      }
      onPointerLeave={
        tilt
          ? () => {
              px.set(0.5);
              py.set(0.5);
              glareOpacity.set(0);
            }
          : undefined
      }
    >
      {children}
      {tilt && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-2xl"
          style={{ background: glare, opacity: glareFade }}
        />
      )}
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Text reveal: words rise and un-blur one after another.
// ---------------------------------------------------------------------------

export function RevealText({ text, className, delay = 0 }: { text: string; className?: string; delay?: number }) {
  const words = text.split(" ");
  return (
    <span className={className} aria-label={text}>
      {words.map((word, i) => (
        <motion.span
          key={`${word}-${i}`}
          aria-hidden="true"
          className="inline-block whitespace-pre"
          initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{ duration: 0.4, ease: IOS_EASE, delay: delay + i * 0.06 }}
        >
          {word}
          {i < words.length - 1 ? " " : ""}
        </motion.span>
      ))}
    </span>
  );
}
