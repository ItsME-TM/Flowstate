// Keeps a kickboxing workout that is under way (the daily session or the round timer) on the
// device, so switching to another app in Flow State, leaving the Kickboxing tab or reloading the
// page doesn't throw it away. Coming back opens it paused where it was, to be resumed with one tap.
// A saved workout from another day, or older than RESUME_MAX_AGE_MS, is dropped.

export type ResumeKind = "daily" | "timer";

export const RESUME_KEYS: Record<ResumeKind, string> = {
  daily: "flowstate_kickboxing_daily_in_progress_v1",
  timer: "flowstate_kickboxing_timer_in_progress_v1",
};

export const RESUME_MAX_AGE_MS = 3 * 60 * 60 * 1000;

interface Saved<T> {
  date: string;
  savedAt: number;
  state: T;
}

/** The text to store for a workout under way on `date` (YYYY-MM-DD). */
export function encodeWorkout<T>(state: T, date: string, now: number): string {
  const saved: Saved<T> = { date, savedAt: now, state };
  return JSON.stringify(saved);
}

/** The saved workout, or null when there is none, it is from another day or too old, or unreadable. */
export function decodeWorkout<T>(raw: string | null, today: string, now: number): T | null {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as Partial<Saved<T>>;
    if (!saved || typeof saved !== "object") return null;
    if (saved.date !== today) return null;
    if (typeof saved.savedAt !== "number" || now - saved.savedAt > RESUME_MAX_AGE_MS || saved.savedAt > now + 60_000) {
      return null;
    }
    if (!saved.state || typeof saved.state !== "object") return null;
    return saved.state as T;
  } catch {
    return null;
  }
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function saveWorkout<T>(kind: ResumeKind, state: T, date: string): void {
  try {
    storage()?.setItem(RESUME_KEYS[kind], encodeWorkout(state, date, Date.now()));
  } catch {
    /* storage full or blocked: the workout just won't survive leaving */
  }
}

export function loadWorkout<T>(kind: ResumeKind, today: string): T | null {
  const store = storage();
  if (!store) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(RESUME_KEYS[kind]);
  } catch {
    return null;
  }
  const state = decodeWorkout<T>(raw, today, Date.now());
  if (!state && raw) clearWorkout(kind);
  return state;
}

export function clearWorkout(kind: ResumeKind): void {
  try {
    storage()?.removeItem(RESUME_KEYS[kind]);
  } catch {
    /* ignore */
  }
}

/** Whole seconds, at least `min`, or null when the value isn't a finite number. */
export function wholeSeconds(value: unknown, min = 0): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.floor(value)) : null;
}
