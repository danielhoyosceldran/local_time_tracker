// src/app/services/time-entry.service.ts
import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable, Subscription, combineLatest, timer, switchMap, map, of } from 'rxjs';
import { v4 as uuidv4 } from 'uuid';
import {
  TimeEntry, RunningTimeEntry, DailySummary, WeeklySummary, DayGroup, GlobalBalance,
  isValidTimeEntry, normalizeRunningEntry, normalizeTimeEntry,
} from '../models/time-entry.model';
import { take, tap } from 'rxjs';
import { ExpectedHoursService } from './expected-hours.service';
import { ABSENCES_STORAGE_KEY } from './absence.service';
import { SettingsService } from './settings.service';
import { DeviceIdentityService } from './device-identity.service';
import { CloudOutboxService } from './cloud/cloud-outbox.service';
import { diffEntries, toRow, tombstone } from './cloud/cloud-sync.logic';
import { StorageHealthService } from './storage-health.service';
import { WriteAccessService } from './write-access.service';

export const STORAGE_KEY = 'timeTrackerEntries';
export const RUNNING_KEY = 'timeTrackerRunningEntry';
const MARGIN_ENABLED_KEY = 'timeTrackerMarginEnabled';
const MARGIN_MINUTES_KEY = 'timeTrackerMarginMinutes';
const MARGIN_WINDOW_ENABLED_KEY = 'tt.marginWindowEnabled';
const MARGIN_WINDOW_START_KEY = 'tt.marginWindowStart';
const MARGIN_WINDOW_END_KEY = 'tt.marginWindowEnd';
const MARGIN_WINDOW_START_DEFAULT = '09:00';
const MARGIN_WINDOW_END_DEFAULT = '18:00';
const LUNCH_HOUR_KEY = 'timeTrackerLunchHour';
const LUNCH_DURATION_KEY = 'timeTrackerLunchDurationMin';
const LUNCH_ENABLED_KEY = 'timeTrackerLunchEnabled';
const LUNCH_BREAK_BUTTON_KEY = 'tt.lunchBreakButtonEnabled';
const LUNCH_BREAK_ACTIVE_KEY = 'tt.lunchBreakActive';
const LUNCH_BREAK_START_KEY = 'tt.lunchBreakStartTime';
const LUNCH_BREAK_PREV_TITLE_KEY = 'tt.lunchBreakPrevTitle';

export const KNOWN_STORAGE_KEYS = [
  STORAGE_KEY, RUNNING_KEY,
  MARGIN_ENABLED_KEY, MARGIN_MINUTES_KEY,
  MARGIN_WINDOW_ENABLED_KEY, MARGIN_WINDOW_START_KEY, MARGIN_WINDOW_END_KEY,
  LUNCH_HOUR_KEY, LUNCH_DURATION_KEY, LUNCH_ENABLED_KEY,
  LUNCH_BREAK_BUTTON_KEY,
  'timeTrackerHolidays', 'timeTrackerHolidayDates', ABSENCES_STORAGE_KEY,
  'timeTrackerCalendarUrl',
  'timeTrackerReminderEnabled', 'timeTrackerReminderTime',
  'timeTrackerReminderMessage', 'timeTrackerReminderSound',
  'timeTrackerPomodoroWork', 'timeTrackerPomodoroBreak',
  'timeTrackerPomodoroSoundWork', 'timeTrackerPomodoroSoundBreak',
  'timeTrackerPomodoroState',
  'tt.workdayHours', 'tt.weeklyTargetHours', 'tt.workdays',
  'tt.firstDayOfWeek', 'tt.timeFormat',
  'tt.showExpectedLine', 'tt.truncateWorkedAtToday',
  'tt.companyStartDate', 'tt.tenureCelebrations',
  'tt.language', 'tt.themeMode',
  'tt.clockInReminderEnabled', 'tt.clockInReminderTime', 'tt.goalReachedNotify',
];
// NOTE: device-local keys are intentionally NOT listed: `tt.deviceId` and the
// cloud connection state (`tt.cloud.*`: project config, auth session, outbox,
// cursors). They describe this device, not the user's preferences.

/**
 * Preferences synced to Supabase's `user_settings`, one row per key. Entries
 * and the running timer travel as `time_entries` rows instead, and the live
 * pomodoro countdown is runtime state of the device, not configuration.
 */
export const CLOUD_SETTING_KEYS = KNOWN_STORAGE_KEYS.filter(
  k => k !== STORAGE_KEY && k !== RUNNING_KEY && k !== 'timeTrackerPomodoroState',
);

@Injectable({
  providedIn: 'root'
})
export class TimeEntryService implements OnDestroy {
  private expected = inject(ExpectedHoursService);
  private settings = inject(SettingsService);
  private outbox = inject(CloudOutboxService);
  private device = inject(DeviceIdentityService);
  private storage = inject(StorageHealthService);
  private access = inject(WriteAccessService);
  // Single Source of Truth for the history
  private _entries$$ = new BehaviorSubject<TimeEntry[]>(this.loadEntries());
  public readonly entries$: Observable<TimeEntry[]> = this._entries$$.asObservable();

