// src/app/components/monthly-chart/monthly-chart.ts
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { Subscription, interval } from 'rxjs';

import { BaseChartDirective } from 'ng2-charts';
import { ChartConfiguration, Plugin } from 'chart.js';
import { TimeEntryService } from '../../services/time-entry';
import { SettingsService } from '../../services/settings.service';
import { ExpectedHoursService } from '../../services/expected-hours.service';
import { ThemeService } from '../../services/theme.service';
import { cssVar } from '../../utils/css-var';
import { ChartLimits, ChartPeriod as Period, chartLimits, clampToLimits, periodStart, shiftPeriod } from '../../utils/chart-period';
import { DayInterval, splitIntervalsByDay } from '../../utils/day-intervals';
import { formatClockTime, formatHoursToTime } from '../../utils/format';
import { TranslationKey, TranslationService } from '../../i18n';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { EASE_OUT, EnterMotionDirective, prefersReducedMotion } from '../../shared/enter-motion.directive';

/** 'hours': hours worked per bucket. 'intervals': at what time of each day. */
type ChartMode = 'hours' | 'intervals';

interface PeriodResult {
  labels: string[];
  data: (number | null)[];
  expectedPerBucket: number[];
  worked: number;
  expected: number;
  firstEntryBucketIndex: number | null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-monthly-chart',
  standalone: true,
  imports: [BaseChartDirective, CommonModule, TranslatePipe, EnterMotionDirective],
  template: `
    <div class="bg-white/80 backdrop-blur-xl rounded-2xl shadow-sm shadow-slate-200/50 border border-white p-4 h-full flex flex-col overflow-y-auto">
      <div class="flex flex-wrap items-center justify-between mb-2 gap-x-2 gap-y-1">
        <div class="flex items-center gap-1.5">
          @for (key of [titleKey()]; track key) {
            <h3 appEnter="fade" class="text-slate-800 font-bold">{{ key | t }}</h3>
          }
          <div class="relative group">
            <svg aria-hidden="true" class="w-3.5 h-3.5 text-slate-500 cursor-help" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
            </svg>
            <div class="absolute left-0 top-full mt-1 z-10 w-56 bg-slate-800 text-white text-xs leading-snug rounded-lg shadow-lg p-2.5 pointer-events-none
              invisible opacity-0 scale-95 origin-top-left transition-[opacity,transform,visibility] duration-100 ease-out
              group-hover:visible group-hover:opacity-100 group-hover:scale-100 group-hover:duration-150">
              <div class="flex items-center gap-2 mb-1">
                <span class="inline-block w-3 h-1.5 rounded-sm bg-indigo-600"></span>
                <span>{{ (mode() === 'intervals' ? 'monthly.intervalsLegend' : 'monthly.workedArea') | t }}</span>
              </div>
              @if (mode() === 'hours' && settings.showExpectedLine()) {
                <div class="flex items-center gap-2">
                  <span class="inline-block w-3 h-0.5 rounded-sm bg-indigo-300"></span>
                  <span>{{ 'monthly.expectedHours' | t }}</span>
                </div>
                <div class="flex items-center gap-2 mt-1">
                  <span class="inline-block w-px h-3 bg-slate-300"></span>
                  <span>{{ 'monthly.firstEntry' | t }}</span>
                </div>
              }
            </div>
          </div>
        </div>
        <!-- Previous / next period, from the first interval to the last one -->
        <div class="flex items-center gap-0.5" role="group">
          <button type="button" (click)="shift(-1)" [disabled]="!canPrev()"
            class="p-1 rounded text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 transition disabled:opacity-30 disabled:pointer-events-none"
            [attr.aria-label]="'monthly.prevPeriod' | t" [title]="'monthly.prevPeriod' | t">
            <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M15 19l-7-7 7-7"/></svg>
          </button>
          <!-- Fixed width: the arrows must not move under the pointer. -->
          <button type="button" (click)="goToCurrent()"
            class="w-40 py-0.5 text-center text-xs font-semibold tabular-nums whitespace-nowrap rounded transition-colors"
            [ngClass]="isCurrent() ? 'text-slate-700 cursor-default' : 'text-indigo-600 hover:bg-indigo-50'"
            [attr.title]="isCurrent() ? null : ('monthly.backToCurrent' | t)"
            aria-live="polite">{{ periodLabel() }}</button>
          <button type="button" (click)="shift(1)" [disabled]="!canNext()"
            class="p-1 rounded text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 transition disabled:opacity-30 disabled:pointer-events-none"
            [attr.aria-label]="'monthly.nextPeriod' | t" [title]="'monthly.nextPeriod' | t">
            <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 5l7 7-7 7"/></svg>
          </button>
        </div>
        <div class="flex items-center gap-2 shrink-0">
        <!-- Period switch. The active look is a copy of the row clipped to the
             active button; moving the clip slides background and text together. -->
        <div #periodRow class="relative flex text-xs font-medium" role="group">
          @for (p of visiblePeriods(); track p) {
            <button
              type="button"
              (click)="setPeriod(p)"
              [attr.aria-pressed]="activePeriod() === p"
              class="px-2.5 py-1 rounded-full text-slate-500 hover:text-slate-700 active:scale-95 transition"
            >{{ labelFor(p) }}</button>
          }
          <div aria-hidden="true"
            class="absolute inset-0 flex pointer-events-none"
            [style.clip-path]="indicatorClip()"
            [style.opacity]="indicatorClip() ? 1 : 0"
            [style.transition]="indicatorAnimated ? 'clip-path 250ms var(--ease-in-out)' : 'none'"
          >
            @for (p of visiblePeriods(); track p) {
              <span class="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-600">{{ labelFor(p) }}</span>
            }
          </div>
        </div>
        <!-- Last in the row so it stays put when the year button comes and goes. -->
        <div class="flex border-l border-slate-200 pl-2" role="group" [attr.aria-label]="'monthly.mode' | t">
          @for (m of modes; track m) {
            <button
              type="button"
              (click)="setMode(m)"
              [attr.aria-pressed]="mode() === m"
              [attr.aria-label]="modeKey(m) | t"
              [title]="modeKey(m) | t"
              class="p-1 rounded-full active:scale-95 transition"
              [ngClass]="mode() === m ? 'bg-indigo-50 text-indigo-600' : 'text-slate-500 hover:text-slate-700'"
            >
              <svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24">
                @if (m === 'hours') {
                  <path d="M3 17l6-6 4 4 8-8"/>
                } @else {
                  <path d="M5 5v6M5 15v4M12 8v11M19 4v5M19 13v4"/>
                }
              </svg>
            </button>
          }
        </div>
        </div>
      </div>
      <div #chartWrap class="relative flex-1 min-h-0">
        <canvas
          baseChart
          [data]="chartData"
          [options]="chartOptions"
          [plugins]="chartPlugins"
          [type]="chartType"
        ></canvas>
      </div>
    </div>
  `,
})
export class MonthlyChartComponent implements OnInit, OnDestroy {
  private timeEntryService = inject(TimeEntryService);
  protected settings = inject(SettingsService);
  private expectedHours = inject(ExpectedHoursService);
  private translation = inject(TranslationService);
  private theme = inject(ThemeService);
  private cdr = inject(ChangeDetectorRef);
  private destroyRef = inject(DestroyRef);

