/** How long the activity log keeps an entry. Long enough for the streak and every chart. */
export const LOG_DAYS = 400;

/** The log without entries older than LOG_DAYS. The same list comes back when there are none. */
export function recentLogs<T extends { createdAt: string }>(logs: T[], now: number = Date.now()): T[] {
  const oldest = now - LOG_DAYS * 24 * 60 * 60 * 1000;
  // An entry with a date that can't be read is kept: better an odd line than a lost one.
  const kept = logs.filter((log) => !(Date.parse(log.createdAt) < oldest));
  return kept.length === logs.length ? logs : kept;
}
