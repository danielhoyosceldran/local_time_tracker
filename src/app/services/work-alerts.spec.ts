import { CLOCK_IN_WINDOW_MS, shouldNotifyGoal, shouldRemindClockIn } from './work-alerts.service';

describe('shouldRemindClockIn', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m);
  const base = { time: '09:15', expectedHours: 8, trackedToday: false };

  it('reminds on a workday once the time has come and nothing is tracked', () => {
    expect(shouldRemindClockIn({ ...base, now: at(9, 15) })).toBeTrue();
    expect(shouldRemindClockIn({ ...base, now: at(10, 30) })).toBeTrue();
  });

  it('waits until the chosen time', () => {
    expect(shouldRemindClockIn({ ...base, now: at(9, 14) })).toBeFalse();
  });

  it('stays quiet once the window has passed', () => {
    const late = new Date(at(9, 15).getTime() + CLOCK_IN_WINDOW_MS);
    expect(shouldRemindClockIn({ ...base, now: late })).toBeFalse();
  });

  it('stays quiet when something was tracked or no work is expected', () => {
    expect(shouldRemindClockIn({ ...base, now: at(10), trackedToday: true })).toBeFalse();
    expect(shouldRemindClockIn({ ...base, now: at(10), expectedHours: 0 })).toBeFalse();
  });

  it('ignores a malformed time', () => {
    expect(shouldRemindClockIn({ ...base, now: at(10), time: '9:15' })).toBeFalse();
  });
});

describe('shouldNotifyGoal', () => {
  const h = 3600_000;

  it('notifies once the running timer reaches the hours expected today', () => {
    expect(shouldNotifyGoal({ expectedHours: 8, workedMs: 8 * h, running: true })).toBeTrue();
    expect(shouldNotifyGoal({ expectedHours: 8, workedMs: 8 * h - 1, running: true })).toBeFalse();
  });

  it('only while tracking, and never on a day without expected hours', () => {
    expect(shouldNotifyGoal({ expectedHours: 8, workedMs: 9 * h, running: false })).toBeFalse();
    expect(shouldNotifyGoal({ expectedHours: 0, workedMs: 2 * h, running: true })).toBeFalse();
  });

  it('uses the reduced goal of a partial absence', () => {
    expect(shouldNotifyGoal({ expectedHours: 4.5, workedMs: 4.5 * h, running: true })).toBeTrue();
  });
});