  formatHoursToTime = formatHoursToTime;

  readonly periods: Period[] = ['week', 'month', 'year'];
  readonly modes: ChartMode[] = ['hours', 'intervals'];
  private static readonly PERIOD_STORAGE_KEY = 'monthlyChart.period';
  private static readonly MODE_STORAGE_KEY = 'monthlyChart.mode';
  /** The line drawing itself in, left to right. */
  private static readonly DRAW_MS = 500;
  /** The previous period fading out above the new one. */
  private static readonly CROSSFADE_MS = 200;
  period = signal<Period>(this.loadPeriod());
  mode = signal<ChartMode>(this.loadMode());
  /** Intervals are drawn per day, so that mode has no year view. */
  readonly visiblePeriods = computed(() =>
    this.mode() === 'intervals' ? this.periods.filter(p => p !== 'year') : this.periods);
  /** The period on screen: a chosen year shows as month in intervals mode, and comes back after it. */
  readonly activePeriod = computed<Period>(() =>
    this.visiblePeriods().includes(this.period()) ? this.period() : 'month');
  readonly titleKey = computed<TranslationKey>(() => {
    const p = this.activePeriod();
    if (this.mode() === 'intervals') return p === 'week' ? 'monthly.weeklyIntervals' : 'monthly.monthlyIntervals';
    return p === 'week' ? 'monthly.weeklyHours' : p === 'month' ? 'monthly.monthlyHours' : 'monthly.yearlyHours';
  });
  /** A date inside the period on screen; null follows today. Not persisted. */
  private readonly viewDate = signal<Date | null>(null);
  // Header navigation state, set by refresh().
  readonly periodLabel = signal('');
  readonly isCurrent = signal(true);
  readonly canPrev = signal(false);
  readonly canNext = signal(false);
  worked = signal(0);
  expected = signal(0);

