import { fromHHmm, fromMinutes, hourOptions, minuteOptions, stepTime, toHHmm } from './clock-time';
import { addDays, addMonths, daysInMonth, formatDate } from './local-date';
import { buildMonthGrid, weekdayOrder } from './month-grid';
import { ParseResult, formatTime, parseDate, parseTime } from './parse';

const ok = <T>(r: ParseResult<T>): T | null => (r.kind === 'ok' ? r.value : null);
const hhmm = (r: ParseResult<{ h: number; m: number }>): string | null => {
  const v = ok(r);
  return v ? toHHmm(v) : r.kind;
};

describe('datetime core', () => {
  describe('parseTime (24h)', () => {
    const p = (s: string) => hhmm(parseTime(s, '24h'));

    it('reads hours alone', () => {
      expect(p('9')).toBe('09:00');
      expect(p('09')).toBe('09:00');
      expect(p('9h')).toBe('09:00');
      expect(p('0')).toBe('00:00');
    });

    it('reads compact digits', () => {
      expect(p('930')).toBe('09:30');
      expect(p('0930')).toBe('09:30');
      expect(p('1745')).toBe('17:45');
    });

    it('reads any of the separators', () => {
      for (const s of ['9:30', '9.30', '9,30', '9h30', ' 9 : 30 ']) expect(p(s)).toBe('09:30');
    });

    it('accepts an am/pm suffix even in 24h mode', () => {
      expect(p('9pm')).toBe('21:00');
      expect(p('12am')).toBe('00:00');
      expect(p('12 p.m.')).toBe('12:00');
    });

    it('rejects impossible values and garbage', () => {
      for (const s of ['24', '24:00', '9:75', '9:5', '13pm', '0am', '12345', 'abc', '9:30:00']) {
        expect(p(s)).withContext(s).toBe('invalid');
      }
    });

    it('reports empty text separately', () => {
      expect(p('   ')).toBe('empty');
    });
  });

  describe('parseTime (12h)', () => {
    it('reads suffixes in any form', () => {
      expect(hhmm(parseTime('930p', '12h'))).toBe('21:30');
      expect(hhmm(parseTime('9:30 PM', '12h'))).toBe('21:30');
      expect(hhmm(parseTime('9:30a.m.', '12h'))).toBe('09:30');
    });

    it('keeps the current AM/PM when there is no suffix', () => {
      expect(hhmm(parseTime('930', '12h', 'pm'))).toBe('21:30');
      expect(hhmm(parseTime('930', '12h', 'am'))).toBe('09:30');
      expect(hhmm(parseTime('12', '12h', 'am'))).toBe('00:00');
      expect(hhmm(parseTime('12', '12h', 'pm'))).toBe('12:00');
    });

    it('takes hours above 12 as 24-hour', () => {
      expect(hhmm(parseTime('14:30', '12h', 'am'))).toBe('14:30');
      expect(hhmm(parseTime('0:15', '12h', 'pm'))).toBe('00:15');
    });
  });

  describe('formatTime', () => {
    it('formats both clocks', () => {
      expect(formatTime({ h: 9, m: 5 }, '24h')).toBe('09:05');
      expect(formatTime({ h: 0, m: 5 }, '12h')).toBe('12:05 AM');
      expect(formatTime({ h: 12, m: 0 }, '12h')).toBe('12:00 PM');
      expect(formatTime({ h: 21, m: 30 }, '12h')).toBe('9:30 PM');
    });

    it('round-trips through the parser', () => {
      for (let minutes = 0; minutes < 24 * 60; minutes += 7) {
        const t = fromMinutes(minutes);
        for (const fmt of ['12h', '24h'] as const) {
          expect(ok(parseTime(formatTime(t, fmt), fmt))).withContext(`${fmt} ${minutes}`).toEqual(t);
        }
      }
    });
  });

  describe('clock time helpers', () => {
    it('reads and writes the storage form', () => {
      expect(fromHHmm('07:45')).toEqual({ h: 7, m: 45 });
      expect(fromHHmm('7:45')).toBeNull();
      expect(fromHHmm('24:00')).toBeNull();
      expect(toHHmm({ h: 7, m: 5 })).toBe('07:05');
    });

    it('steps on the grid and wraps around midnight', () => {
      expect(toHHmm(stepTime({ h: 9, m: 0 }, 1, 15))).toBe('09:15');
      expect(toHHmm(stepTime({ h: 9, m: 7 }, 1, 15))).toBe('09:15');
      expect(toHHmm(stepTime({ h: 9, m: 7 }, -1, 15))).toBe('09:00');
      expect(toHHmm(stepTime({ h: 23, m: 45 }, 1, 15))).toBe('00:00');
      expect(toHHmm(stepTime({ h: 0, m: 0 }, -1, 60))).toBe('23:00');
    });

    it('lists hours in display order', () => {
      expect(hourOptions('24h').length).toBe(24);
      expect(hourOptions('12h')).toEqual([12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    });

    it('lists minutes by step and keeps an off-grid current minute', () => {
      expect(minuteOptions(15)).toEqual([0, 15, 30, 45]);
      expect(minuteOptions(15, 7)).toEqual([0, 7, 15, 30, 45]);
      expect(minuteOptions(1).length).toBe(60);
    });
  });

  describe('parseDate', () => {
    const today = { y: 2026, m: 12, d: 18 };
    const p = (s: string) => {
      const r = parseDate(s, today);
      return r.kind === 'ok' ? formatDate(r.value) : r.kind;
    };

    it('reads day first with any separator', () => {
      for (const s of ['1/2/2026', '01-02-2026', '1.2.2026', '1,2,2026', '1 2 2026']) {
        expect(p(s)).withContext(s).toBe('01/02/2026');
      }
    });

    it('fills in the year and expands two-digit years', () => {
      expect(p('1/2')).toBe('01/02/2026');
      expect(p('1/2/26')).toBe('01/02/2026');
      expect(p('5/3/99')).toBe('05/03/2099');
    });

    it('reads digits only', () => {
      expect(p('0102')).toBe('01/02/2026');
      expect(p('010226')).toBe('01/02/2026');
      expect(p('01022026')).toBe('01/02/2026');
    });

    it('rejects impossible days instead of rolling them over', () => {
      for (const s of ['31/2', '29/2/2026', '0/1', '1/13', '123', '1/2/202', '1//2', 'a/b']) {
        expect(p(s)).withContext(s).toBe('invalid');
      }
      expect(p('29/2/2028')).toBe('29/02/2028');
    });

    it('reports empty text separately', () => {
      expect(p('')).toBe('empty');
    });
  });

  describe('local date helpers', () => {
    it('knows month lengths', () => {
      expect(daysInMonth(2026, 2)).toBe(28);
      expect(daysInMonth(2028, 2)).toBe(29);
      expect(daysInMonth(2026, 12)).toBe(31);
    });

    it('adds days across months and years', () => {
      expect(addDays({ y: 2026, m: 12, d: 31 }, 1)).toEqual({ y: 2027, m: 1, d: 1 });
      expect(addDays({ y: 2026, m: 3, d: 1 }, -1)).toEqual({ y: 2026, m: 2, d: 28 });
    });

    it('adds months and clamps the day', () => {
      expect(addMonths({ y: 2026, m: 1, d: 31 }, 1)).toEqual({ y: 2026, m: 2, d: 28 });
      expect(addMonths({ y: 2026, m: 1, d: 15 }, -1)).toEqual({ y: 2025, m: 12, d: 15 });
      expect(addMonths({ y: 2026, m: 12, d: 15 }, 13)).toEqual({ y: 2028, m: 1, d: 15 });
    });
  });

  describe('buildMonthGrid', () => {
    it('places the 1st under its weekday, Monday first', () => {
      // 1 Dec 2026 is a Tuesday.
      const cells = buildMonthGrid(2026, 12, 1, null, null);
      expect(cells.length).toBe(42);
      expect(cells[0].date).toBeNull();
      expect(cells[1].date).toEqual({ y: 2026, m: 12, d: 1 });
      expect(cells.filter(c => c.date).length).toBe(31);
    });

    it('places the 1st under its weekday, Sunday first', () => {
      const cells = buildMonthGrid(2026, 12, 0, null, null);
      expect(cells[2].date).toEqual({ y: 2026, m: 12, d: 1 });
    });

    it('marks today, the selection and weekends', () => {
      const cells = buildMonthGrid(2026, 12, 1, { y: 2026, m: 12, d: 18 }, { y: 2026, m: 12, d: 15 });
      const day = (d: number) => cells.find(c => c.date?.d === d)!;
      expect(day(18).isToday).toBeTrue();
      expect(day(15).isSelected).toBeTrue();
      expect(day(19).isWeekend).toBeTrue();
      expect(day(18).isWeekend).toBeFalse();
    });

    it('orders weekday columns from the first day', () => {
      expect(weekdayOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0]);
      expect(weekdayOrder(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    });
  });
});
