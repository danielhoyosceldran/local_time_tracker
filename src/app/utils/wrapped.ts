/**
 * Year summary ("wrapped"): pure computation over the user's own data.
 *
 * Everything is stored language-independent (numbers, 'YYYY-MM-DD' dates,
 * minutes of the day) so the modal renders it in the current language and
 * 12h/24h format. A day is the local day of an entry's start, as everywhere
 * else in the app. Only days before `today` count: the day in progress would
 * skew records and the balance.
 */
import { TimeEntry } from '../models/time-entry.model';
import { Absence, absenceHoursOff } from '../models/absence.model';
import { VacationConfig, vacationBalance } from './vacation-balance';

/** Bump when the computation changes: stored summaries of older versions are computed again. */
export const WRAPPED_VERSION = 2;
/** Fewer worked days than this in the year: no summary is offered. */
export const WRAPPED_MIN_DAYS = 20;

export type ArchetypeId =
  | 'earlyBird' | 'nightOwl' | 'metronome' | 'marathoner'
  | 'juggler' | 'balanced' | 'explorer' | 'steady';

/** Thresholds of the archetype rules, in one place so they are easy to tune. */
export const ARCHETYPE_RULES = {
  earlyBirdBefore: 8 * 60,       // median start before 08:00
  nightOwlAfter: 19 * 60 + 30,   // median end after 19:30…
  lateEndAt: 21 * 60,            // …or this many days ending after 21:00
  lateEndDays: 15,
  metronomeStdDev: 0.5,          // hours
  metronomeTolerance: 0.25,      // hours around the expected day
  metronomeShare: 0.8,
  marathonSessionHours: 3,
  jugglerIntervals: 4,
  balancedHours: 5,
  balancedWeeksShare: 0.8,
  explorerTasks: 10,
  explorerTaskHours: 5,
};

/** A moment of a given day: the date and the clock time in minutes. */
export interface DayMoment { date: string; minutes: number }
export interface DateRange { start: string; end: string }

export interface YearWrapped {
  version: number;
  year: number;
  /** Last day included, 'YYYY-MM-DD'. */
  until: string;
  /** Account the data belonged to (`tt.cloud.ownerUserId`), null when local. */
  owner: string | null;
  workdayHours: number;
  weeklyTargetHours: number;

  hours: number;
  daysWorked: number;
  entries: number;
  /** Worked days with hours expected (what the daily average is over). */
  workdaysWorked: number;
  workdaysHours: number;
  /** Worked days with nothing expected (weekend, holiday, vacation). */
  offDaysWorked: number;
  offDaysHours: number;
  firstEntry: DayMoment | null;
  /** Hours per month, January first. */
  months: number[];

  medianStart: number | null;
  medianEnd: number | null;
  favoriteWeekday: { day: number; avgHours: number } | null;
  earliestStart: DayMoment | null;
  latestEnd: DayMoment | null;
  intervalsPerDay: number;
  /** Hours per [weekday 0 = Sunday][hour of day]. */
  heatmap: number[][];
  peak: { day: number; hour: number } | null;

  bestDay: { date: string; hours: number } | null;
  bestWeek: (DateRange & { hours: number }) | null;
  longestSession: { date: string; hours: number } | null;
  streak: (DateRange & { days: number }) | null;

  /**
   * Expected hours count from `since`: 1 January, or the first entry ever if
   * later (as the dashboard balance does: days before using the app are not
   * a deficit).
   */
  balance: { since: string; expected: number; worked: number; weeks: number; weeksOnTarget: number };
  vacation: {
    used: number;
    allowance: number;
    /** Own days left, usable until `carryDeadline`. */
    left: number;
    carryDeadline: string;
    topMonth: { month: number; days: number } | null;
    longestBreak: (DateRange & { days: number }) | null;
    publicOnWorkdays: number;
  };
  absences: { days: number; hours: number };
  tasks: { titledShare: number; top: { title: string; hours: number; isNew: boolean }[]; over5h: number };
  devices: { count: number; top: string } | null;
  anniversary: { years: number; date: string } | null;
  archetype: ArchetypeId;
}

