import { gsap } from 'gsap';
import { Tide } from './tide';

export type Mode = 'work' | 'break';
type Direction = 'up' | 'down' | 'left' | 'right';

const COLOR: Record<Mode, { live: string; paused: string }> = {
  work: { live: '#ff6b4a', paused: '#c07c6c' },
  break: { live: '#4fd69c', paused: '#74a892' },
};

// power4.out  = cubic-bezier(0.23, 1, 0.32, 1)
// power3.inOut = cubic-bezier(0.77, 0, 0.175, 1)
const OUT = 'power4.out';

const PLAY = ['8,5 13.5,8.5 13.5,15.5 8,19', '13.5,8.5 19,12 19,12 13.5,15.5'];
const PAUSE = ['6,5 10,5 10,19 6,19', '14,5 18,5 18,19 14,19'];

/** Water level while a session runs. The last stretch is kept for the finish. */
const levelFor = (progress: number) => 0.24 + 0.56 * progress;

/** All motion of the timer. Knows nothing about Angular or about keeping time. */
export class PomodoroMotion {
  private readonly tide: Tide;
  private readonly slots: Slot[][];
  private readonly pill = { left: 0, right: 50 };
  private readonly listeners = new AbortController();
  private readonly reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  private mode: Mode = 'work';
  private pendingDrain?: gsap.core.Tween;
  private entrance?: gsap.core.Timeline;
  private instant = false;

  constructor(
    private readonly root: HTMLElement,
    text: string,
    mode: Mode,
  ) {
    const face = (name: string) => root.querySelector<HTMLElement>(`[data-face="${name}"]`)!;
    this.tide = new Tide(root, face('tide'), face('tide-back'), () => this.reduced);

    const columns = ['live', 'tide'].map((name) =>
      [...face(name).querySelectorAll<HTMLElement>('[data-slot]')].map((el) => new Slot(el)),
    );
    this.slots = columns[0].map((slot, i) => [slot, columns[1][i]]);
    this.slots.forEach((pair, i) => pair.forEach((slot) => slot.show(text[i])));

    this.mode = mode;
    Object.assign(this.pill, mode === 'break' ? { left: 50, right: 0 } : { left: 0, right: 50 });
    gsap.set(root, { '--tide': COLOR[mode].live });
    this.paintPill();
    this.bindPointer(face('live'));
    if (!this.reduced) this.enter(text);
  }

  /** Run `action` without movement: keyboard activations never animate. */
  instantly(action: () => void): void {
    this.instant = true;
    try {
      action();
    } finally {
      this.instant = false;
    }
  }

  /** Show a session that was already under way when the component mounted. */
  resume(running: boolean, progress: number): void {
    this.color(COLOR[this.mode][running ? 'live' : 'paused'], 0.4);
    this.icon(running ? PAUSE : PLAY);
    this.fade('digits', running ? 1 : 0.8);
    this.tide.rise(levelFor(progress));
    this.tide.swell(running ? 1 : 0);
  }

  /** The finished session hands over to the next one, which is already running. */
  advance(mode: Mode, text: string, progress: number): void {
    this.mode = mode;
    const toBreak = mode === 'break';
    this.movePill(toBreak);
    this.color(COLOR[mode].live, 0.25);
    this.roll(text, toBreak ? 'left' : 'right', { duration: 0.3, stagger: 0.03, force: true });
    this.icon(PAUSE);
    this.tide.rise(levelFor(progress));
    this.tide.slosh(toBreak ? 1 : -1, 110);
    this.tide.swell(1);
  }

  start(progress: number): void {
    this.settleEntrance();
    this.pendingDrain?.kill();
    const x = this.centreOf('toggle');
    this.color(COLOR[this.mode].live, 0.2);
    this.icon(PAUSE);
    this.fade('digits', 1);
    this.tide.rise(levelFor(progress));
    this.tide.swell(1);
    this.tide.splash(x, 380);
    this.tide.spray(x, 9, 0.05, 420);
    this.hop(7);
  }

