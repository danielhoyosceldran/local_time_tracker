// src/app/components/daily-summary/daily-summary.component.ts
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  NgZone,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TimeEntryService } from '../../services/time-entry';
import { ViewStateService } from '../../services/view-state.service';
import { SettingsService } from '../../services/settings.service';
import { ExpectedHoursService } from '../../services/expected-hours.service';
import { formatDuration, formatClockTime } from '../../utils/format';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { RollDigitsDirective } from '../../shared/roll-digits.directive';
import { EnterMotionDirective } from '../../shared/enter-motion.directive';
import { dailyDemo } from './daily-demo';
import { DailyMotion, DayState } from './daily-motion';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-daily-summary',
  standalone: true,
  imports: [CommonModule, DecimalPipe, TranslatePipe, EnterMotionDirective, RollDigitsDirective],
  template: `
    <div
      #card
      class="card bg-white/80 backdrop-blur-xl border border-white rounded-2xl shadow-sm shadow-slate-200/50 p-4 h-full flex flex-col overflow-hidden active:scale-[0.98] transition-transform duration-150 ease-out relative"
    >
      <ng-container [ngTemplateOutlet]="content" />

      <!-- The day as a pile of beads, painted by DailyMotion over the text… -->
      <canvas #beads aria-hidden="true" class="absolute inset-0 w-full h-full pointer-events-none"></canvas>

      <!-- …and a white copy of the text, clipped to the pile. -->
      <div
        #inverse
        aria-hidden="true"
        inert
        class="inverse absolute inset-0 p-4 pointer-events-none"
        style="clip-path: inset(100%)"
      >
        <ng-container [ngTemplateOutlet]="content" />
      </div>

      <!-- The whole card is this button; the text stays readable outside it. -->
      <button
        type="button"
        class="absolute inset-0 z-20 rounded-2xl cursor-pointer focus-visible:!-outline-offset-2"
        [attr.aria-label]="'view.intervals' | t"
        (click)="navigateToIntervals()"
      ></button>
    </div>

    <ng-template #content>
      <div class="flex flex-col h-full">
        <div data-enter class="flex items-center gap-2 mb-3">
          <svg aria-hidden="true" class="w-4 h-4 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path>
          </svg>
          <h3 class="text-slate-800 font-bold text-sm">{{ 'daily.progress' | t }}</h3>
        </div>

        @if (day(); as d) {
          <div class="flex-1 flex flex-col justify-center">
            <div data-enter class="text-center mb-1">
              <div data-part="digits" class="text-4xl font-extrabold font-mono text-slate-800 leading-none"
                [appRollDigits]="formatDuration(d.ms)" tick="up"
              ></div>
              <div class="text-xs text-slate-600 mt-1">{{ 'daily.of' | t }} 08:00:00</div>
            </div>

            <div data-enter class="text-center mt-3">
              <span class="text-lg font-mono font-bold text-slate-700">
                {{ getProgress(d.ms) | number:'1.0-0' }}%
              </span>
            </div>

            <div data-enter class="text-xs text-slate-600 text-center mt-2">
              {{ 'daily.remainingLabel' | t }} <span class="font-mono font-medium text-slate-700">{{ formatDuration(getRemaining(d.ms)) }}</span>
            </div>

            <div data-enter>
            @if (getRemaining(d.ms) > 0) {
              <div class="text-xs text-indigo-600 font-medium text-center mt-1">
                {{ 'daily.estFinish' | t }} <span class="font-mono">{{ getExpectedEndTime(getRemaining(d.ms)) }}</span>
              </div>
            } @else {
              <div appEnter="pop" class="text-xs text-emerald-700 font-bold text-center mt-1">
                {{ 'daily.targetReached' | t }}
              </div>
            }

            @if (getBalanceAdjustedRemaining() > 0) {
              <div class="text-xs text-indigo-600 font-medium text-center mt-1">
                {{ 'daily.estFinishBalance' | t }} <span class="font-mono">{{ getExpectedEndTime(getBalanceAdjustedRemaining()) }}</span>
              </div>
            } @else {
              <div class="text-xs text-emerald-700 font-medium text-center mt-1">
                {{ 'daily.balanceCovered' | t }}
              </div>
            }
            </div>
          </div>
        } @else {
          <div class="flex-1 flex items-center justify-center text-slate-500 text-sm">
            {{ 'daily.noEntriesShort' | t }}
          </div>
        }
      </div>
    </ng-template>
  `,
  styleUrl: './daily-summary.css',
})
export class DailySummaryComponent {
  private timeEntryService = inject(TimeEntryService);
  private viewState = inject(ViewStateService);
  private settings = inject(SettingsService);
  private expected = inject(ExpectedHoursService);

  private zone = inject(NgZone);

  private card = viewChild.required<ElementRef<HTMLElement>>('card');
  private beads = viewChild.required<ElementRef<HTMLCanvasElement>>('beads');
  private inverse = viewChild.required<ElementRef<HTMLElement>>('inverse');
  private motion = signal<DailyMotion | null>(null);

  private summary = toSignal(this.timeEntryService.liveTodaySummary$, { initialValue: null });
  private runningEntry = toSignal(this.timeEntryService.runningEntry$, { initialValue: null });
  private demo = new URLSearchParams(location.search).has('daily') ? dailyDemo(this.todayTargetMs()) : null;

  /** Today so far, or null before there is anything to show. */
  day = computed<DayState | null>(() => {
    if (this.demo) return this.demo.state();
    const summary = this.summary();
    if (!summary) return null;
    return {
      ms: summary.totalDurationMs,
      targetMs: this.todayTargetMs(),
      running: this.runningEntry() !== null,
    };
  });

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

    afterNextRender(() => {
      this.zone.runOutsideAngular(() =>
        this.motion.set(
          new DailyMotion(this.card().nativeElement, this.beads().nativeElement, this.inverse().nativeElement),
        ),
      );
    });
    effect(() => {
      const motion = this.motion();
      const day = this.day() ?? { ms: 0, targetMs: this.todayTargetMs(), running: false };
      if (motion) this.zone.runOutsideAngular(() => motion.update(day));
    });
    inject(DestroyRef).onDestroy(() => {
      this.demo?.stop();
      this.motion()?.destroy();
    });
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
