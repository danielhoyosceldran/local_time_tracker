// Lenient parsing of typed dates and times. The rules here are the "format
// norms" the picker promises; keep them in sync with the tests and placeholders.
import { ClockFormat, ClockTime, Meridiem, hour12, hourFrom12, meridiemOf, toHHmm } from './clock-time';
import { LocalDate, isValidDate } from './local-date';

export type ParseResult<T> =
  | { kind: 'empty' }
  | { kind: 'invalid' }
  | { kind: 'ok'; value: T };

const EMPTY = { kind: 'empty' } as const;
const INVALID = { kind: 'invalid' } as const;

/**
 * Typed time → ClockTime.
 *
 * Accepted (both formats): `9` → 09:00 · `930` / `0930` → 09:30 ·
 * `9:30`, `9.30`, `9,30`, `9h30` → 09:30 · `9h` → 09:00.
 * A suffix `a`, `am`, `p`, `pm` (any case, dots and spaces allowed) reads the
 * hour as 12-hour. In 12h mode an hour 13–23 is taken as 24-hour, and 1–12
 * without a suffix keeps `fallback` (the AM/PM of the current value).
 */
export function parseTime(text: string, format: ClockFormat, fallback: Meridiem = 'am'): ParseResult<ClockTime> {
  let s = text.trim().toLowerCase();
  if (!s) return EMPTY;

  let meridiem: Meridiem | null = null;
  const suffix = /\s*([ap])\.?\s*(m\.?)?$/.exec(s);
  if (suffix) {
    meridiem = suffix[1] === 'a' ? 'am' : 'pm';
    s = s.slice(0, suffix.index).trim();
  }

  let h: number;
  let m: number;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{1,2})\s*[:.,h]\s*(\d{2})$/.exec(s))) {
    h = Number(match[1]);
    m = Number(match[2]);
  } else if ((match = /^(\d{1,2})h?$/.exec(s))) {
    h = Number(match[1]);
    m = 0;
  } else if ((match = /^(\d{1,2})(\d{2})$/.exec(s))) {
    h = Number(match[1]);
    m = Number(match[2]);
  } else {
    return INVALID;
  }

  if (m > 59) return INVALID;

  if (meridiem) {
    if (h < 1 || h > 12) return INVALID;
    return { kind: 'ok', value: { h: hourFrom12(h, meridiem), m } };
  }
  if (h > 23) return INVALID;
  if (format === '12h' && h >= 1 && h <= 12) {
    return { kind: 'ok', value: { h: hourFrom12(h, fallback), m } };
  }
  return { kind: 'ok', value: { h, m } };
}

/** Time for the input: "09:05" (24h) or "9:05 AM" (12h). */
export function formatTime(t: ClockTime, format: ClockFormat): string {
  if (format === '24h') return toHHmm(t);
  return `${hour12(t.h)}:${String(t.m).padStart(2, '0')} ${meridiemOf(t) === 'am' ? 'AM' : 'PM'}`;
}

/**
 * Typed date → LocalDate. Day first, always.
 *
 * Accepted: `1/2/2026`, `01-02-2026`, `1.2.2026`, `1,2,2026`, `1 2 2026` ·
 * `1/2` → that day of `today`'s year · `1/2/26` → 2026 ·
 * digits only: `0102` (ddmm), `010226` (ddmmyy), `01022026` (ddmmyyyy).
 * Impossible days (31/02) are invalid, never rolled over.
 */
export function parseDate(text: string, today: LocalDate): ParseResult<LocalDate> {
  const s = text.trim();
  if (!s) return EMPTY;

  let parts: string[];
  if (/^\d+$/.test(s)) {
    if (s.length === 4) parts = [s.slice(0, 2), s.slice(2, 4)];
    else if (s.length === 6 || s.length === 8) parts = [s.slice(0, 2), s.slice(2, 4), s.slice(4)];
    else return INVALID;
  } else {
    parts = s.split(/\s*[/\-.,\s]\s*/);
    if (parts.length < 2 || parts.length > 3 || parts.some(p => !/^\d+$/.test(p))) return INVALID;
    if (parts[0].length > 2 || parts[1].length > 2) return INVALID;
  }

  const d = Number(parts[0]);
  const m = Number(parts[1]);
  let y = today.y;
  if (parts.length === 3) {
    const yearText = parts[2];
    if (yearText.length === 2) y = 2000 + Number(yearText);
    else if (yearText.length === 4) y = Number(yearText);
    else return INVALID;
  }

  const date = { y, m, d };
  return isValidDate(date) ? { kind: 'ok', value: date } : INVALID;
}