  pause(): void {
    this.color(COLOR[this.mode].paused, 0.4);
    this.icon(PLAY);
    this.fade('digits', 0.8);
    this.tide.swell(0);
    this.tide.splash(this.centreOf('toggle'), -160, 5);
  }

  reset(text: string): void {
    this.settleEntrance();
    this.pendingDrain?.kill();
    this.color(COLOR[this.mode].live, 0.2);
    this.icon(PLAY);
    this.fade('digits', 1);
    this.tide.swell(0);
    this.tide.drain();
    this.roll(text, 'up', { spins: 4, duration: 0.55, stagger: 0.04 });
    if (this.reduced) return;
    const arrows = this.all('reset-spin');
    const turns = Math.round(Number(gsap.getProperty(arrows[0], 'rotation')) / 360) - 1;
    gsap.to(arrows, { rotation: turns * 360, duration: 0.6, ease: OUT, overwrite: 'auto' });
  }

  tick(text: string, progress: number, elapsed: number): void {
    this.settleEntrance();
    const minute = text.length - 4;
    const minuteChanged = this.slots[minute][0].char !== text[minute];
    this.roll(text, 'down', { duration: 0.28 });
    this.tide.rise(levelFor(progress));
    if (this.reduced) return;
    if (minuteChanged) this.tide.slosh(elapsed % 120 ? 1 : -1, 28);
    gsap.to(this.all('clock-hand'), {
      rotation: elapsed * 6,
      svgOrigin: '12 12',
      duration: 0.28,
      ease: OUT,
      overwrite: 'auto',
    });
    gsap.fromTo(this.slots[text.length - 3].map((s) => s.el), { opacity: 0.45 }, { opacity: 1, duration: 0.6, ease: 'power1.out', overwrite: 'auto' });
  }

  changeMode(mode: Mode, text: string): void {
    this.settleEntrance();
    this.mode = mode;
    const toBreak = mode === 'break';
    this.icon(PLAY);
    this.fade('digits', 1);
    this.movePill(toBreak);
    this.color(COLOR[mode].live, 0.25);
    this.roll(text, toBreak ? 'left' : 'right', { duration: 0.3, stagger: 0.03, force: true });

    // A wave in the new colour washes through the card, then drains away.
    this.tide.swell(0);
    if (this.reduced) return this.tide.drain();
    this.tide.rise(0.4);
    this.tide.slosh(toBreak ? 1 : -1, 110);
    this.pendingDrain?.kill();
    this.pendingDrain = gsap.delayedCall(0.32, () => this.tide.drain());
  }

  complete(): void {
    this.icon(PLAY);
    this.tide.rise(1.12);
    this.tide.splash(0.5, 260, 6);
    this.tide.spray(0.5, 26, 0.45, 430);
    this.hop(16);
  }

  destroy(): void {
    this.listeners.abort();
    this.pendingDrain?.kill();
    this.entrance?.kill();
    this.slots.flat().forEach((slot) => slot.destroy());
    gsap.killTweensOf([this.pill, this.root, ...this.root.querySelectorAll('*')]);
    this.tide.destroy();
  }

  // ---------------------------------------------------------------- pieces

  private get reduced(): boolean {
    return this.instant || this.reduceQuery.matches;
  }

