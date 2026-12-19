import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TimeEntryService } from './time-entry';
import { SettingsService } from './settings.service';
import { ExpectedHoursService } from './expected-hours.service';
import { HolidayDatesService } from './holiday-dates.service';
import { HolidayService } from './holiday.service';
import { AbsenceService } from './absence.service';
import { WriteAccessService } from './write-access.service';
import { CLOUD_OWNER_KEY } from './cloud/cloud-outbox.service';
import {
  WRAPPED_MIN_DAYS, YearWrapped, computeYearWrapped, isYearWrapped, wrappedYearFor,
} from '../utils/wrapped';

/** The computed summary of a year: `wrapped_2026`… Device-local, never in backups or the cloud. */
export const WRAPPED_KEY_PREFIX = 'wrapped_';
/** Year whose summary already opened by itself on this device. */
export const WRAPPED_AUTO_SHOWN_KEY = 'tt.wrapped.autoShown';

/**
 * Year summary, offered from WRAPPED_START_DAY December to 10 January.
 *
 * - Computed once per year, the first time the app loads in that window with
 *   at least WRAPPED_MIN_DAYS worked days, and stored as `wrapped_YYYY`. Later
 *   loads read it back as it was.
 * - The first time it is available it opens by itself, before the release
 *   notes; after that it opens from the nav button.
 * - `?wrapped` (or `?wrapped=2025`) previews it at any date: computed live,
 *   with no minimum, never stored and never marking the auto-open as done.
 */
@Injectable({ providedIn: 'root' })
export class WrappedService {
  private time = inject(TimeEntryService);
  private settings = inject(SettingsService);
  private expected = inject(ExpectedHoursService);
  private holidayDates = inject(HolidayDatesService);
  private holiday = inject(HolidayService);
  private absences = inject(AbsenceService);
  private access = inject(WriteAccessService);

  /** The summary on offer (null outside the window or without enough data). */
  readonly data = signal<YearWrapped | null>(null);
  readonly open = signal(false);
  /**
   * True while this load may still open the summary by itself: the release
   * notes wait for it so the two modals never stack.
   */
  readonly deciding = signal(false);

  private readonly entries = toSignal(this.time.entries$, { initialValue: [] });
  private readonly preview: boolean;
  private readonly year: number | null;

  constructor() {
    const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('wrapped') : null;
    this.preview = param !== null;
    const now = new Date();
    this.year = this.preview
      ? (/^\d{4}$/.test(param!) ? Number(param) : (wrappedYearFor(now) ?? now.getFullYear()))
      : wrappedYearFor(now);
    if (this.year === null) return;

    this.deciding.set(this.preview || localStorage.getItem(WRAPPED_AUTO_SHOWN_KEY) !== String(this.year));
    if (!this.preview) this.data.set(this.load());

    // Not stored yet: compute once the data is there (a cloud account is
    // checked first; a device still downloading has too few days and waits).
    effect(() => {
      this.entries();
      const checking = this.access.state().kind === 'checking';
      if (this.data() || checking) return;
      untracked(() => this.tryCompute());
    });

    effect(() => {
      if (this.data()) untracked(() => this.autoOpen());
    });
  }

  show(): void {
    if (this.data()) this.open.set(true);
  }

  close(): void {
    this.open.set(false);
  }

  /** After an import or reset: the stored summary may be gone. */
  reloadFromStorage(): void {
    if (this.year === null || this.preview) return;
    this.data.set(this.load());
  }

  private load(): YearWrapped | null {
    try {
      const raw = localStorage.getItem(WRAPPED_KEY_PREFIX + this.year);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (!isYearWrapped(parsed, this.year!)) return null;
      // Computed from another account's data on this device: compute again.
      return parsed.owner === this.owner() ? parsed : null;
    } catch {
      return null;
    }
  }

  private tryCompute(): void {
    const year = this.year!;
    const store = this.holidayDates.getStore();
    const wrapped = computeYearWrapped({
      year,
      today: new Date(),
      entries: this.entries(),
      workdayHours: this.settings.workdayHours(),
      weeklyTargetHours: this.settings.weeklyTargetHours(),
      firstDayOfWeek: this.settings.firstDayOfWeek(),
      isWorkday: this.settings.isWorkday(),
      expectedForDate: d => this.expected.forDate(d),
      personalHolidays: store.personal,
      publicHolidays: store.public,
      absences: this.absences.getAll(),
      vacationConfig: this.holiday.get(),
      companyStartDate: this.settings.companyStartDate(),
      owner: this.owner(),
    });

    if (this.preview) {
      this.data.set(wrapped);
      return;
    }
    if (wrapped.daysWorked < WRAPPED_MIN_DAYS) {
      // Nothing to offer on this load (yet): let the release notes through.
      this.deciding.set(false);
      return;
    }
    try {
      localStorage.setItem(WRAPPED_KEY_PREFIX + year, JSON.stringify(wrapped));
    } catch {
      // Storage full: show it anyway; it is computed again on the next load.
    }
    this.data.set(wrapped);
  }

  private autoOpen(): void {
    if (!this.deciding()) return;
    this.deciding.set(false);
    if (!this.preview) localStorage.setItem(WRAPPED_AUTO_SHOWN_KEY, String(this.year));
    this.open.set(true);
  }

  private owner(): string | null {
    return localStorage.getItem(CLOUD_OWNER_KEY);
  }
}
