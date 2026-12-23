import { chartLimits, clampToLimits, periodStart, shiftPeriod } from './chart-period';

const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h);
const MONDAY = 1;
const now = at(2026, 12, 23, 12); // Wednesday
const limits = { first: at(2025, 11, 12, 9).getTime(), last: now.getTime() };

describe('chart period navigation', () => {
  it('finds the start of the period', () => {
    expect(periodStart('week', now, MONDAY)).toEqual(at(2026, 12, 21));
    expect(periodStart('week', now, 0)).toEqual(at(2026, 12, 20));
    expect(periodStart('month', now, MONDAY)).toEqual(at(2026, 12, 1));
    expect(periodStart('year', now, MONDAY)).toEqual(at(2026, 1, 1));
  });

  it('moves one period at a time', () => {
    expect(shiftPeriod('week', now, -1, limits, MONDAY)).toEqual(at(2026, 12, 14));
    expect(shiftPeriod('month', now, -1, limits, MONDAY)).toEqual(at(2026, 11, 1));
    expect(shiftPeriod('month', at(2026, 1, 31), 1, limits, MONDAY)).toEqual(at(2026, 2, 1));
  });

  it('stops at the period of the first interval', () => {
    // The date is kept at the first interval, not at the start of its month/year.
    expect(shiftPeriod('month', at(2025, 12, 5), -1, limits, MONDAY)).toEqual(new Date(limits.first));
    expect(shiftPeriod('month', at(2025, 11, 20), -1, limits, MONDAY)).toBeNull();
    expect(shiftPeriod('year', now, -1, limits, MONDAY)).toEqual(new Date(limits.first));
    expect(shiftPeriod('year', at(2025, 12, 1), -1, limits, MONDAY)).toBeNull();
  });

  it('does not go back when the first interval is at the very start of the period', () => {
    const l = { first: at(2026, 12, 14).getTime(), last: now.getTime() };
    expect(shiftPeriod('week', at(2026, 12, 16), -1, l, MONDAY)).toBeNull();
  });

  it('stops at the period of the last interval', () => {
    expect(shiftPeriod('week', now, 1, limits, MONDAY)).toBeNull();
    expect(shiftPeriod('week', at(2026, 12, 16), 1, limits, MONDAY)).toEqual(at(2026, 12, 21));
  });

  it('takes the limits from the intervals and always includes today', () => {
    const e = (a: Date, b: Date) => ({ startTime: a.getTime(), endTime: b.getTime() });
    expect(chartLimits([], now.getTime())).toEqual({ first: now.getTime(), last: now.getTime() });
    const past = chartLimits([e(at(2026, 3, 2, 9), at(2026, 3, 2, 10))], now.getTime());
    expect(past).toEqual({ first: at(2026, 3, 2, 9).getTime(), last: now.getTime() });
    const future = chartLimits([e(at(2026, 12, 31, 20), at(2027, 1, 1))], now.getTime());
    expect(new Date(future.last).getFullYear()).toBe(2026);
  });

  it('clamps a date to the limits', () => {
    expect(clampToLimits(at(2020, 1, 1), limits).getTime()).toBe(limits.first);
    expect(clampToLimits(at(2030, 1, 1), limits).getTime()).toBe(limits.last);
  });
});
