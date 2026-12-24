// src/app/components/company-tenure/company-tenure.ts
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  NgZone,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { DateFieldComponent } from '../../shared/datetime/ui/date-field';
import { CommonModule } from '@angular/common';
import { SettingsService } from '../../services/settings.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import {
  TenureCelebrationService,
  TenureMilestone,
} from '../../services/tenure-celebration.service';
import { TenureCelebrationModalComponent } from '../tenure-celebration-modal/tenure-celebration-modal';
import { WriteActionDirective } from '../../shared/write-action.directive';
import { modalEnter, modalLeave } from '../../shared/modal-motion';
import { CONSTELLATIONS } from '../../shared/sky/constellations';
import { skyCount, TenureMotion } from './tenure-motion';
import { SkyPanoramaComponent, SkyYear } from './sky-panorama';
import { TENURE_DEMO, TenureDemoComponent, TenureDemoYears } from './tenure-demo';

interface Tenure {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  future: boolean;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-company-tenure',
  standalone: true,
  imports: [CommonModule, TranslatePipe, TenureCelebrationModalComponent, WriteActionDirective, DateFieldComponent, TenureDemoComponent, SkyPanoramaComponent],
  template: `
    <div #card class="card relative bg-white/80 backdrop-blur-xl border border-white rounded-2xl shadow-sm shadow-slate-200/50 p-4 h-full flex flex-col overflow-hidden">
      <!-- Header -->
      <div class="flex items-center gap-2 mb-2">
        <svg aria-hidden="true" class="w-4 h-4 text-tenure" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
            d="M20 7H4a1 1 0 00-1 1v11a1 1 0 001 1h16a1 1 0 001-1V8a1 1 0 00-1-1zM8 7V5a2 2 0 012-2h4a2 2 0 012 2v2"/>
        </svg>
        <h3 class="text-slate-800 font-bold text-sm">{{ 'tenure.title' | t }}</h3>

        @if (startDate() && !editing()) {
          <button appWriteAction data-edit [attr.aria-label]="'common.edit' | t"
            (click)="startEdit()"
            class="hit-area ml-auto p-1 rounded-md text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            [title]="'common.edit' | t"
          >
            <svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
            </svg>
          </button>
        }
      </div>

      @if (startDate() && !editing()) {
        <!-- Tenure display -->
        @if (tenure(); as t) {
          @if (t.future) {
            <div class="flex-1 flex items-center justify-center text-center text-amber-600 text-sm font-medium px-2">
              {{ 'tenure.future' | t }}
            </div>
          } @else {
            <div class="flex-1 flex flex-col justify-center">
              <!-- Breakdown -->
              <div class="grid grid-cols-3 gap-2 text-center">
                <div>
                  <div class="text-3xl font-extrabold font-mono text-tenure leading-none">{{ t.years }}</div>
                  <div class="text-xs uppercase tracking-wide text-slate-500 mt-1">
                    {{ (t.years === 1 ? 'tenure.yearOne' : 'tenure.years') | t }}
                  </div>
                </div>
                <div>
                  <div class="text-3xl font-extrabold font-mono text-tenure-mid leading-none">{{ t.months }}</div>
                  <div class="text-xs uppercase tracking-wide text-slate-500 mt-1">
                    {{ (t.months === 1 ? 'tenure.monthOne' : 'tenure.months') | t }}
                  </div>
                </div>
                <div>
                  <div class="text-3xl font-extrabold font-mono text-tenure-light leading-none">{{ t.days }}</div>
                  <div class="text-xs uppercase tracking-wide text-slate-500 mt-1">
                    {{ (t.days === 1 ? 'tenure.dayOne' : 'tenure.days') | t }}
                  </div>
                </div>
              </div>

              <!-- Total days + start date -->
              <div class="text-xs text-slate-500 text-center mt-4">
                <span class="font-mono font-medium text-slate-700">{{ t.totalDays | number }}</span>
                {{ 'tenure.totalDays' | t }}
              </div>
              <div class="text-xs text-slate-500 text-center mt-1">
                {{ 'tenure.since' | t }} <span class="font-mono">{{ formattedStart() }}</span>
              </div>
            </div>

            <!-- Everything below the header opens the sky over the whole window
                 (over the card, a mouse only has to be on it). -->
            <button
              type="button"
              data-sky
              class="absolute inset-x-0 bottom-0 top-11 rounded-b-2xl outline-none cursor-zoom-in"
              [attr.aria-label]="'tenure.sky' | t: { count: skyCount(t.years) }"
              aria-haspopup="dialog"
              (click)="openPanorama($event)"
            ></button>
          }
        }
      } @else {
        <!-- Configure start date -->
        <div class="flex-1 flex flex-col justify-center gap-2">
          @if (!startDate()) {
            <p class="text-xs text-slate-500 text-center">{{ 'tenure.prompt' | t }}</p>
          }
          <label for="tenure-start-date" class="text-xs font-medium text-slate-500">{{ 'tenure.startDate' | t }}</label>
          <app-date-field
            inputId="tenure-start-date"
            [value]="draft() || null"
            [max]="todayStr"
            (valueChange)="draft.set($event ?? '')"
          />
          <div class="flex gap-2 mt-1">
            <button appWriteAction
              (click)="save()"
              [disabled]="!draft()"
              class="flex-1 px-3 py-2 rounded-lg bg-tenure text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {{ 'common.save' | t }}
            </button>
            @if (startDate()) {
              <button
                (click)="cancelEdit()"
                class="px-3 py-2 rounded-lg bg-slate-100 text-slate-600 text-sm font-medium hover:bg-slate-200 transition-colors"
              >
                {{ 'common.cancel' | t }}
              </button>
            }
          </div>
        </div>
      }

      <!-- The same card at night, painted by TenureMotion: the figures sit by
           the horizon and leave the sky free. -->
      <div
        #nightLayer
        aria-hidden="true"
        inert
        class="night absolute inset-0 p-4 flex flex-col pointer-events-none"
        style="visibility: hidden"
      >
        <canvas #skyCanvas class="absolute inset-0 w-full h-full"></canvas>
        <div class="flex items-center gap-2">
          <span data-label data-fly="title" class="flex items-center gap-2">
            <svg class="soft w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M20 7H4a1 1 0 00-1 1v11a1 1 0 001 1h16a1 1 0 001-1V8a1 1 0 00-1-1zM8 7V5a2 2 0 012-2h4a2 2 0 012 2v2"/>
            </svg>
            <span class="font-bold text-sm">{{ 'tenure.title' | t }}</span>
          </span>
          <span data-label data-edit-copy class="soft ml-auto p-1 rounded-md">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
            </svg>
          </span>
        </div>
        <div data-stage class="flex-1 min-h-0"></div>
        @if (tenure(); as t) {
          <!-- Sizes in em: the panorama shows this same block, larger. -->
          <div data-fly="data" class="w-fit max-w-full mx-auto mt-1 text-[12px] leading-none text-center">
            <div class="flex justify-center items-baseline gap-[0.667em] font-mono text-[1.5em] font-extrabold">
              <span>{{ t.years }}<span class="soft ml-[0.33em] font-sans text-[0.667em] font-medium">{{ (t.years === 1 ? 'tenure.yearOne' : 'tenure.years') | t }}</span></span>
              <span>{{ t.months }}<span class="soft ml-[0.33em] font-sans text-[0.667em] font-medium">{{ (t.months === 1 ? 'tenure.monthOne' : 'tenure.months') | t }}</span></span>
              <span>{{ t.days }}<span class="soft ml-[0.33em] font-sans text-[0.667em] font-medium">{{ (t.days === 1 ? 'tenure.dayOne' : 'tenure.days') | t }}</span></span>
            </div>
            <div class="soft mt-[0.5em] leading-[1.35] truncate">
              @if (pointed(); as p) {
                <span class="font-bold text-white">{{ 'sky.' + p.id | t }}</span> · {{ p.period }}
                @if (p.months !== null) { · {{ 'tenure.skyMonths' | t: { done: p.months } }} }
              } @else {
                {{ t.totalDays | number }} {{ 'tenure.totalDays' | t }}
              }
            </div>
          </div>
        }
      </div>
    </div>

    @if (panorama(); as event) {
      @if (tenure(); as t) {
        <app-sky-panorama
          [event]="event"
          [origin]="motion()!"
          [state]="skyState()!"
          [tenure]="t"
          [years]="skyYears()"
          (closed)="panorama.set(null)"
        />
      }
    }

    @if (demo) {
      <app-tenure-demo (pick)="tryYears($event)" />
    }

    @if (celebration(); as m) {
      @defer (on immediate) {
        <app-tenure-celebration-modal (animate.enter)="modalEnter($event)" (animate.leave)="modalLeave($event)" [milestone]="m" (close)="celebration.set(null)" />
      }
    }
  `,
  styleUrl: './company-tenure.css',
})
export class CompanyTenureComponent implements OnInit, OnDestroy {
  protected readonly modalEnter = modalEnter;
  protected readonly modalLeave = modalLeave;
  private settings = inject(SettingsService);
  private celebrations = inject(TenureCelebrationService);

