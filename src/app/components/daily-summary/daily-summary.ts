// src/app/components/daily-summary/daily-summary.component.ts
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TimeEntryService } from '../../services/time-entry';
import { ViewStateService } from '../../services/view-state.service';
import { SettingsService } from '../../services/settings.service';
import { ExpectedHoursService } from '../../services/expected-hours.service';
import { formatDuration, formatClockTime } from '../../utils/format';
import { DailySummary } from '../../models/time-entry.model';
import { Observable } from 'rxjs';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { EnterMotionDirective } from '../../shared/enter-motion.directive';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-daily-summary',
  standalone: true,
  imports: [CommonModule, DecimalPipe, TranslatePipe, EnterMotionDirective],
  template: `
    <div
      (click)="navigateToIntervals()"
      class="bg-white/80 backdrop-blur-xl border border-white rounded-2xl shadow-sm shadow-slate-200/50 p-4 h-full flex flex-col overflow-hidden cursor-pointer active:scale-[0.98] transition-transform duration-150 ease-out relative"
    >
      <!-- Water tank background layer -->
      @if (todaySummary$ | async; as summary) {
        <!-- Full-height layer slid down by the missing share: transform, not
             height, because this re-renders every second while the timer runs. -->
        <div
          class="absolute inset-0 transition-transform duration-700 ease-out"
          [style.transform]="'translateY(' + (100 - getProgress(summary.totalDurationMs)) + '%)'"
        >
          <!-- Goal reached: the water turns emerald. Gradients can't transition,
               so the two colours are separate layers that crossfade. -->
          <div
            class="absolute inset-0 bg-gradient-to-t from-blue-500/20 to-indigo-500/30 transition-opacity duration-500 ease-out"
            [style.opacity]="getRemaining(summary.totalDurationMs) > 0 ? 1 : 0"
          ></div>
          <div
            class="absolute inset-0 bg-gradient-to-t from-emerald-500/20 to-emerald-400/30 transition-opacity duration-500 ease-out"
            [style.opacity]="getRemaining(summary.totalDurationMs) > 0 ? 0 : 1"
          ></div>
          <!-- Water surface shimmer -->
          <div class="absolute top-0 left-0 right-0 h-1 bg-white/40 blur-sm animate-pulse"></div>
        </div>
      }

      <!-- Content (above water) -->
      <div class="relative z-10 flex flex-col h-full">
        <div class="flex items-center gap-2 mb-3">
          <svg aria-hidden="true" class="w-4 h-4 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path>
          </svg>
          <h3 class="text-slate-800 font-bold text-sm">{{ 'daily.progress' | t }}</h3>
        </div>

        @if (todaySummary$ | async; as summary) {
          <div class="flex-1 flex flex-col justify-center">
            <div class="text-center mb-1">
              <div class="text-4xl font-extrabold font-mono text-indigo-600 leading-none">
                {{ formatDuration(summary.totalDurationMs) }}
              </div>
              <div class="text-xs text-slate-500 mt-1">{{ 'daily.of' | t }} 08:00:00</div>
            </div>

            <div class="text-center mt-3">
              <span class="text-lg font-mono font-bold text-indigo-400">
                {{ getProgress(summary.totalDurationMs) | number:'1.0-0' }}%
              </span>
            </div>

            <div class="text-xs text-slate-500 text-center mt-2">
              {{ 'daily.remainingLabel' | t }} <span class="font-mono font-medium text-slate-700">{{ formatDuration(getRemaining(summary.totalDurationMs)) }}</span>
            </div>

            @if (getRemaining(summary.totalDurationMs) > 0) {
              <div class="text-xs text-indigo-500 font-medium text-center mt-1">
                {{ 'daily.estFinish' | t }} <span class="font-mono">{{ getExpectedEndTime(getRemaining(summary.totalDurationMs)) }}</span>
              </div>
            } @else {
              <div appEnter="pop" class="text-xs text-emerald-600 font-bold text-center mt-1">
                {{ 'daily.targetReached' | t }}
              </div>
            }

            @if (getBalanceAdjustedRemaining() > 0) {
              <div class="text-xs text-indigo-400 font-medium text-center mt-1">
                {{ 'daily.estFinishBalance' | t }} <span class="font-mono">{{ getExpectedEndTime(getBalanceAdjustedRemaining()) }}</span>
              </div>
            } @else {
              <div class="text-xs text-emerald-600 font-medium text-center mt-1">
                {{ 'daily.balanceCovered' | t }}
              </div>
            }
          </div>
        } @else {
          <div class="flex-1 flex items-center justify-center text-slate-500 text-sm">
            {{ 'daily.noEntriesShort' | t }}
          </div>
        }
      </div>
    </div>
  `,
})
export class DailySummaryComponent {
  private timeEntryService = inject(TimeEntryService);
  private viewState = inject(ViewStateService);
  private settings = inject(SettingsService);
  private expected = inject(ExpectedHoursService);

