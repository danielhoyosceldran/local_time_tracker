import { Directive, ElementRef, effect, inject, input, output, untracked } from '@angular/core';
import { EASE_OUT, prefersReducedMotion } from './enter-motion.directive';

/**
 * Renders a clock-like string ("01:23:45") one span per character and, when
 * asked, rolls the digits in one after another, each rising out of its own
 * slot like a mechanical counter. Separators only fade, so the eye follows the
 * numbers.
 *
 *   <div [appRollDigits]="time" [roll]="justStarted()" (rolled)="…"></div>
 *
 * The roll plays at most once per element, the first time the text is
 * non-empty while `roll` is true.
 *
 * With `tick` set, every later change swaps only the digits that changed with a
 * short, small slide + fade (no blur, no clip, no stagger): it runs every
 * second, so it stays quiet. 'up' for a counter that counts up (the new digit
 * rises from below), 'down' for a countdown (it drops from above). Without
 * `tick`, later changes swap the characters with no motion.
 *
 * Only call for it after a pointer action on the control itself: keyboard
 * shortcuts and changes from another tab or device stay instant.
 */
@Directive({
  selector: '[appRollDigits]',
  standalone: true,
})
export class RollDigitsDirective {
  readonly appRollDigits = input<string | null>('');
  /** Roll in on the first non-empty text. */
  readonly roll = input(false);
  /** 'below': digits rise into place (start). 'above': they drop in (a recorded total). */
  readonly rollFrom = input<'below' | 'above'>('below');
  /** Animate each change of a digit (see above). */
  readonly tick = input<'up' | 'down' | null>(null);
  /** Emitted once, right after the roll starts. */
  readonly rolled = output<void>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private chars: HTMLSpanElement[] = [];
  private played = false;
  /** True while the entry roll plays, so a tick doesn't cut into it. */
  private rolling = false;

  constructor() {
    effect(() => {
      const text = this.appRollDigits() ?? '';
      const roll = this.roll();
      untracked(() => this.render(text, roll));
    });
  }

  private render(text: string, roll: boolean): void {
    if (text.length !== this.chars.length) {
      this.chars = Array.from(text, ch => {
        const span = document.createElement('span');
        span.style.display = 'inline-block';
        span.textContent = ch;
        return span;
      });
      this.el.replaceChildren(...this.chars);
    } else {
      const tick = this.tick();
      this.chars.forEach((span, i) => {
        if (span.textContent === text[i]) return;
        span.textContent = text[i];
        if (tick && !this.rolling && /\d/.test(text[i])) this.tickDigit(span, tick);
      });
    }

    if (!text || !roll || this.played) return;
    this.played = true;
    this.play();
    this.rolled.emit();
  }

  private play(): void {
    if (typeof this.el.animate !== 'function') return;
    const reduced = prefersReducedMotion();
    const offset = this.rollFrom() === 'below' ? '70%' : '-70%';
    const STAGGER = 35;
    const DURATION = 280;

    // Clip to the line box so each digit comes out of its own slot; only while
    // rolling, so no glyph is ever cut at rest.
    if (!reduced) this.el.style.clipPath = 'inset(0 -0.5em)';

    let last: Animation | null = null;
    this.chars.forEach((span, i) => {
      const isDigit = /\d/.test(span.textContent ?? '');
      const frames: Keyframe[] =
        reduced || !isDigit
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: `translateY(${offset})`, filter: 'blur(4px)' },
              { opacity: 1, transform: 'none', filter: 'blur(0)' },
            ];
      last = span.animate(frames, {
        duration: DURATION,
        delay: i * STAGGER,
        easing: EASE_OUT,
        fill: 'backwards',
      });
    });

    this.rolling = true;
    const clear = () => {
      this.el.style.clipPath = '';
      this.rolling = false;
    };
    if (last) {
      (last as Animation).onfinish = clear;
      (last as Animation).oncancel = clear;
    } else {
      clear();
    }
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
