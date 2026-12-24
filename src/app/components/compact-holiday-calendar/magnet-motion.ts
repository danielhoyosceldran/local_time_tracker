import { gsap } from 'gsap';
import { DROP_HEIGHT, Magnet, MagnetBoard, STEP } from './magnet-board';

export type MagnetKind = 'personal' | 'public' | 'absence' | 'partial';
export type Hand = 'personal' | 'public' | 'absence';

export interface CalendarState {
  year: number;
  /** Every marked day, of any year. */
  days: ReadonlyMap<string, MagnetKind>;
  /** Vacation days left this year. */
  available: number;
}

interface Page {
  el: HTMLElement;
  /** Where it sits next to the live board, in px. */
  base: number;
}

// power4.out = cubic-bezier(0.23, 1, 0.32, 1), --ease-out
const OUT = 'power4.out';

/** How high the hand carries a magnet, and how far a marked day lifts on hover. */
const HAND_HEIGHT = 0.8;
const PEEK_HEIGHT = 0.35;
/** Falling together, magnets land one after another, never longer than this. */
const STAGGER = 0.035;
const MAX_STAGGER = 0.5;

/**
 * All motion of the year calendar: the board, its magnets and the one in the
 * hand. Knows nothing about Angular or about what a day means; it is told the
 * state after each render and animates only what changed.
 */
export class MagnetMotion {
  private readonly sim = new MagnetBoard((id, impact) => this.clack(id, impact));
  private readonly grid: HTMLElement;
  private readonly pagesLayer: HTMLElement;
  private readonly handEl: HTMLElement;
  private readonly listeners = new AbortController();
  private readonly resize: ResizeObserver;
  private readonly inView: IntersectionObserver;
  private readonly reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly pill = { left: 0, right: 0 };

  private state?: CalendarState;
  private elements = new Map<string, HTMLElement>();
  private readonly moving = new Set<string>();
  private readonly leaving = new Set<HTMLElement>();
  /** Days whose landing still has to be counted. */
  private readonly expected = new Set<string>();
  private pages: Page[] = [];
  private cell = 30;
  private width = 0;
  private mode: Hand = 'personal';

  private handDay: string | null = null;
  private parked: string | null = null;
  private lifted: string | null = null;
  private pressed: { id: string; px: number; py: number } | null = null;
  private entering = false;
  private entered = false;
  private awake = false;
  private accumulator = 0;
  private lastKey = -Infinity;

  constructor(
    private readonly root: HTMLElement,
    private readonly scroller: HTMLElement,
  ) {
    const part = (name: string) => root.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
    this.grid = part('board');
    this.pagesLayer = part('pages');
    this.handEl = part('hand');
    this.bind();
    this.resize = new ResizeObserver(() => this.measure());
    this.resize.observe(this.grid);
    this.resize.observe(part('modes'));
    this.inView = new IntersectionObserver(
      entries => entries.forEach(e => e.target.classList.toggle('off-view', !e.isIntersecting)),
      { root: scroller, rootMargin: '150px 0px' },
    );
    this.grid.querySelectorAll('[data-month]').forEach(month => this.inView.observe(month));
  }

  // ------------------------------------------------------------------ state

  /** Call after every render with what is now on screen. */
  sync(next: CalendarState): void {
    const prev = this.state;
    const before = this.elements;
    this.state = next;
    this.collect();
    if (!prev) return;

    const prefix = `${next.year}-`;
    const added: string[] = [];
    const changed: string[] = [];
    for (const [id, kind] of next.days) {
      if (!id.startsWith(prefix)) continue;
      const was = prev.days.get(id);
      if (!was) added.push(id);
      else if (was !== kind) changed.push(id);
    }
    const removed = prev.year === next.year ? [...before.keys()].filter(id => !next.days.has(id)) : [];
    if (!added.length && !changed.length && !removed.length) return;

    if (this.entering) this.finishEntrance();
    if (!this.canMove) return this.appear(added);

    removed.forEach(id => this.pullOff(id, before.get(id)!));
    changed.forEach(id => this.sim.drop(id, { z: HAND_HEIGHT }));
    this.dropAll(added, prev.year === next.year ? 0 : 0.25);
    if (added.length === 1) this.celebrateWeek(added[0], prev);
    if (next.available < 0 && next.available < prev.available && prev.year === next.year) this.repel();
    // Now, not on the next tick: they must never be seen lying there first.
    this.paint();
    this.wake();
  }

