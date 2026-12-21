import { TimeEntry } from '../models/time-entry.model';
import { computeYearWrapped, isYearWrapped, toDateKey, WRAPPED_START_DAY, WrappedInput, wrappedYearFor } from './wrapped';

const H = 3_600_000;
let seq = 0;

/** An entry on a local day from `startH` to `endH` (decimal hours). */
function entry(date: string, startH: number, endH: number, title: string | null = null): TimeEntry {
  const [y, m, d] = date.split('-').map(Number);
  const base = new Date(y, m - 1, d).getTime();
  const startTime = base + startH * H;
  const endTime = base + endH * H;
  return { id: `e${++seq}`, title, description: null, startTime, endTime, duration: endTime - startTime };
}

const isWorkday = (dow: number) => dow >= 1 && dow <= 5;

function input(entries: TimeEntry[], over: Partial<WrappedInput> = {}): WrappedInput {
  const personal = over.personalHolidays ?? [];
  const pub = over.publicHolidays ?? [];
  return {
    year: 2026,
    today: new Date(2026, 11, 20),
    entries,
    workdayHours: 8,
    weeklyTargetHours: 40,
    firstDayOfWeek: 1,
    isWorkday,
    expectedForDate: d => {
      const k = toDateKey(d);
      return isWorkday(d.getDay()) && !personal.includes(k) && !pub.includes(k) ? 8 : 0;
    },
    personalHolidays: personal,
    publicHolidays: pub,
    absences: [],
    vacationConfig: { total: 25 },
    companyStartDate: '',
    owner: null,
    ...over,
  };
}

/** Every workday of a range, worked from `startH` to `endH`. */
function workdays(from: string, to: string, startH = 8, endH = 16, title: string | null = null): TimeEntry[] {
  const out: TimeEntry[] = [];
  const [y, m, d] = from.split('-').map(Number);
  for (let day = new Date(y, m - 1, d); toDateKey(day) <= to; day.setDate(day.getDate() + 1)) {
    if (isWorkday(day.getDay())) out.push(entry(toDateKey(day), startH, endH, title));
  }
  return out;
}

