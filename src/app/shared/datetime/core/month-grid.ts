// The month view of the date picker as plain data. No Angular, no DOM.
import { LocalDate, Weekday, daysInMonth, sameDate, weekdayOf } from './local-date';

export interface MonthCell {
  /** null for the blanks before the 1st and after the last day. */
  date: LocalDate | null;
  isToday: boolean;
  isSelected: boolean;
  isWeekend: boolean;
}

/** Always 6 rows × 7 columns, so the popover keeps its size from month to month. */
export const GRID_CELLS = 42;

export function buildMonthGrid(
  y: number,
  m: number,
  firstDay: Weekday,
  today: LocalDate | null,
  selected: LocalDate | null,
): MonthCell[] {
  const lead = (weekdayOf({ y, m, d: 1 }) - firstDay + 7) % 7;
  const total = daysInMonth(y, m);
  const cells: MonthCell[] = [];
  for (let i = 0; i < GRID_CELLS; i++) {
    const d = i - lead + 1;
    if (d < 1 || d > total) {
      cells.push({ date: null, isToday: false, isSelected: false, isWeekend: false });
      continue;
    }
    const date = { y, m, d };
    const weekday = weekdayOf(date);
    cells.push({
      date,
      isToday: sameDate(date, today),
      isSelected: sameDate(date, selected),
      isWeekend: weekday === 0 || weekday === 6,
    });
  }
  return cells;
}

/** The seven weekdays in column order, starting at `firstDay`. */
export function weekdayOrder(firstDay: Weekday): Weekday[] {
  return Array.from({ length: 7 }, (_, i) => ((firstDay + i) % 7) as Weekday);
}
