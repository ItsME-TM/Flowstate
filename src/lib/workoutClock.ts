// A workout clock that runs on the wall clock instead of counting ticks, so a workout keeps going
// while the phone is on another app (iPhone pauses web pages in the background), while Flow State
// shows another app, or across a reload: when the page looks again it works out where the workout
// is now, including any intervals that ended in the meantime.
//
// Index -1 is the "get ready" countdown before the first interval.

export interface ClockInterval {
  seconds: number;
  isRest?: boolean;
  /** Effort (MET) of this interval, counted per second for the calorie estimate. */
  met?: number;
}

export interface ClockState {
  /** -1 while getting ready, then the interval playing; intervals.length when finished. */
  index: number;
  /** When the current interval ends (ms since 1970); null while paused. */
  endsAt: number | null;
  /** Milliseconds left in the current interval while paused; null while running. */
  pausedLeftMs: number | null;
  /** Work seconds in intervals already over (rest doesn't count). */
  workSeconds: number;
  /** Sum of MET x seconds in intervals already over. */
  metSeconds: number;
}

export interface ClockPosition {
  index: number;
  /** Whole seconds left in the current interval (counts down like a timer: 3, 2, 1). */
  remaining: number;
  /** Seconds already played of the current interval. */
  elapsed: number;
  finished: boolean;
}

function lengthMs(intervals: ClockInterval[], index: number, prepSeconds: number): number {
  if (index < 0) return prepSeconds * 1000;
  const interval = intervals[index];
  return interval ? Math.max(1, interval.seconds) * 1000 : 0;
}

function credit(state: ClockState, intervals: ClockInterval[], index: number, seconds: number): ClockState {
  const interval = index >= 0 ? intervals[index] : undefined;
  if (!interval || seconds <= 0) return state;
  return {
    ...state,
    workSeconds: state.workSeconds + (interval.isRest ? 0 : seconds),
    metSeconds: state.metSeconds + (interval.met ?? 0) * seconds,
  };
}

export function startClock(now: number, prepSeconds: number): ClockState {
  return { index: -1, endsAt: now + prepSeconds * 1000, pausedLeftMs: null, workSeconds: 0, metSeconds: 0 };
}

/**
 * Moves the clock up to `now`: every interval that ended since it last looked is counted, and the
 * clock lands on the interval playing now. `advanced` says how many intervals ended.
 */
export function advanceClock(
  state: ClockState,
  intervals: ClockInterval[],
  now: number,
  prepSeconds: number
): { state: ClockState; advanced: number } {
  if (state.endsAt === null || state.index >= intervals.length) return { state, advanced: 0 };
  let next = state;
  let advanced = 0;
  let endsAt = state.endsAt;
  while (next.index < intervals.length && now >= endsAt) {
    const done = next.index;
    next = credit(next, intervals, done, done >= 0 ? Math.max(1, intervals[done].seconds) : 0);
    const index = done + 1;
    advanced += 1;
    if (index >= intervals.length) {
      next = { ...next, index, endsAt: null, pausedLeftMs: null };
      return { state: next, advanced };
    }
    endsAt += lengthMs(intervals, index, prepSeconds);
    next = { ...next, index, endsAt };
  }
  return { state: next, advanced };
}

export function clockPosition(state: ClockState, intervals: ClockInterval[], now: number, prepSeconds: number): ClockPosition {
  if (state.index >= intervals.length) return { index: state.index, remaining: 0, elapsed: 0, finished: true };
  const total = lengthMs(intervals, state.index, prepSeconds);
  const leftMs = state.endsAt === null ? state.pausedLeftMs ?? total : Math.max(0, state.endsAt - now);
  const remaining = Math.min(Math.ceil(total / 1000), Math.max(0, Math.ceil(leftMs / 1000)));
  return { index: state.index, remaining, elapsed: Math.max(0, Math.floor((total - leftMs) / 1000)), finished: false };
}

export function pauseClock(state: ClockState, now: number): ClockState {
  if (state.endsAt === null) return state;
  return { ...state, endsAt: null, pausedLeftMs: Math.max(0, state.endsAt - now) };
}

export function resumeClock(state: ClockState, now: number): ClockState {
  if (state.endsAt !== null || state.pausedLeftMs === null) return state;
  return { ...state, endsAt: now + state.pausedLeftMs, pausedLeftMs: null };
}

/** Counts the part of the current interval already played (for ending early or skipping). */
export function creditCurrent(state: ClockState, intervals: ClockInterval[], now: number, prepSeconds: number): ClockState {
  const { elapsed, finished } = clockPosition(state, intervals, now, prepSeconds);
  return finished ? state : credit(state, intervals, state.index, elapsed);
}

/** Jumps to interval `target` (counting what was played of the current one). Past the end = finished. */
export function skipTo(
  state: ClockState,
  intervals: ClockInterval[],
  target: number,
  now: number,
  prepSeconds: number
): ClockState {
  const credited = creditCurrent(state, intervals, now, prepSeconds);
  if (target >= intervals.length) return { ...credited, index: intervals.length, endsAt: null, pausedLeftMs: null };
  const length = lengthMs(intervals, target, prepSeconds);
  const paused = state.endsAt === null;
  return { ...credited, index: target, endsAt: paused ? null : now + length, pausedLeftMs: paused ? length : null };
}

/** A saved clock, checked before use (anything odd gives null). */
export function readClock(value: unknown, intervalCount: number): ClockState | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const num = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  if (!num(v.index) || (v.index as number) < -1 || (v.index as number) > intervalCount) return null;
  if (!(v.endsAt === null || num(v.endsAt)) || !(v.pausedLeftMs === null || num(v.pausedLeftMs))) return null;
  if ((v.endsAt === null) === (v.pausedLeftMs === null) && (v.index as number) < intervalCount) return null;
  if (!num(v.workSeconds) || !num(v.metSeconds)) return null;
  return {
    index: Math.floor(v.index as number),
    endsAt: v.endsAt as number | null,
    pausedLeftMs: v.pausedLeftMs as number | null,
    workSeconds: Math.max(0, v.workSeconds as number),
    metSeconds: Math.max(0, v.metSeconds as number),
  };
}

/** The round timer's intervals: work, rest, work, ... work (no rest after the last round). */
export function timerIntervals(rounds: number, workSeconds: number, restSeconds: number): ClockInterval[] {
  const out: ClockInterval[] = [];
  const n = Math.max(1, Math.floor(rounds));
  for (let round = 1; round <= n; round++) {
    out.push({ seconds: Math.max(1, workSeconds) });
    if (round < n) out.push({ seconds: Math.max(1, restSeconds), isRest: true });
  }
  return out;
}