  /** First time the board can be seen: this month's magnets click into place. */
  enter(): void {
    if (this.entered) return;
    this.entered = true;
    // It may have been rendered while hidden, without a size.
    this.register();
    if (!this.canMove) return;
    const visible = [...this.elements.keys()].filter(id => this.isVisible(id)).sort();
    if (!visible.length) return;
    this.entering = true;
    this.dropAll(visible, 0.1);
    this.expected.clear();
    // Now, not on the next tick: they must never be seen lying there first.
    this.paint();
    this.wake();
  }

  /** The day type picked: the pill slides to it and the hand swaps magnet. */
  setMode(mode: Hand): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.handEl.dataset['kind'] = mode;
    const to = this.pillFor(mode);
    if (!to) return;
    const goesRight = to.left > this.pill.left;
    gsap.killTweensOf(this.pill);
    // The leading edge moves faster than the trailing one, so the pill stretches.
    const [lead, trail] = this.canMove ? [0.2, 0.32] : [0, 0];
    const move = (vars: gsap.TweenVars) =>
      gsap.to(this.pill, { ease: 'power3.inOut', onUpdate: () => this.paintPill(), ...vars });
    move({ right: to.right, duration: goesRight ? lead : trail });
    move({ left: to.left, duration: goesRight ? trail : lead });
  }

  /** Keep the held magnet over a day while its details are filled in. */
  park(day: string | null): void {
    if (day === this.parked) return;
    this.parked = day;
    if (day && this.canMove && !this.elements.has(day)) this.carryTo(day);
    else if (!day) this.stow();
  }

  /**
   * Call right before showing another year: the current board is copied so both
   * can slide together. Going forward, the new year comes in from the right.
   */
  leaveYear(direction: number): void {
    if (this.entering) this.finishEntrance();
    this.parked = null;
    this.lifted = null;
    this.stow();
    if (!this.canMove) {
      this.clearPages();
      this.sim.settle();
      this.paint();
      if (this.lastKeyIsOld && this.grid.offsetWidth) {
        gsap.fromTo(this.grid, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: 'power1.out', overwrite: 'auto' });
      }
      return;
    }
    const shift = Math.sign(direction) * this.scroller.clientWidth;
    this.pages.forEach(page => (page.base -= shift));
    this.pages.push({ el: this.copyBoard(), base: -shift });
    // Coming back to a year still in sight: the live board takes its place.
    this.pages = this.pages.filter(page => {
      const covered = Math.abs(page.base) < 1;
      if (covered) page.el.remove();
      return !covered;
    });
    while (this.pages.length > 3) this.pages.shift()!.el.remove();
    // Same picture as before, now described from the new board: nothing jumps.
    this.sim.track.value += shift;
    this.paint();
    this.wake();
  }

  destroy(): void {
    this.listeners.abort();
    this.resize.disconnect();
    this.inView.disconnect();
    gsap.ticker.remove(this.tick);
    this.leaving.forEach(el => {
      gsap.killTweensOf(el);
      el.remove();
    });
    this.clearPages();
    gsap.killTweensOf([this.pill, this.handEl, this.grid, ...this.elements.values()]);
    gsap.killTweensOf(this.root.querySelectorAll('[data-count], [data-part="available"]'));
  }

  // ---------------------------------------------------------------- gestures

  private dropAll(ids: string[], wait: number): void {
    const seen = ids.filter(id => this.isVisible(id)).sort();
    const step = Math.min(STAGGER, MAX_STAGGER / Math.max(1, seen.length));
    seen.forEach((id, i) => {
      const lean = this.pressed?.id === id ? this.pressed : { px: 0.2, py: -0.3 };
      const from: Partial<Magnet> = {
        delay: wait + i * step,
        // It lands last on the side opposite to the press.
        tiltX: lean.py * -26,
        tiltY: lean.px * 26,
      };
      if (this.handDay === id) {
        const { x, y, z } = this.sim.hand;
        const at = this.sim.magnets.get(id)!;
        Object.assign(from, {
          // A click can beat the hand to the day: it lands from close by anyway.
          x: this.near(x.value - (at.cx - 0.5) * this.cell),
          y: this.near(y.value - (at.cy - 0.5) * this.cell),
          vx: x.velocity * 0.3,
          vy: y.velocity * 0.3,
          z: Math.max(0.4, z.value),
        });
        this.hideHand(0);
      }
      this.sim.drop(id, from);
      this.moving.add(id);
      this.expected.add(id);
    });
  }

  /** The magnet comes off towards the reader, away from the finger. */
  private pullOff(id: string, el: HTMLElement): void {
    const at = this.place(id);
    if (!at || !this.isVisible(id)) return;
    const copy = el.cloneNode(true) as HTMLElement;
    const push = this.pressed?.id === id ? this.pressed : { px: 0, py: 0.3 };
    copy.setAttribute('aria-hidden', 'true');
    Object.assign(copy.style, {
      inset: 'auto', left: `${at.left}px`, top: `${at.top}px`,
      width: `${this.cell}px`, height: `${this.cell}px`, zIndex: '20',
    });
    copy.style.setProperty('--lift', '1');
    this.grid.append(copy);
    this.leaving.add(copy);
    gsap
      .timeline({
        onComplete: () => {
          copy.remove();
          this.leaving.delete(copy);
        },
      })
      .to(copy, { scale: 1.32, x: push.px * -14, y: -9, rotation: push.px * -16, duration: 0.26, ease: OUT }, 0)
      .to(copy, { opacity: 0, duration: 0.16, ease: 'power1.out' }, 0.1);
    // Its neighbours lose their grip on it and rebound.
    this.sim.knock((at.left + this.cell / 2) / this.cell, (at.top + this.cell / 2) / this.cell, -0.7);
  }

  /** A magnet touched the board. */
  private clack(id: string, impact: number): void {
    if (!this.expected.delete(id) || impact < 0.4) return;
    const kind = this.state?.days.get(id);
    const counts = this.root.querySelectorAll(`[data-count="${kind === 'partial' ? 'absence' : kind}"]`);
    gsap
      .timeline()
      .to(counts, { y: -3, duration: 0.08, ease: 'power2.out', overwrite: 'auto' })
      .to(counts, { y: 0, duration: 0.35, ease: 'back.out(3)' });
  }

  /** Monday to Friday all off: the whole week jumps, from the new day outwards. */
  private celebrateWeek(id: string, prev: CalendarState): void {
    const off = (day: string, days: CalendarState['days']) => {
      const kind = days.get(day);
      return !!kind && kind !== 'partial';
    };
    const week = weekOf(id);
    const workdays = week.slice(0, 5);
    if (!workdays.includes(id) || prev.year !== this.state!.year) return;
    if (!workdays.every(day => off(day, this.state!.days))) return;
    const from = week.indexOf(id);
    week.forEach((day, i) => {
      if (day === id || !this.elements.has(day)) return;
      this.sim.hop(day, 0.16 + Math.abs(i - from) * 0.055, 25);
      this.moving.add(day);
    });
  }

  /** More days taken than there are: the total is pushed back, like equal poles. */
  private repel(): void {
    gsap.fromTo(
      this.root.querySelectorAll('[data-part="available"]'),
      { x: -5 },
      { x: 0, duration: 0.6, delay: 0.14, ease: 'elastic.out(1, 0.35)', overwrite: 'auto', immediateRender: false },
    );
  }

  /** Without movement, a new magnet only fades in; from the keyboard, not even that. */
  private appear(ids: string[]): void {
    this.sim.settle();
    this.paint();
    if (!this.lastKeyIsOld || !this.grid.offsetWidth) return;
    const els = ids.map(id => this.elements.get(id)).filter(el => !!el);
    if (els.length) gsap.fromTo(els, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: 'power1.out', clearProps: 'opacity' });
  }

  private finishEntrance(): void {
    this.entering = false;
    this.sim.settle();
    this.paint();
  }

  // -------------------------------------------------------------------- hand

  private carryTo(day: string): void {
    const at = this.place(day);
    if (!at) return;
    const { x, y, z } = this.sim.hand;
    const appearing = this.handDay === null;
    x.target = at.left;
    y.target = at.top;
    z.target = HAND_HEIGHT;
    if (appearing) {
      x.value = at.left;
      y.value = at.top;
      z.value = HAND_HEIGHT + 0.5;
      x.velocity = y.velocity = z.velocity = 0;
      gsap.to(this.handEl, { opacity: 1, duration: 0.12, ease: 'power1.out', overwrite: true });
    } else {
      // The mouse crossed half the board: do not chase it from there.
      const far = Math.hypot(x.value - at.left, y.value - at.top) / (this.cell * 2);
      if (far > 1) {
        x.value = at.left + (x.value - at.left) / far;
        y.value = at.top + (y.value - at.top) / far;
      }
    }
    this.handDay = day;
    this.wake();
  }

  /** At most two thirds of a day away. */
  private near(offset: number): number {
    const limit = this.cell * 0.66;
    return gsap.utils.clamp(-limit, limit, offset);
  }

  private stow(): void {
    if (this.parked) return;
    this.hideHand(0.15);
  }

  private hideHand(duration: number): void {
    if (this.handDay === null) return;
    this.handDay = null;
    gsap.to(this.handEl, { opacity: 0, duration, ease: 'power1.out', overwrite: true });
  }

  private letGo(): void {
    if (!this.lifted) return;
    this.sim.hold(this.lifted, null);
    this.lifted = null;
    this.wake();
  }

  private bind(): void {
    const { signal } = this.listeners;
    const passive = { signal, passive: true };
    window.addEventListener('keydown', () => (this.lastKey = performance.now()), { ...passive, capture: true });
    window.addEventListener('pointerdown', () => (this.lastKey = -Infinity), { ...passive, capture: true });
    const dayOf = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-date]');

    this.grid.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse' || e.buttons || !this.canMove || this.entering) return;
      if (this.grid.classList.contains('tt-readonly')) return;
      const day = dayOf(e)?.dataset['date'];
      if (!day) return;
      if (day !== this.lifted) this.letGo();
      if (this.elements.has(day)) {
        this.stow();
        this.lifted = day;
        this.sim.hold(day, PEEK_HEIGHT);
        this.moving.add(day);
        this.wake();
      } else if (!this.parked) this.carryTo(day);
    }, passive);
    this.grid.addEventListener('pointerleave', () => {
      this.letGo();
      this.stow();
    }, passive);

    this.grid.addEventListener('pointerdown', e => {
      const el = dayOf(e);
      const id = el?.dataset['date'];
      if (this.entering) this.finishEntrance();
      if (!el || !id) return;
      const box = el.getBoundingClientRect();
      this.pressed = {
        id,
        px: gsap.utils.clamp(-0.5, 0.5, (e.clientX - box.left) / box.width - 0.5),
        py: gsap.utils.clamp(-0.5, 0.5, (e.clientY - box.top) / box.height - 0.5),
      };
      if (!this.canMove || this.grid.classList.contains('tt-readonly')) return;
      if (this.elements.has(id)) {
        this.lifted = id;
        this.sim.hold(id, -0.12);
        this.moving.add(id);
      } else if (this.handDay === id) this.sim.hand.z.target = 0.35;
      this.wake();
    }, passive);
    const release = () => {
      this.sim.hand.z.target = HAND_HEIGHT;
      this.letGo();
      this.wake();
    };
    window.addEventListener('pointerup', release, passive);
    window.addEventListener('pointercancel', release, passive);
  }

  // ---------------------------------------------------------------- geometry

  private collect(): void {
    this.elements = new Map();
    for (const el of this.grid.querySelectorAll<HTMLElement>('[data-date] > [data-magnet]')) {
      this.elements.set(el.parentElement!.dataset['date']!, el);
    }
    this.register();
  }

  /** Tell the simulation where each magnet's day is. */
  private register(): void {
    const first = this.grid.querySelector<HTMLElement>('[data-date]');
    if (first?.offsetWidth) this.cell = first.getBoundingClientRect().width;
    const days = [...this.elements.keys()].map(id => {
      const at = this.place(id) ?? { left: 0, top: 0 };
      return { id, cx: at.left / this.cell + 0.5, cy: at.top / this.cell + 0.5 };
    });
    this.sim.place(days);
  }

  /** Top left corner of a day, from the corner of the board. */
  private place(id: string): { left: number; top: number } | null {
    const day = this.day(id);
    if (!day) return null;
    const a = day.getBoundingClientRect();
    const b = this.grid.getBoundingClientRect();
    return { left: a.left - b.left, top: a.top - b.top };
  }

  private day(id: string): HTMLElement | null {
    return this.grid.querySelector<HTMLElement>(`[data-date="${id}"]`);
  }

  private isVisible(id: string): boolean {
    const day = this.day(id)?.getBoundingClientRect();
    if (!day?.width) return false;
    const box = this.scroller.getBoundingClientRect();
    return day.bottom > box.top && day.top < box.bottom;
  }

  private measure(): void {
    const width = this.grid.offsetWidth;
    if (width && width !== this.width) {
      const resized = this.width > 0;
      this.width = width;
      // The first measure comes with the entrance: leave it running.
      if (resized) {
        this.hideHand(0);
        this.clearPages();
        this.sim.settle();
      }
      this.register();
      this.paint();
    }
    const to = this.pillFor(this.mode);
    if (!to) return;
    gsap.killTweensOf(this.pill);
    Object.assign(this.pill, to);
    this.paintPill();
  }

  private pillFor(mode: Hand): { left: number; right: number } | null {
    const button = this.root.querySelector<HTMLElement>(`[data-mode="${mode}"]`);
    if (!button?.offsetWidth) return null;
    return { left: button.offsetLeft, right: button.offsetLeft + button.offsetWidth };
  }

  private paintPill(): void {
    const el = this.root.querySelector<HTMLElement>('[data-part="pill"]')!;
    const { left, right } = this.pill;
    el.style.clipPath = `inset(2px ${(el.offsetWidth - right).toFixed(1)}px 2px ${left.toFixed(1)}px round 6px)`;
  }

  private copyBoard(): HTMLElement {
    const page = document.createElement('div');
    page.style.cssText = 'position:absolute;inset:0';
    const box = this.pagesLayer.getBoundingClientRect();
    // The live board may still be sliding: undo that, the page adds it back.
    const slide = this.sim.track.value;
    for (const month of this.grid.querySelectorAll<HTMLElement>('[data-month]')) {
      const at = month.getBoundingClientRect();
      if (at.bottom < box.top || at.top > box.bottom) continue;
      const copy = month.cloneNode(true) as HTMLElement;
      copy.style.cssText = `position:absolute;left:${at.left - box.left - slide}px;top:${at.top - box.top}px;width:${at.width}px;max-width:none`;
      page.append(copy);
    }
    this.pagesLayer.append(page);
    return page;
  }

  private clearPages(): void {
    this.pages.forEach(page => page.el.remove());
    this.pages = [];
  }

  // -------------------------------------------------------------------- loop

  private get lastKeyIsOld(): boolean {
    return performance.now() - this.lastKey > 200;
  }

  /** Keyboard actions, reduced motion and hidden cards go straight to the end. */
  private get canMove(): boolean {
    return !this.reduceQuery.matches && this.lastKeyIsOld && this.grid.offsetWidth > 0 && !document.hidden;
  }

  private wake(): void {
    if (this.awake) return;
    this.awake = true;
    this.accumulator = 0;
    gsap.ticker.add(this.tick);
  }

  private readonly tick = (_time: number, delta: number): void => {
    this.accumulator = Math.min(this.accumulator + delta / 1000, 0.05);
    let calm = false;
    while (this.accumulator >= STEP) {
      calm = this.sim.step();
      this.accumulator -= STEP;
    }
    this.paint();
    if (!calm) return;
    this.entering = false;
    this.clearPages();
    this.awake = false;
    gsap.ticker.remove(this.tick);
  };

  private paint(): void {
    const { track, hand, magnets } = this.sim;
    const slide = track.value;
    this.grid.style.transform = slide ? `translateX(${slide.toFixed(2)}px)` : '';
    for (const page of this.pages) page.el.style.transform = `translateX(${(slide + page.base).toFixed(2)}px)`;

    if (this.handDay) {
      const z = hand.z.value;
      const lean = gsap.utils.clamp(-14, 14, hand.x.velocity * 0.02);
      this.handEl.style.width = this.handEl.style.height = `${this.cell}px`;
      this.handEl.style.transform =
        `translate(${hand.x.value.toFixed(2)}px, ${(hand.y.value - 3 * z).toFixed(2)}px) rotate(${lean.toFixed(2)}deg) scale(${(1 + 0.14 * z).toFixed(3)})`;
    }

    for (const m of magnets.values()) {
      const el = this.elements.get(m.id);
      if (!el) continue;
      const resting = !m.x && !m.y && !m.z;
      if (resting) {
        // Touch the DOM only once when a magnet comes to rest.
        if (this.moving.delete(m.id) || el.style.transform) {
          el.style.transform = el.style.zIndex = el.style.opacity = '';
          el.style.removeProperty('--lift');
        }
        continue;
      }
      this.moving.add(m.id);
      const z = m.z;
      const up = Math.max(0, z);
      el.style.transform =
        `translate(${m.x.toFixed(2)}px, ${(m.y - 5 * up).toFixed(2)}px) perspective(160px) ` +
        `rotateX(${(m.tiltX * up).toFixed(2)}deg) rotateY(${(m.tiltY * up).toFixed(2)}deg) scale(${(1 + 0.3 * z).toFixed(3)})`;
      el.style.zIndex = up > 0.02 ? '10' : '';
      el.style.opacity = z > 1 ? gsap.utils.clamp(0, 1, (DROP_HEIGHT - z) / (DROP_HEIGHT - 1)).toFixed(2) : '';
      el.style.setProperty('--lift', Math.min(1, up).toFixed(2));
    }
  }
}

/** The seven days of the week a date is in, Monday first. */
function weekOf(id: string): string[] {
  const [y, m, d] = id.split('-').map(Number);
  const offset = (new Date(y, m - 1, d).getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(y, m - 1, d - offset + i);
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  });
}
