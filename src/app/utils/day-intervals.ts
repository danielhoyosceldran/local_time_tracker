// src/app/utils/day-intervals.ts

/** The part of a worked interval that falls inside one calendar day. */
export interface DayInterval {
  /** 0-based day, counted from the first day of the range. */
  day: number;
  /** Local clock time as decimal hours, 0–24 (24 = midnight at the end of the day). */
  start: number;
  end: number;
}

function clockHours(d: Date): number {
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}

/**
 * Places intervals on the days of a range, by local clock time. An interval
 * that crosses midnight becomes one piece per day; anything outside the range
 * is cut off.
 * @param firstDay Any moment of the first day of the range.
 * @param dayCount Number of calendar days in the range.
 */
export function splitIntervalsByDay(
  intervals: readonly { startTime: number; endTime: number }[],
  firstDay: Date,
  dayCount: number,
): DayInterval[] {
  // Real midnights, not multiples of 24 h: days last 23 or 25 h on DST changes.
  const midnights = Array.from({ length: dayCount + 1 }, (_, i) =>
    new Date(firstDay.getFullYear(), firstDay.getMonth(), firstDay.getDate() + i).getTime(),
  );
  const pieces: DayInterval[] = [];
  for (let day = 0; day < dayCount; day++) {
    const from = midnights[day];
    const to = midnights[day + 1];
    for (const { startTime, endTime } of intervals) {
      const s = Math.max(startTime, from);
      const e = Math.min(endTime, to);
      if (e <= s) continue;
      const start = clockHours(new Date(s));
      const end = e === to ? 24 : clockHours(new Date(e));
      // The clock can run backwards when DST ends; never return a negative piece.
      pieces.push({ day, start, end: Math.max(start, end) });
    }
  }
  return pieces.sort((a, b) => a.day - b.day || a.start - b.start);
}