  // Single Source of Truth for the currently running task
  private _runningEntry$$ = new BehaviorSubject<RunningTimeEntry | null>(this.loadRunningEntry());
  public readonly runningEntry$: Observable<RunningTimeEntry | null> = this._runningEntry$$.asObservable();

  // Observable for the real-time duration of the running task
  public readonly runningDuration$: Observable<number> = this.runningEntry$.pipe(
    // switchMap to change the observable source when runningEntry$ changes
    switchMap(runningEntry => {
      if (!runningEntry) {
        return of(0); // If no entry is running, duration is 0
      }
      // Emit every second (1000ms) to update the time
      return timer(0, 1000).pipe(
        map(() => Date.now() - runningEntry.startTime)
      );
    })
  );

  private subscription: Subscription = new Subscription();

  private _dailySummary$$ = new BehaviorSubject<DailySummary[]>([]);
  public readonly dailySummary$: Observable<DailySummary[]> = this._dailySummary$$.asObservable();

  private _currentWeekSummary$$ = new BehaviorSubject<WeeklySummary>({
    hoursWorked: 0,
    horasExtra: 0,
    targetHours: 40,
    remainingHours: 40,
    weekStart: '',
    weekEnd: ''
  });
  public readonly currentWeekSummary$ = this._currentWeekSummary$$.asObservable();

  private _todaySummary$$ = new BehaviorSubject<DailySummary | null>(null);
  public readonly todaySummary$ = this._todaySummary$$.asObservable();

  private _globalBalance$$ = new BehaviorSubject<GlobalBalance>({ balanceHours: 0 });
  public readonly globalBalance$ = this._globalBalance$$.asObservable();

  // Live observables that include running timer duration (update every second)
  public readonly liveTodaySummary$: Observable<DailySummary | null> = combineLatest([
    this._todaySummary$$,
    this.runningDuration$
  ]).pipe(
    map(([summary, runningMs]) => {
      if (!summary) return null;
      return { ...summary, totalDurationMs: summary.totalDurationMs + runningMs };
    })
  );

  public readonly liveWeekSummary$: Observable<WeeklySummary> = combineLatest([
    this._currentWeekSummary$$,
    this.runningDuration$
  ]).pipe(
    map(([summary, runningMs]) => {
      const extraHours = runningMs / (1000 * 60 * 60);
      return {
        ...summary,
        hoursWorked: summary.hoursWorked + extraHours,
        remainingHours: Math.max(0, summary.remainingHours - extraHours)
      };
    })
  );

  public readonly liveGlobalBalance$: Observable<GlobalBalance> = combineLatest([
    this._globalBalance$$,
    this.runningDuration$
  ]).pipe(
    map(([balance, runningMs]) => ({
      balanceHours: balance.balanceHours + runningMs / (1000 * 60 * 60)
    }))
  );

  constructor() {
    // Basic cleanup check for running entry on startup
    const running = this._runningEntry$$.getValue();
    // Not on a read-only instance: the timer belongs to the lock holder.
    if (running && running.startTime > Date.now() && this.access.canWrite()) {
      console.warn("Detected invalid running entry (startTime in future). Stopping it.");
      this.stopTracking();
    }

    this._entries$$.pipe(
      // Executa la lògica de càlcul cada vegada que l'historial canvia
      tap(entries => {
        this.calculateDailySummary(entries);
        this.calculateWeeklySummary(entries);
        this.calculateTodaySummary(entries);
        this.calculateGlobalBalance(entries);
      })
    ).subscribe();

    // Recalcular cuando cambien festivos, vacaciones o ausencias
    this.subscription.add(
      this.expected.changes$.pipe(
        tap(() => {
          const entries = this._entries$$.getValue();
          this.calculateWeeklySummary(entries);
          this.calculateGlobalBalance(entries);
        })
      ).subscribe()
    );

    // Another tab of this browser changed the data: adopt it instead of
    // overwriting it with this tab's stale copy on the next save.
    window.addEventListener('storage', this.onStorage);
  }

  private onStorage = (event: StorageEvent): void => {
    if (event.key === STORAGE_KEY) this._entries$$.next(this.loadEntries());
    if (event.key === RUNNING_KEY) this._runningEntry$$.next(this.loadRunningEntry());
  };

