import { gsap } from 'gsap';
import { Bead, BeadPile, STEP } from './bead-pile';

export interface DayState {
  ms: number;
  targetMs: number;
  running: boolean;
}

type Rgb = [number, number, number];

const HOUR = 3_600_000;
/** What a bead is worth, unless the target is unusually short or long. */
const BEAD_MS = 3 * 60_000;
const MIN_BEADS = 80;
const MAX_BEADS = 240;
/** The current bead grows in this many small steps, not every second. */
const GROWTH_STEPS = 12;
/** Share of the card covered by the whole day, and how tightly beads pack. */
const FILL = 0.83 * 0.84;
/** Speed (px/s) of the waves that travel through the pile. */
const WAVE = 650;

/** Resolution of the pile's outline, in px. */
const COLUMN = 2;

// power4.out = cubic-bezier(0.23, 1, 0.32, 1), --ease-out
const OUT = 'power4.out';

/** All motion of the card. Knows nothing about Angular or about keeping time. */
export class DailyMotion {
  private readonly pile = new BeadPile();
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly listeners = new AbortController();
  private readonly reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly resize: ResizeObserver;
  private readonly theme: MutationObserver;
  private colors!: Record<'early' | 'middle' | 'late' | 'ember' | 'flash' | 'goalEarly' | 'goalLate' | 'goalFlash', Rgb>;

  private state?: DayState;
  private count = MAX_BEADS;
  private reached = false;
  private poured = false;
  private entered = false;
  private entrance?: gsap.core.Timeline;
  private accumulator = 0;
  private awake = false;
  /** Keep painting until then: a colour tween is running on some bead. */
  private paintUntil = 0;
  private lastKey = -Infinity;

  constructor(
    private readonly root: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    /** White copy of the text, shown only where the pile covers it. */
    private readonly inverse: HTMLElement,
  ) {
    this.ctx = canvas.getContext('2d');
    this.readColors();
    this.measure();

    this.resize = new ResizeObserver(() => this.measure());
    this.resize.observe(root);
    this.theme = new MutationObserver(() => {
      this.readColors();
      this.draw();
    });
    this.theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    this.bindInput();
  }

  /** Bring the pile to `next`. Safe to call every second. */
  update(next: DayState): void {
    const prev = this.state;
    this.state = next;
    this.count = Math.min(MAX_BEADS, Math.max(MIN_BEADS, Math.round(next.targetMs / BEAD_MS)));
    if (!prev || prev.targetMs !== next.targetMs) this.fit();
    if (!this.pile.width) return;

    const byUser = !prev || prev.running !== next.running || Math.abs(next.ms - prev.ms) > 3000;
    this.reconcile(this.poured && byUser && performance.now() - this.lastKey < 200);
    this.poured = true;
  }

  destroy(): void {
    this.listeners.abort();
    this.resize.disconnect();
    this.theme.disconnect();
    this.entrance?.kill();
    gsap.ticker.remove(this.tick);
    gsap.killTweensOf([this.canvas, ...this.pile.beads, ...this.root.querySelectorAll('*')]);
  }

  // ------------------------------------------------------------ day → beads

  /** @param instant keyboard actions show their result with no motion. */
  private reconcile(instant: boolean): void {
    const { ms, targetMs, running } = this.state!;
    const { pile } = this;
    const unit = targetMs / this.count;
    const reached = ms >= targetMs;
    const whole = reached ? this.count : Math.min(this.count - 1, Math.floor(ms / unit));
    const part = reached ? 0 : Math.min(1, Math.max(0, ms / unit - whole));
    const wanted = whole + (!reached && (running || part > 0.04) ? 1 : 0);
    const wasReached = this.reached;
    this.reached = reached;
    const still = instant || this.reduced;

    let changed = false;
    let closed: Bead | undefined;
    const present = new Map(pile.beads.filter((b) => b.state !== 'leaving').map((b) => [b.index, b]));

    // Lost time leaves the way it came: up and out.
    for (const [index, bead] of present) {
      if (index < wanted) continue;
      changed = true;
      bead.state = 'leaving';
      bead.vy = -120 - 260 * Math.random();
    }

    const missing: Bead[] = [];
    for (let i = 0; i < wanted; i++) {
      const current = i === whole;
      const lit = current && running;
      const size = current ? Math.max(0.25, Math.ceil(part * GROWTH_STEPS) / GROWTH_STEPS) : 1;
      let bead = present.get(i);
      if (!bead) {
        bead = this.create(i, size, reached && !this.poured);
        pile.beads.push(bead);
        missing.push(bead);
        // It arrives burning, unless it belongs to time already in the past.
        bead.lit = lit;
        bead.ember = lit ? 1 : 0;
        changed = true;
        continue;
      }
      if (bead.size !== size) {
        bead.size = size;
        changed = true;
      }
      if (bead.lit === lit) continue;
      bead.lit = lit;
      changed = true;
      if (!lit && !current) closed = bead;
      gsap.to(bead, {
        ember: lit ? 1 : 0,
        duration: instant ? 0 : lit ? 0.25 : 0.9,
        ease: 'power1.out',
        overwrite: 'auto',
      });
      if (lit && !still) bead.vy -= 260;
    }
    this.rain(missing);
    this.keepPainting(1);

    if (instant || (this.reduced && changed)) {
      pile.settle();
      if (!instant) gsap.fromTo([this.canvas, this.inverse], { opacity: 0.3 }, { opacity: 1, duration: 0.2, overwrite: true });
    } else if (changed) {
      pile.stir();
    }
    if (reached !== wasReached) this.goalChanged(reached, still, closed);
    else if (closed && !still) this.hourClosed(closed);
    this.wake();
  }

