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
