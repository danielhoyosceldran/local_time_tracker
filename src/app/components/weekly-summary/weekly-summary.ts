// src/app/components/weekly-summary/weekly-summary.ts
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
import { CommonModule } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TimeEntryService } from '../../services/time-entry';
import { ViewStateService } from '../../services/view-state.service';
import { WeeklySummary, GlobalBalance } from '../../models/time-entry.model';
import { formatHoursToTime } from '../../utils/format';
import { Observable, combineLatest } from 'rxjs';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { RollDigitsDirective } from '../../shared/roll-digits.directive';
import { TranslationService } from '../../i18n';
import { ExpectedHoursService } from '../../services/expected-hours.service';
import { WeekMood } from './week-mood';
import { WeekMotion } from './week-motion';

function startOfWeek(now: Date): Date {
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  return monday;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-weekly-summary',
  standalone: true,
  imports: [CommonModule, TranslatePipe, RollDigitsDirective],
  template: `
    <div
      #card
      (click)="navigateToIntervals()"
      (pointerdown)="motion()?.press($event.clientX)"
      class="bg-white/80 backdrop-blur-xl border border-white rounded-2xl shadow-sm shadow-slate-200/50 p-4 h-full flex flex-col overflow-y-auto cursor-pointer active:scale-[0.98] transition-transform duration-150 ease-out"
    >
      <!-- Header -->
      <div class="flex items-center gap-2 mb-2">
        <svg aria-hidden="true" class="w-4 h-4 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"></path>
        </svg>
        <h3 class="text-slate-800 font-bold text-sm">{{ 'weekly.progress' | t }}</h3>
      </div>

      @if (weekSummary$ | async; as summary) {
        <!-- Hero number -->
        <div class="text-center my-1">
          <div data-part="digits" class="text-4xl font-extrabold font-mono text-emerald-600 leading-none"
            [appRollDigits]="formatHoursToTime(summary.hoursWorked)" tick="up"
          ></div>
          <div class="text-xs text-slate-500 mt-1">{{ 'weekly.of' | t }} {{ formatHoursToTime(summary.targetHours) }}</div>
        </div>

        <!-- Mini bar chart -->
        <div class="flex-1 flex flex-col justify-end mt-2">
          <div data-bars class="grid grid-cols-7 gap-1 items-end" style="height:48px;">
            @for (h of dailyHours(); track $index) {
              <div class="bar-col relative h-full" (pointerenter)="onBarEnter($index, $event)" (pointerleave)="mood()?.hover(-1)">
                <!-- WeekMotion springs this wrapper; the height inside is data. -->
                <div data-bar class="w-full h-full origin-bottom">
                  <!-- Scaled, not resized: the bars re-render every second while a timer runs. -->
                  <div
                    class="bar w-full h-full bg-emerald-400 rounded-t-sm origin-bottom transition-transform duration-300 ease-out"
                    [style.transform]="'scaleY(' + getBarScale(h - excess()[$index]) + ')'"
                  ></div>
                  <!-- Hours over the day's due: a bar of their own, resting on the full one. -->
                  @if (excess()[$index]; as over) {
                    <div
                      class="bar absolute inset-0 bg-emerald-400 rounded-sm origin-bottom transition-transform duration-300 ease-out"
                      [style.transform]="getExcessTransform(h, over)"
                    ></div>
                  }
                  <!-- Boil and sweat, painted by WeekMood. -->
                  <canvas aria-hidden="true" class="mood absolute pointer-events-none"></canvas>
                </div>
                <div class="bar-tip absolute bottom-full left-1/2 mb-1 px-1.5 py-0.5 rounded-md bg-slate-800 text-white text-[10px] font-mono font-semibold whitespace-nowrap pointer-events-none">
                  {{ formatHoursToTime(h) }}
                </div>
              </div>
            }
          </div>
          <div class="grid grid-cols-7 gap-1 mt-0.5">
            @for (d of dayLabels; track $index) {
              <div class="text-[11px] text-slate-500 text-center font-mono">{{ d }}</div>
            }
          </div>
        </div>

        <div class="text-xs text-slate-500 text-center mt-1">
          {{ 'weekly.remainingLabel' | t }} <span class="font-mono font-medium text-slate-700">{{ formatHoursToTime(summary.remainingHours) }}</span>
        </div>
      } @else {
        <div class="flex-1 flex items-center justify-center text-slate-500 text-sm">
          {{ 'weekly.noEntries' | t }}
        </div>
      }

      <!-- Divider + Global Balance -->
      <div class="border-t border-slate-50 mt-2 pt-2 flex items-center justify-between">
        @if (globalBalance$ | async; as balance) {
          <span class="text-xs text-slate-500 font-medium">{{ 'weekly.totalBalance' | t }}</span>
          <div
            class="px-3 py-0.5 rounded-full text-xs font-bold font-mono"
            [class.bg-emerald-100]="balance.balanceHours >= 0"
            [class.text-emerald-700]="balance.balanceHours >= 0"
            [class.bg-rose-100]="balance.balanceHours < 0"
            [class.text-rose-700]="balance.balanceHours < 0"
          >
            {{ balance.balanceHours >= 0 ? '+' : '-' }}{{ formatHoursToTime(Math.abs(balance.balanceHours)) }}
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    /* Hidden tip sits a little low and small; it leaves fast, without bounce. */
    .bar-tip {
      opacity: 0;
      transform: translate(-50%, 4px) scale(0.9);
      transform-origin: bottom center;
      transition: opacity 120ms var(--ease-out), transform 120ms var(--ease-out);
    }
    /* Leaves room for the spatters and for the drops on the edges (see WeekMood). */
    .mood { left: -4px; top: -16px; width: calc(100% + 8px); height: calc(100% + 16px); }

    /* Only real pointers: a tap on touch would leave the hover stuck. */
    @media (hover: hover) and (pointer: fine) {
      .bar-col:hover .bar-tip {
        opacity: 1;
        transform: translate(-50%, 0) scale(1);
        transition: opacity 150ms var(--ease-out), transform 250ms var(--ease-bounce);
      }
    }

    /* Reduced motion: the tip only fades in and nothing simmers or sweats. */
    @media (prefers-reduced-motion: reduce) {
      .bar-tip, .bar-col:hover .bar-tip { transform: translate(-50%, 0); }
    }
  `],
})
export class WeeklySummaryComponent {
  private timeEntryService = inject(TimeEntryService);
  private viewState = inject(ViewStateService);
  private translation = inject(TranslationService);
  private expected = inject(ExpectedHoursService);
  private zone = inject(NgZone);