  protected readonly skyCount = skyCount;
  protected readonly demo = TENURE_DEMO;
  /** Start date being tried from the test button; never saved. */
  private readonly demoStart = signal<string | null>(null);

  readonly startDate = computed(() => this.demoStart() ?? this.settings.companyStartDate());
  readonly editing = signal(false);
  readonly draft = signal(this.settings.companyStartDate());
  readonly celebration = signal<TenureMilestone | null>(null);

  private zone = inject(NgZone);
  private card = viewChild.required<ElementRef<HTMLElement>>('card');
  private nightLayer = viewChild.required<ElementRef<HTMLElement>>('nightLayer');
  private skyCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('skyCanvas');
  protected readonly motion = signal<TenureMotion | null>(null);
  /** The click that opened the sky over the whole window, while it is there. */
  readonly panorama = signal<MouseEvent | null>(null);
  /** Index of the constellation under the pointer, or -1. */
  private readonly pointedIndex = signal(-1);

  /** Name and dates of every constellation, oldest year first. */
  protected readonly skyYears = computed<SkyYear[]>(() => {
    const tenure = this.tenure();
    const start = this.parseDate(this.startDate());
    if (!tenure || !start) return [];
    return CONSTELLATIONS.slice(0, skyCount(tenure.years)).map(({ id }, i) => {
      const from = start.getFullYear() + i;
      return {
        id,
        period: `${from}–${String(from + 1).slice(-2)}`,
        months: i === tenure.years ? tenure.months : null,
      };
    });
  });

