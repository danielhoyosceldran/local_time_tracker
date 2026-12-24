import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';

export interface TooltipContent {
  title: string;
  rows: { color: string; text: string }[];
}

/** Between the edge of the bar and the tip of the arrow; the boil spatters under it. */
const MARGIN = 10;
/** Closest it gets to the sides of the window. */
const SIDE = 8;

/**
 * The data of a bar, standing over it. A popover, because the bars reach the top
 * of a short chart: it has to come out of the canvas and of its card.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-chart-tooltip',
  standalone: true,
  template: `
    <div #tip popover="manual" role="tooltip"
      class="tip px-2.5 py-1.5 rounded-lg shadow-lg text-xs whitespace-nowrap pointer-events-none">
      <div class="font-semibold">{{ content().title }}</div>
      @for (row of content().rows; track $index) {
        <div class="flex items-center gap-1.5 mt-0.5 tabular-nums">
          <span class="w-2.5 h-2.5 rounded-sm" [style.background]="row.color"></span>{{ row.text }}
        </div>
      }
    </div>
  `,
  styles: [`
    .tip {
      position: fixed;
      inset: 0 auto auto 0;
      margin: 0;
      border: 0;
      overflow: visible;
      background: var(--tt-chart-tooltip-bg);
      color: var(--tt-chart-tooltip-text);
      opacity: 0;
      transition: opacity 100ms var(--ease-out), transform 150ms var(--ease-out),
        display 100ms allow-discrete, overlay 100ms allow-discrete;
    }
    .tip:popover-open {
      opacity: 1;
      @starting-style { opacity: 0; }
    }
    .tip::after {
      content: '';
      position: absolute;
      top: 100%;
      left: calc(50% + var(--arrow, 0px));
      margin-left: -5px;
      border: 5px solid transparent;
      border-bottom-width: 0;
      border-top-color: var(--tt-chart-tooltip-bg);
    }
    @media (prefers-reduced-motion: reduce) {
      .tip { transition-property: opacity, display, overlay; }
    }
  `],
})
export class ChartTooltipComponent {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly tip = viewChild.required<ElementRef<HTMLElement>>('tip');
  protected readonly content = signal<TooltipContent>({ title: '', rows: [] });

  constructor() {
    // It is fixed to the window: scrolling would leave it behind.
    const onScroll = () => this.hide();
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    inject(DestroyRef).onDestroy(() => window.removeEventListener('scroll', onScroll, { capture: true }));
  }

  /** `x` and `y` are the middle of the top edge of the bar, in px of the window. */
  show(content: TooltipContent, x: number, y: number): void {
    const tip = this.tip().nativeElement;
    this.content.set(content);
    // Rendered now, to measure it.
    this.cdr.detectChanges();
    if (!tip.matches(':popover-open')) tip.showPopover();
    const { offsetWidth: width, offsetHeight: height } = tip;
    const left = Math.max(SIDE, Math.min(innerWidth - SIDE - width, x - width / 2));
    const top = Math.max(SIDE, y - MARGIN - 5 - height);
    tip.style.setProperty('--arrow', `${x - left - width / 2}px`);
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  hide(): void {
    const tip = this.tip().nativeElement;
    if (tip.matches(':popover-open')) tip.hidePopover();
  }
}