  private card = viewChild.required<ElementRef<HTMLElement>>('card');
  protected motion = signal<WeekMotion | null>(null);
  protected mood = signal<WeekMood | null>(null);
  protected running = signal(false);
  protected todayIdx = (new Date().getDay() + 6) % 7;

  weekSummary$: Observable<WeeklySummary> = this.timeEntryService.liveWeekSummary$;
  globalBalance$: Observable<GlobalBalance> = this.timeEntryService.liveGlobalBalance$;

  formatHoursToTime = formatHoursToTime;
  Math = Math;

  get dayLabels(): string[] {
    return [1, 2, 3, 4, 5, 6, 0].map(d => this.translation.t(('day.short.' + d) as any));
  }
  dailyHours = signal<number[]>([0, 0, 0, 0, 0, 0, 0]);
  private summary = toSignal(this.weekSummary$);
  private monday = startOfWeek(new Date());
  private offDays = toSignal(this.expected.changes$);

  /** Hours due on each day of the week shown. */
  private due = computed(() => {
    this.offDays();
    return [0, 1, 2, 3, 4, 5, 6].map((i) => {
      const date = new Date(this.monday);
      date.setDate(date.getDate() + i);
      return this.expected.forDate(date);
    });
  });

  /** Hours over the due of each day. A day off has no full bar to rest on. */
  protected excess = computed(() => {
    const due = this.due();
    return this.dailyHours().map((h, i) => (due[i] > 0 && h - due[i] >= 1 / 60 ? h - due[i] : 0));
  });

