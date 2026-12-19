// Small one-off UI effects that run straight on the page (no React state): confetti bursts and
// the error shake. They use the Web Animations API, which iPhone Safari has had since iOS 13.4,
// animate only transform and opacity so they stay smooth on a phone, and do nothing when the
// device has Reduce Motion turned on.

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** True on a phone or tablet, where nothing hovers (hover effects then need a tap version). */
export function canHover(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

/** Quick side-to-side shake for a form or field that was just refused. */
export function shake(el: Element | null | undefined) {
  if (!el || typeof (el as HTMLElement).animate !== "function" || prefersReducedMotion()) return;
  (el as HTMLElement).animate(
    [
      { transform: "translateX(0)" },
      { transform: "translateX(-7px)" },
      { transform: "translateX(6px)" },
      { transform: "translateX(-4px)" },
      { transform: "translateX(3px)" },
      { transform: "translateX(-1px)" },
      { transform: "translateX(0)" },
    ],
    { duration: 420, easing: "cubic-bezier(0.36, 0.07, 0.19, 0.97)" }
  );
}

const CONFETTI_COLORS = ["#e44332", "#ff6a5c", "#f59e0b", "#facc15", "#34d399", "#60a5fa", "#c084fc"];

export interface ConfettiOptions {
  /** Where the burst starts, in viewport pixels. Defaults to the middle of the screen, a bit high. */
  x?: number;
  y?: number;
  /** How many pieces (kept small so older phones stay smooth). */
  count?: number;
  colors?: string[];
}

/** A short burst of confetti from one point. Cleans itself up after about 1.6 seconds. */
export function fireConfetti(options: ConfettiOptions = {}) {
  if (typeof document === "undefined" || prefersReducedMotion()) return;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const x = options.x ?? width / 2;
  const y = options.y ?? height * 0.38;
  const count = options.count ?? (width < 640 ? 36 : 54);
  const colors = options.colors ?? CONFETTI_COLORS;

  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:10000;overflow:hidden;contain:strict";
  document.body.appendChild(layer);

  let longest = 0;
  for (let i = 0; i < count; i += 1) {
    const piece = document.createElement("span");
    const w = 5 + Math.random() * 5;
    const h = Math.random() < 0.35 ? w : w * (1.6 + Math.random() * 0.8);
    piece.style.cssText =
      `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;margin:${-h / 2}px 0 0 ${-w / 2}px;` +
      `background:${colors[i % colors.length]};border-radius:${Math.random() < 0.3 ? "50%" : "2px"};will-change:transform,opacity`;
    layer.appendChild(piece);

    // Fan out upwards, then fall with a little drift and spin.
    const angle = (-90 + (Math.random() - 0.5) * 150) * (Math.PI / 180);
    const speed = 160 + Math.random() * Math.min(260, width * 0.45);
    const dx = Math.cos(angle) * speed;
    const dy = Math.sin(angle) * speed;
    const fall = 220 + Math.random() * 260;
    const spin = (Math.random() - 0.5) * 900;
    const duration = 1050 + Math.random() * 550;
    longest = Math.max(longest, duration);
    piece.animate(
      [
        { transform: "translate(0,0) rotate(0deg) scale(0.6)", opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) rotate(${spin * 0.4}deg) scale(1)`, opacity: 1, offset: 0.35 },
        { transform: `translate(${dx * 1.25}px,${dy + fall}px) rotate(${spin}deg) scale(0.9)`, opacity: 0 },
      ],
      { duration, easing: "cubic-bezier(0.2, 0.7, 0.4, 1)", fill: "forwards" }
    );
  }
  window.setTimeout(() => layer.remove(), longest + 80);
}

/** Confetti from the centre of an element (a button or card). */
export function fireConfettiFrom(el: Element | null | undefined, options: Omit<ConfettiOptions, "x" | "y"> = {}) {
  if (!el) return fireConfetti(options);
  const rect = el.getBoundingClientRect();
  fireConfetti({ ...options, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
}