describe('year wrapped', () => {
  it('is offered from WRAPPED_START_DAY December to 10 January', () => {
    expect(wrappedYearFor(new Date(2026, 11, WRAPPED_START_DAY - 1))).toBeNull();
    expect(wrappedYearFor(new Date(2026, 11, WRAPPED_START_DAY))).toBe(2026);
    expect(wrappedYearFor(new Date(2027, 0, 10))).toBe(2026);
    expect(wrappedYearFor(new Date(2027, 0, 11))).toBeNull();
  });

  it('counts only the year, up to the day before today', () => {
    const w = computeYearWrapped(input([
      entry('2025-12-31', 9, 17),
      entry('2026-03-02', 9, 17),
      entry('2026-12-19', 9, 12),
      entry('2026-12-20', 9, 12), // today: left out
    ]));
    expect(w.daysWorked).toBe(2);
    expect(w.hours).toBe(11);
    expect(w.until).toBe('2026-12-19');
    expect(w.months[2]).toBe(8);
    expect(w.firstEntry).toEqual({ date: '2026-03-02', minutes: 9 * 60 });
  });

  it('computes rhythm, records and the busiest slot', () => {
    const w = computeYearWrapped(input([
      ...workdays('2026-02-02', '2026-02-27', 7.5, 15.5),
      entry('2026-02-10', 16, 19), // Tuesday: longer day
    ]));
    expect(w.medianStart).toBe(7 * 60 + 30);
    expect(w.earliestStart?.minutes).toBe(7 * 60 + 30);
    expect(w.latestEnd).toEqual({ date: '2026-02-10', minutes: 19 * 60 });
    expect(w.bestDay).toEqual({ date: '2026-02-10', hours: 11 });
    expect(w.bestWeek?.start).toBe('2026-02-09');
    expect(w.longestSession?.hours).toBe(8);
    expect(w.favoriteWeekday?.day).toBe(2);
    expect(w.heatmap[1][10]).toBe(4); // Mondays 10:00–11:00, four of them
    expect(w.archetype).toBe('earlyBird');
  });

  it('keeps the streak across holidays and breaks it on a missed workday', () => {
    const entries = workdays('2026-05-04', '2026-05-29').filter(e => toDateKey(new Date(e.startTime)) !== '2026-05-20');
    const w = computeYearWrapped(input(entries, { publicHolidays: ['2026-05-13'] }));
    // 4–19 May minus the holiday on the 13th: 11 workdays, all worked.
    expect(w.streak).toEqual({ days: 11, start: '2026-05-04', end: '2026-05-19' });
  });

  it('finds the longest break around vacation days', () => {
    const vacation = ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07'];
    const w = computeYearWrapped(input(
      [...workdays('2026-07-20', '2026-07-31'), ...workdays('2026-08-10', '2026-08-21')],
      { personalHolidays: vacation },
    ));
    expect(w.vacation.longestBreak).toEqual({ days: 9, start: '2026-08-01', end: '2026-08-09' });
    expect(w.vacation.used).toBe(5);
    expect(w.vacation.left).toBe(20);
    expect(w.vacation.topMonth).toEqual({ month: 7, days: 5 });
  });

  it('measures the balance and the weeks on target', () => {
    const w = computeYearWrapped(input(workdays('2026-01-01', '2026-12-19'), { today: new Date(2026, 11, 20) }));
    expect(w.balance.worked).toBe(w.balance.expected);
    expect(w.balance.weeks).toBe(w.balance.weeksOnTarget);
    // Whole Monday–Sunday weeks from 5 Jan to 13 Dec.
    expect(w.balance.weeks).toBe(49);
    expect(w.archetype).toBe('metronome');
  });

  it('averages over workdays only: weekend sessions add to the balance', () => {
    const w = computeYearWrapped(input([
      ...workdays('2026-03-02', '2026-03-13'), // 10 workdays of 8 h
      entry('2026-03-07', 10, 11),             // Saturday, 1 h
    ]));
    expect(w.daysWorked).toBe(11);
    expect(w.workdaysWorked).toBe(10);
    expect(w.workdaysHours).toBe(80);
    expect(w.offDaysWorked).toBe(1);
  });

  it('expects hours only from the first entry ever, like the dashboard', () => {
    const w = computeYearWrapped(input(workdays('2026-01-12', '2026-01-23'), { today: new Date(2026, 0, 26) }));
    // 2–9 January were before using the app: not a deficit.
    expect(w.balance.since).toBe('2026-01-12');
    expect(w.balance.expected).toBe(80);
    expect(w.balance.worked).toBe(80);
    expect(w.balance.weeks).toBe(2);
    expect(w.balance.weeksOnTarget).toBe(2);
  });

  it('counts from 1 January when the app was already in use', () => {
    const w = computeYearWrapped(input([entry('2025-12-15', 9, 17), ...workdays('2026-01-12', '2026-01-16')], { today: new Date(2026, 0, 17) }));
    expect(w.balance.since).toBe('2026-01-01');
    expect(w.balance.expected).toBe(8 * 12); // 1–16 January: 12 workdays
  });

  it('ranks tasks and marks the new ones', () => {
    const w = computeYearWrapped(input([
      entry('2025-06-01', 9, 10, 'Support'),
      entry('2026-03-02', 9, 13, 'Atlas'),
      entry('2026-03-03', 9, 12, '  atlas '),
      entry('2026-03-04', 9, 11, 'support'),
      entry('2026-03-05', 9, 10),
    ]));
    expect(w.tasks.top).toEqual([
      { title: 'Atlas', hours: 7, isNew: true },
      { title: 'support', hours: 2, isNew: false },
    ]);
    expect(w.tasks.titledShare).toBe(0.75); // 3 of the 4 entries of 2026
  });

  it('reads back only a summary of the same version and year', () => {
    const w = computeYearWrapped(input([entry('2026-03-02', 9, 17)]));
    expect(isYearWrapped(JSON.parse(JSON.stringify(w)), 2026)).toBeTrue();
    expect(isYearWrapped(w, 2025)).toBeFalse();
    expect(isYearWrapped({ ...w, version: 0 }, 2026)).toBeFalse();
  });
});
