// src/app/components/tenure-celebration-modal/tenure-celebration-modal.ts
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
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
import { TranslationService } from '../../i18n';
import { TenureMilestone } from '../../services/tenure-celebration.service';
import { ModalA11yDirective } from '../../shared/modal-a11y.directive';
import { constellationOfYear } from '../../shared/sky/constellations';
import { CelebrationMotion } from './celebration-motion';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-tenure-celebration-modal',
  standalone: true,
  imports: [TranslatePipe, ModalA11yDirective],
  template: `
    <div #root class="fixed inset-0 z-50 flex items-center justify-center p-4">
      <!-- Backdrop: the sky of every past year -->
      <div class="night tt-backdrop absolute inset-0" aria-hidden="true" (click)="close.emit()">
        <canvas #backdrop class="absolute inset-0 w-full h-full"></canvas>
      </div>

      <!-- Card -->
      <div
        appModal
        labelledBy="tenure-celebration-title"
        class="tt-modal tt-celebrate relative z-10 bg-white rounded-2xl shadow-xl border border-slate-200/60 w-[min(90vw,420px)] max-h-full overflow-y-auto text-center outline-none"
      >
        <!-- This year's constellation -->
        <div class="night relative h-56 rounded-t-2xl overflow-hidden" aria-hidden="true">
          <canvas #stage class="absolute inset-0 w-full h-full"></canvas>
        </div>

        <div class="px-7 pt-5 pb-7">
          <h2 id="tenure-celebration-title" class="text-2xl font-extrabold text-slate-800">{{ 'celebrate.title' | t }}</h2>

          <!-- Milestone figure -->
          <div data-figure class="mt-3 flex items-end justify-center gap-2">
            <span class="text-6xl font-extrabold font-mono text-tenure leading-none">{{ milestone().value }}</span>
            <span class="text-sm uppercase tracking-wide text-slate-500 mb-1.5">{{ unitKey() | t }}</span>
          </div>

          <p class="mt-3 text-sm font-medium text-slate-700">{{ subtitle() }}</p>
          <p data-reveal class="mt-1 text-sm font-medium text-tenure">
            {{ 'celebrate.constellation' | t: { name: ('sky.' + constellation().id | t) } }}
          </p>
          <p class="mt-2 text-xs text-slate-500">{{ 'celebrate.message' | t }}</p>

          <button
            type="button"
            data-autofocus
            (click)="close.emit()"
            class="mt-5 w-full px-4 py-2.5 rounded-xl bg-tenure text-sm font-semibold transition-colors"
          >
            {{ 'celebrate.button' | t }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: `
    .night { background: linear-gradient(#070b22, #15123f 60%, #33205f); }
  `,
})
export class TenureCelebrationModalComponent implements OnDestroy {
  private translation = inject(TranslationService);
  private zone = inject(NgZone);

  readonly milestone = input.required<TenureMilestone>();
  readonly close = output<void>();

  private root = viewChild.required<ElementRef<HTMLElement>>('root');
  private backdrop = viewChild.required<ElementRef<HTMLCanvasElement>>('backdrop');
  private stage = viewChild.required<ElementRef<HTMLCanvasElement>>('stage');
  private motion = signal<CelebrationMotion | null>(null);

  /** Year being celebrated; six months are half of the first one. */
  private readonly year = computed(() => (this.milestone().kind === 'months' ? 1 : this.milestone().value));
  readonly constellation = computed(() => constellationOfYear(this.year()));

  readonly unitKey = computed(() => {
    const m = this.milestone();
    if (m.kind === 'months') return m.value === 1 ? 'tenure.monthOne' : 'tenure.months';
    return m.value === 1 ? 'tenure.yearOne' : 'tenure.years';
  });

  readonly subtitle = computed(() => {
    this.translation.language(); // re-evaluate on language change
    const m = this.milestone();
    if (m.key === '6m') return this.translation.t('celebrate.sub.6m');
    if (m.key === '1y') return this.translation.t('celebrate.sub.1y');
    return this.translation.t('celebrate.sub.years', { years: m.value });
  });

  constructor() {
    afterNextRender(() =>
      this.zone.runOutsideAngular(() =>
        this.motion.set(
          new CelebrationMotion(
            this.root().nativeElement,
            this.backdrop().nativeElement,
            this.stage().nativeElement,
          ),
        ),
      ),
    );
    effect(() => {
      const motion = this.motion();
      const m = this.milestone();
      const year = this.year();
      if (!motion) return;
      this.zone.runOutsideAngular(() => motion.play(year, m.kind === 'months' ? m.value / 12 : 1));
    });
  }

  @HostListener('document:keydown.escape')
  onEsc(): void {
    this.close.emit();
  }

  ngOnDestroy(): void {
    this.motion()?.destroy();
  }
}