  private create(index: number, size: number, done: boolean): Bead {
    return {
      index,
      size,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      state: 'free',
      lit: false,
      done: done ? 1 : 0,
      ember: 0,
      glow: 0,
    };
  }

  /** Drop beads from above the card, in order, so each hour is a layer. */
  private rain(beads: Bead[]): void {
    const { width, radius } = this.pile;
    const gap = radius * 2.3;
    const columns = Math.max(1, Math.floor(width / gap));
    beads.forEach((bead, i) => {
      const alone = beads.length < columns;
      bead.x = alone
        ? gsap.utils.random(radius, width - radius)
        : ((i % columns) + (Math.floor(i / columns) % 2 ? 0.75 : 0.25)) * (width / columns) + gsap.utils.random(-4, 4);
      bead.y = -radius - (alone ? i * 0.6 : Math.floor(i / columns)) * gap;
      bead.vx = gsap.utils.random(-70, 70);
      bead.vy = 260;
    });
  }

  // ----------------------------------------------------------- the big days

  /** A whole hour is in: its layer lights up from the bead that closed it. */
  private hourClosed(bead: Bead): void {
    const unit = this.state!.targetMs / this.count;
    const hour = this.hourOf(bead);
    if (Math.floor(((bead.index + 1) * unit) / HOUR + 0.001) === hour) return;
    for (const other of this.pile.beads) {
      if (this.hourOf(other) === hour) this.flash(other, 0.5, this.distance(bead, other) / WAVE);
    }
  }

  private goalChanged(reached: boolean, still: boolean, closed?: Bead): void {
    const { beads } = this.pile;
    if (reached && beads.every((b) => b.done === 1)) return;
    if (reached && !still) return this.celebrate(closed ?? beads[beads.length - 1]);
    // Including the parts of a wave that had not started yet.
    gsap.killTweensOf(beads, 'done');
    gsap.to(beads, { done: reached ? 1 : 0, duration: 0.3, ease: 'power1.out', overwrite: 'auto' });
  }

  /** Emerald spreads through the pile from the bead that completed the day. */
  private celebrate(origin: Bead): void {
    const { pile } = this;
    let last = 0;
    for (const bead of pile.beads) {
      const delay = this.distance(origin, bead) / WAVE;
      last = Math.max(last, delay);
      const lift = 190 * Math.exp(-delay * 1.6) + 60;
      gsap.to(bead, {
        done: 1,
        delay,
        duration: 0.12,
        ease: 'power1.out',
        onStart: () => {
          if (bead.state !== 'free') return;
          bead.vy -= lift;
          bead.vx += gsap.utils.random(-30, 30);
          pile.stir();
        },
      });
      this.flash(bead, 0.55, delay);
    }
    this.keepPainting(last + 1.3);
    if (!pile.width) return;
    const digits = this.root.querySelectorAll('[data-part="digits"]');
    gsap
      .timeline({ delay: 0.12 })
      .to(digits, { scale: 1.08, duration: 0.18, ease: 'power2.out' })
      .to(digits, { scale: 1, duration: 0.6, ease: 'back.out(2)' });
  }

  /** Light a bead up after `delay`, then let it fade. */
  private flash(bead: Bead, level: number, delay: number): void {
    gsap.delayedCall(delay, () => {
      if (this.listeners.signal.aborted) return;
      bead.glow = level;
      gsap.to(bead, { glow: 0, duration: 0.9, ease: 'power2.out', overwrite: 'auto' });
    });
    this.keepPainting(delay + 1);
  }

  private hourOf(bead: Bead): number {
    return Math.floor((bead.index * this.state!.targetMs) / this.count / HOUR + 0.001);
  }