  balance = () => this.worked() - this.expected();
  absBalance = () => Math.abs(this.balance());

  private readonly periodRow = viewChild.required<ElementRef<HTMLElement>>('periodRow');
  /** clip-path showing only the active period; null until measured. */
  readonly indicatorClip = signal<string | null>(null);
  /** No transition for the first placement (or with reduced motion). */
  indicatorAnimated = false;
  private readonly chartDir = viewChild(BaseChartDirective);
  private readonly chartWrap = viewChild.required<ElementRef<HTMLElement>>('chartWrap');
  private readonly injector = inject(Injector);
  /**
   * How much of the plot (0–1, left to right) the datasets are drawn over.
   * Starts at 0 so the first draw shows only the axes before the line draws in.
   */
  private drawProgress = prefersReducedMotion() ? 1 : 0;
  private drawAnim: Animation | null = null;
  private drawClipped = false;
  /** Apply the next data update without Chart.js morphing (period change). */
  private instantUpdate = true;
  private snapshot: HTMLCanvasElement | null = null;

  private latestEntries: any[] = [];
  private firstEntryBucketIndex: number | null = null;
  private runningEntry: { startTime: number } | null = null;
  private liveTickSub: Subscription | null = null;
  private runningSub: Subscription | null = null;

  chartPlugins: Plugin[] = [{
    // Clips the datasets (not the axes) to the part already drawn in.
    id: 'drawIn',
    beforeDatasetsDraw: (chart) => {
      if (this.drawProgress >= 1) return;
      const { left, top, width, height } = chart.chartArea;
      const ctx = chart.ctx;
      ctx.save();
      ctx.beginPath();
      // Pad so points and the line width at the edges aren't cut.
      ctx.rect(left - 6, top - 6, (width + 12) * this.drawProgress, height + 12);
      ctx.clip();
      this.drawClipped = true;
    },
    afterDatasetsDraw: (chart) => {
      if (!this.drawClipped) return;
      chart.ctx.restore();
      this.drawClipped = false;
    },
  }, {
    id: 'firstEntryMarker',
    afterDatasetsDraw: (chart) => {
      if (!this.settings.showExpectedLine()) return;
      const idx = this.firstEntryBucketIndex;
      if (idx == null) return;
      const xScale = chart.scales['x'];
      const { top, bottom } = chart.chartArea;
      if (!xScale) return;
      const x = xScale.getPixelForValue(idx);
      const ctx = chart.ctx;
      ctx.save();
      ctx.strokeStyle = cssVar('--tt-chart-marker');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
      ctx.restore();
    }
  }];

  /** Styling of the 'hours' datasets; refresh() fills in the data. */
  private readonly hoursDatasets: ChartConfiguration<'line'>['data']['datasets'] = [
  {
    label: 'Hours Worked',
    data: [],
    borderColor: cssVar('--tt-chart-line'),
    backgroundColor: (ctx: any) => {
      const chart = ctx.chart;
      const { ctx: c, chartArea } = chart;
      if (!chartArea) return cssVar('--tt-chart-fill-top');
      const gradient = c.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
      gradient.addColorStop(0, cssVar('--tt-chart-fill-top'));
      gradient.addColorStop(1, cssVar('--tt-chart-fill-bottom'));
      return gradient;
    },
    borderWidth: 1.5,
    tension: 0.2,
    fill: true,
    pointRadius: 3,
    pointHoverRadius: 4,
    pointBackgroundColor: cssVar('--tt-chart-line'),
    order: 2
  },
  {
    label: 'Target',
    data: [],
    borderColor: cssVar('--tt-chart-target'),
    borderWidth: 1,
    borderDash: [4, 4],
    pointRadius: 0,
    pointHoverRadius: 0,
    fill: false,
    order: 1
  },
  {
    label: 'Expected',
    data: [],
    borderColor: cssVar('--tt-chart-expected'),
    backgroundColor: 'transparent',
    borderWidth: 1,
    tension: 0.2,
    pointRadius: 0,
    pointHoverRadius: 3,
    pointBackgroundColor: cssVar('--tt-chart-expected-point'),
    fill: false,
    order: 0
  }
  ];