export interface WrappedInput {
  year: number;
  /** Days from this one on are left out. */
  today: Date;
  /** Every completed entry, of any year (to tell which tasks are new). */
  entries: readonly TimeEntry[];
  workdayHours: number;
  weeklyTargetHours: number;
  firstDayOfWeek: number;
  isWorkday: (dayOfWeek: number) => boolean;
  /** Hours expected on a day (ExpectedHoursService.forDate). */
  expectedForDate: (date: Date) => number;
  personalHolidays: readonly string[];
  publicHolidays: readonly string[];
  absences: readonly Absence[];
  vacationConfig: VacationConfig;
  companyStartDate: string;
  owner: string | null;
}

const HOUR_MS = 3_600_000;

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function minutesOfDay(ts: number): number {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeTitle(title: string | null): string {
  return (title ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

interface DayStat { ms: number; first: number; lastEnd: number; count: number }

/** The year summary; `daysWorked` tells whether there is enough to show. */
export function computeYearWrapped(input: WrappedInput): YearWrapped {
  const { year, isWorkday, expectedForDate } = input;
  const yearStart = new Date(year, 0, 1);
  const yearEnd = new Date(year + 1, 0, 1);
  const todayStart = new Date(input.today.getFullYear(), input.today.getMonth(), input.today.getDate());
  const cutoff = todayStart < yearEnd ? todayStart : yearEnd;
  const from = yearStart.getTime();
  const to = cutoff.getTime();
  const lastDay = addDays(cutoff, -1);

  const all = input.entries.filter(e => Number.isFinite(e.startTime) && Number.isFinite(e.endTime));
  const inYear = all
    .filter(e => e.startTime >= from && e.startTime < to)
    .sort((a, b) => a.startTime - b.startTime);

  // --- Per day -----------------------------------------------------------
  const days = new Map<string, DayStat>();
  const months = new Array(12).fill(0);
  const heat = Array.from({ length: 7 }, () => new Array(24).fill(0));
  let totalMs = 0;
  let longest: TimeEntry | null = null;
  for (const e of inYear) {
    const key = toDateKey(new Date(e.startTime));
    const startMin = minutesOfDay(e.startTime);
    // An entry that runs past midnight ends "at 24:00" of its own day.
    const endMin = toDateKey(new Date(e.endTime)) === key ? minutesOfDay(e.endTime) : 24 * 60 - 1;
    const day = days.get(key);
    if (day) {
      day.ms += e.duration;
      day.first = Math.min(day.first, startMin);
      day.lastEnd = Math.max(day.lastEnd, endMin);
      day.count++;
    } else {
      days.set(key, { ms: e.duration, first: startMin, lastEnd: endMin, count: 1 });
    }
    months[new Date(e.startTime).getMonth()] += e.duration;
    totalMs += e.duration;
    if (!longest || e.duration > longest.duration) longest = e;

    // Spread the entry over the hour slots it covers.
    let t = e.startTime;
    while (t < e.endTime) {
      const d = new Date(t);
      const next = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime();
      const end = Math.min(next, e.endTime);
      heat[d.getDay()][d.getHours()] += end - t;
      t = end;
    }
  }

  const dayKeys = [...days.keys()];
  const daysWorked = dayKeys.length;
  const hours = totalMs / HOUR_MS;

  // Before the first entry ever the app was not in use: nothing is expected.
  const firstEver = all.reduce((min, e) => Math.min(min, e.startTime), Infinity);
  const firstEverDay = Number.isFinite(firstEver) ? new Date(firstEver) : yearStart;
  const since = new Date(firstEverDay.getFullYear(), firstEverDay.getMonth(), firstEverDay.getDate());
  const trackingStart = since > yearStart ? since : yearStart;

  // --- Walk every day of the period --------------------------------------
  const personal = new Set(input.personalHolidays);
  const holidays = new Set([...input.personalHolidays, ...input.publicHolidays]);
  let expectedTotal = 0;
  let offDaysWorked = 0;
  let offDaysMs = 0;
  let workdaysWorked = 0;
  let workdaysMs = 0;
  let streak = 0, streakStart = '';
  let best: (DateRange & { days: number }) | null = null;
  let breakRun = 0, breakStart = '', breakHasHoliday = false;
  let longestBreak: (DateRange & { days: number }) | null = null;
  const metronomeDiffs: number[] = [];

  const closeBreak = (endKey: string) => {
    if (breakRun >= 3 && breakHasHoliday && (!longestBreak || breakRun > longestBreak.days)) {
      longestBreak = { days: breakRun, start: breakStart, end: endKey };
    }
    breakRun = 0;
    breakHasHoliday = false;
  };

  for (let d = new Date(yearStart), prev = ''; d < cutoff; prev = toDateKey(d), d = addDays(d, 1)) {
    const key = toDateKey(d);
    const expected = expectedForDate(d);
    const stat = days.get(key);
    if (d >= trackingStart) expectedTotal += expected;

    if (expected > 0) {
      if (stat) {
        workdaysWorked++;
        workdaysMs += stat.ms;
        if (streak === 0) streakStart = key;
        streak++;
        if (!best || streak > best.days) best = { days: streak, start: streakStart, end: key };
        metronomeDiffs.push(stat.ms / HOUR_MS - expected);
      } else {
        streak = 0;
      }
    } else if (stat) {
      offDaysWorked++;
      offDaysMs += stat.ms;
    }

    if (expected === 0 && !stat) {
      if (breakRun === 0) breakStart = key;
      breakRun++;
      if (holidays.has(key)) breakHasHoliday = true;
    } else if (breakRun) {
      closeBreak(prev);
    }
  }
  if (breakRun) closeBreak(toDateKey(lastDay));

  // --- Rhythm -------------------------------------------------------------
  const stats = [...days.entries()];
  const medianStart = median(stats.map(([, s]) => s.first));
  const medianEnd = median(stats.map(([, s]) => s.lastEnd));
  let earliestStart: DayMoment | null = null;
  let latestEnd: DayMoment | null = null;
  let lateDays = 0;
  for (const [date, s] of stats) {
    if (!earliestStart || s.first < earliestStart.minutes) earliestStart = { date, minutes: s.first };
    if (!latestEnd || s.lastEnd > latestEnd.minutes) latestEnd = { date, minutes: s.lastEnd };
    if (s.lastEnd > ARCHETYPE_RULES.lateEndAt) lateDays++;
  }

  const perWeekday = Array.from({ length: 7 }, () => ({ ms: 0, n: 0 }));
  for (const [date, s] of stats) {
    const w = perWeekday[new Date(date + 'T00:00:00').getDay()];
    w.ms += s.ms;
    w.n++;
  }
  let favoriteWeekday: YearWrapped['favoriteWeekday'] = null;
  perWeekday.forEach((w, day) => {
    if (w.n < 4) return;
    const avgHours = w.ms / w.n / HOUR_MS;
    if (!favoriteWeekday || avgHours > favoriteWeekday.avgHours) favoriteWeekday = { day, avgHours: round2(avgHours) };
  });

  let peak: YearWrapped['peak'] = null;
  let peakMs = 0;
  heat.forEach((row, day) => row.forEach((ms, hour) => {
    if (ms > peakMs) { peakMs = ms; peak = { day, hour }; }
  }));

  // --- Records ------------------------------------------------------------
  let bestDay: YearWrapped['bestDay'] = null;
  for (const [date, s] of stats) {
    if (!bestDay || s.ms / HOUR_MS > bestDay.hours) bestDay = { date, hours: round2(s.ms / HOUR_MS) };
  }

  const weekStartOf = (d: Date) => addDays(d, -((d.getDay() - input.firstDayOfWeek + 7) % 7));
  const weeks = new Map<string, number>();
  for (const [date, s] of stats) {
    const k = toDateKey(weekStartOf(new Date(date + 'T00:00:00')));
    weeks.set(k, (weeks.get(k) ?? 0) + s.ms);
  }
  let bestWeek: YearWrapped['bestWeek'] = null;
  for (const [start, ms] of weeks) {
    if (!bestWeek || ms / HOUR_MS > bestWeek.hours) {
      bestWeek = { start, end: toDateKey(addDays(new Date(start + 'T00:00:00'), 6)), hours: round2(ms / HOUR_MS) };
    }
  }

  // Whole weeks of the period: target minus what holidays and absences take off.
  let weeksCounted = 0, weeksOnTarget = 0;
  for (let w = weekStartOf(yearStart); addDays(w, 6) < cutoff; w = addDays(w, 7)) {
    if (w < trackingStart) continue;
    let off = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(w, i);
      if (isWorkday(d.getDay())) off += input.workdayHours - expectedForDate(d);
    }
    const target = Math.max(0, input.weeklyTargetHours - off);
    if (target <= 0) continue;
    weeksCounted++;
    if ((weeks.get(toDateKey(w)) ?? 0) / HOUR_MS >= target - 1 / 60) weeksOnTarget++;
  }

  // --- Time off -----------------------------------------------------------
  const yearPrefix = `${year}-`;
  const vb = vacationBalance(input.vacationConfig, input.personalHolidays, year, toDateKey(lastDay));
  const vacMonths = new Array(12).fill(0);
  for (const d of personal) if (d.startsWith(yearPrefix)) vacMonths[Number(d.slice(5, 7)) - 1]++;
  const topVacDays = Math.max(...vacMonths);
  const publicOnWorkdays = input.publicHolidays
    .filter(d => d.startsWith(yearPrefix) && isWorkday(new Date(d + 'T00:00:00').getDay())).length;

  const yearAbsences = input.absences.filter(a => a.date.startsWith(yearPrefix));
  const absenceHours = yearAbsences.reduce((sum, a) => sum + absenceHoursOff(a, input.workdayHours), 0);

  // --- Tasks --------------------------------------------------------------
  const firstUse = new Map<string, number>();
  for (const e of all) {
    const k = normalizeTitle(e.title);
    if (k && (!firstUse.has(k) || e.startTime < firstUse.get(k)!)) firstUse.set(k, e.startTime);
  }
  const hasEarlierData = all.some(e => e.startTime < from);
  const byTask = new Map<string, { title: string; ms: number }>();
  let titled = 0;
  for (const e of inYear) {
    const k = normalizeTitle(e.title);
    if (!k) continue;
    titled++;
    const t = byTask.get(k);
    if (t) t.ms += e.duration;
    else byTask.set(k, { title: e.title!.trim().replace(/\s+/g, ' '), ms: e.duration });
  }
  const ranked = [...byTask.entries()].sort((a, b) => b[1].ms - a[1].ms);
  const top = ranked.slice(0, 5).map(([k, t]) => ({
    title: t.title.slice(0, 80),
    hours: round2(t.ms / HOUR_MS),
    isNew: hasEarlierData && (firstUse.get(k) ?? 0) >= from,
  }));
  const over5h = ranked.filter(([, t]) => t.ms / HOUR_MS > ARCHETYPE_RULES.explorerTaskHours).length;

  // --- Devices ------------------------------------------------------------
  const withOrigin = inYear.filter(e => e.startedBy?.deviceId);
  let devices: YearWrapped['devices'] = null;
  if (inYear.length && withOrigin.length / inYear.length >= 0.5) {
    const count = new Map<string, { n: number; label: string }>();
    for (const e of withOrigin) {
      const o = e.startedBy!;
      const label = [o.deviceName || o.deviceId, o.browser].filter(Boolean).join(' · ');
      const c = count.get(o.deviceId);
      if (c) c.n++;
      else count.set(o.deviceId, { n: 1, label });
    }
    const topDevice = [...count.values()].sort((a, b) => b.n - a.n)[0];
    devices = { count: count.size, top: topDevice.label };
  }

  // --- Anniversary ----------------------------------------------------------
  let anniversary: YearWrapped['anniversary'] = null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.companyStartDate ?? '');
  if (m && year - Number(m[1]) >= 1) {
    const month = Number(m[2]);
    const day = Math.min(Number(m[3]), new Date(year, month, 0).getDate());
    anniversary = { years: year - Number(m[1]), date: toDateKey(new Date(year, month - 1, day)) };
  }

  // --- Archetype ------------------------------------------------------------
  const balanceHours = hours - expectedTotal;
  const intervalsPerDay = daysWorked ? inYear.length / daysWorked : 0;
  const avgSession = inYear.length ? hours / inYear.length : 0;
  const R = ARCHETYPE_RULES;
  let archetype: ArchetypeId = 'steady';
  if (medianStart !== null && medianStart < R.earlyBirdBefore) archetype = 'earlyBird';
  else if ((medianEnd !== null && medianEnd > R.nightOwlAfter) || lateDays >= R.lateEndDays) archetype = 'nightOwl';
  else if (isMetronome(metronomeDiffs)) archetype = 'metronome';
  else if (avgSession > R.marathonSessionHours) archetype = 'marathoner';
  else if (intervalsPerDay >= R.jugglerIntervals) archetype = 'juggler';
  else if (Math.abs(balanceHours) <= R.balancedHours && weeksCounted > 0 && weeksOnTarget / weeksCounted >= R.balancedWeeksShare) archetype = 'balanced';
  else if (over5h >= R.explorerTasks) archetype = 'explorer';

  const first = inYear[0];
  return {
    version: WRAPPED_VERSION,
    year,
    until: toDateKey(lastDay),
    owner: input.owner,
    workdayHours: input.workdayHours,
    weeklyTargetHours: input.weeklyTargetHours,
    hours: round2(hours),
    daysWorked,
    entries: inYear.length,
    workdaysWorked,
    workdaysHours: round2(workdaysMs / HOUR_MS),
    offDaysWorked,
    offDaysHours: round2(offDaysMs / HOUR_MS),
    firstEntry: first ? { date: toDateKey(new Date(first.startTime)), minutes: minutesOfDay(first.startTime) } : null,
    months: months.map(ms => round2(ms / HOUR_MS)),
    medianStart,
    medianEnd,
    favoriteWeekday,
    earliestStart,
    latestEnd,
    intervalsPerDay: round2(intervalsPerDay),
    heatmap: heat.map(row => row.map(ms => round2(ms / HOUR_MS))),
    peak,
    bestDay,
    bestWeek,
    longestSession: longest ? { date: toDateKey(new Date(longest.startTime)), hours: round2(longest.duration / HOUR_MS) } : null,
    streak: best,
    balance: { since: toDateKey(trackingStart), expected: round2(expectedTotal), worked: round2(hours), weeks: weeksCounted, weeksOnTarget },
    vacation: {
      used: vb.used,
      allowance: vb.total + vb.carryIn,
      left: Math.max(0, vb.ownLeft),
      carryDeadline: toDateKey(new Date(year + 1, 2, 0)),
      topMonth: topVacDays > 0 ? { month: vacMonths.indexOf(topVacDays), days: topVacDays } : null,
      longestBreak,
      publicOnWorkdays,
    },
    absences: { days: yearAbsences.length, hours: round2(absenceHours) },
    tasks: { titledShare: inYear.length ? round2(titled / inYear.length) : 0, top, over5h },
    devices,
    anniversary,
    archetype,
  };

  function isMetronome(diffs: number[]): boolean {
    if (diffs.length < 10) return false;
    const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const sd = Math.sqrt(diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / diffs.length);
    const close = diffs.filter(x => Math.abs(x) <= R.metronomeTolerance).length / diffs.length;
    return sd < R.metronomeStdDev && close >= R.metronomeShare;
  }
}

/** Shape check for a summary read back from localStorage. */
export function isYearWrapped(value: unknown, year: number): value is YearWrapped {
  if (!value || typeof value !== 'object') return false;
  const w = value as Partial<YearWrapped>;
  return w.version === WRAPPED_VERSION && w.year === year &&
    Array.isArray(w.months) && w.months.length === 12 &&
    Array.isArray(w.heatmap) && w.heatmap.length === 7 &&
    typeof w.hours === 'number' && typeof w.daysWorked === 'number';
}

/** First December day of the window. */
export const WRAPPED_START_DAY = 20;

/**
 * The year whose summary is offered on `now`: from WRAPPED_START_DAY December
 * to 10 January of the next year. Null outside that window.
 */
export function wrappedYearFor(now: Date): number | null {
  const month = now.getMonth();
  const day = now.getDate();
  if (month === 11 && day >= WRAPPED_START_DAY) return now.getFullYear();
  if (month === 0 && day <= 10) return now.getFullYear() - 1;
  return null;
}
