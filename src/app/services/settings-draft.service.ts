import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, take } from 'rxjs';
import { SettingsService, DayOfWeek, TimeFormat } from './settings.service';
import { TimeEntryService } from './time-entry';
import { PomodoroSettingsService } from './pomodoro-settings.service';
import { SoundId } from '../shared/sounds';
import { TranslationService, Language } from '../i18n';
import { ThemeService, ThemeMode } from './theme.service';
import { CloudOutboxService } from './cloud/cloud-outbox.service';
import { WriteAccessService } from './write-access.service';
import { WorkAlertsService } from './work-alerts.service';

/**
 * Staging layer for the settings modal. Sections write to this draft; nothing
 * is persisted until apply() is called. Cancel simply throws the draft away.
 */
@Injectable({ providedIn: 'root' })
export class SettingsDraftService {
  private settings = inject(SettingsService);
  private timeEntry = inject(TimeEntryService);
  private pomodoro = inject(PomodoroSettingsService);
  private translation = inject(TranslationService);
  private themeService = inject(ThemeService);
  private cloudOutbox = inject(CloudOutboxService);
  private access = inject(WriteAccessService);
  private workAlerts = inject(WorkAlertsService);

  // General
  readonly language = signal<Language>('en');
  readonly theme = signal<ThemeMode>('system');

  // Workday
  readonly workdayHours = signal(0);
  readonly weeklyTargetHours = signal(0);
  readonly workdays = signal<DayOfWeek[]>([]);
  readonly firstDayOfWeek = signal<DayOfWeek>(1);
  readonly timeFormat = signal<TimeFormat>('24h');
  readonly showExpectedLine = signal<boolean>(true);
  readonly truncateWorkedAtToday = signal<boolean>(true);
  readonly clockInEnabled = signal(false);
  readonly clockInTime = signal('09:15');
  readonly goalNotify = signal(false);

  // Auto-round
  readonly marginEnabled = signal(false);
  readonly marginMinutes = signal(10);
  readonly marginWindowEnabled = signal(false);
  readonly marginWindowStart = signal('09:00');
  readonly marginWindowEnd = signal('18:00');

  // Lunch
  readonly lunchEnabled = signal(true);
  readonly lunchHour = signal('14:00');
  readonly lunchDurationMin = signal(60);
  readonly lunchBreakButtonEnabled = signal(false);

  // Pomodoro
  readonly pomoWork = signal(25);
  readonly pomoBreak = signal(5);
  readonly pomoWorkSound = signal<SoundId>('beep');
  readonly pomoBreakSound = signal<SoundId>('beep');

  async load(): Promise<void> {
    this.language.set(this.translation.language());
    this.theme.set(this.themeService.mode());
    this.workdayHours.set(this.settings.workdayHours());
    this.weeklyTargetHours.set(this.settings.weeklyTargetHours());
    this.workdays.set([...this.settings.workdays()]);
    this.firstDayOfWeek.set(this.settings.firstDayOfWeek());
    this.timeFormat.set(this.settings.timeFormat());
    this.showExpectedLine.set(this.settings.showExpectedLine());
    this.truncateWorkedAtToday.set(this.settings.truncateWorkedAtToday());
    this.clockInEnabled.set(this.workAlerts.clockInEnabled());
    this.clockInTime.set(this.workAlerts.clockInTime());
    this.goalNotify.set(this.workAlerts.goalNotify());

    this.marginEnabled.set(await firstValueFrom(this.timeEntry.marginEnabled$.pipe(take(1))));
    this.marginMinutes.set(await firstValueFrom(this.timeEntry.marginMinutes$.pipe(take(1))));
    this.marginWindowEnabled.set(await firstValueFrom(this.timeEntry.marginWindowEnabled$.pipe(take(1))));
    this.marginWindowStart.set(await firstValueFrom(this.timeEntry.marginWindowStart$.pipe(take(1))));
    this.marginWindowEnd.set(await firstValueFrom(this.timeEntry.marginWindowEnd$.pipe(take(1))));

    this.lunchEnabled.set(await firstValueFrom(this.timeEntry.lunchEnabled$.pipe(take(1))));
    this.lunchHour.set(await firstValueFrom(this.timeEntry.lunchHour$.pipe(take(1))));
    this.lunchDurationMin.set(await firstValueFrom(this.timeEntry.lunchDurationMin$.pipe(take(1))));
    this.lunchBreakButtonEnabled.set(await firstValueFrom(this.timeEntry.lunchBreakButtonEnabled$.pipe(take(1))));

    this.pomoWork.set(this.pomodoro.workMinutes());
    this.pomoBreak.set(this.pomodoro.breakMinutes());
    this.pomoWorkSound.set(this.pomodoro.workSound());
    this.pomoBreakSound.set(this.pomodoro.breakSound());
  }

  /** Persist the draft. Returns false (and saves nothing) on a read-only instance. */
  apply(): boolean {
    if (!this.access.guard()) return false;
    this.translation.setLanguage(this.language());
    this.themeService.setMode(this.theme());
    this.settings.setWorkdayHours(this.workdayHours());
    this.settings.setWeeklyTargetHours(this.weeklyTargetHours());
    this.settings.setWorkdays(this.workdays());
    this.settings.setFirstDayOfWeek(this.firstDayOfWeek());
    this.settings.setTimeFormat(this.timeFormat());
    this.settings.setShowExpectedLine(this.showExpectedLine());
    this.settings.setTruncateWorkedAtToday(this.truncateWorkedAtToday());
    this.workAlerts.setClockInEnabled(this.clockInEnabled());
    this.workAlerts.setClockInTime(this.clockInTime());
    this.workAlerts.setGoalNotify(this.goalNotify());

    this.timeEntry.setMarginEnabled(this.marginEnabled());
    this.timeEntry.setMarginMinutes(this.marginMinutes());
    this.timeEntry.setMarginWindowEnabled(this.marginWindowEnabled());
    this.timeEntry.setMarginWindowStart(this.marginWindowStart());
    this.timeEntry.setMarginWindowEnd(this.marginWindowEnd());

    this.timeEntry.setLunchEnabled(this.lunchEnabled());
    this.timeEntry.setLunchHour(this.lunchHour());
    this.timeEntry.setLunchDurationMin(this.lunchDurationMin());
    this.timeEntry.setLunchBreakButtonEnabled(this.lunchBreakButtonEnabled());

    this.pomodoro.setWorkMinutes(this.pomoWork());
    this.pomodoro.setBreakMinutes(this.pomoBreak());
    this.pomodoro.setWorkSound(this.pomoWorkSound());
    this.pomodoro.setBreakSound(this.pomoBreakSound());

    // Trigger recompute of derived summaries that depend on settings.
    this.timeEntry.recomputeAll();
    // Queue whatever changed for the cloud right away (no-op when signed out).
    this.cloudOutbox.requestSettingsScan();
    return true;
  }

  toggleWorkday(day: DayOfWeek): void {
    const current = this.workdays();
    this.workdays.set(
      current.includes(day)
        ? current.filter(d => d !== day)
        : [...current, day].sort((a, b) => a - b) as DayOfWeek[]
    );
  }
}