  todaySummary$: Observable<DailySummary | null> = this.timeEntryService.liveTodaySummary$;

  private lunchEnabled = signal(true);
  private lunchHour = signal('14:00');
  private lunchDurationMin = signal(60);
  private lunchBreakActive = signal(false);
  private globalBalanceHours = signal(0);

  constructor() {
    this.timeEntryService.lunchEnabled$.pipe(takeUntilDestroyed()).subscribe(v => this.lunchEnabled.set(v));
    this.timeEntryService.lunchHour$.pipe(takeUntilDestroyed()).subscribe(v => this.lunchHour.set(v));
    this.timeEntryService.lunchDurationMin$.pipe(takeUntilDestroyed()).subscribe(v => this.lunchDurationMin.set(v));
    this.timeEntryService.lunchBreakActive$.pipe(takeUntilDestroyed()).subscribe(v => this.lunchBreakActive.set(v));
    this.timeEntryService.liveGlobalBalance$.pipe(takeUntilDestroyed()).subscribe(b => this.globalBalanceHours.set(b.balanceHours));
  }

  formatDuration = formatDuration;

  /** Today's target: the workday minus any partial absence. On a day off
   *  (holiday, full absence, non-workday) it falls back to a full workday. */
  private todayTargetMs(): number {
    const hours = this.expected.forDate(new Date());
    return hours > 0 ? hours * 60 * 60 * 1000 : this.settings.workdayMs();
  }

  getProgress(ms: number): number {
    return Math.min((ms / this.todayTargetMs()) * 100, 100);
  }

  getRemaining(ms: number): number {
    return Math.max(this.todayTargetMs() - ms, 0);
  }

  // Tiempo restante para que el BALANCE TOTAL llegue a 0, no solo el de hoy.
  // liveGlobalBalance ya incluye lo trabajado hoy (+ running) y el déficit del
  // día de hoy. Si el balance es negativo (debo horas), faltan -balance horas;
  // si es >= 0 (estoy al día o con superávit), no queda nada por compensar.
  getBalanceAdjustedRemaining(): number {
    return Math.max(-this.globalBalanceHours() * 60 * 60 * 1000, 0);
  }

  getExpectedEndTime(remainingMs: number): string {
    let totalRemainingMs = remainingMs;

    // If lunch hour hasn't passed yet, add lunch duration
    const now = new Date();
    const [lh, lm] = this.lunchHour().split(':').map(Number);
    const lunchTime = new Date();
    lunchTime.setHours(lh, lm, 0, 0);

    if (this.lunchEnabled() && !this.lunchBreakActive() && now < lunchTime) {
      totalRemainingMs += this.lunchDurationMin() * 60 * 1000;
    }

    const end = new Date(Date.now() + totalRemainingMs);
    return formatClockTime(end, this.settings.timeFormat());
  }

  navigateToIntervals(): void {
    this.viewState.setTab('intervals');
  }
}
