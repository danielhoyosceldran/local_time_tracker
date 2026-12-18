// Pure wall-clock time helpers. No Angular, no DOM: everything here is unit-tested.

/** A time of day. `h` is 0–23, `m` is 0–59. */
export interface ClockTime {
  h: number;
  m: number;
}

/** How clock times are shown and typed. Same values as the `tt.timeFormat` setting. */
export type ClockFormat = '12h' | '24h';

export type Meridiem = 'am' | 'pm';

const DAY_MINUTES = 24 * 60;

export function toMinutes(t: ClockTime): number {
  return t.h * 60 + t.m;
}

/** Minutes since midnight to a time, wrapping around the day in both directions. */
export function fromMinutes(minutes: number): ClockTime {
  const wrapped = ((Math.round(minutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return { h: Math.floor(wrapped / 60), m: wrapped % 60 };
}

export function sameTime(a: ClockTime | null, b: ClockTime | null): boolean {
  if (!a || !b) return a === b;
  return a.h === b.h && a.m === b.m;
}

export function meridiemOf(t: ClockTime): Meridiem {
  return t.h < 12 ? 'am' : 'pm';
}

/** Hour as shown on a 12-hour clock: 0 → 12, 13 → 1. */
export function hour12(h: number): number {
  return h % 12 === 0 ? 12 : h % 12;
}

/** A 12-hour clock hour (1–12) plus AM/PM to a 0–23 hour. */
export function hourFrom12(h12: number, meridiem: Meridiem): number {
  const base = h12 % 12;
  return meridiem === 'pm' ? base + 12 : base;
}

/** Storage form, always 24h: "09:05". */
export function toHHmm(t: ClockTime): string {
  return `${String(t.h).padStart(2, '0')}:${String(t.m).padStart(2, '0')}`;
}

/** Reads the storage form ("HH:mm"). Anything else is null. */
export function fromHHmm(value: string | null | undefined): ClockTime | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value ?? '');
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h < 24 && m < 60 ? { h, m } : null;
}

export function clockTimeOf(date: Date): ClockTime {
  return { h: date.getHours(), m: date.getMinutes() };
}

/**
 * Moves a time one step up or down. A time off the step grid first lands on
 * the nearest grid line in that direction (09:07 with step 15: up → 09:15,
 * down → 09:00), so stepping always ends on round values.
 */
export function stepTime(t: ClockTime, direction: 1 | -1, step: number): ClockTime {
  const size = Math.max(1, Math.round(step));
  const minutes = toMinutes(t);
  const offGrid = minutes % size !== 0;
  if (offGrid) {
    const snapped = direction > 0 ? Math.ceil(minutes / size) * size : Math.floor(minutes / size) * size;
    return fromMinutes(snapped);
  }
  return fromMinutes(minutes + direction * size);
}

/** Hour options for the picker column, in display order. */
export function hourOptions(format: ClockFormat): number[] {
  if (format === '24h') return Array.from({ length: 24 }, (_, i) => i);
  return [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
}

/**
 * Minute options for the picker column. A current minute that is off the step
 * grid is slotted in, so the value on screen is always selectable.
 */
export function minuteOptions(step: number, current?: number | null): number[] {
  const size = Math.min(60, Math.max(1, Math.round(step)));
  const options: number[] = [];
  for (let m = 0; m < 60; m += size) options.push(m);
  if (current != null && current >= 0 && current < 60 && !options.includes(current)) {
    options.push(current);
    options.sort((a, b) => a - b);
  }
  return options;
}