  private calculateDailySummary(entries: TimeEntry[]): void {
    const summaryMap = new Map<string, number>();

    const getISODate = (timestamp: number): string =>
      new Date(timestamp).toLocaleDateString('en-CA');

    entries.forEach(entry => {
      // 3. Obtenir la data (YYYY-MM-DD) de l'hora d'inici
      const dateKey = getISODate(entry.startTime);
      const currentTotal = summaryMap.get(dateKey) || 0;
      summaryMap.set(dateKey, currentTotal + entry.duration);
    });

    // 4. Converteix el Map a un Array de DailySummary
    const summaryArray: DailySummary[] = Array.from(summaryMap.entries()).map(([date, totalDurationMs]) => ({
      date,
      totalDurationMs
    }));

    // Ordenar per data, de la més recent a la més antiga
    summaryArray.sort((a, b) => b.date.localeCompare(a.date));

    // 5. Emetre el nou sumari
    this._dailySummary$$.next(summaryArray);
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
    window.removeEventListener('storage', this.onStorage);
  }

  // --- LocalStorage Persistence ---

  // Corrupt/truncated JSON must not stop the app from booting: degrade to empty.
  // Unusable items (null, missing times…) are skipped instead of crashing the
  // summaries on every start.
  private loadEntries(): TimeEntry[] {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      return parseEntries(data ? JSON.parse(data) : []);
    } catch (err) {
      console.error('Could not read stored entries; starting empty.', err);
      return [];
    }
  }

  /**
   * Persist the entries list. Returns false (and changes nothing) if the
   * browser refused the write, e.g. quota exceeded: callers must stop there so
   * an operation never ends half-applied.
   */
  private saveEntries(entries: TimeEntry[]): boolean {
    // Read-only instance (another one holds the edit lock): refuse every change.
    if (!this.access.guard()) return false;
    const prev = this._entries$$.getValue();
    if (!this.storage.setItem(STORAGE_KEY, JSON.stringify(entries))) return false;
    this._entries$$.next(entries);
    // Every mutation (add/update/delete/stop) lands here, so this is the one
    // place that queues cloud changes. Remote/import/reload paths write the
    // subjects directly and never echo back.
    if (this.outbox.isEnabled()) {
      const { upserts, deletes } = diffEntries(prev, entries);
      this.outbox.enqueueEntries([...upserts.map(toRow), ...deletes.map(e => tombstone(e.id, e))]);
    }
    return true;
  }

  private loadRunningEntry(): RunningTimeEntry | null {
    try {
      const data = localStorage.getItem(RUNNING_KEY);
      return data ? normalizeRunningEntry(JSON.parse(data)) : null;
    } catch (err) {
      console.error('Could not read the running entry; ignoring it.', err);
      return null;
    }
  }

  /** Persist the running timer. Returns false (and changes nothing) if the write was refused. */
  private saveRunningEntry(entry: RunningTimeEntry | null): boolean {
    if (!this.access.guard()) return false;
    const prev = this._runningEntry$$.getValue();
    if (entry) {
      if (!this.storage.setItem(RUNNING_KEY, JSON.stringify(entry))) return false;
    } else {
      localStorage.removeItem(RUNNING_KEY);
    }
    this._runningEntry$$.next(entry);
    if (entry) {
      this.outbox.enqueueEntries([toRow(entry)]);
    } else if (prev && !this._entries$$.getValue().some(e => e.id === prev.id)) {
      // Cleared without becoming a completed entry: the timer was discarded.
      this.outbox.enqueueEntries([tombstone(prev.id, prev)]);
    }
    return true;
  }

  /**
   * Adopt state that came from the cloud. Writes storage and the subjects but
   * queues nothing, so applying remote data never bounces back as a push.
   * Throws if storage is full, so the pull fails without moving its cursor
   * and retries later.
   */
  applyRemoteState(entries: TimeEntry[], running: RunningTimeEntry | null): void {
    if (!this.storage.setItem(STORAGE_KEY, JSON.stringify(entries))) {
      throw new Error('localStorage is full: could not apply remote entries');
    }
    if (running) {
      if (!this.storage.setItem(RUNNING_KEY, JSON.stringify(running))) {
        throw new Error('localStorage is full: could not apply the remote running timer');
      }
    } else {
      localStorage.removeItem(RUNNING_KEY);
    }
    this._entries$$.next(entries);
    this._runningEntry$$.next(running);
  }

  /** Current in-memory state (for the sync engine's merges). */
  snapshot(): { entries: TimeEntry[]; running: RunningTimeEntry | null } {
    return { entries: this._entries$$.getValue(), running: this._runningEntry$$.getValue() };
  }

  /**
   * Merge entries from a backup into the current list (by id; the file wins
   * on conflicts). Used for imports while signed in, which must never drop
   * rows that only exist in the cloud.
   */
  mergeEntries(incoming: TimeEntry[]): void {
    const byId = new Map(this._entries$$.getValue().map(e => [e.id, e]));
    for (const raw of incoming) {
      const e = normalizeTimeEntry(raw);
      if (e && isValidTimeEntry(e)) byId.set(e.id, e);
    }
    if (!this.saveEntries(Array.from(byId.values()).sort((a, b) => b.startTime - a.startTime))) {
      throw new Error('localStorage is full: could not import the entries');
    }
  }

  /** Close a running timer as a completed entry and adopt another as running. */
  replaceRunning(closed: TimeEntry, running: RunningTimeEntry): void {
    const others = this._entries$$.getValue().filter(e => e.id !== closed.id);
    if (!this.saveEntries([closed, ...others].sort((a, b) => b.startTime - a.startTime))) return;
    this.saveRunningEntry(running);
  }

  // --- Margin Config ---
  private _marginEnabled$$ = new BehaviorSubject<boolean>(localStorage.getItem(MARGIN_ENABLED_KEY) === 'true');
  public readonly marginEnabled$ = this._marginEnabled$$.asObservable();

  private _marginMinutes$$ = new BehaviorSubject<number>(
    parseInt(localStorage.getItem(MARGIN_MINUTES_KEY) || '10', 10)
  );
  public readonly marginMinutes$ = this._marginMinutes$$.asObservable();

  setMarginEnabled(enabled: boolean): void {
    localStorage.setItem(MARGIN_ENABLED_KEY, String(enabled));
    this._marginEnabled$$.next(enabled);
  }

  setMarginMinutes(minutes: number): void {
    const clamped = Math.max(1, Math.min(60, minutes));
    localStorage.setItem(MARGIN_MINUTES_KEY, String(clamped));
    this._marginMinutes$$.next(clamped);
  }

  // When enabled, the margin only absorbs time worked inside this daily window;
  // work before the start or after the end is never truncated.
  private _marginWindowEnabled$$ = new BehaviorSubject<boolean>(
    localStorage.getItem(MARGIN_WINDOW_ENABLED_KEY) === 'true'
  );
  public readonly marginWindowEnabled$ = this._marginWindowEnabled$$.asObservable();

  private _marginWindowStart$$ = new BehaviorSubject<string>(
    localStorage.getItem(MARGIN_WINDOW_START_KEY) || MARGIN_WINDOW_START_DEFAULT
  );
  public readonly marginWindowStart$ = this._marginWindowStart$$.asObservable();

  private _marginWindowEnd$$ = new BehaviorSubject<string>(
    localStorage.getItem(MARGIN_WINDOW_END_KEY) || MARGIN_WINDOW_END_DEFAULT
  );
  public readonly marginWindowEnd$ = this._marginWindowEnd$$.asObservable();

  setMarginWindowEnabled(enabled: boolean): void {
    localStorage.setItem(MARGIN_WINDOW_ENABLED_KEY, String(enabled));
    this._marginWindowEnabled$$.next(enabled);
  }

  setMarginWindowStart(time: string): void {
    localStorage.setItem(MARGIN_WINDOW_START_KEY, time);
    this._marginWindowStart$$.next(time);
  }

  setMarginWindowEnd(time: string): void {
    localStorage.setItem(MARGIN_WINDOW_END_KEY, time);
    this._marginWindowEnd$$.next(time);
  }

  /** Milliseconds of [startTs, endTs] that fall inside the configured daily
   *  window (evaluated on the interval's start day). Falls back to the full
   *  interval if the window is misconfigured (end <= start). */
  private windowOverlapMs(startTs: number, endTs: number): number {
    if (endTs <= startTs) return 0;
    const [sh, sm] = (this._marginWindowStart$$.getValue() || MARGIN_WINDOW_START_DEFAULT).split(':').map(Number);
    const [eh, em] = (this._marginWindowEnd$$.getValue() || MARGIN_WINDOW_END_DEFAULT).split(':').map(Number);
    const winStart = new Date(startTs); winStart.setHours(sh, sm, 0, 0);
    const winEnd = new Date(startTs); winEnd.setHours(eh, em, 0, 0);
    const ws = winStart.getTime();
    const we = winEnd.getTime();
    if (we <= ws) return endTs - startTs;
    return Math.max(0, Math.min(endTs, we) - Math.max(startTs, ws));
  }

  // --- Lunch Config ---
  private _lunchEnabled$$ = new BehaviorSubject<boolean>(
    localStorage.getItem(LUNCH_ENABLED_KEY) !== 'false'
  );
  public readonly lunchEnabled$ = this._lunchEnabled$$.asObservable();

  private _lunchHour$$ = new BehaviorSubject<string>(
    localStorage.getItem(LUNCH_HOUR_KEY) || '14:00'
  );
  public readonly lunchHour$ = this._lunchHour$$.asObservable();

  private _lunchDurationMin$$ = new BehaviorSubject<number>(
    parseInt(localStorage.getItem(LUNCH_DURATION_KEY) || '60', 10)
  );
  public readonly lunchDurationMin$ = this._lunchDurationMin$$.asObservable();

  setLunchEnabled(enabled: boolean): void {
    localStorage.setItem(LUNCH_ENABLED_KEY, String(enabled));
    this._lunchEnabled$$.next(enabled);
  }

  setLunchHour(hour: string): void {
    localStorage.setItem(LUNCH_HOUR_KEY, hour);
    this._lunchHour$$.next(hour);
  }

  setLunchDurationMin(minutes: number): void {
    const clamped = Math.max(0, Math.min(180, minutes));
    localStorage.setItem(LUNCH_DURATION_KEY, String(clamped));
    this._lunchDurationMin$$.next(clamped);
  }

  // --- Lunch Break Button Config ---
  private _lunchBreakButtonEnabled$$ = new BehaviorSubject<boolean>(
    localStorage.getItem(LUNCH_BREAK_BUTTON_KEY) === 'true'
  );
  public readonly lunchBreakButtonEnabled$ = this._lunchBreakButtonEnabled$$.asObservable();

  setLunchBreakButtonEnabled(enabled: boolean): void {
    localStorage.setItem(LUNCH_BREAK_BUTTON_KEY, String(enabled));
    this._lunchBreakButtonEnabled$$.next(enabled);
  }

  // --- Lunch Break Active State (session state, not in backup) ---
  private _lunchBreakActive$$ = new BehaviorSubject<boolean>(
    localStorage.getItem(LUNCH_BREAK_ACTIVE_KEY) === 'true'
  );
  public readonly lunchBreakActive$ = this._lunchBreakActive$$.asObservable();

  private _lunchBreakStartTime$$ = new BehaviorSubject<number | null>(
    (() => { const v = localStorage.getItem(LUNCH_BREAK_START_KEY); return v ? Number(v) : null; })()
  );

  /** Elapsed ms since lunch break started; ticks every second while active. */
  public readonly lunchBreakElapsedMs$: Observable<number> = combineLatest([
    this._lunchBreakActive$$,
    this._lunchBreakStartTime$$,
  ]).pipe(
    switchMap(([active, startTime]) => {
      if (!active || !startTime) return of(0);
      return timer(0, 1000).pipe(map(() => Date.now() - startTime));
    })
  );

  isLunchBreakActive(): boolean {
    return this._lunchBreakActive$$.getValue();
  }

  startLunchBreak(): void {
    if (!this.access.guard()) return;
    const running = this._runningEntry$$.getValue();
    const prevTitle = running?.title ?? null;
    // The timer could not be stopped (storage full): do not start the break.
    if (running && !this.stopTracking()) return;
    localStorage.setItem(LUNCH_BREAK_ACTIVE_KEY, 'true');
    localStorage.setItem(LUNCH_BREAK_START_KEY, String(Date.now()));
    if (prevTitle !== null) {
      localStorage.setItem(LUNCH_BREAK_PREV_TITLE_KEY, prevTitle);
    } else {
      localStorage.removeItem(LUNCH_BREAK_PREV_TITLE_KEY);
    }
    this._lunchBreakActive$$.next(true);
    this._lunchBreakStartTime$$.next(Date.now());
  }

  resumeFromLunchBreak(): void {
    if (!this.access.guard()) return;
    const prevTitle = localStorage.getItem(LUNCH_BREAK_PREV_TITLE_KEY) ?? null;
    localStorage.removeItem(LUNCH_BREAK_ACTIVE_KEY);
    localStorage.removeItem(LUNCH_BREAK_START_KEY);
    localStorage.removeItem(LUNCH_BREAK_PREV_TITLE_KEY);
    this._lunchBreakActive$$.next(false);
    this._lunchBreakStartTime$$.next(null);
    this.startTracking(prevTitle, null);
  }

  // --- Core Logic: Start/Stop Tracking ---

  /** Returns true if the timer is now running (false if one already was or the write was refused). */
  startTracking(title: string | null, description: string | null): boolean {
    if (this._runningEntry$$.getValue()) {
      console.warn('A task is already running. Stop it first.');
      return false;
    }
    const now = Date.now();
    const newRunningEntry: RunningTimeEntry = {
      id: uuidv4(),
      title,
      description,
      startTime: now,
      endTime: null,
      duration: 0,
      startedBy: this.device.current(),
    };
    return this.saveRunningEntry(newRunningEntry); // persists + queues for the cloud
  }

  /**
   * Edit the running timer in place: rename it, or move its start ("I started
   * at 8:40 and forgot to press play"). The start must be a whole ms in the
   * past. Returns false if nothing is running, the start is invalid or the
   * write was refused.
   */
  updateRunningEntry(patch: { title?: string | null; startTime?: number }): boolean {
    const running = this._runningEntry$$.getValue();
    if (!running) return false;
    const next: RunningTimeEntry = { ...running };
    if (patch.title !== undefined) {
      const title = patch.title?.trim().slice(0, 1000) ?? '';
      next.title = title || null;
    }
    if (patch.startTime !== undefined) {
      const start = Math.round(patch.startTime);
      if (!Number.isSafeInteger(start) || start < 0 || start > Date.now()) return false;
      next.startTime = start;
    }
    if (next.title === running.title && next.startTime === running.startTime) return true;
    return this.saveRunningEntry(next);
  }

  stopTracking(): TimeEntry | null {
    const runningEntry = this._runningEntry$$.getValue();
    if (!runningEntry) {
      return null;
    }

    let endTime = Date.now();
    let duration = endTime - runningEntry.startTime;

    // Apply margin correction if enabled
    if (this._marginEnabled$$.getValue()) {
      const marginMs = this._marginMinutes$$.getValue() * 60 * 1000;
      const workdayMs = this.settings.workdayMs();
      const today = new Date().toLocaleDateString('en-CA');
      const windowed = this._marginWindowEnabled$$.getValue();

      const todayEntries = this._entries$$.getValue()
        .filter(e => new Date(e.startTime).toLocaleDateString('en-CA') === today);

      // When the window is on, only time inside the window participates in the
      // margin. Work before/after the window is left untouched (counted in full).
      const measure = windowed
        ? (start: number, end: number) => this.windowOverlapMs(start, end)
        : (start: number, end: number) => end - start;

      const todayCompletedMs = todayEntries
        .reduce((sum, e) => sum + measure(e.startTime, e.endTime), 0);
      const currentRelevantMs = measure(runningEntry.startTime, endTime);

      const totalMs = todayCompletedMs + currentRelevantMs;
      const diff = totalMs - workdayMs;

      if (Math.abs(diff) <= marginMs) {
        // Trim/extend the running session by the surplus/deficit. The adjusted
        // tail sits inside the window (that is when the margin can trigger), so
        // out-of-window time stays intact.
        const adjusted = duration - diff;
        if (adjusted > 0) {
          duration = adjusted;
          endTime = runningEntry.startTime + duration;
        }
      }
    }

    const completedEntry: TimeEntry = {
      ...runningEntry,
      endTime,
      duration,
    };

    // 1. Add to history. If storage is full, keep the timer running rather than
    // clearing it without its completed entry (that would lose the session).
    if (!this.addEntry(completedEntry)) return null;

    // 2. Clear running state. The completed entry already carries the same id,
    // so the cloud row is updated in place rather than deleted.
    this.saveRunningEntry(null);

    return completedEntry;
  }

  // --- CRUD Operations for History ---

  /** Returns false if the entry could not be saved (storage full). */
  addEntry(entry: TimeEntry): boolean {
    const currentEntries = this._entries$$.getValue();
    // Prepend new entry and sort by newest first
    const newEntries = [entry, ...currentEntries].sort((a, b) => b.startTime - a.startTime);
    return this.saveEntries(newEntries);
  }

  updateEntry(id: string, newTitle: string | null, newDescription: string | null): boolean {
    const currentEntries = this._entries$$.getValue();
    const index = currentEntries.findIndex(e => e.id === id);

    if (index > -1) {
      const updatedEntries = [...currentEntries];
      updatedEntries[index] = {
        ...updatedEntries[index],
        title: newTitle,
        description: newDescription,
      };
      return this.saveEntries(updatedEntries);
    }
    return false;
  }

  deleteEntry(id: string): void {
    const currentEntries = this._entries$$.getValue();
    const newEntries = currentEntries.filter(e => e.id !== id);
    this.saveEntries(newEntries);
  }

  // --- New Methods for Weekly/Today Calculations ---

  private getCurrentWeekBoundaries(): { start: Date; end: Date } {
    return this.settings.getWeekBoundaries(new Date());
  }

  private calculateWeeklySummary(entries: TimeEntry[]): void {
    const { start, end } = this.getCurrentWeekBoundaries();

    // Filtrar entradas de la semana actual
    const weekEntries = entries.filter(e =>
      e.startTime >= start.getTime() && e.startTime <= end.getTime()
    );

    // Agrupar por día
    const dailyHoursMap = new Map<string, number>();
    weekEntries.forEach(entry => {
      const date = new Date(entry.startTime).toLocaleDateString('en-CA');
      const current = dailyHoursMap.get(date) || 0;
      dailyHoursMap.set(date, current + entry.duration);
    });

    // Calcular horas totales y horas extra
    let totalHoursMs = 0;
    let horasExtraMs = 0;
    const workdayMs = this.settings.workdayMs();

    dailyHoursMap.forEach(dailyMs => {
      totalHoursMs += dailyMs;
      if (dailyMs > workdayMs) {
        horasExtraMs += (dailyMs - workdayMs);
      }
    });

    // Objetivo semanal menos las horas que quitan festivos, vacaciones y ausencias
    const targetHours = Math.max(0, this.settings.weeklyTargetHours() - this.expected.hoursOffInRange(start, end));

    // Horas pendientes: lo esperado desde hoy hasta fin de semana
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const expectedFromToday = todayStart <= end ? this.expected.inRange(todayStart, end) : 0;

    const hoursWorkedFromTodayMs = weekEntries
      .filter(e => e.startTime >= todayStart.getTime())
      .reduce((sum, e) => sum + e.duration, 0);

    const remainingHours = Math.max(0, expectedFromToday - hoursWorkedFromTodayMs / (1000 * 60 * 60));

    this._currentWeekSummary$$.next({
      hoursWorked: totalHoursMs / (1000 * 60 * 60),
      horasExtra: horasExtraMs / (1000 * 60 * 60),
      targetHours: targetHours,
      remainingHours: remainingHours,
      weekStart: start.toLocaleDateString('en-CA'),
      weekEnd: end.toLocaleDateString('en-CA')
    });
  }

  private calculateTodaySummary(entries: TimeEntry[]): void {
    const today = new Date().toLocaleDateString('en-CA');
    const todayEntries = entries.filter(e =>
      new Date(e.startTime).toLocaleDateString('en-CA') === today
    );

    const totalMs = todayEntries.reduce((sum, e) => sum + e.duration, 0);

    this._todaySummary$$.next({/*  */
      date: today,
      totalDurationMs: totalMs
    });
  }

  public getEntriesGroupedByDay(): Observable<DayGroup[]> {
    return this.entries$.pipe(
      map(entries => {
        const grouped = new Map<string, TimeEntry[]>();

        entries.forEach(entry => {
          const date = new Date(entry.startTime).toLocaleDateString('en-CA');
          if (!grouped.has(date)) {
            grouped.set(date, []);
          }
          grouped.get(date)!.push(entry);
        });

        return Array.from(grouped.entries())
          .map(([date, dayEntries]) => ({
            date,
            entries: dayEntries.sort((a, b) => a.startTime - b.startTime),
            totalDurationMs: dayEntries.reduce((sum, e) => sum + e.duration, 0)
          }))
          .sort((a, b) => b.date.localeCompare(a.date));
      })
    );
  }

  updateEntryTimes(id: string, startTime: number, endTime: number): boolean {
    if (endTime <= startTime) {
      return false;
    }

    const currentEntries = this._entries$$.getValue();
    const index = currentEntries.findIndex(e => e.id === id);

    if (index > -1) {
      const updatedEntries = [...currentEntries];
      updatedEntries[index] = {
        ...updatedEntries[index],
        startTime,
        endTime,
        duration: endTime - startTime
      };
      return this.saveEntries(updatedEntries);
    }
    return false;
  }

  private calculateGlobalBalance(entries: TimeEntry[]): void {
    if (entries.length === 0) {
      this._globalBalance$$.next({ balanceHours: 0 });
      return;
    }

    // Helper: obtiene fecha local como string YYYY-MM-DD usando la timezone del navegador
    const toLocalDateStr = (ts: number): string =>
      new Date(ts).toLocaleDateString('en-CA'); // en-CA produce formato YYYY-MM-DD

    // Helper: obtiene el día de la semana (0=Dom, 1=Lun, ..., 6=Sab) en timezone local
    const getLocalDayOfWeek = (ts: number): number => new Date(ts).getDay();

    // Verificar si un día es laborable según la configuración del usuario
    const isWeekday = this.settings.isWorkday();

    // Encontrar la primera entrada (más antigua)
    const sortedEntries = [...entries].sort((a, b) => a.startTime - b.startTime);
    const firstEntry = sortedEntries[0];

    // Fecha de inicio: medianoche local del día de la primera entrada
    const firstDateStr = toLocalDateStr(firstEntry.startTime);
    const firstDate = new Date(firstDateStr + 'T00:00:00');

    // Fecha de hoy: fin del día local
    const todayStr = toLocalDateStr(Date.now());
    const today = new Date(todayStr + 'T23:59:59');

    // Horas esperadas desde la primera entrada hasta hoy (festivos, vacaciones
    // y ausencias ya descontados)
    const expectedWeekdayHours = this.expected.inRange(firstDate, today);

    // Calcular horas trabajadas en L-V y fin de semana
    let weekdayHours = 0;
    let weekendHours = 0;

    entries.forEach(entry => {
      const dayOfWeek = getLocalDayOfWeek(entry.startTime);
      const hours = entry.duration / (1000 * 60 * 60);

      if (isWeekday(dayOfWeek)) {
        weekdayHours += hours;
      } else {
        weekendHours += hours;
      }
    });

    // Balance: (horas en laborables) - (horas esperadas) + horas en no laborables
    const balanceHours = (weekdayHours - expectedWeekdayHours) + weekendHours;

    this._globalBalance$$.next({ balanceHours });
  }

  /** Reload in-memory state from localStorage (used after import/reset). */
  reloadFromStorage(): void {
    this._entries$$.next(this.loadEntries());
    this._runningEntry$$.next(this.loadRunningEntry());
    this._marginEnabled$$.next(localStorage.getItem(MARGIN_ENABLED_KEY) === 'true');
    this._marginMinutes$$.next(parseInt(localStorage.getItem(MARGIN_MINUTES_KEY) || '10', 10));
    this._marginWindowEnabled$$.next(localStorage.getItem(MARGIN_WINDOW_ENABLED_KEY) === 'true');
    this._marginWindowStart$$.next(localStorage.getItem(MARGIN_WINDOW_START_KEY) || MARGIN_WINDOW_START_DEFAULT);
    this._marginWindowEnd$$.next(localStorage.getItem(MARGIN_WINDOW_END_KEY) || MARGIN_WINDOW_END_DEFAULT);
    this._lunchEnabled$$.next(localStorage.getItem(LUNCH_ENABLED_KEY) !== 'false');
    this._lunchHour$$.next(localStorage.getItem(LUNCH_HOUR_KEY) || '14:00');
    this._lunchDurationMin$$.next(parseInt(localStorage.getItem(LUNCH_DURATION_KEY) || '60', 10));
    this._lunchBreakButtonEnabled$$.next(localStorage.getItem(LUNCH_BREAK_BUTTON_KEY) === 'true');
    this.recomputeAll();
  }

  /** Re-run all derived summaries; used after settings change. */
  recomputeAll(): void {
    const entries = this._entries$$.getValue();
    this.calculateDailySummary(entries);
    this.calculateWeeklySummary(entries);
    this.calculateTodaySummary(entries);
    this.calculateGlobalBalance(entries);
  }

  // --- Data management ---

  exportAll(): string {
    const data: Record<string, string | null> = {};
    for (const key of KNOWN_STORAGE_KEYS) {
      data[key] = localStorage.getItem(key);
    }
    return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), data }, null, 2);
  }

  /**
   * Replace local data with a backup. Everything is validated before the first
   * write, so a bad file either fails as a whole or imports cleanly: entries
   * are repaired/filtered, the running timer is dropped if unusable, and
   * settings must be strings (what exportAll writes).
   */
  importAll(json: string): void {
    const updates = parseBackup(json, KNOWN_STORAGE_KEYS);
    if (STORAGE_KEY in updates && updates[STORAGE_KEY] !== null) {
      updates[STORAGE_KEY] = JSON.stringify(parseImportedEntries(JSON.parse(updates[STORAGE_KEY])));
    }
    if (RUNNING_KEY in updates && updates[RUNNING_KEY] !== null) {
      const running = normalizeRunningEntry(JSON.parse(updates[RUNNING_KEY]));
      updates[RUNNING_KEY] = running ? JSON.stringify(running) : null;
    }
    for (const [key, value] of Object.entries(updates)) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  }

  resetAll(): void {
    for (const key of KNOWN_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
    // Year summaries (`wrapped_YYYY`) were computed from the data just erased.
    for (const key of Object.keys(localStorage)) {
      if (/^wrapped_\d{4}$/.test(key)) localStorage.removeItem(key);
    }
  }
}