  constructor() {
    const dayOfWeek = new Date().getDay();
    const monday = this.monday;
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);
    const todayIdx = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

    combineLatest([
      this.timeEntryService.entries$,
      this.timeEntryService.runningDuration$,
      this.timeEntryService.runningEntry$
    ]).pipe(takeUntilDestroyed()).subscribe(([entries, runningMs, runningEntry]) => {
      const hours = [0, 0, 0, 0, 0, 0, 0];
      entries
        .filter((e: any) => e.startTime >= monday.getTime() && e.startTime <= sunday.getTime())
        .forEach((e: any) => {
          const dow = new Date(e.startTime).getDay();
          const idx = dow === 0 ? 6 : dow - 1;
          hours[idx] += e.duration / (1000 * 60 * 60);
        });
      if (runningEntry && runningMs > 0) {
        hours[todayIdx] += runningMs / (1000 * 60 * 60);
      }
      this.running.set(!!runningEntry);
      this.dailyHours.set(hours);
    });

    afterNextRender(() => {
      this.zone.runOutsideAngular(() => {
        this.motion.set(new WeekMotion(this.card().nativeElement));
        this.mood.set(new WeekMood(this.card().nativeElement));
      });
    });
    effect(() => {
      const motion = this.motion();
      const hours = this.dailyHours();
      const summary = this.summary();
      const running = this.running();
      if (!motion || !summary) return;
      const due = this.due();
      const met = hours.map((h, i) => due[i] > 0 && h >= due[i]);
      const reached = summary.targetHours > 0 && summary.hoursWorked >= summary.targetHours;
      this.zone.runOutsideAngular(() =>
        motion.update({ hours, met, today: this.todayIdx, running, reached }),
      );
    });
    effect(() => {
      const bars = { spans: this.barSpans(), running: this.running() ? this.todayIdx : -1 };
      this.zone.runOutsideAngular(() => this.mood()?.update(bars));
    });
    inject(DestroyRef).onDestroy(() => {
      this.motion()?.destroy();
      this.mood()?.destroy();
    });
  }

  getBarHeight(hours: number): number {
    const max = Math.max(...this.dailyHours(), 8);
    return Math.min((hours / max) * 100, 100);
  }

  /** Bar height as a fraction of the 48px track, never below 2px. */
  getBarScale(hours: number): number {
    const max = Math.max(...this.dailyHours(), 8);
    return Math.max(Math.min(hours / max, 1), 2 / 48);
  }

  /** Lifted to the top of the full bar, plus a 2px gap. */
  getExcessTransform(total: number, over: number): string {
    const base = this.getBarScale(total - over);
    return `translateY(calc(${-base * 100}% - 2px)) scaleY(${this.getBarScale(over)})`;
  }

  /** What is solid of each day, as the template draws it: the full bar and the hours over it. */
  private barSpans = computed(() =>
    this.dailyHours().map((hours, i) => {
      const over = this.excess()[i];
      const isLive = this.running() && i === this.todayIdx;
      if (hours <= 0 && !isLive) return [];
      const base = this.getBarScale(hours - over);
      const spans = [{ bottom: 0, top: base }];
      if (over) spans.push({ bottom: base + 2 / 48, top: base + 2 / 48 + this.getBarScale(over) });
      return spans;
    }),
  );

  getProgress(worked: number, target: number): number {
    return Math.min((worked / target) * 100, 100);
  }

  onBarEnter(index: number, event: PointerEvent): void {
    // Only a real mouse: a tap on touch would fire it on every press.
    if (event.pointerType !== 'mouse') return;
    this.motion()?.hover(index);
    this.mood()?.hover(index);
  }

  navigateToIntervals(): void {
    this.viewState.setTab('intervals');
  }
}
