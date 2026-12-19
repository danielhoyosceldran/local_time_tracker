// src/app/services/data-refresh.service.ts
import { Injectable, inject } from '@angular/core';
import { TimeEntryService } from './time-entry';
import { SettingsService } from './settings.service';
import { PomodoroSettingsService } from './pomodoro-settings.service';
import { ReminderService } from './reminder.service';
import { HolidayService } from './holiday.service';
import { HolidayDatesService } from './holiday-dates.service';
import { AbsenceService } from './absence.service';
import { CalendarSettingsService } from './calendar-settings.service';
import { SettingsDraftService } from './settings-draft.service';
import { TranslationService } from '../i18n';
import { ThemeService } from './theme.service';
import { WorkAlertsService } from './work-alerts.service';
import { WrappedService } from './wrapped.service';

/**
 * Reloads every service's in-memory state from localStorage. Used after an
 * import/reset (data-section) and after pulling settings from the cloud, so
 * the UI updates live without a page reload. Single source of truth for the
 * "re-read everything" step.
 */
@Injectable({ providedIn: 'root' })
export class DataRefreshService {
  private time = inject(TimeEntryService);
  private settings = inject(SettingsService);
  private pomodoro = inject(PomodoroSettingsService);
  private reminder = inject(ReminderService);
  private holiday = inject(HolidayService);
  private holidayDates = inject(HolidayDatesService);
  private absences = inject(AbsenceService);
  private calendar = inject(CalendarSettingsService);
  private draft = inject(SettingsDraftService);
  private translation = inject(TranslationService);
  private theme = inject(ThemeService);
  private workAlerts = inject(WorkAlertsService);
  private wrapped = inject(WrappedService);

  async refreshAll(): Promise<void> {
    this.translation.reloadFromStorage();
    this.theme.reloadFromStorage();
    this.settings.reloadFromStorage();
    this.pomodoro.reloadFromStorage();
    this.reminder.reloadFromStorage();
    this.workAlerts.reloadFromStorage();
    this.holiday.reloadFromStorage();
    this.holidayDates.reloadFromStorage();
    this.absences.reloadFromStorage();
    this.calendar.reloadFromStorage();
    this.time.reloadFromStorage();
    this.wrapped.reloadFromStorage();
    await this.draft.load();
  }
}