  chartType: 'line' | 'bar' = 'line';
  chartData: ChartConfiguration['data'] = { labels: [], datasets: [] };

  chartOptions: ChartConfiguration['options'] = this.buildChartOptions();

  private buildChartOptions(): ChartConfiguration['options'] {
    const tickColor = cssVar('--tt-chart-tick');
    const gridColor = cssVar('--tt-chart-grid');
    const tooltipBg = cssVar('--tt-chart-tooltip-bg');
    const tooltipText = cssVar('--tt-chart-tooltip-text');
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    const intervals = this.mode() === 'intervals';
    return {
      responsive: true,
      maintainAspectRatio: false,
      // Live updates (new entries, the running timer, theme flips) morph the
      // line in place; Chart.js defaults to 1000ms. A period change swaps the
      // data at once instead and draws the new line in (see drawIn).
      animation: reduceMotion ? false : {
        duration: () => (this.instantUpdate ? 0 : 300),
        easing: 'easeOutQuint',
      },
      scales: {
        y: {
          beginAtZero: true,
          ...(intervals ? { min: 0, max: 24 } : {}),
          ticks: {
            color: tickColor,
            ...(intervals ? { stepSize: 4, autoSkip: false } : {}),
            callback: (value) => intervals ? this.formatHourOfDay(Number(value)) : formatHoursToTime(Number(value))
          },
          grid: { color: gridColor }
        },
        x: {
          ticks: { color: tickColor },
          grid: { display: false }
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          // Moving between points retargets; keep it quick.
          animation: reduceMotion ? false : { duration: 150, easing: 'easeOutQuint' },
          backgroundColor: tooltipBg,
          titleColor: tooltipText,
          bodyColor: tooltipText,
          callbacks: {
            label: (context) => {
              if (!intervals) return formatHoursToTime(context.parsed.y ?? 0);
              const [start, end] = (context.raw as { y: [number, number] }).y;
              return `${this.formatHourOfDay(start)} – ${this.formatHourOfDay(end)}`;
            }
          }
        }
      }
    };
  }

  constructor() {
    // First appearance: the line draws itself in over the axes.
    afterNextRender(() => this.drawIn());
    this.destroyRef.onDestroy(() => {
      this.drawAnim?.cancel();
      this.snapshot?.remove();
    });

    // Place the period indicator once laid out, then keep it on the active
    // button when labels change width (language) or the card resizes.
    afterNextRender(() => {
      const row = this.periodRow().nativeElement;
      const ro = new ResizeObserver(() => this.placeIndicator());
      ro.observe(row);
      this.destroyRef.onDestroy(() => ro.disconnect());
      this.placeIndicator();
      requestAnimationFrame(() => (this.indicatorAnimated = !prefersReducedMotion()));
    });
    effect(() => {
      // re-run when the settings change
      this.settings.showExpectedLine();
      this.settings.truncateWorkedAtToday();
      this.settings.timeFormat();
      this.refresh();
    });

    effect(() => {
      // re-style chart when the theme flips
      this.theme.isDark();
      // wait for ThemeService to toggle the `dark` class so cssVar reads the new tokens
      queueMicrotask(() => {
        this.chartOptions = this.buildChartOptions();
        this.refresh();
      });
    });
  }

