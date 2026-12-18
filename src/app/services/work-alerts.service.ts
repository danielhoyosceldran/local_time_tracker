import { Injectable, inject, signal } from '@angular/core';
import { NotificationService } from './notification.service';
import { ExpectedHoursService } from './expected-hours.service';
import { TimeEntryService } from './time-entry';
import { ReminderService } from './reminder.service';
import { TranslationService } from '../i18n';
import { playSound } from '../shared/sounds';

export const CLOCK_IN_ENABLED_KEY = 'tt.clockInReminderEnabled';
export const CLOCK_IN_TIME_KEY = 'tt.clockInReminderTime';
/**
 * Which alerts already fired today, so a reload or a second tab doesn't repeat
 * them. Runtime state of this browser: not a setting, never in a backup.
 */
export const ALERTS_FIRED_KEY = 'tt.alerts.fired';

const DEFAULT_CLOCK_IN_TIME = '09:15';
/** Past this long after the chosen time the reminder is stale: don't nag on a late start. */
export const CLOCK_IN_WINDOW_MS = 2 * 3600_000;
const TICK_MS = 15_000;

type AlertId = 'clockIn';

/** Today's state, as the clock-in decision needs it. */
export interface ClockInState {
  now: Date;
  /** 'HH:mm', the time after which a workday without tracking gets a reminder. */
  time: string;
  /** Hours expected today: 0 on weekends, holidays, vacations and full-day absences. */
  expectedHours: number;
  /** Something was already tracked today (an entry, the running timer or a lunch break). */
  trackedToday: boolean;
}

function atTime(day: Date, hhmm: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const d = new Date(day);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d.getTime();
}

/** True when a workday has reached the reminder time and nothing has been tracked yet. */
export function shouldRemindClockIn(s: ClockInState): boolean {
  if (s.expectedHours <= 0 || s.trackedToday) return false;
  const at = atTime(s.now, s.time);
  if (at === null) return false;
  const now = s.now.getTime();
  return now >= at && now < at + CLOCK_IN_WINDOW_MS;
}

function localDay(d: Date | number): string {
  return new Date(d).toLocaleDateString('en-CA');
}

/**
 * Work-day notifications that depend on what has been tracked: a reminder to
 * clock in on a workday where nothing was started by a chosen time.
 * Each fires at most once a day per browser.
 */
@Injectable({ providedIn: 'root' })
export class WorkAlertsService {
  private notifications = inject(NotificationService);
  private expected = inject(ExpectedHoursService);
  private entries = inject(TimeEntryService);
  private reminder = inject(ReminderService);
  private translation = inject(TranslationService);

  readonly clockInEnabled = signal(false);
  readonly clockInTime = signal(DEFAULT_CLOCK_IN_TIME);

  constructor() {
    this.reloadFromStorage();
    setInterval(() => this.tick(), TICK_MS);
  }

  reloadFromStorage(): void {
    this.clockInEnabled.set(localStorage.getItem(CLOCK_IN_ENABLED_KEY) === 'true');
    const time = localStorage.getItem(CLOCK_IN_TIME_KEY);
    this.clockInTime.set(time && /^\d{2}:\d{2}$/.test(time) ? time : DEFAULT_CLOCK_IN_TIME);
  }

  setClockInEnabled(value: boolean): void {
    this.clockInEnabled.set(value);
    localStorage.setItem(CLOCK_IN_ENABLED_KEY, String(value));
  }

  setClockInTime(time: string): void {
    if (!/^\d{2}:\d{2}$/.test(time)) return;
    this.clockInTime.set(time);
    localStorage.setItem(CLOCK_IN_TIME_KEY, time);
  }

  private tick(): void {
    const now = new Date();
    if (this.clockInEnabled() && !this.firedToday('clockIn', now)) {
      const today = localDay(now);
      const { entries, running } = this.entries.snapshot();
      const trackedToday =
        !!running ||
        this.entries.isLunchBreakActive() ||
        entries.some(e => localDay(e.startTime) === today || localDay(e.endTime) === today);
      if (shouldRemindClockIn({
        now,
        time: this.clockInTime(),
        expectedHours: this.expected.forDate(now),
        trackedToday,
      })) {
        this.fire('clockIn', now, this.translation.t('alerts.clockInTitle'), this.translation.t('alerts.clockInBody'));
      }
    }
  }

  private fire(id: AlertId, now: Date, title: string, body: string): void {
    this.markFired(id, now);
    void this.notifications.requestPermission().then(granted => {
      if (granted) this.notifications.notify(title, body);
    });
    playSound(this.reminder.sound());
  }

  private readFired(): Partial<Record<AlertId, string>> {
    try {
      const v = JSON.parse(localStorage.getItem(ALERTS_FIRED_KEY) ?? '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch {
      return {};
    }
  }

  private firedToday(id: AlertId, now: Date): boolean {
    return this.readFired()[id] === localDay(now);
  }

  private markFired(id: AlertId, now: Date): void {
    try {
      localStorage.setItem(ALERTS_FIRED_KEY, JSON.stringify({ ...this.readFired(), [id]: localDay(now) }));
    } catch {
      // Storage full: the alert may repeat after a reload, which is harmless.
    }
  }
}
