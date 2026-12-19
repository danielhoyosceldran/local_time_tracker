// src/app/services/holiday.service.ts
import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { WriteAccessService } from './write-access.service';
import { CloudOutboxService } from './cloud/cloud-outbox.service';
import { VacationConfig } from '../utils/vacation-balance';

/** Vacation allowance: a legacy base `total` plus a value per year. */
export type HolidayData = VacationConfig;

const DEFAULT_TOTAL = 22;

@Injectable({
  providedIn: 'root'
})
export class HolidayService {
  private readonly STORAGE_KEY = 'timeTrackerHolidays';
  private access = inject(WriteAccessService);
  private outbox = inject(CloudOutboxService);

  private _holidays$$ = new BehaviorSubject<HolidayData>(this.load());
  public readonly holidays$ = this._holidays$$.asObservable();

  private load(): HolidayData {
    const data = localStorage.getItem(this.STORAGE_KEY);
    if (!data) return { total: DEFAULT_TOTAL };
    try {
      const parsed = JSON.parse(data);
      if (parsed && typeof parsed.total === 'number') {
        const byYear: Record<string, number> = {};
        if (parsed.byYear && typeof parsed.byYear === 'object') {
          for (const [year, days] of Object.entries(parsed.byYear)) {
            if (/^\d{4}$/.test(year) && typeof days === 'number' && Number.isFinite(days) && days >= 0) {
              byYear[year] = days;
            }
          }
        }
        return Object.keys(byYear).length ? { total: parsed.total, byYear } : { total: parsed.total };
      }
    } catch {
      console.warn('Invalid holiday data in localStorage, resetting');
    }
    return { total: DEFAULT_TOTAL };
  }

  private save(data: HolidayData): void {
    if (!this.access.guard()) return;
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(data));
    this._holidays$$.next(data);
    // Saved outside the settings modal: queue it for the cloud now.
    this.outbox.requestSettingsScan();
  }

  /**
   * Sets the allowance of `year` only. Earlier years keep their value: the
   * legacy base `total` is never touched, so years with no value of their own
   * before this one still read it. Later years without their own value
   * inherit this one.
   */
  setTotalForYear(year: number, days: number): void {
    if (!Number.isFinite(days) || days < 0) return;
    const current = this._holidays$$.getValue();
    this.save({ ...current, byYear: { ...(current.byYear ?? {}), [String(year)]: Math.round(days * 2) / 2 } });
  }

  /** Current vacation allowance config. */
  get(): HolidayData {
    return this._holidays$$.getValue();
  }

  reloadFromStorage(): void {
    this._holidays$$.next(this.load());
  }
}