  ngOnInit(): void {
    this.timeEntryService.entries$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(entries => {
      this.latestEntries = entries;
      this.refresh();
    });
    // Holidays and absences move the expected line.
    this.expectedHours.changes$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refresh());
    this.runningSub = this.timeEntryService.runningEntry$.subscribe(entry => {
      this.runningEntry = entry ? { startTime: entry.startTime } : null;
      this.updateLiveTick();
      this.refresh();
    });
  }

  ngOnDestroy(): void {
    this.liveTickSub?.unsubscribe();
    this.runningSub?.unsubscribe();
  }

  setPeriod(p: Period): void {
    if (p === this.activePeriod()) return;
    this.period.set(p);
    this.placeIndicator();
    try {
      localStorage.setItem(MonthlyChartComponent.PERIOD_STORAGE_KEY, p);
    } catch {}
    this.redraw();
  }

  setMode(m: ChartMode): void {
    if (m === this.mode()) return;
    this.mode.set(m);
    try {
      localStorage.setItem(MonthlyChartComponent.MODE_STORAGE_KEY, m);
    } catch {}
    this.chartOptions = this.buildChartOptions();
    this.redraw();
    // The year button comes or goes with the mode: measure once it has.
    afterNextRender(() => this.placeIndicator(), { injector: this.injector });
  }

  /** Show the previous (-1) or next (1) week, month or year. */
  shift(direction: 1 | -1): void {
    const target = shiftPeriod(
      this.activePeriod(), this.shownDate(), direction, this.limits(), this.settings.firstDayOfWeek());
    if (!target) return;
    this.viewDate.set(this.isCurrentPeriod(target) ? null : target);
    this.redraw();
  }

  goToCurrent(): void {
    if (this.isCurrent()) return;
    this.viewDate.set(null);
    this.redraw();
  }

  private limits(): ChartLimits {
    const running = this.runningEntry ? [{ startTime: this.runningEntry.startTime, endTime: Date.now() }] : [];
    return chartLimits([...this.latestEntries, ...running], Date.now());
  }

  /** The visited date, brought back inside the limits if intervals were deleted. */
  private shownDate(): Date {
    const date = this.viewDate();
    return date ? clampToLimits(date, this.limits()) : new Date();
  }

  private isCurrentPeriod(date: Date): boolean {
    const start = (d: Date) => periodStart(this.activePeriod(), d, this.settings.firstDayOfWeek()).getTime();
    return start(date) === start(new Date());
  }

  private refreshNavigation(ref: Date): void {
    const period = this.activePeriod();
    const limits = this.limits();
    const firstDay = this.settings.firstDayOfWeek();
    this.canPrev.set(shiftPeriod(period, ref, -1, limits, firstDay) !== null);
    this.canNext.set(shiftPeriod(period, ref, 1, limits, firstDay) !== null);
    this.isCurrent.set(this.isCurrentPeriod(ref));
    this.periodLabel.set(this.formatPeriod(period, ref));
  }

  private formatPeriod(period: Period, ref: Date): string {
    const lang = this.translation.language();
    if (period === 'year') return String(ref.getFullYear());
    if (period === 'month') return new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(ref);
    const { start, end } = this.settings.getWeekBoundaries(ref);
    return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(start, end);
  }

  /** Swap to another period or mode. */
  private redraw(): void {
    // Bucket counts (7/31/53) and the y range differ between periods, so a
    // Chart.js morph would scramble the points. Instead the old chart fades
    // out on top while the new line draws itself in underneath.
    this.crossfadeOut();
    this.instantUpdate = true;
    this.drawProgress = prefersReducedMotion() ? 1 : 0;
    this.updateLiveTick();
    this.refresh();
    afterNextRender(() => this.drawIn(), { injector: this.injector });
  }

  /** Reveal the datasets left to right, eased with --ease-out. */
  private drawIn(): void {
    this.instantUpdate = false;
    this.drawAnim?.cancel();
    const chart = this.chartDir()?.chart;
    if (!chart || prefersReducedMotion() || typeof Animation === 'undefined') {
      this.drawProgress = 1;
      chart?.draw();
      return;
    }
    // A target-less WAAPI animation is the clock: its computed progress
    // already has the easing applied, so the curve is the app's token.
    const anim = new Animation(
      new KeyframeEffect(null, [], { duration: MonthlyChartComponent.DRAW_MS, easing: EASE_OUT }),
    );
    this.drawAnim = anim;
    anim.play();
    const frame = () => {
      if (this.drawAnim !== anim) return;
      const done = anim.playState === 'finished';
      this.drawProgress = done ? 1 : anim.effect?.getComputedTiming().progress ?? 0;
      chart.draw();
      if (!done) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** Lay a still of the current chart over it and fade that out. */
  private crossfadeOut(): void {
    const canvas = this.chartDir()?.chart?.canvas;
    this.snapshot?.remove();
    this.snapshot = null;
    if (!canvas || !canvas.width || typeof canvas.animate !== 'function') return;
    const still = document.createElement('canvas');
    still.width = canvas.width;
    still.height = canvas.height;
    still.getContext('2d')?.drawImage(canvas, 0, 0);
    still.setAttribute('aria-hidden', 'true');
    Object.assign(still.style, {
      position: 'absolute',
      left: `${canvas.offsetLeft}px`,
      top: `${canvas.offsetTop}px`,
      width: `${canvas.clientWidth}px`,
      height: `${canvas.clientHeight}px`,
      pointerEvents: 'none',
    });
    this.chartWrap().nativeElement.appendChild(still);
    this.snapshot = still;
    const fade = still.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: MonthlyChartComponent.CROSSFADE_MS,
      easing: EASE_OUT,
      fill: 'forwards',
    });
    const remove = () => {
      still.remove();
      if (this.snapshot === still) this.snapshot = null;
    };
    fade.onfinish = remove;
    fade.oncancel = remove;
  }

  private placeIndicator(): void {
    const row = this.periodRow?.()?.nativeElement;
    if (!row) return;
    const btn = row.querySelectorAll<HTMLElement>('button')[this.visiblePeriods().indexOf(this.activePeriod())];
    if (!btn || !row.offsetWidth) return;
    const left = btn.offsetLeft;
    const right = row.offsetWidth - left - btn.offsetWidth;
    this.indicatorClip.set(`inset(0 ${right}px 0 ${left}px round 9999px)`);
  }

  private updateLiveTick(): void {
    const shouldRun = this.runningEntry !== null && this.activePeriod() !== 'year';
    if (shouldRun && !this.liveTickSub) {
      this.liveTickSub = interval(5 * 60 * 1000).subscribe(() => this.refresh());
    } else if (!shouldRun && this.liveTickSub) {
      this.liveTickSub.unsubscribe();
      this.liveTickSub = null;
    }
  }

  private loadPeriod(): Period {
    try {
      const stored = localStorage.getItem(MonthlyChartComponent.PERIOD_STORAGE_KEY);
      if (stored === 'week' || stored === 'month' || stored === 'year') return stored;
    } catch {}
    return 'month';
  }

  private loadMode(): ChartMode {
    try {
      if (localStorage.getItem(MonthlyChartComponent.MODE_STORAGE_KEY) === 'intervals') return 'intervals';
    } catch {}
    return 'hours';
  }

  modeKey(m: ChartMode): TranslationKey {
    return m === 'intervals' ? 'monthly.modeIntervals' : 'monthly.modeHours';
  }

  labelFor(p: Period): string {
    return p === 'week' ? this.translation.t('monthly.week')
      : p === 'month' ? this.translation.t('monthly.month')
      : this.translation.t('monthly.year');
  }

  private refresh(): void {
    const ref = this.shownDate();
    this.refreshNavigation(ref);
    if (this.mode() === 'intervals') {
      this.refreshIntervals(ref);
      return;
    }
    const period = this.activePeriod();
    const result = this.computeForPeriod(period, this.latestEntries, ref);
    const target = this.targetPerUnit(period);

    this.worked.set(result.worked);
    this.expected.set(result.expected);
    this.firstEntryBucketIndex = result.firstEntryBucketIndex;

    this.chartType = 'line';
    this.chartData = {
      labels: result.labels,
      datasets: [
        {
          ...this.hoursDatasets[0],
          borderColor: cssVar('--tt-chart-line'),
          pointBackgroundColor: cssVar('--tt-chart-line'),
          data: result.data
        },
        {
          ...this.hoursDatasets[1],
          borderColor: cssVar('--tt-chart-target'),
          data: result.labels.map(() => target)
        },
        {
          ...this.hoursDatasets[2],
          borderColor: cssVar('--tt-chart-expected'),
          pointBackgroundColor: cssVar('--tt-chart-expected-point'),
          data: result.expectedPerBucket,
          hidden: !this.settings.showExpectedLine()
        }
      ]
    };
    // chartData/chartOptions are plain fields; flag the OnPush view so the canvas input updates.
    this.cdr.markForCheck();
  }

  /** One floating bar per worked interval, from its start to its end time. */
  private refreshIntervals(ref: Date): void {
    const week = this.activePeriod() === 'week';
    const firstDay = week
      ? this.settings.getWeekBoundaries(ref).start
      : new Date(ref.getFullYear(), ref.getMonth(), 1);
    const dayCount = week ? 7 : new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate();
    const labels = Array.from({ length: dayCount }, (_, i) => week
      ? this.translation.t(('day.abbr.' + ((firstDay.getDay() + i) % 7)) as TranslationKey)
      : String(i + 1));

    const worked: { startTime: number; endTime: number }[] = [...this.latestEntries];
    if (this.runningEntry) {
      worked.push({ startTime: this.runningEntry.startTime, endTime: Date.now() });
    }
    const pieces = splitIntervalsByDay(worked, firstDay, dayCount);

    this.firstEntryBucketIndex = null;
    this.chartType = 'bar';
    this.chartData = {
      labels,
      datasets: [{
        type: 'bar',
        // Several bars share a day, so each names its day instead of relying on its index.
        data: pieces.map((p: DayInterval) => ({ x: labels[p.day], y: [p.start, p.end] })) as any,
        backgroundColor: cssVar('--tt-chart-line'),
        maxBarThickness: 5,
        minBarLength: 2,
        borderRadius: 1.5,
        borderSkipped: false,
      }],
    };
    this.cdr.markForCheck();
  }

  /** Clock label for decimal hours of a day; the end of the day reads 24:00 in 24h format. */
  private formatHourOfDay(hours: number): string {
    const format = this.settings.timeFormat();
    const minutes = Math.floor(hours * 60 + 1e-6);
    if (minutes >= 24 * 60 && format === '24h') return '24:00';
    return formatClockTime(new Date(2000, 0, 1, 0, minutes), format);
  }

  private targetPerUnit(p: Period): number {
    const workdayHours = this.settings.workdayHours();
    const weekly = this.settings.weeklyTargetHours();
    if (p === 'week' || p === 'month') return workdayHours;
    return weekly;
  }

  private pad(n: number): string { return String(n).padStart(2, '0'); }

  private expectedHoursInRange(start: Date, end: Date): number {
    return this.expectedHours.inRange(start, end);
  }

  private computeForPeriod(period: Period, entries: any[], ref: Date): PeriodResult {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const truncate = this.settings.truncateWorkedAtToday();

    const firstEntryTime = entries.length
      ? entries.reduce((m, e) => Math.min(m, e.startTime), Infinity)
      : null;

    const runningHoursToday = this.runningEntry
      ? (Date.now() - this.runningEntry.startTime) / 3600000
      : 0;
    const todayStartMs = today.getTime();
    const todayEndMs = todayStartMs + 24 * 60 * 60 * 1000 - 1;
    const runningStartedToday = !!this.runningEntry
      && this.runningEntry.startTime >= todayStartMs
      && this.runningEntry.startTime <= todayEndMs;

    if (period === 'week') {
      const { start: weekStart, end: weekEnd } = this.settings.getWeekBoundaries(ref);
      const labels: string[] = [];
      const data: (number | null)[] = [];
      const expectedPerBucket: number[] = [];
      const dayNames = [0, 1, 2, 3, 4, 5, 6].map(d => this.translation.t(('day.abbr.' + d) as any));
      for (let i = 0; i < 7; i++) {
        const d = new Date(weekStart);
        d.setDate(weekStart.getDate() + i);
        labels.push(dayNames[d.getDay()]);
        const dStart = d.getTime();
        const dEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - 1;
        const isFuture = truncate && d.getTime() > today.getTime();
        if (isFuture) {
          data.push(null);
        } else {
          const hours = entries
            .filter(e => e.startTime >= dStart && e.startTime <= dEnd)
            .reduce((s, e) => s + e.duration / 3600000, 0);
          data.push(hours);
        }
        expectedPerBucket.push(this.expectedHours.forDate(d));
      }
      if (runningStartedToday) {
        const dayMs = 24 * 60 * 60 * 1000;
        const todayIdx = Math.round((today.getTime() - weekStart.getTime()) / dayMs);
        if (todayIdx >= 0 && todayIdx < 7 && data[todayIdx] !== null) {
          data[todayIdx] = (data[todayIdx] as number) + runningHoursToday;
        }
      }
      const worked = data.reduce((s: number, v) => s + (v ?? 0), 0);
      const expectedEnd = today < weekEnd ? today : weekEnd;
      const expected = this.expectedHoursInRange(weekStart, expectedEnd);
      let firstEntryBucketIndex: number | null = null;
      if (firstEntryTime != null && firstEntryTime >= weekStart.getTime() && firstEntryTime <= weekEnd.getTime()) {
        const fd = new Date(firstEntryTime);
        const dayMs = 24 * 60 * 60 * 1000;
        firstEntryBucketIndex = Math.round((new Date(fd.getFullYear(), fd.getMonth(), fd.getDate()).getTime() - weekStart.getTime()) / dayMs);
      }
      return { labels, data, expectedPerBucket, worked, expected, firstEntryBucketIndex };
    }

    if (period === 'month') {
      const year = ref.getFullYear();
      const month = ref.getMonth();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const data: (number | null)[] = Array(daysInMonth).fill(0);
      if (truncate) {
        for (let i = 0; i < daysInMonth; i++) {
          if (new Date(year, month, i + 1) > today) data[i] = null;
        }
      }
      const monthStart = new Date(year, month, 1).getTime();
      const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999).getTime();
      entries
        .filter(e => e.startTime >= monthStart && e.startTime <= monthEnd)
        .forEach(e => {
          const day = new Date(e.startTime).getDate() - 1;
          if (data[day] !== null) data[day] = (data[day] as number) + e.duration / 3600000;
        });
      const labels = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));
      const expectedPerBucket: number[] = [];
      for (let i = 0; i < daysInMonth; i++) {
        const d = new Date(year, month, i + 1);
        expectedPerBucket.push(this.expectedHours.forDate(d));
      }
      if (runningStartedToday && todayStartMs >= monthStart && todayStartMs <= monthEnd) {
        const dayIdx = now.getDate() - 1;
        if (data[dayIdx] !== null) {
          data[dayIdx] = (data[dayIdx] as number) + runningHoursToday;
        }
      }
      const worked = data.reduce((s: number, v) => s + (v ?? 0), 0);
      const lastDay = new Date(year, month, daysInMonth);
      const expected = this.expectedHoursInRange(new Date(year, month, 1), today < lastDay ? today : lastDay);
      let firstEntryBucketIndex: number | null = null;
      if (firstEntryTime != null && firstEntryTime >= monthStart && firstEntryTime <= monthEnd) {
        firstEntryBucketIndex = new Date(firstEntryTime).getDate() - 1;
      }
      return { labels, data, expectedPerBucket, worked, expected, firstEntryBucketIndex };
    }

    // year — weeks from Jan 1 to Dec 31 of the shown year
    const year = ref.getFullYear();
    const yearStart = new Date(year, 0, 1);
    const yearEnd = new Date(year, 11, 31, 23, 59, 59, 999);

    // Align to configured first day of week, but keep the bucket clipped to the year.
    const { start: firstWeekStart } = this.settings.getWeekBoundaries(yearStart);
    const weeks: { start: Date; end: Date }[] = [];
    let ws = new Date(firstWeekStart);
    while (ws <= yearEnd) {
      const we = new Date(ws);
      we.setDate(ws.getDate() + 6);
      we.setHours(23, 59, 59, 999);
      const bucketStart = ws < yearStart ? yearStart : ws;
      const bucketEnd = we > yearEnd ? yearEnd : we;
      weeks.push({ start: bucketStart, end: bucketEnd });
      ws = new Date(ws);
      ws.setDate(ws.getDate() + 7);
    }
    const data: (number | null)[] = weeks.map(({ start, end }) => {
      if (truncate && start.getTime() > today.getTime()) return null;
      return entries
        .filter(e => e.startTime >= start.getTime() && e.startTime <= end.getTime())
        .reduce((s, e) => s + e.duration / 3600000, 0);
    });
    const expectedPerBucket = weeks.map(({ start, end }) => this.expectedHoursInRange(start, end));
    const labels = weeks.map(({ start }) => `${this.pad(start.getMonth() + 1)}/${this.pad(start.getDate())}`);
    const worked = data.reduce((s: number, v) => s + (v ?? 0), 0);
    const rangeEnd = today < yearEnd ? today : yearEnd;
    const expected = this.expectedHoursInRange(yearStart, rangeEnd);
    let firstEntryBucketIndex: number | null = null;
    if (firstEntryTime != null && firstEntryTime >= yearStart.getTime() && firstEntryTime <= yearEnd.getTime()) {
      firstEntryBucketIndex = weeks.findIndex(({ start, end }) => firstEntryTime >= start.getTime() && firstEntryTime <= end.getTime());
      if (firstEntryBucketIndex === -1) firstEntryBucketIndex = null;
    }
    return { labels, data, expectedPerBucket, worked, expected, firstEntryBucketIndex };
  }
}