/** Entries from storage or a backup: repaired where possible, unusable items skipped. */
export function parseEntries(value: unknown): TimeEntry[] {
  if (!Array.isArray(value)) throw new Error('Entries must be an array');
  const out: TimeEntry[] = [];
  for (const item of value) {
    const e = normalizeTimeEntry(item);
    if (e) out.push(e);
  }
  if (out.length < value.length) {
    console.warn(`Skipped ${value.length - out.length} unusable time entr(y/ies).`);
  }
  return out;
}

/**
 * Entries from a backup file: repaired like parseEntries, and then entries
 * that are inconsistent (end before start, negative duration) are skipped, so
 * a hand-edited file cannot skew the totals or reach the cloud. Stored data
 * keeps the lenient parseEntries: dropping it on load would lose it for good.
 */
export function parseImportedEntries(value: unknown): TimeEntry[] {
  const repaired = parseEntries(value);
  const valid = repaired.filter(isValidTimeEntry);
  if (valid.length < repaired.length) {
    console.warn(`Skipped ${repaired.length - valid.length} inconsistent time entr(y/ies) from the backup.`);
  }
  return valid;
}

/**
 * Parse an exportAll() file into `key -> value` for the given keys, without
 * writing anything. Throws if the file is not a backup or a value is not a
 * string/null (numbers and booleans from hand-edited files are accepted).
 */
export function parseBackup(json: string, keys: readonly string[]): Record<string, string | null> {
  const parsed = JSON.parse(json);
  const data = parsed?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Invalid file shape');
  }
  const out: Record<string, string | null> = {};
  for (const key of keys) {
    if (!(key in data)) continue;
    const value = data[key];
    if (value === null || typeof value === 'string') out[key] = value;
    else if (typeof value === 'number' || typeof value === 'boolean') out[key] = String(value);
    else throw new Error(`Invalid value for ${key}`);
  }
  return out;
}
