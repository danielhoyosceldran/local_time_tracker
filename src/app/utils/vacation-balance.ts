/**
 * Vacation quota per year, with carry-over.
 *
 * - Each year has its own allowance. A year without its own value inherits
 *   the closest earlier year that has one (or the legacy global `total`), so
 *   a new year starts with the same days as the one before, and changing one
 *   year never changes the years before it.
 * - Days left over from a year's own allowance carry into the next year and
 *   must be taken by the end of February. Vacation days taken in January and
 *   February use the carried days first. Carried days do not carry again.
 * - The chain starts at the first year with any vacation day marked: years
 *   before that were not tracked here, so they carry nothing.
 */

export interface VacationConfig {
  /** Legacy single allowance; the base for years with no earlier value. */
  total: number;
  /** Allowance set for a given year ('YYYY' → days). */
  byYear?: Record<string, number>;
}

export interface VacationYearBalance {
  year: number;
  /** This year's own allowance. */
  total: number;
  /** Whether `total` was set for this year (vs. inherited). */
  explicit: boolean;
  /** Days carried over from the previous year. */
  carryIn: number;
  /** Carried days already taken (Jan–Feb). */
  carryUsed: number;
  /** Carried days still usable (0 once expired). */
  carryLeft: number;
  /** Carried days that expired unused. */
  carryLost: number;
  /** Last day to use carried days, 'YYYY-MM-DD'. */
  carryDeadline: string;
  carryExpired: boolean;
  /** Vacation days marked in this year. */
  used: number;
  /** Days taken from this year's own allowance. */
  ownUsed: number;
  /** Own allowance left (negative when overdrawn). */
  ownLeft: number;
  /** What can still be taken: own left + carried left. */
  available: number;
}

export function totalForYear(cfg: VacationConfig, year: number): number {
  const byYear = cfg.byYear ?? {};
  const own = byYear[String(year)];
  if (typeof own === 'number') return own;
  let best: number | null = null;
  for (const key of Object.keys(byYear)) {
    const y = Number(key);
    if (y < year && (best === null || y > best)) best = y;
  }
  return best === null ? cfg.total : byYear[String(best)];
}

function lastDayOfFebruary(year: number): string {
  const day = new Date(year, 2, 0).getDate();
  return `${year}-02-${String(day).padStart(2, '0')}`;
}

export function vacationBalance(
  cfg: VacationConfig,
  personalDates: readonly string[],
  year: number,
  today: string,
): VacationYearBalance {
  const perYear = new Map<number, { all: number; janFeb: number }>();
  let firstYear = Infinity;
  for (const d of personalDates) {
    const y = Number(d.slice(0, 4));
    if (!Number.isFinite(y)) continue;
    const slot = perYear.get(y) ?? { all: 0, janFeb: 0 };
    slot.all++;
    if (d.slice(5, 7) <= '02') slot.janFeb++;
    perYear.set(y, slot);
    firstYear = Math.min(firstYear, y);
  }

  const step = (y: number, carryIn: number) => {
    const days = perYear.get(y) ?? { all: 0, janFeb: 0 };
    const total = totalForYear(cfg, y);
    const carryUsed = Math.min(carryIn, days.janFeb);
    const ownUsed = days.all - carryUsed;
    return { total, carryUsed, ownUsed, used: days.all, ownLeft: total - ownUsed };
  };

  // Walk the chain from the first tracked year up to the previous year.
  let carryIn = 0;
  for (let y = firstYear; y < year; y++) {
    carryIn = Math.max(0, step(y, carryIn).ownLeft);
  }

  const s = step(year, carryIn);
  const carryDeadline = lastDayOfFebruary(year);
  const carryExpired = today > carryDeadline;
  const unusedCarry = carryIn - s.carryUsed;
  const carryLeft = carryExpired ? 0 : unusedCarry;
  return {
    year,
    total: s.total,
    explicit: typeof cfg.byYear?.[String(year)] === 'number',
    carryIn,
    carryUsed: s.carryUsed,
    carryLeft,
    carryLost: carryExpired ? unusedCarry : 0,
    carryDeadline,
    carryExpired,
    used: s.used,
    ownUsed: s.ownUsed,
    ownLeft: s.ownLeft,
    available: s.ownLeft + carryLeft,
  };
}