  /** Every element is rendered twice (dry and under water); animate both. */
  private all(part: string): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>(`[data-part="${part}"]`)];
  }

  private centreOf(part: string): number {
    const card = this.root.getBoundingClientRect();
    const box = this.all(part)[0].getBoundingClientRect();
    return (box.left + box.width / 2 - card.left) / card.width;
  }

  /** The card mounts full of colour and the water drains to reveal it. */
  private enter(text: string): void {
    this.tide.set(1.1);
    this.tide.slosh(1, 90);
    this.tide.drain();
    this.roll(text, 'up', { spins: 3, duration: 0.7, stagger: 0.05, force: true });
    this.entrance = gsap
      .timeline({ defaults: { duration: 0.45, ease: OUT } })
      .from(this.all('clock'), { rotation: -90, scale: 0.9, opacity: 0, transformOrigin: '50% 50%' }, 0)
      .from(this.all('title'), { x: -8, opacity: 0 }, 0.05)
      .from(this.all('modes'), { y: 8, opacity: 0 }, 0.1)
      .from(this.all('toggle-wrap'), { y: 12, scale: 0.9, opacity: 0 }, 0.18)
      .from(this.all('reset-wrap'), { y: 12, scale: 0.9, opacity: 0 }, 0.24);
  }

  /** Never make someone wait for the entrance: the first action finishes it. */
  private settleEntrance(): void {
    this.entrance?.progress(1);
    this.entrance = undefined;
  }

  private roll(
    text: string,
    direction: Direction,
    options: { duration: number; spins?: number; stagger?: number; force?: boolean },
  ): void {
    const { duration, spins = 1, stagger = 0, force = false } = options;
    this.slots.forEach((pair, i) => {
      for (const slot of pair) {
        if (this.reduced) slot.show(text[i]);
        else if (force ? text[i] !== ':' && text[i] !== ' ' : slot.char !== text[i]) {
          slot.roll(text[i], direction, spins, duration, stagger * i);
        }
      }
    });
  }

  /** The digits ride a wave from left to right. */
  private hop(height: number): void {
    if (this.reduced) return;
    this.slots.forEach((pair, i) => {
      gsap
        .timeline({ delay: i * 0.035 })
        .to(pair.map((s) => s.el), { y: -height, duration: 0.16, ease: 'power2.out', overwrite: 'auto' })
        .to(pair.map((s) => s.el), { y: 0, duration: 0.5, ease: 'back.out(2)' });
    });
  }

  private icon(shape: string[]): void {
    shape.forEach((points, i) => {
      gsap.to(this.all(`icon-${i}`), {
        attr: { points },
        duration: this.reduced ? 0 : 0.24,
        ease: OUT,
        overwrite: 'auto',
      });
    });
  }

  private fade(part: string, opacity: number): void {
    gsap.to(this.all(part), { opacity, duration: this.instant ? 0 : 0.25, ease: 'power1.out', overwrite: 'auto' });
  }

  private color(value: string, duration: number): void {
    gsap.to(this.root, { '--tide': value, duration: this.instant ? 0 : duration, ease: 'power1.out', overwrite: 'auto' });
  }

  /** The leading edge moves faster than the trailing one, so the pill stretches. */
  private movePill(toBreak: boolean): void {
    const [lead, trail] = this.reduced ? [0, 0] : [0.22, 0.34];
    const move = (vars: gsap.TweenVars) =>
      gsap.to(this.pill, { ease: 'power3.inOut', onUpdate: () => this.paintPill(), ...vars });
    gsap.killTweensOf(this.pill);
    move({ right: toBreak ? 0 : 50, duration: toBreak ? lead : trail });
    move({ left: toBreak ? 50 : 0, duration: toBreak ? trail : lead });
  }

  private paintPill(): void {
    const { left, right } = this.pill;
    for (const el of this.all('pill')) el.style.clipPath = `inset(0 ${right}% 0 ${left}% round 9999px)`;
  }

  // --------------------------------------------------------------- pointer

  private bindPointer(live: HTMLElement): void {
    const { signal } = this.listeners;
    const on = (el: HTMLElement, type: keyof HTMLElementEventMap, fn: (e: PointerEvent) => void) =>
      el.addEventListener(type, fn as EventListener, { signal, passive: true });
    const part = (name: string) => live.querySelector<HTMLElement>(`[data-part="${name}"]`)!;

    const hoverable = (name: string, over: gsap.TweenVars, out: gsap.TweenVars) => {
      const hover = (active: boolean) => (e: PointerEvent) => {
        if (e.pointerType !== 'mouse') return;
        gsap.to(this.all(`${name}-glow`), { opacity: active ? 1 : 0, duration: 0.15, ease: 'power1.out', overwrite: 'auto' });
        if (this.reduced) return;
        gsap.to(this.all(`${name}-hover`), { ...(active ? over : out), duration: 0.2, ease: OUT, overwrite: 'auto' });
        if (active && this.tide.wet) this.tide.splash(this.centreOf(name), 45);
      };
      const press = (scale: number, duration: number) => () => {
        if (!this.reduced) gsap.to(this.all(name), { scale, duration, ease: OUT, overwrite: 'auto' });
      };
      const el = part(name);
      on(el, 'pointerenter', hover(true));
      on(el, 'pointerleave', hover(false));
      on(el, 'pointerdown', press(0.94, 0.12));
      for (const type of ['pointerup', 'pointerleave', 'pointercancel'] as const) on(el, type, press(1, 0.2));
    };
    hoverable('toggle', { scale: 1.14 }, { scale: 1 });
    hoverable('reset', { rotation: -40 }, { rotation: 0 });

    // The pill leans towards the option under the pointer.
    const peek = (mode: Mode, amount: number) => (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || this.reduced || this.mode === mode) return;
      gsap.to(this.pill, {
        [mode === 'break' ? 'right' : 'left']: 50 - amount,
        duration: 0.2,
        ease: OUT,
        overwrite: 'auto',
        onUpdate: () => this.paintPill(),
      });
    };
    for (const mode of ['work', 'break'] as const) {
      on(part(`mode-${mode}`), 'pointerenter', peek(mode, 5));
      on(part(`mode-${mode}`), 'pointerleave', peek(mode, 0));
    }

    // Moving the pointer through the surface disturbs the water.
    on(this.root, 'pointermove', (e) => {
      if (e.pointerType !== 'mouse' || !this.tide.wet) return;
      const card = this.root.getBoundingClientRect();
      const x = (e.clientX - card.left) / card.width;
      if (Math.abs(card.bottom - e.clientY - this.tide.surfaceAt(x)) > 16) return;
      const push = Math.abs(e.movementX) * 1.5 - e.movementY * 5;
      this.tide.splash(x, gsap.utils.clamp(-45, 45, push), 2);
    });
  }
}

