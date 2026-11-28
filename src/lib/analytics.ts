import { ActivityLog, Task } from "@/types/flowstate";
import { getFormattedDate } from "@/lib/storage";

export interface DailyActivityPoint {
  dateKey: string;
  label: string;
  completedCount: number;
  focusMinutes: number;
}

function toLocalDateKey(isoString?: string): string | null {
  if (!isoString) return null;
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return null;
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Compute consecutive active days (tasks completed or focus sessions logged)
 * ending today, or ending yesterday if today has no activity yet.
 */
export function computeDailyStreak(tasks: Task[], logs: ActivityLog[]): number {
  const activeDates = new Set<string>();

  tasks.forEach((t) => {
    if (t.isCompleted && t.completedAt) {
      const key = toLocalDateKey(t.completedAt);
      if (key) activeDates.add(key);
    }
  });

  logs.forEach((log) => {
    if (log.actionType === "COMPLETED" || log.actionType === "FOCUS_SESSION") {
      const key = toLocalDateKey(log.createdAt);
      if (key) activeDates.add(key);
    }
  });

  if (activeDates.size === 0) return 0;

  const today = getFormattedDate(0);
  let offset = activeDates.has(today) ? 0 : -1;
  if (offset === -1 && !activeDates.has(getFormattedDate(-1))) {
    return 0;
  }

  let streak = 0;
  while (activeDates.has(getFormattedDate(offset))) {
    streak += 1;
    offset -= 1;
  }
  return streak;
}

/**
 * Compute 7-day daily completion count and focus minutes for charting.
 */
export function computeWeeklyActivity(
  tasks: Task[],
  logs: ActivityLog[]
): DailyActivityPoint[] {
  const days: DailyActivityPoint[] = [];
  const indexByDate = new Map<string, DailyActivityPoint>();

  for (let i = -6; i <= 0; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    const dateKey = getFormattedDate(i);
    const label = d.toLocaleDateString("en-US", { weekday: "short" });
    const point: DailyActivityPoint = {
      dateKey,
      label,
      completedCount: 0,
      focusMinutes: 0,
    };
    days.push(point);
    indexByDate.set(dateKey, point);
  }

  const countedCompletedTaskIds = new Set<string>();

  logs.forEach((log) => {
    const key = toLocalDateKey(log.createdAt);
    const bucket = key ? indexByDate.get(key) : undefined;
    if (!bucket) return;

    if (log.actionType === "COMPLETED") {
      bucket.completedCount += 1;
      if (log.taskId) countedCompletedTaskIds.add(log.taskId);
    } else if (log.actionType === "FOCUS_SESSION") {
      bucket.focusMinutes += log.metadata?.minutesSpent || 0;
    }
  });

  tasks.forEach((t) => {
    if (!t.isCompleted || !t.completedAt || countedCompletedTaskIds.has(t.id)) return;
    const key = toLocalDateKey(t.completedAt);
    const bucket = key ? indexByDate.get(key) : undefined;
    if (bucket) bucket.completedCount += 1;
  });

  return days;
}

/**
 * Format an ISO datetime string to a local `YYYY-MM-DDTHH:mm` value for `<input type="datetime-local">`.
 */
export function toDateTimeLocalValue(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hours = String(d.getHours()).padStart(2, "0");
  const mins = String(d.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${mins}`;
}
