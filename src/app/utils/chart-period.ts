// src/app/utils/chart-period.ts

export type ChartPeriod = 'week' | 'month' | 'year';

/** First and last moment with something to show (epoch ms). */
export interface ChartLimits {
  first: number;
  last: number;
}

/** Midnight of the first day of the period that contains `ref`. */
export function periodStart(period: ChartPeriod, ref: Date, firstDayOfWeek: number): Date {
  const y = ref.getFullYear();
  if (period === 'year') return new Date(y, 0, 1);
  if (period === 'month') return new Date(y, ref.getMonth(), 1);
  return new Date(y, ref.getMonth(), ref.getDate() - ((ref.getDay() - firstDayOfWeek + 7) % 7));
}

function addPeriods(period: ChartPeriod, start: Date, n: number): Date {
  const y = start.getFullYear();
  if (period === 'year') return new Date(y + n, 0, 1);
  if (period === 'month') return new Date(y, start.getMonth() + n, 1);
  return new Date(y, start.getMonth(), start.getDate() + 7 * n);
}

/**
 * Limits of the navigation: from the first interval to the last one. Today is
 * always reachable, since it is where the chart opens.
 */
export function chartLimits(
  entries: readonly { startTime: number; endTime: number }[],
  now: number,
): ChartLimits {
  let first = now;
  let last = now;
  for (const { startTime, endTime } of entries) {
    first = Math.min(first, startTime);
    // An interval that ends at midnight does not reach the next day.
    last = Math.max(last, startTime, endTime - 1);
  }
  return { first, last };
}

export function clampToLimits(date: Date, { first, last }: ChartLimits): Date {
  return new Date(Math.min(Math.max(date.getTime(), first), last));
}

/**
 * A date inside the previous (-1) or next (1) period, or null when that period
 * is out of the limits. The date itself is kept within the limits, so changing
 * to a shorter period from there still lands on one that can be visited.
 */
export function shiftPeriod(
  period: ChartPeriod,
  ref: Date,
  direction: 1 | -1,
  limits: ChartLimits,
  firstDayOfWeek: number,
): Date | null {
  const current = periodStart(period, ref, firstDayOfWeek);
  const target = addPeriods(period, current, direction);
  const inside = direction === 1 ? target.getTime() <= limits.last : current.getTime() > limits.first;
  return inside ? clampToLimits(target, limits) : null;
}
