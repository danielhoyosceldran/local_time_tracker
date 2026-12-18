// src/app/services/absence.service.ts
import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable, map } from 'rxjs';
import { Absence, ABSENCE_NOTE_MAX, isValidAbsence } from '../models/absence.model';
import { WriteAccessService } from './write-access.service';
import { CloudOutboxService } from './cloud/cloud-outbox.service';

export const ABSENCES_STORAGE_KEY = 'tt.absences';

/**
 * Days off that are neither holidays nor vacation: sick leave, permits,
 * strikes… whole days or a number of hours. Stored as a sorted array under
 * `tt.absences` (a KNOWN_STORAGE_KEYS setting, so it travels in backups and to
 * the cloud's `user_settings`).
 */
@Injectable({ providedIn: 'root' })
export class AbsenceService {
  private access = inject(WriteAccessService);
  private outbox = inject(CloudOutboxService);

  private _absences$$ = new BehaviorSubject<Absence[]>(this.load());
  readonly absences$: Observable<Absence[]> = this._absences$$.asObservable();
  readonly byDate$: Observable<Map<string, Absence>> = this.absences$.pipe(
    map(list => new Map(list.map(a => [a.date, a]))),
  );

  private load(): Absence[] {
    const raw = localStorage.getItem(ABSENCES_STORAGE_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const byDate = new Map<string, Absence>();
      for (const item of parsed) if (isValidAbsence(item)) byDate.set(item.date, item);
      return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    } catch {
      console.warn('Invalid absences in localStorage, ignoring');
      return [];
    }
  }

  private save(list: Absence[]): boolean {
    if (!this.access.guard()) return false;
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    localStorage.setItem(ABSENCES_STORAGE_KEY, JSON.stringify(sorted));
    this._absences$$.next(sorted);
    // Saved outside the settings modal: queue it for the cloud now.
    this.outbox.requestSettingsScan();
    return true;
  }

  getAll(): Absence[] {
    return this._absences$$.getValue();
  }

  get(date: string): Absence | undefined {
    return this._absences$$.getValue().find(a => a.date === date);
  }

  /** Adds or replaces the absence of `absence.date`. */
  set(absence: Absence): boolean {
    const note = absence.note?.trim().slice(0, ABSENCE_NOTE_MAX) || undefined;
    const clean: Absence = { date: absence.date, kind: absence.kind, hours: absence.hours, ...(note ? { note } : {}) };
    if (!isValidAbsence(clean)) return false;
    const rest = this._absences$$.getValue().filter(a => a.date !== clean.date);
    return this.save([...rest, clean]);
  }

  remove(date: string): boolean {
    const list = this._absences$$.getValue();
    if (!list.some(a => a.date === date)) return false;
    return this.save(list.filter(a => a.date !== date));
  }

  reloadFromStorage(): void {
    this._absences$$.next(this.load());
  }
}
