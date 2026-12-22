import type { FocusSessionState } from "@/types/flowstate";

// The focus countdown is worked out from the time it ends, never by counting ticks: phones pause
// timers while the screen is locked, so a tick counter falls behind.
//
// A session holds the numbers from its last change (start, pause, resume, extend). While it runs,
// `endsAt` says when it reaches zero and liveSession() gives the numbers for right now.

function isTicking(session: FocusSessionState): boolean {
  return session.isRunning && !session.isPaused && typeof session.endsAt === "number";
}

/** The session as it stands at `now`. Time past the end doesn't count as focus. */
export function liveSession(session: FocusSessionState, now: number): FocusSessionState {
  if (!isTicking(session)) return session;
  const left = Math.ceil(((session.endsAt as number) - now) / 1000);
  // Never more than at the last change, even if the phone's clock was moved back.
  const remainingSeconds = Math.min(session.remainingSeconds, Math.max(0, left));
  return {
    ...session,
    remainingSeconds,
    elapsedSeconds: session.elapsedSeconds + (session.remainingSeconds - remainingSeconds),
    isRunning: remainingSeconds > 0,
  };
}

export function startSession(
  task: { taskId: string; taskTitle: string; projectId: string },
  minutes: number,
  now: number
): FocusSessionState {
  return {
    ...task,
    targetDurationMinutes: minutes,
    remainingSeconds: minutes * 60,
    elapsedSeconds: 0,
    isRunning: true,
    isPaused: false,
    endsAt: now + minutes * 60_000,
  };
}

export function pauseSession(session: FocusSessionState, now: number): FocusSessionState {
  const live = liveSession(session, now);
  return live.remainingSeconds > 0 ? { ...live, isPaused: true, endsAt: undefined } : session;
}

export function resumeSession(session: FocusSessionState, now: number): FocusSessionState {
  if (!session.isPaused) return session;
  return { ...session, isPaused: false, isRunning: true, endsAt: now + session.remainingSeconds * 1000 };
}

/** Adds minutes and keeps going, also from a paused or finished session. */
export function extendSession(session: FocusSessionState, minutes: number, now: number): FocusSessionState {
  const live = liveSession(session, now);
  const remainingSeconds = live.remainingSeconds + minutes * 60;
  return {
    ...live,
    targetDurationMinutes: live.targetDurationMinutes + minutes,
    remainingSeconds,
    isRunning: true,
    isPaused: false,
    endsAt: now + remainingSeconds * 1000,
  };
}

/** How long until the shown second changes, or null when nothing is counting down. */
export function msToNextSecond(session: FocusSessionState, now: number): number | null {
  if (!isTicking(session)) return null;
  const left = (session.endsAt as number) - now;
  if (left <= 0) return null;
  return left % 1000 || 1000;
}

/** Reads a session saved on the device; null when there is none or it isn't usable. */
export function parseSession(raw: string | null): FocusSessionState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<FocusSessionState> | null;
    if (!s || typeof s.taskId !== "string" || typeof s.taskTitle !== "string") return null;
    const numbers = [s.targetDurationMinutes, s.remainingSeconds, s.elapsedSeconds];
    if (!numbers.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) return null;
    return s as FocusSessionState;
  } catch {
    return null;
  }
}
