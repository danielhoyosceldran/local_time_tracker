import { DecimalPipe } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  computed,
  HostListener,
  inject,
  input,
  NgZone,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { ModalA11yDirective } from '../../shared/modal-a11y.directive';
import type { ConstellationId } from '../../shared/sky/constellations';
import { PanoramaMotion } from './panorama-motion';
import type { TenureMotion, TenureState } from './tenure-motion';

export interface SkyYear {
  id: ConstellationId;
  /** "2023–24" */
  period: string;
  /** Months done, only for the year in progress. */
  months: number | null;
}

/**
 * The sky of the seniority card over the whole window, with the name of every
 * constellation. Any click closes it, and so do Escape and the cross.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-sky-panorama',
  standalone: true,
  imports: [DecimalPipe, TranslatePipe, ModalA11yDirective],
  template: `
    <div #root appModal labelledBy="sky-panorama-title"
      class="fixed inset-0 z-50 overflow-hidden text-white outline-none cursor-zoom-out select-none"
      (click)="toggle($event)"
    >
      <h2 id="sky-panorama-title" class="sr-only">{{ 'tenure.sky' | t: { count: years().length } }}</h2>
      <div data-backdrop aria-hidden="true" class="absolute inset-0 origin-top-left" style="background: var(--tt-night)"></div>
      <canvas #canvas aria-hidden="true" class="absolute inset-0 w-full h-full"></canvas>

      <ul data-names class="absolute inset-0 pointer-events-none">
        @for (year of years(); track year.id; let i = $index) {
          <li class="absolute left-0 top-0 text-center leading-tight text-[10px] sm:text-xs">
            <span class="block truncate font-semibold transition-colors duration-150"
              [class]="focus() === i ? 'text-white' : 'text-violet-200'">{{ 'sky.' + year.id | t }}</span>
            <span class="block truncate text-violet-300 text-[9px] sm:text-[11px]">
              @if (year.months !== null) { {{ 'tenure.skyMonths' | t: { done: year.months } }} } @else { {{ year.period }} }
            </span>
          </li>
        }
      </ul>

      <!-- Copies of the title and figures of the card: they fly out of it. -->
      <div data-fly="title" aria-hidden="true" class="absolute left-5 top-5 flex items-center gap-3">
        <svg class="w-6 h-6 text-violet-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
            d="M20 7H4a1 1 0 00-1 1v11a1 1 0 001 1h16a1 1 0 001-1V8a1 1 0 00-1-1zM8 7V5a2 2 0 012-2h4a2 2 0 012 2v2"/>
        </svg>
        <span class="font-bold text-[21px] leading-[30px]">{{ 'tenure.title' | t }}</span>
      </div>

      @let t = tenure();
      <div class="absolute inset-x-0 bottom-6 sm:bottom-8 flex justify-center pointer-events-none">
        <div data-fly="data" class="text-[16px] sm:text-[21px] leading-none text-center">
          <div class="flex justify-center items-baseline gap-[0.667em] font-mono text-[1.5em] font-extrabold">
            <span>{{ t.years }}<span class="text-violet-200 ml-[0.33em] font-sans text-[0.667em] font-medium">{{ (t.years === 1 ? 'tenure.yearOne' : 'tenure.years') | t }}</span></span>
            <span>{{ t.months }}<span class="text-violet-200 ml-[0.33em] font-sans text-[0.667em] font-medium">{{ (t.months === 1 ? 'tenure.monthOne' : 'tenure.months') | t }}</span></span>
            <span>{{ t.days }}<span class="text-violet-200 ml-[0.33em] font-sans text-[0.667em] font-medium">{{ (t.days === 1 ? 'tenure.dayOne' : 'tenure.days') | t }}</span></span>
          </div>
          <div class="text-violet-200 mt-[0.5em] leading-[1.35] whitespace-nowrap">
            @if (pointed(); as p) {
              <span class="font-bold text-white">{{ 'sky.' + p.id | t }}</span> · {{ p.period }}
            } @else {
              {{ t.totalDays | number }} {{ 'tenure.totalDays' | t }}
            }
          </div>
        </div>
      </div>

      <button type="button" data-autofocus [attr.aria-label]="'common.close' | t"
        class="absolute right-4 top-4 w-11 h-11 rounded-full flex items-center justify-center text-violet-100 hover:bg-white/10 hover:text-white transition active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <svg aria-hidden="true" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  `,
})
export class SkyPanoramaComponent implements OnDestroy {
  private zone = inject(NgZone);

  /** The click that opened it: where from, and whether it was the keyboard. */
  readonly event = input.required<MouseEvent>();
  /** Motion of the card it grows out of. */
  readonly origin = input.required<TenureMotion>();
  readonly state = input.required<TenureState>();
  readonly tenure = input.required<{ years: number; months: number; days: number; totalDays: number }>();
  readonly years = input.required<SkyYear[]>();
  readonly closed = output<void>();

  private root = viewChild.required<ElementRef<HTMLElement>>('root');
  private canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private motion = signal<PanoramaMotion | null>(null);
  protected readonly focus = signal(-1);
  protected readonly pointed = computed(() => this.years()[this.focus()] ?? null);

  constructor() {
    afterNextRender(() =>
      this.zone.runOutsideAngular(() =>
        this.motion.set(
          new PanoramaMotion(
            this.root().nativeElement,
            this.canvas().nativeElement,
            this.origin(),
            this.state(),
            this.event(),
            { onFocus: (i) => this.focus.set(i), onClosed: () => this.closed.emit() },
          ),
        ),
      ),
    );
    effect(() => {
      const state = this.state();
      this.zone.runOutsideAngular(() => this.motion()?.update(state));
    });
  }

  /** Any click closes; one while it is closing opens it again. */
  protected toggle(event: MouseEvent): void {
    this.zone.runOutsideAngular(() => {
      const motion = this.motion();
      if (motion?.opened) motion.close(event.detail === 0);
      else motion?.reopen();
    });
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.zone.runOutsideAngular(() => this.motion()?.close(true));
  }

  ngOnDestroy(): void {
    this.motion()?.destroy();
    // Removed from outside (test button): do not leave the card on hold.
    this.origin().release(null);
  }
}
