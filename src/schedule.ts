/**
 * When to refresh the UYU exchange rates: at the market's opening time ("HH:MM", local) on weekdays. The rates
 * change once a day or so, so between openings nothing is asked.
 */
export function parseTime(s: string): { h: number; m: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return { h: 10, m: 0 };
  return { h: Math.min(23, Number(m[1])), m: Math.min(59, Number(m[2])) };
}

const isWeekday = (d: Date) => d.getDay() !== 0 && d.getDay() !== 6;

/** The next opening strictly after `now`. */
export function nextOpening(now: Date, openTime: string): Date {
  const { h, m } = parseTime(openTime);
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  while (!isWeekday(d)) d.setDate(d.getDate() + 1);
  return d;
}

/** The last opening at or before `now` (null if none in the past week, which cannot happen). */
export function lastOpening(now: Date, openTime: string): Date {
  const { h, m } = parseTime(openTime);
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  if (d.getTime() > now.getTime()) d.setDate(d.getDate() - 1);
  while (!isWeekday(d)) d.setDate(d.getDate() - 1);
  return d;
}

/** Rates fetched at `fetchedAt` are stale once an opening happened after them. */
export function isStale(fetchedAt: number | null, now: Date, openTime: string): boolean {
  if (fetchedAt == null) return true;
  return lastOpening(now, openTime).getTime() > fetchedAt;
}
