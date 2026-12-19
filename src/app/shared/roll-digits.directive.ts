import { Directive, ElementRef, effect, inject, input, output, untracked } from '@angular/core';
import { EASE_OUT, prefersReducedMotion } from './enter-motion.directive';

/**
 * Renders a clock-like string ("01:23:45") one span per character.
 *
 *   <div [appRollDigits]="time" [roll]="justStarted()" tick="up" (rolled)="…"></div>
 *
 * `roll`: the first time the text is non-empty while it is true, the digits
 * spin in like an odometer. Each one starts empty, races through a strip of
 * numbers inside its own slot and settles on its value; the columns on the
 * right travel further in the same time, so they spin faster, like gears. The
 * whole number settles from 0.96 and the separators fade in behind. It plays at
 * most once per element.
 *
 * `tick`: every later change swaps only the digits that changed with a short,
 * small slide + fade (no blur, no clip, no stagger): it runs every second, so
 * it stays quiet. 'up' for a counter that counts up (the new digit rises from
 * below), 'down' for a countdown (it drops from above). Without `tick`, later
 * changes swap the characters with no motion.
 *
 * Only call for the roll after a pointer action on the control itself:
 * keyboard shortcuts and changes from another tab or device stay instant.
 */
@Directive({
  selector: '[appRollDigits]',
  standalone: true,
})
export class RollDigitsDirective {
  readonly appRollDigits = input<string | null>('');
  /** Roll in on the first non-empty text. */
  readonly roll = input(false);
  /** Animate each change of a digit (see above). */
  readonly tick = input<'up' | 'down' | null>(null);
  /** Emitted once, right after the roll starts. */
  readonly rolled = output<void>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private chars: HTMLSpanElement[] = [];
  private played = false;
  /** Running roll animations; while any is alive the slots hold strips. */
  private rollAnims: Animation[] = [];
  /** Latest text, applied when the roll ends if it changed meanwhile. */
  private text = '';

  constructor() {
    effect(() => {
      const text = this.appRollDigits() ?? '';
      const roll = this.roll();
      untracked(() => this.render(text, roll));
    });
  }

  private get rolling(): boolean {
    return this.rollAnims.length > 0;
  }

  private render(text: string, roll: boolean): void {
    this.text = text;
    if (text.length !== this.chars.length) {
      this.cancelRoll();
      this.chars = Array.from(text, ch => {
        const span = document.createElement('span');
        span.style.display = 'inline-block';
        span.textContent = ch;
        return span;
      });
      this.el.replaceChildren(...this.chars);
    } else if (!this.rolling) {
      this.swap(text, this.tick());
    }
    // While rolling, the strips keep spinning towards the first value; the
    // latest text lands when they finish.

    if (!text || !roll || this.played) return;
    this.played = true;
    this.play();
    this.rolled.emit();
  }

  private swap(text: string, tick: 'up' | 'down' | null): void {
    this.chars.forEach((span, i) => {
      if (span.textContent === text[i]) return;
      span.textContent = text[i];
      if (tick && /\d/.test(text[i])) this.tickDigit(span, tick);
    });
  }

  private play(): void {
    if (typeof this.el.animate !== 'function') return;

    if (prefersReducedMotion()) {
      this.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: EASE_OUT });
      return;
    }

    // One-shot, right after a click: the delight budget, so longer than UI motion.
    const DURATION = 700;
    const STAGGER = 30;
    const anims: Animation[] = [];

    anims.push(
      this.el.animate([{ transform: 'scale(0.96)' }, { transform: 'none' }], {
        duration: DURATION + STAGGER * this.chars.length,
        easing: EASE_OUT,
      }),
    );

    let digitIndex = 0;
    this.chars.forEach((span, i) => {
      const ch = span.textContent ?? '';
      const delay = i * STAGGER;
      if (!/\d/.test(ch)) {
        anims.push(
          span.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: DURATION / 2,
            delay: delay + DURATION / 4,
            easing: EASE_OUT,
            fill: 'backwards',
          }),
        );
        return;
      }

      // Empty line, then the numbers counting up to the value.
      const spins = 3 + digitIndex++;
      const target = Number(ch);
      const lines = ['\u00a0'];
      for (let k = spins - 1; k >= 0; k--) lines.push(String((target - k + 10) % 10));

      const strip = document.createElement('span');
      strip.style.cssText = 'position:absolute;left:0;right:0;top:0;display:flex;flex-direction:column;text-align:center';
      for (const line of lines) {
        const item = document.createElement('span');
        item.textContent = line;
        strip.appendChild(item);
      }
      const ghost = document.createElement('span');
      ghost.style.visibility = 'hidden';
      ghost.textContent = ch;

      // The slot keeps the digit's own box (and baseline) and clips the strip.
      // Paint containment, not clip-path: a clip-path hides the strip but it
      // still counts as overflow, so the card would show a scrollbar mid-roll.
      // The padding/negative margin pair gives the glyph room at the sides
      // without moving anything.
      Object.assign(span.style, { position: 'relative', contain: 'paint', padding: '0 0.2em', margin: '0 -0.2em' });
      span.replaceChildren(ghost, strip);

      const end = `translateY(-${((lines.length - 1) / lines.length) * 100}%)`;
      anims.push(
        strip.animate([{ transform: 'none' }, { transform: end }], {
          duration: DURATION,
          delay,
          easing: EASE_OUT,
          fill: 'both',
        }),
      );
    });

    this.rollAnims = anims;
    Promise.all(anims.map(a => a.finished)).then(
      () => this.endRoll(),
      () => {},
    );
  }

  /** Puts plain characters back in the slots and lands any tick that arrived. */
  private endRoll(): void {
    if (!this.rolling) return;
    this.rollAnims = [];
    const shown = this.chars.map(span => {
      const digit = span.querySelector('span[style*="hidden"]')?.textContent;
      Object.assign(span.style, { position: '', contain: '', padding: '', margin: '' });
      span.getAnimations().forEach(a => a.cancel());
      span.textContent = digit ?? span.textContent;
      return span.textContent;
    });
    if (shown.join('') !== this.text) this.swap(this.text, this.tick());
  }

  private cancelRoll(): void {
    const anims = this.rollAnims;
    this.rollAnims = [];
    anims.forEach(a => a.cancel());
  }

  private tickDigit(span: HTMLSpanElement, dir: 'up' | 'down'): void {
    if (typeof span.animate !== 'function') return;
    const frames: Keyframe[] = prefersReducedMotion()
      ? [{ opacity: 0.4 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: `translateY(${dir === 'up' ? '30%' : '-30%'})` },
          { opacity: 1, transform: 'none' },
        ];
    span.animate(frames, { duration: 180, easing: EASE_OUT });
  }
}