/** One character cell. Rolls a short strip of characters behind a soft mask. */
class Slot {
  char = '';
  private readonly strip = document.createElement('span');

  constructor(readonly el: HTMLElement) {
    this.strip.style.cssText = 'display:flex;width:max-content';
    el.replaceChildren(this.strip);
  }

  show(char: string): void {
    gsap.killTweensOf(this.strip);
    this.char = char;
    this.fill([char]);
    gsap.set(this.strip, { xPercent: 0, yPercent: 0 });
  }

  roll(char: string, direction: Direction, spins: number, duration: number, delay: number): void {
    const from = this.char;
    this.show(from);
    this.char = char;

    const chars = [from];
    for (let i = 1; i < spins; i++) chars.push(char === ':' ? char : String((Number(char) + 10 - spins + i) % 10));
    chars.push(char);

    const reversed = direction === 'down' || direction === 'right';
    const horizontal = direction === 'left' || direction === 'right';
    if (reversed) chars.reverse();
    this.strip.style.flexDirection = horizontal ? 'row' : 'column';
    this.fill(chars);

    const axis = horizontal ? 'xPercent' : 'yPercent';
    const end = (-100 * (chars.length - 1)) / chars.length;
    gsap.fromTo(
      this.strip,
      { [axis]: reversed ? end : 0 },
      { [axis]: reversed ? 0 : end, duration, delay, ease: OUT, onComplete: () => this.show(char) },
    );
  }

  destroy(): void {
    gsap.killTweensOf(this.strip);
  }

  private fill(chars: string[]): void {
    this.el.toggleAttribute('data-empty', this.char === ' ');
    this.strip.replaceChildren(
      ...chars.map((char) => {
        const cell = document.createElement('span');
        cell.style.cssText = 'display:block;width:1ch;height:1.2em;line-height:1.2em;text-align:center';
        cell.textContent = char;
        return cell;
      }),
    );
  }
}
