import type { AnimationCallbackEvent } from '@angular/core';
import { gsap } from 'gsap';

/**
 * Entrance and exit of every modal, bound on the node Angular adds and removes
 * (the @if root, or the component host in the parent template):
 *
 *   <div (animate.enter)="modalEnter($event)" (animate.leave)="modalLeave($event)">
 *
 * Inside it, `.tt-backdrop` fades and `.tt-modal` rises into place with a small
 * overshoot; `.tt-celebrate` overshoots more. Leaving is quicker and calmer.
 * Keyboard actions never animate, and reduced motion only fades.
 */

let fromKeyboard = false;
if (typeof window !== 'undefined') {
  addEventListener('keydown', () => (fromKeyboard = true), true);
  addEventListener('pointerdown', () => (fromKeyboard = false), true);
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function parts(node: HTMLElement): { backdrop: HTMLElement | null; card: HTMLElement | null } {
  const find = (name: string) =>
    node.classList.contains(name) ? node : node.querySelector<HTMLElement>(`.${name}`);
  return { backdrop: find('tt-backdrop'), card: find('tt-modal') };
}

export function modalEnter(event: AnimationCallbackEvent): void {
  const { backdrop, card } = parts(event.target as HTMLElement);
  // `data-settled` tells appEnter that nothing above it is moving any more.
  const done = () => {
    card?.setAttribute('data-settled', '');
    event.animationComplete();
  };
  if (fromKeyboard || !card) return done();

  const timeline = gsap.timeline({ onComplete: done });
  if (backdrop) {
    // Opacity only: when the backdrop wraps the card, this fades both.
    timeline.from(backdrop, { opacity: 0, duration: 0.2, ease: 'power2.out', clearProps: 'opacity' }, 0);
  }
  if (reduced()) {
    timeline.from(card, { opacity: 0, duration: 0.15, ease: 'power1.out', clearProps: 'opacity' }, 0);
    return;
  }
  const overshoot = card.classList.contains('tt-celebrate') ? 2.6 : 1.6;
  timeline
    .from(card, { opacity: 0, duration: 0.18, ease: 'power2.out', clearProps: 'opacity' }, 0)
    .from(
      card,
      { scale: 0.94, y: 16, duration: 0.36, ease: `back.out(${overshoot})`, clearProps: 'transform' },
      0,
    );
}

export function modalLeave(event: AnimationCallbackEvent): void {
  const node = event.target as HTMLElement;
  const { backdrop, card } = parts(node);
  if (fromKeyboard || !card) return event.animationComplete();

  // Nothing on a closing modal takes clicks: they reach the page behind it.
  node.inert = true;
  if (backdrop) backdrop.style.pointerEvents = 'none';
  card.style.pointerEvents = 'none';

  // `to` starts from the current values, so closing mid-entrance never jumps.
  gsap.killTweensOf([card, backdrop].filter(Boolean));
  const timeline = gsap.timeline({ onComplete: () => event.animationComplete() });
  const fade = { opacity: 0, duration: 0.18, ease: 'power2.out' };
  if (backdrop) timeline.to(backdrop, fade, 0);
  timeline.to(card, reduced() ? fade : { ...fade, scale: 0.96, y: 10, ease: 'power3.out' }, 0);
}
