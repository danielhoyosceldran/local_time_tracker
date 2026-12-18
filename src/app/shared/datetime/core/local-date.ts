// Pure calendar-date helpers (no time, no time zone). No Angular, no DOM.
import { ClockTime } from './clock-time';

/** A calendar day. `m` is 1–12 (not JavaScript's 0–11). */
export interface LocalDate {
  y: number;
  m: number;
  d: number;
}

/** 0 = Sunday … 6 = Saturday, as `Date.getDay()`. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export function daysInMonth(y: number, m: number): number {
  return new Date(y, m, 0).getDate();
}

export function isValidDate(date: LocalDate): boolean {
  const { y, m, d } = date;
  return (
    Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) &&
    m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m)
  );
}

export function localDateOf(date: Date): LocalDate {
  return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() };
}

/** The date at the given time of day, in local time. */
export function toDate(date: LocalDate, time: ClockTime = { h: 0, m: 0 }): Date {
  return new Date(date.y, date.m - 1, date.d, time.h, time.m, 0, 0);
}

export function weekdayOf(date: LocalDate): Weekday {
  return toDate(date).getDay() as Weekday;
}

export function sameDate(a: LocalDate | null, b: LocalDate | null): boolean {
  if (!a || !b) return a === b;
  return a.y === b.y && a.m === b.m && a.d === b.d;
}

export function compareDates(a: LocalDate, b: LocalDate): number {
  return a.y - b.y || a.m - b.m || a.d - b.d;
}

export function addDays(date: LocalDate, days: number): LocalDate {
  // Noon avoids any DST edge turning the day over.
  const js = new Date(date.y, date.m - 1, date.d + days, 12);
  return localDateOf(js);
}

/** Same day in another month, clamped to that month's length (31 Jan + 1 → 28/29 Feb). */
export function addMonths(date: LocalDate, months: number): LocalDate {
  const index = date.y * 12 + (date.m - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index - y * 12) + 1;
  return { y, m, d: Math.min(date.d, daysInMonth(y, m)) };
}

/** Display form, fixed in every language: "dd/MM/yyyy". */
export function formatDate(date: LocalDate): string {
  return `${String(date.d).padStart(2, '0')}/${String(date.m).padStart(2, '0')}/${date.y}`;
}

/** Storage form used across the app (holidays, absences, settings): "yyyy-MM-dd". */
export function toIsoDate(date: LocalDate): string {
  return `${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`;
}

/** Reads the storage form. Anything else, or an impossible day, is null. */
export function fromIsoDate(value: string | null | undefined): LocalDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) return null;
  const date = { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
  return isValidDate(date) ? date : null;
}
