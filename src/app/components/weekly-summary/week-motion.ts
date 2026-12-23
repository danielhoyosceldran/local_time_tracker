import { gsap } from 'gsap';

export interface WeekState {
  hours: number[];
  /** Whether each day has its expected hours in. */
  met: boolean[];
  today: number;
  running: boolean;
  /** The weekly target is covered. */
  reached: boolean;
}

/**
 * The gestures of the weekly bars. It only moves the wrapper of each bar: the
 * bar's own height is data and stays with the template.
 */
export class WeekMotion {
  private state?: WeekState;
  private entered = false;
  private lastKey = -Infinity;
  private readonly listeners = new AbortController();
  private readonly reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly seen: IntersectionObserver;

  constructor(private readonly root: HTMLElement) {
    const options = { signal: this.listeners.signal, capture: true, passive: true };
    window.addEventListener('keydown', () => (this.lastKey = performance.now()), options);
    window.addEventListener('pointerdown', () => (this.lastKey = -Infinity), options);
    // A card in a hidden mobile view rises when it is first shown.
    this.seen = new IntersectionObserver(() => this.enter());
    this.seen.observe(root);
    this.enter();
  }

  update(next: WeekState): void {
    const prev = this.state;
    this.state = next;
    // Keyboard actions never animate.
    if (!prev || !this.canMove || performance.now() - this.lastKey < 200) return;
    if (next.reached && !prev.reached) return this.wave();
    if (next.running !== prev.running) this.bounce(next.today, next.running ? 1.22 : 1.12);
    next.hours.forEach((hours, i) => {
      if (next.met[i] && !prev.met[i]) this.bounce(i, 1.25);
      else if (hours - prev.hours[i] > 1 / 60) this.bounce(i, 1.14);
    });
  }

  /** The bar under the mouse springs; its neighbours feel it a moment later. */
  hover(index: number): void {
    if (!this.canMove) return;
    this.bounce(index, 1.14);
    this.bounce(index - 1, 1.05, 0.05);
    this.bounce(index + 1, 1.05, 0.05);
  }

  /** A press travels outwards from the column under the pointer. */
  press(clientX: number): void {
    if (!this.canMove) return;
    const box = this.root.querySelector('[data-bars]')?.getBoundingClientRect();
    if (!box?.width) return;
    const at = Math.max(0, Math.min(6, Math.floor(((clientX - box.left) / box.width) * 7)));
    this.bars.forEach((_, i) => {
      const distance = Math.abs(i - at);
      this.bounce(i, 1 + 0.12 * Math.exp(-distance * 0.5), distance * 0.035);
    });
  }

  destroy(): void {
    this.listeners.abort();
    this.seen.disconnect();
    gsap.killTweensOf(this.root.querySelectorAll('[data-bar], [data-part="digits"]'));
  }

  private get bars(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('[data-bar]')];
  }

  /** Never tween a hidden element: GSAP moves it in the DOM to measure it. */
  private get canMove(): boolean {
    return !this.reduceQuery.matches && this.root.offsetWidth > 0;
  }

  /** Once: the bars rise from their baseline, Monday first. */
  private enter(): void {
    const bars = this.bars;
    if (this.entered || !this.root.offsetWidth || !bars.length) return;
    this.entered = true;
    this.seen.disconnect();
    if (this.reduceQuery.matches) {
      gsap.from(bars, { opacity: 0, duration: 0.2 });
      return;
    }
    gsap.from(bars, {
      scaleY: 0.05,
      opacity: 0,
      duration: 0.6,
      ease: 'back.out(1.8)',
      stagger: 0.06,
      clearProps: 'opacity',
    });
  }

  /** A week well done: two crests run across the days and the total swells. */
  private wave(): void {
    this.bars.forEach((_, i) => this.bounce(i, 1.35, i * 0.07, 2));
    const digits = this.root.querySelectorAll('[data-part="digits"]');
    gsap
      .timeline({ delay: 0.2 })
      .to(digits, { scale: 1.1, duration: 0.18, ease: 'power2.out' })
      .to(digits, { scale: 1, duration: 0.6, ease: 'back.out(2)' });
  }

  /** Stretch and settle, from wherever the bar is now. */
  private bounce(index: number, peak: number, delay = 0, times = 1): void {
    const bar = this.bars[index];
    if (!bar) return;
    gsap.killTweensOf(bar);
    gsap.set(bar, { opacity: 1 });
    const timeline = gsap.timeline({ delay });
    for (let i = 0; i < times; i++) {
      timeline
        .to(bar, { scaleY: peak, duration: 0.13, ease: 'power2.out' })
        .to(bar, { scaleY: 0.96, duration: 0.12, ease: 'power2.inOut' })
        .to(bar, { scaleY: 1, duration: 0.13, ease: 'power2.out' });
    }
  }
}
