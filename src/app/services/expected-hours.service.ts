// src/app/services/expected-hours.service.ts
import { Injectable, inject } from '@angular/core';
import { Observable, combineLatest, map } from 'rxjs';
import { SettingsService } from './settings.service';
import { HolidayDatesService } from './holiday-dates.service';
import { AbsenceService } from './absence.service';
import { absenceHoursOff } from '../models/absence.model';

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Single answer to "how many hours should I work on this day?": a workday's
 * hours, zero on non-workdays and holidays (public or vacation), minus the
 * hours of any absence (sick leave, permit, strike…). Every target, balance
 * and expected line goes through here.
 */
@Injectable({ providedIn: 'root' })
export class ExpectedHoursService {
  private settings = inject(SettingsService);
  private holidays = inject(HolidayDatesService);
  private absences = inject(AbsenceService);

  /** Emits whenever holidays or absences change. */
  readonly changes$: Observable<void> = combineLatest([
    this.holidays.holidayDates$,
    this.absences.absences$,
  ]).pipe(map(() => undefined));

  /** Hours expected on `date` (local day). */
  forDate(date: Date): number {
    if (!this.settings.isWorkday()(date.getDay())) return 0;
    const key = toDateStr(date);
    if (this.holidays.isHolidayDate(key)) return 0;
    const workday = this.settings.workdayHours();
    return Math.max(0, workday - absenceHoursOff(this.absences.get(key), workday));
  }

  /** Sum of `forDate` over every day from `start` to `end`, both inclusive. */
  inRange(start: Date, end: Date): number {
    return this.sumDays(start, end, d => this.forDate(d));
  }

  /**
   * Hours taken off workdays in the range by holidays and absences: what to
   * subtract from a weekly target.
   */
  hoursOffInRange(start: Date, end: Date): number {
    const isWorkday = this.settings.isWorkday();
    const workday = this.settings.workdayHours();
    return this.sumDays(start, end, d => (isWorkday(d.getDay()) ? workday - this.forDate(d) : 0));
  }

  private sumDays(start: Date, end: Date, fn: (d: Date) => number): number {
    let total = 0;
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    while (d <= last) {
      total += fn(d);
      d.setDate(d.getDate() + 1);
    }
    return total;
  }
}
