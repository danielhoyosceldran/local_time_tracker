import { EASE_IN_OUT, prefersReducedMotion } from './enter-motion.directive';

/**
 * Shared-element flight for a piece of text that leaves one place and lands in
 * another (the running timer's total dropping into "recorded"): take a
 * snapshot before the source is removed, then fly a copy to the target once it
 * is rendered. The copy is fixed to the viewport, moves with transform only and
 * fades its colour into the target's, so the swap at the end is invisible.
 */
export interface TextSnapshot {
  clone: HTMLElement;
  rect: DOMRect;
  fontSize: number;
  color: string;
}

/** Null when there is nothing to fly or motion is reduced. */
export function snapshotText(el: HTMLElement | undefined | null): TextSnapshot | null {
  if (!el || typeof el.animate !== 'function' || prefersReducedMotion()) return null;
  const style = getComputedStyle(el);
  return {
    clone: el.cloneNode(true) as HTMLElement,
    rect: el.getBoundingClientRect(),
    fontSize: parseFloat(style.fontSize),
    color: style.color,
  };
}

/**
 * Flies the snapshot onto `target`. Returns the flight (or null when it
 * could not run); the copy removes itself when the flight ends or is cancelled.
 */
export function flyText(from: TextSnapshot, target: HTMLElement, duration = 520): Animation | null {
  const to = target.getBoundingClientRect();
  if (!to.width || !from.rect.width) return null;
  const style = getComputedStyle(target);
  const scale = parseFloat(style.fontSize) / from.fontSize;
  const dx = to.left + to.width / 2 - (from.rect.left + from.rect.width / 2);
  const dy = to.top + to.height / 2 - (from.rect.top + from.rect.height / 2);

  const { clone, rect } = from;
  clone.removeAttribute('id');
  // Colour utilities can be !important (dark theme in styles.css), which would
  // beat the animated colour: drop them and carry the colour inline.
  [...clone.classList].filter(c => /^text-[a-z]+-\d{2,3}$/.test(c)).forEach(c => clone.classList.remove(c));
  clone.style.color = from.color;
  clone.setAttribute('aria-hidden', 'true');
  Object.assign(clone.style, {
    position: 'fixed',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: '0',
    pointerEvents: 'none',
    zIndex: '60',
    transformOrigin: 'center',
    whiteSpace: 'nowrap',
  });
  document.body.appendChild(clone);

  const flight = clone.animate(
    [
      { transform: 'none', color: from.color },
      { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, color: style.color },
    ],
    { duration, easing: EASE_IN_OUT, fill: 'forwards' },
  );
  const remove = () => clone.remove();
  flight.onfinish = remove;
  flight.oncancel = remove;
  return flight;
}
