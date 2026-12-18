import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { KENDO_TIMEPICKER } from '@progress/kendo-angular-dateinputs';
import { kendoTimeFormat } from '../../../utils/format';
import { NotificationService } from '../../../services/notification.service';
import { CommonModule } from '@angular/common';
import { DayOfWeek, TimeFormat } from '../../../services/settings.service';
import { SettingsDraftService } from '../../../services/settings-draft.service';
import { SettingsSectionComponent } from '../shared/section';
import { SettingRowComponent } from '../shared/setting-row';
import { NumberInputComponent } from '../shared/number-input';
import { SegmentedComponent, SegmentedOption } from '../shared/segmented';
import { ToggleComponent } from '../shared/toggle';
import { TranslatePipe } from '../../../i18n/translate.pipe';
import { TranslationService } from '../../../i18n';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workday-section',
  standalone: true,
  imports: [
    CommonModule,
    SettingsSectionComponent,
    SettingRowComponent,
    NumberInputComponent,
    SegmentedComponent,
    ToggleComponent,
    TranslatePipe,
    KENDO_TIMEPICKER,
  ],
  template: `
    <app-settings-section [title]="'workday.title' | t" iconBg="bg-slate-900 text-white">
      <svg aria-hidden="true" icon class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2.2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3M3 11h18M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>
      </svg>

      <app-setting-row [label]="'workday.targetHours' | t" [hint]="'workday.targetHoursHint' | t">
        <app-number-input
          [value]="draft.workdayHours()"
          [min]="0.5" [max]="24" [step]="0.5"
          (changed)="draft.workdayHours.set($event)"
        />
      </app-setting-row>

      <app-setting-row [label]="'workday.weeklyTarget' | t" [hint]="'workday.weeklyTargetHint' | t">
        <app-number-input
          [value]="draft.weeklyTargetHours()"
          [min]="0" [max]="168"
          (changed)="draft.weeklyTargetHours.set($event)"
        />
      </app-setting-row>

      <app-setting-row [label]="'workday.workdays' | t" [hint]="'workday.workdaysHint' | t">
        <div class="flex gap-1" role="group" [attr.aria-label]="'workday.workdays' | t">
          @for (d of dayIndexes; track d) {
            <button
              type="button"
              [attr.aria-pressed]="isSelected(d)"
              (click)="draft.toggleWorkday(d)"
              class="w-7 h-7 rounded-full text-[11px] font-semibold transition-colors"
              [ngClass]="isSelected(d)
                ? 'bg-slate-800 text-white'
                : 'bg-slate-100 text-slate-500 hover:bg-slate-200'"
            >{{ label(d) }}</button>
          }
        </div>
      </app-setting-row>

      <app-setting-row [label]="'workday.firstDay' | t">
        <app-segmented
          [options]="firstDayOptions"
          [value]="draft.firstDayOfWeek()"
          (changed)="draft.firstDayOfWeek.set($any($event))"
        />
      </app-setting-row>

      <app-setting-row [label]="'workday.timeFormat' | t">
        <app-segmented
          [options]="timeFormatOptions"
          [value]="draft.timeFormat()"
          (changed)="draft.timeFormat.set($any($event))"
        />
      </app-setting-row>

      <app-setting-row [label]="'workday.showExpected' | t" [hint]="'workday.showExpectedHint' | t">
        <app-toggle
          [checked]="draft.showExpectedLine()"
          (changed)="draft.showExpectedLine.set($event)"
        />
      </app-setting-row>

      <app-setting-row [label]="'workday.truncateToday' | t" [hint]="'workday.truncateTodayHint' | t">
        <app-toggle
          [checked]="draft.truncateWorkedAtToday()"
          (changed)="draft.truncateWorkedAtToday.set($event)"
        />
      </app-setting-row>

      <app-setting-row [label]="'workday.clockInReminder' | t" [hint]="'workday.clockInReminderHint' | t">
        <app-toggle
          [checked]="draft.clockInEnabled()"
          (changed)="setClockIn($event)"
        />
      </app-setting-row>

      @if (draft.clockInEnabled()) {
        <app-setting-row [label]="'workday.clockInTime' | t">
          <kendo-timepicker
            class="!w-28"
            [value]="clockInDate()"
            (valueChange)="onClockInTime($event)"
            [format]="timeFormat()"
            [steps]="{ hour: 1, minute: 5 }"
            [fillMode]="'outline'"
            [size]="'small'"
          ></kendo-timepicker>
        </app-setting-row>
      }

      <app-setting-row [label]="'workday.goalNotify' | t" [hint]="'workday.goalNotifyHint' | t">
        <app-toggle
          [checked]="draft.goalNotify()"
          (changed)="setGoalNotify($event)"
        />
      </app-setting-row>

      @if (notificationsBlocked()) {
        <p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
          {{ 'workday.notificationsBlocked' | t }}
        </p>
      }
    </app-settings-section>
  `,
})
export class WorkdaySectionComponent {
  draft = inject(SettingsDraftService);
  private translation = inject(TranslationService);
  private notifications = inject(NotificationService);

  readonly timeFormat = computed(() => kendoTimeFormat(this.draft.timeFormat()));
  /** The browser refused notifications: alerts will only play their sound. */
  readonly notificationsBlocked = signal(false);

  clockInDate(): Date {
    const [h, m] = this.draft.clockInTime().split(':').map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return d;
  }

  onClockInTime(d: Date | null): void {
    if (!d) return;
    this.draft.clockInTime.set(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  }

  /** Turning an alert on is the moment to ask for permission (it needs a click). */
  async setClockIn(on: boolean): Promise<void> {
    this.draft.clockInEnabled.set(on);
    if (on) this.notificationsBlocked.set(!(await this.notifications.requestPermission()));
  }

  async setGoalNotify(on: boolean): Promise<void> {
    this.draft.goalNotify.set(on);
    if (on) this.notificationsBlocked.set(!(await this.notifications.requestPermission()));
  }

  readonly dayIndexes: DayOfWeek[] = [1, 2, 3, 4, 5, 6, 0];
  get firstDayOptions(): SegmentedOption<DayOfWeek>[] {
    return [
      { value: 1, label: this.translation.t('day.abbr.1') },
      { value: 0, label: this.translation.t('day.abbr.0') },
    ];
  }
  readonly timeFormatOptions: SegmentedOption<TimeFormat>[] = [
    { value: '24h', label: '24h' },
    { value: '12h', label: '12h' },
  ];

  label(d: DayOfWeek): string { return this.translation.t(('day.short.' + d) as any); }
  isSelected(d: DayOfWeek): boolean { return this.draft.workdays().includes(d); }
}
