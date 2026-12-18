import { totalForYear, vacationBalance, VacationConfig } from './vacation-balance';

const days = (year: number, n: number, month = '07') =>
  Array.from({ length: n }, (_, i) => `${year}-${month}-${String(i + 1).padStart(2, '0')}`);

describe('vacation balance', () => {
  it('inherits the closest earlier year and never changes earlier years', () => {
    const cfg: VacationConfig = { total: 22, byYear: { '2027': 25 } };
    expect(totalForYear(cfg, 2026)).toBe(22);
    expect(totalForYear(cfg, 2027)).toBe(25);
    expect(totalForYear(cfg, 2030)).toBe(25);
  });

  it('carries leftover days into the next year', () => {
    const cfg: VacationConfig = { total: 22 };
    const b = vacationBalance(cfg, days(2026, 19), 2027, '2027-01-10');
    expect(b.carryIn).toBe(3);
    expect(b.available).toBe(25);
  });

  it('uses carried days first in January and February', () => {
    const cfg: VacationConfig = { total: 22 };
    const dates = [...days(2026, 19), ...days(2027, 2, '02'), ...days(2027, 5, '07')];
    const b = vacationBalance(cfg, dates, 2027, '2027-03-15');
    expect(b.carryUsed).toBe(2);
    expect(b.carryLost).toBe(1);
    expect(b.carryLeft).toBe(0);
    expect(b.ownUsed).toBe(5);
    expect(b.available).toBe(17);
  });

  it('expires carried days after February (leap years included)', () => {
    const cfg: VacationConfig = { total: 22 };
    const before = vacationBalance(cfg, days(2027, 20), 2028, '2028-02-29');
    const after = vacationBalance(cfg, days(2027, 20), 2028, '2028-03-01');
    expect(before.carryDeadline).toBe('2028-02-29');
    expect(before.carryLeft).toBe(2);
    expect(after.carryLeft).toBe(0);
    expect(after.carryLost).toBe(2);
  });

  it('does not chain carried days and starts at the first tracked year', () => {
    const cfg: VacationConfig = { total: 22 };
    // 2026 not tracked → nothing carried into 2026. 2026 uses all its own days
    // plus nothing; 2027 carries 0.
    const b2026 = vacationBalance(cfg, days(2026, 22), 2026, '2026-12-01');
    expect(b2026.carryIn).toBe(0);
    expect(vacationBalance(cfg, days(2026, 22), 2027, '2027-01-02').carryIn).toBe(0);
    // Carried days unused in 2027 do not reach 2028.
    const dates = [...days(2026, 20), ...days(2027, 22)];
    expect(vacationBalance(cfg, dates, 2028, '2028-01-02').carryIn).toBe(0);
  });

  it('uses each year’s own allowance in the chain', () => {
    const cfg: VacationConfig = { total: 22, byYear: { '2026': 24 } };
    expect(vacationBalance(cfg, days(2026, 20), 2027, '2027-01-02').carryIn).toBe(4);
  });
});