  private distance(a: Bead, b: Bead): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  // -------------------------------------------------------- entrance, input

  private get reduced(): boolean {
    return this.reduceQuery.matches;
  }

  /**
   * Once, when the card is first seen. Never while hidden: to measure an element
   * with no layout GSAP moves it in the DOM, and it can come back out of order.
   */
  private enter(): void {
    if (this.entered) return;
    this.entered = true;
    if (this.reduced) return;
    const lines = this.root.querySelectorAll('[data-enter]');
    if (!lines.length) return;
    this.entrance = gsap
      .timeline()
      .from(lines, { y: 8, opacity: 0, duration: 0.45, ease: OUT, stagger: 0.04, clearProps: 'transform,opacity' });
  }

  private bindInput(): void {
    const options = { signal: this.listeners.signal, passive: true, capture: true };
    // Whatever changes right after a key press was asked for with the keyboard.
    window.addEventListener('keydown', () => (this.lastKey = performance.now()), options);
    window.addEventListener('pointerdown', () => (this.lastKey = -Infinity), options);

    const at = (e: PointerEvent) => {
      const box = this.root.getBoundingClientRect();
      const scale = this.pile.width / (box.width || 1);
      return { x: (e.clientX - box.left) * scale, y: (e.clientY - box.top) * scale };
    };
    this.root.addEventListener(
      'pointerdown',
      (e) => {
        this.entrance?.progress(1);
        if (this.reduced) return;
        const { x, y } = at(e);
        this.pile.shock(x, y, 420, this.pile.radius * 4.5);
        this.wake();
      },
      options,
    );
    this.root.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType !== 'mouse' || this.reduced) return;
        const { x, y } = at(e);
        const r = this.pile.radius * 0.8;
        this.pile.pointer = { x, y, r };
        const reach = r + this.pile.radius * 1.2;
        if (!this.pile.beads.some((b) => b.state === 'free' && Math.hypot(b.x - x, b.y - y) < reach)) return;
        this.pile.stir();
        this.wake();
      },
      options,
    );
    this.root.addEventListener(
      'pointerleave',
      () => {
        if (!this.pile.pointer) return;
        this.pile.pointer = null;
        this.pile.stir();
        this.wake();
      },
      { signal: this.listeners.signal },
    );
  }

  // ------------------------------------------------------------ loop, paint

  /** Follow the card's size. A hidden card (other mobile view) measures 0. */
  private measure(): void {
    const { pile, canvas } = this;
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    if (width === pile.width && height === pile.height) return;
    if (!width || !height) {
      pile.width = 0;
      return;
    }
    const before = { width: canvas.clientWidth && pile.width, height: pile.height };
    pile.width = width;
    pile.height = height;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fit();
    this.enter();

    if (before.width) {
      for (const bead of pile.beads) {
        bead.x *= width / before.width;
        bead.y = height - (before.height - bead.y) * (height / before.height);
      }
    }
    if (this.state) {
      this.reconcile(false);
      this.poured = true;
      // Resizing is not an event of the day: no show, just the new layout.
      if (before.width) pile.settle();
    }
    this.draw();
  }

  private fit(): void {
    const { pile } = this;
    pile.radius = Math.sqrt((pile.width * pile.height * FILL) / (this.count * Math.PI));
    pile.stir();
  }

  private keepPainting(seconds: number): void {
    this.paintUntil = Math.max(this.paintUntil, gsap.ticker.time + seconds);
    this.wake();
  }

  private wake(): void {
    if (this.awake) return;
    this.awake = true;
    this.accumulator = 0;
    gsap.ticker.add(this.tick);
  }

  private readonly tick = (time: number, delta: number): void => {
    const { pile } = this;
    if (pile.width && !pile.calm) {
      this.accumulator = Math.min(this.accumulator + delta / 1000, 0.05);
      while (this.accumulator >= STEP) {
        pile.step();
        this.accumulator -= STEP;
      }
    }
    this.draw();
    if ((pile.calm || !pile.width) && time > this.paintUntil) {
      this.awake = false;
      gsap.ticker.remove(this.tick);
    }
  };

  private readColors(): void {
    const style = getComputedStyle(this.root);
    const rgb = (name: string) => style.getPropertyValue(name).trim().split(/\s+/).map(Number) as Rgb;
    this.colors = {
      early: rgb('--bead-early'),
      middle: rgb('--bead-middle'),
      late: rgb('--bead-late'),
      ember: rgb('--bead-ember'),
      flash: rgb('--bead-flash'),
      goalEarly: rgb('--goal-early'),
      goalLate: rgb('--goal-late'),
      goalFlash: rgb('--goal-flash'),
    };
  }

  /** Each hour has its hue, each bead its own shade of it. */
  private colorOf(bead: Bead, burning = true): Rgb {
    const c = this.colors;
    const hours = Math.max(1, this.state!.targetMs / HOUR - 1);
    const layer = Math.min(1, this.hourOf(bead) / hours);
    const day = layer < 0.5 ? mix(c.early, c.middle, layer * 2) : mix(c.middle, c.late, layer * 2 - 1);
    const goal = mix(c.goalEarly, c.goalLate, layer);
    const shade = 0.9 + 0.2 * ((bead.index * 0.754877) % 1);
    const base = scale(mix(day, goal, bead.done), shade);
    return mix(mix(base, mix(c.flash, c.goalFlash, bead.done), bead.glow), c.ember, burning ? bead.ember : 0);
  }

  /**
   * The pile is one solid body: the skyline of the resting beads, filled down
   * to the floor in a darker shade, with the beads on top. The same outline
   * (plus the beads in the air) clips the white copy of the text.
   */
  private draw(): void {
    const { ctx, pile } = this;
    if (!ctx || !pile.width || !this.state) return;
    const { width, height, radius } = pile;
    ctx.clearRect(0, 0, width, height);

    const resting = pile.resting();
    const skyline = this.skyline(resting);
    let outline = '';
    if (resting.size) {
      outline = `M0 ${height}`;
      skyline.forEach((y, i) => (outline += `L${Math.min(width, i * COLUMN)} ${y.toFixed(1)}`));
      outline += `L${width} ${height}Z`;
      ctx.save();
      ctx.clip(new Path2D(outline));
      // Wide first, so no pore is left unpainted; then each one near its bead.
      for (const reach of [radius * 2, radius * 0.6]) {
        for (const bead of resting) {
          this.disc(bead, pile.radiusOf(bead) + reach, scale(this.colorOf(bead, false), 0.8));
        }
      }
      ctx.restore();
    }
    for (const bead of pile.beads) {
      const r = pile.radiusOf(bead);
      if (bead.y < -r) continue;
      this.disc(bead, r, this.colorOf(bead));
      if (!resting.has(bead) || bead.y - r < skyline[Math.round(bead.x / COLUMN)] + 1) {
        const d = (r * 2).toFixed(1);
        const a = r.toFixed(1);
        outline += `M${(bead.x - r).toFixed(1)} ${bead.y.toFixed(1)}a${a} ${a} 0 1 1 ${d} 0a${a} ${a} 0 1 1 -${d} 0Z`;
      }
    }
    this.inverse.style.clipPath = `path("${outline || 'M0 0'}")`;
  }

  /**
   * How high the body reaches, column by column. It stops just below the centre
   * of the top beads and is narrower than them, so they keep their round shoulders;
   * next to a wall it goes all the way.
   */
  private skyline(resting: Set<Bead>): Float32Array {
    const { pile } = this;
    const tops = new Float32Array(Math.ceil(pile.width / COLUMN) + 1).fill(pile.height);
    for (const bead of resting) {
      const r = pile.radiusOf(bead);
      // Lying on the floor it has nothing under it to fill.
      if (bead.y + r > pile.height - 2) continue;
      const nearWall = r + pile.radius * 0.8;
      const left = bead.x < nearWall ? 0 : bead.x - r * 0.7;
      const right = bead.x > pile.width - nearWall ? pile.width : bead.x + r * 0.7;
      const last = Math.min(tops.length - 1, Math.ceil(right / COLUMN));
      for (let i = Math.floor(left / COLUMN); i <= last; i++) tops[i] = Math.min(tops[i], bead.y + r * 0.3);
    }
    // Close the cracks narrower than a bead, up to their lower side.
    const reach = Math.round((pile.radius * 1.1) / COLUMN);
    const raised = slide(tops, reach, Math.min);
    return slide(raised, reach, Math.max);
  }

  private disc(bead: Bead, r: number, color: Rgb): void {
    const ctx = this.ctx!;
    ctx.fillStyle = css(color);
    ctx.beginPath();
    ctx.arc(bead.x, bead.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function scale([r, g, b]: Rgb, k: number): Rgb {
  return [Math.min(255, r * k), Math.min(255, g * k), Math.min(255, b * k)];
}

/** Lowest or highest value around each position, `reach` to each side. */
function slide(values: Float32Array, reach: number, pick: (a: number, b: number) => number): Float32Array {
  return values.map((_, i) => {
    let best = values[i];
    const last = Math.min(values.length - 1, i + reach);
    for (let j = Math.max(0, i - reach); j <= last; j++) best = pick(best, values[j]);
    return best;
  });
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function css([r, g, b]: Rgb): string {
  return `rgb(${r | 0} ${g | 0} ${b | 0})`;
}