  /** The constellation under the pointer. */
  readonly pointed = computed(() => this.skyYears()[this.pointedIndex()] ?? null);

  /** What the sky draws, or null when there is nothing to show. */
  protected readonly skyState = computed(() => {
    const tenure = this.tenure();
    if (!tenure || tenure.future || this.editing()) return null;
    return { years: tenure.years, current: (tenure.months + tenure.days / 31) / 12 };
  });

  /** Ticks once per minute so the counter rolls over without a heavy interval. */
  private readonly now = signal(this.startOfMinute());
  private timer = setInterval(() => this.now.set(this.startOfMinute()), 60_000);

  readonly todayStr = this.toDateInputValue(new Date());

  readonly tenure = computed<Tenure | null>(() => {
    const raw = this.startDate();
    if (!raw) return null;
    const start = this.parseDate(raw);
    if (!start) return null;

    const now = new Date(this.now());
    if (start.getTime() > now.getTime()) {
      return { years: 0, months: 0, days: 0, totalDays: 0, future: true };
    }

    let years = now.getFullYear() - start.getFullYear();
    let months = now.getMonth() - start.getMonth();
    let days = now.getDate() - start.getDate();

    if (days < 0) {
      months--;
      // Number of days in the month preceding `now`.
      const daysInPrevMonth = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
      days += daysInPrevMonth;
    }
    if (months < 0) {
      years--;
      months += 12;
    }

    const startMidnight = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const totalDays = Math.floor((nowMidnight.getTime() - startMidnight.getTime()) / 86_400_000);

    return { years, months, days, totalDays, future: false };
  });

  readonly formattedStart = computed(() => {
    const start = this.parseDate(this.startDate());
    return start ? start.toLocaleDateString() : '';
  });

  constructor() {
    afterNextRender(() => {
      this.zone.runOutsideAngular(() =>
        this.motion.set(
          new TenureMotion(
            this.card().nativeElement,
            this.nightLayer().nativeElement,
            this.skyCanvas().nativeElement,
            { onFocus: (i) => this.pointedIndex.set(i) },
          ),
        ),
      );
    });
    effect(() => {
      const motion = this.motion();
      const state = this.skyState();
      if (motion) this.zone.runOutsideAngular(() => motion.update(state));
    });
  }

  openPanorama(event: MouseEvent): void {
    if (this.motion() && this.skyState()) this.panorama.set(event);
  }

  /** Test button: live as if today were that anniversary, and celebrate it. */
  protected tryYears(years: TenureDemoYears): void {
    this.panorama.set(null);
    if (years === null) {
      this.demoStart.set(null);
      this.celebration.set(null);
      return;
    }
    const today = new Date();
    this.demoStart.set(
      this.toDateInputValue(new Date(today.getFullYear() - years, today.getMonth(), today.getDate())),
    );
    this.celebration.set({ key: `${years}y`, kind: 'years', value: years });
  }

  startEdit(): void {
    this.draft.set(this.startDate());
    this.editing.set(true);
  }

  cancelEdit(): void {
    this.editing.set(false);
  }

  save(): void {
    if (!this.draft()) return;
    this.demoStart.set(null);
    this.settings.setCompanyStartDate(this.draft());
    this.editing.set(false);
    this.checkCelebration();
  }

  ngOnInit(): void {
    this.checkCelebration();
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
    this.motion()?.destroy();
  }

  private checkCelebration(): void {
    const pending = this.celebrations.checkPending(this.startDate());
    if (pending) this.celebration.set(pending);
  }

  private parseDate(raw: string): Date | null {
    if (!raw) return null;
    const [y, m, d] = raw.split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  private toDateInputValue(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private startOfMinute(): number {
    const d = new Date();
    d.setSeconds(0, 0);
    return d.getTime();
  }
}
