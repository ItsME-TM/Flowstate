import { Priority, Project } from "@/types/flowstate";
import { getFormattedDate } from "@/lib/storage";
import { takeWholeDay } from "@/lib/taskTime";

export interface ParsedTaskInput {
  title: string;
  dueDate?: string;
  dueTime?: string;
  /** True when the text says "whole day" (or the switch is on); dueTime is then never set. */
  wholeDay?: boolean;
  priority?: Priority;
  durationMinutes?: number;
  projectId?: string;
}

const WEEKDAY_INDEX: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

function nextWeekdayDate(targetDay: number): string {
  const now = new Date();
  const current = now.getDay();
  let diff = (targetDay - current + 7) % 7;
  if (diff === 0) diff = 7;
  return getFormattedDate(diff);
}

/**
 * Lightweight natural-language parser for quick task capture.
 * Supports:
 * - Priorities: p1, p2, p3, p4
 * - Durations: 15m, 30m, 45m, 1h, 1.5h, 90min
 * - Dates: today, tomorrow, next week, weekday names (mon..sun)
 * - Times: 3pm, 11:30am, 14:00
 * - Whole day: whole day, all day, full day (or `forceWholeDay`)
 * - Projects: #ProjectName (case-insensitive prefix/exact match)
 */
export function parseQuickTaskInput(
  raw: string,
  projects: Project[] = [],
  forceWholeDay = false
): ParsedTaskInput {
  let text = raw.trim();
  if (!text) return { title: "" };

  let priority: Priority | undefined;
  let durationMinutes: number | undefined;
  let dueDate: string | undefined;
  let dueTime: string | undefined;
  let projectId: string | undefined;

  // 0. Whole day (first, so its hours are not read as a time or a duration)
  const day = takeWholeDay(text, forceWholeDay);
  text = day.text;

  // 1. Priority (p1 - p4)
  text = text.replace(/\b(p[1-4])\b/i, (_, match: string) => {
    priority = Number(match[1]) as Priority;
    return "";
  });

  // 2. Duration (e.g., 25m, 45min, 1h, 1.5h)
  text = text.replace(/\b(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins)\b/i, (_, numStr: string, unit: string) => {
    const val = parseFloat(numStr);
    if (!Number.isNaN(val) && val > 0) {
      durationMinutes = unit.toLowerCase().startsWith("h")
        ? Math.round(val * 60)
        : Math.round(val);
    }
    return "";
  });

  // 3. Time (e.g., 3pm, 3:30pm, 14:30)
  text = text.replace(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i, (_, hStr: string, mStr: string | undefined, meridiem: string) => {
    let hour = parseInt(hStr, 10);
    const mins = mStr ? parseInt(mStr, 10) : 0;
    if (hour >= 1 && hour <= 12 && mins >= 0 && mins < 60) {
      if (meridiem.toLowerCase() === "pm" && hour < 12) hour += 12;
      if (meridiem.toLowerCase() === "am" && hour === 12) hour = 0;
      dueTime = `${String(hour).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
      return "";
    }
    return _;
  });

  if (!dueTime) {
    text = text.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/, (_, hStr: string, mStr: string) => {
      dueTime = `${String(parseInt(hStr, 10)).padStart(2, "0")}:${mStr}`;
      return "";
    });
  }

  // 4. Relative dates
  text = text.replace(/\b(next\s+week|today|tomorrow|tmr)\b/i, (_, match: string) => {
    const lower = match.toLowerCase().replace(/\s+/g, " ");
    if (lower === "today") dueDate = getFormattedDate(0);
    else if (lower === "tomorrow" || lower === "tmr") dueDate = getFormattedDate(1);
    else if (lower === "next week") dueDate = getFormattedDate(7);
    return "";
  });

  if (!dueDate) {
    text = text.replace(
      /\b(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat)\b/i,
      (_, dayWord: string) => {
        const idx = WEEKDAY_INDEX[dayWord.toLowerCase()];
        if (idx !== undefined) {
          dueDate = nextWeekdayDate(idx);
          return "";
        }
        return _;
      }
    );
  }

  // 5. Project hashtag (#Work, #Personal, etc.)
  if (projects.length > 0) {
    text = text.replace(/#([a-zA-Z0-9_-]+)/g, (full, tag: string) => {
      const lower = tag.toLowerCase();
      const matched =
        projects.find((p) => p.name.toLowerCase() === lower) ||
        projects.find((p) => p.name.toLowerCase().startsWith(lower));
      if (matched) {
        projectId = matched.id;
        return "";
      }
      return full;
    });
  }

  const cleanTitle = text.replace(/\s{2,}/g, " ").trim();

  return {
    title: cleanTitle || raw.trim(),
    dueDate,
    dueTime,
    wholeDay: day.wholeDay || undefined,
    priority,
    durationMinutes,
    projectId,
  };
}
