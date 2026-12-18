import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input, output } from '@angular/core';

const GAP = 4;
const MARGIN = 8;

/**
 * Places a top-layer popover against its anchor: below it, aligned to its
 * left edge, flipped above when there is more room there, and kept inside the
 * viewport. The popover grows out of the side it is attached to.
 */
export function placeFloating(popover: HTMLElement, anchor: HTMLElement): void {
  const a = anchor.getBoundingClientRect();
  const p = popover.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;

  const below = vh - a.bottom - GAP - MARGIN;
  const above = a.top - GAP - MARGIN;
  const flip = p.height > below && above > below;

  const top = flip ? Math.max(MARGIN, a.top - GAP - p.height) : Math.min(a.bottom + GAP, vh - MARGIN - p.height);
  const left = Math.min(Math.max(MARGIN, a.left), Math.max(MARGIN, vw - MARGIN - p.width));

  popover.style.top = `${Math.round(top)}px`;
  popover.style.left = `${Math.round(left)}px`;
  popover.style.transformOrigin = `${flip ? 'bottom' : 'top'} left`;
}

/**
 * Put on a `popover="manual"` element rendered inside an `@if`: shows it in
 * the top layer (so no card, scroll area or modal clips it), keeps it against
 * `anchor` while the page scrolls or resizes, and tells the owner when it is
 * on screen so the owner can move focus into it.
 */
@Directive({
  selector: '[appFloating]',
  standalone: true,
  host: { class: 'tt-floating' },
})
export class FloatingDirective {
  readonly anchor = input.required<HTMLElement>({ alias: 'appFloating' });
  readonly shown = output<HTMLElement>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    const place = () => placeFloating(this.el, this.anchor());
    afterNextRender(() => {
      this.el.showPopover();
      place();
      this.shown.emit(this.el);
    });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    });
  }
}
