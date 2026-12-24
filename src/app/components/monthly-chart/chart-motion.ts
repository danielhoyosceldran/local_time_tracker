import { gsap } from 'gsap';
import { Rgb, blend, css, paintBoil, paintDrop } from '../../shared/bar-mood-paint';
import { cssVar } from '../../utils/css-var';
import { Block, BlockBoard, BlockPage, Goal, STEP } from './block-board';
import { ChartBlock } from './chart-blocks';

/** What the chart shows now, in hours. */
export interface Scene {
  piled: boolean;
  blocks: ChartBlock[];
  /** Per bucket, what it had to reach; `y` in hours. */
  goals: Goal[];
  /** Bucket the running timer counts in, or -1. */
  running: number;
}

/** Where Chart.js put the axes, in CSS px of the canvas. */
export interface Plot {
  canvasWidth: number;
  canvasHeight: number;
  left: number;
  top: number;
  width: number;
  height: number;
  pxPerHour: number;
}

/** Why the scene is new. `originX` is the button pressed, in px of the canvas. */
export type Change =
  | { kind: 'enter' }
  | { kind: 'reshape'; originX: number }
  | { kind: 'turn'; direction: 1 | -1 };

/** Piles take this share of their slot, up to a width. Shared with the bars Chart.js hit-tests. */
export const PILE_SHARE = 0.72;
export const PILE_MAX = 40;
/** Seconds the wave takes to cross the chart. */
const ENTER_WAVE = 0.45;
const RESHAPE_WAVE = 0.16;

const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/**
 * Worked time as blocks: in the intervals view they float at their time of day,
 * in the hours view they fall and pile up towards the mark of each day, and turn
 * green if they reach it. The bar being counted boils, in orange; the one under
 * the pointer sweats. Draws under the Chart.js canvas, which keeps the axes and
 * the tooltip.
 * Knows nothing about Angular.
 */
export class ChartMotion {
  private readonly board = new BlockBoard();
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly listeners = new AbortController();
  private readonly reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  private plot?: Plot;
  private colors!: Record<'short' | 'done' | 'live', Rgb>;
  private markColor = '';
  private awake = false;
  /** Nothing moves but what boils or sweats: only those bars are painted. */
  private resting = false;
  private painted = new Set<number>();
  private visible = true;
  private readonly sight = new IntersectionObserver((entries) => {
    this.visible = entries[entries.length - 1].isIntersecting;
    if (this.visible) this.wake();
  });
  private accumulator = 0;
  private lastKey = -Infinity;

  constructor(
    private readonly host: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.ctx = canvas.getContext('2d');
    this.bindInput();
    this.sight.observe(host);
  }

  /** Bring the blocks to `scene`. Without a `change`, only what differs moves. */
  sync(scene: Scene, plot: Plot, change: Change | null): void {
    const before = this.plot;
    const resized = !before || before.canvasWidth !== plot.canvasWidth || before.canvasHeight !== plot.canvasHeight;
    const settled = resized && !!before && this.board.calm;
    this.plot = plot;
    this.colors = { short: rgb(cssVar('--tt-chart-short')), done: rgb(cssVar('--tt-chart-done')), live: rgb(cssVar('--tt-chart-live')) };
    this.markColor = cssVar('--tt-chart-mark');
    if (resized) this.resize(plot);

    const instant = change?.kind !== 'enter' && performance.now() - this.lastKey < 200;
    const still = instant || this.reduced;
    if (change?.kind === 'turn') {
      this.board.turn(change.direction);
    } else if (before && !resized) {
      // The labels of the axes changed width: the blocks stay where they were.
      this.board.page.shift(before.left - plot.left, plot.top + plot.height - before.top - before.height);
    }

    const page = this.board.page;
    const slot = plot.width / Math.max(1, scene.goals.length);
    const reshaped = change?.kind === 'reshape' || change?.kind === 'enter';
    page.layout({
      targets: scene.blocks.map((b) => ({
        key: b.key,
        bucket: b.bucket,
        x: (b.bucket + 0.5) * slot,
        y: b.base * plot.pxPerHour,
        h: Math.max(1, b.size * plot.pxPerHour),
      })),
      goals: scene.goals.map((g) => ({ ...g, y: g.y === null ? null : g.y * plot.pxPerHour })),
      running: scene.running,
      piled: scene.piled,
      height: plot.height,
      fresh: reshaped,
      delay: this.wave(change, plot),
    });
    if (change || still) this.look(page, scene.piled, still || change?.kind !== 'reshape');

    if (change?.kind === 'turn') page.settle();
    if (still || (settled && !change)) this.board.settle();
    if (this.reduced && change && !instant) {
      gsap.fromTo(this.canvas, { opacity: 0.2 }, { opacity: 1, duration: 0.2, ease: 'power1.out', overwrite: true });
    }
    this.draw();
    this.wake();
  }

  destroy(): void {
    this.listeners.abort();
    this.sight.disconnect();
    gsap.ticker.remove(this.tick);
    gsap.killTweensOf([this.canvas, ...this.board.pages]);
  }

  private get reduced(): boolean {
    return this.reduceQuery.matches;
  }

  /** The entrance goes with the days; any other change starts at the button pressed. */
  private wave(change: Change | null, plot: Plot): (x: number) => number {
    if (change?.kind === 'enter') return (x) => (x / plot.width) * ENTER_WAVE;
    if (change?.kind !== 'reshape') return () => 0;
    const origin = change.originX - plot.left;
    return (x) => Math.min(1, Math.abs(x - origin) / plot.width) * RESHAPE_WAVE;
  }

  private look(page: BlockPage, piled: boolean, instant: boolean): void {
    const gap = piled ? 1 : 0;
    gsap.killTweensOf(page);
    if (instant) page.gap = gap;
    else gsap.to(page, { gap, duration: 0.3, ease: 'power2.out' });
  }

  private resize(plot: Plot): void {
    const ratio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(plot.canvasWidth * ratio);
    this.canvas.height = Math.round(plot.canvasHeight * ratio);
    this.canvas.style.width = `${plot.canvasWidth}px`;
    this.canvas.style.height = `${plot.canvasHeight}px`;
    this.ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  private bindInput(): void {
    const { signal } = this.listeners;
    const options = { signal, passive: true, capture: true };
    // Whatever changes right after a key press was asked for with the keyboard.
    window.addEventListener('keydown', () => (this.lastKey = performance.now()), options);
    window.addEventListener('pointerdown', () => (this.lastKey = -Infinity), options);

    this.host.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || !this.plot) return;
      const { left, top, width, height } = this.plot;
      const box = this.host.getBoundingClientRect();
      const x = (e.clientX - box.left - left) / width;
      const y = (e.clientY - box.top - top) / height;
      const inside = x >= 0 && x < 1 && y >= 0 && y <= 1;
      this.hover(inside ? Math.floor(x * this.board.page.buckets) : -1);
    }, options);
    this.host.addEventListener('pointerleave', () => this.hover(-1), { signal, passive: true });
  }

  private hover(bucket: number): void {
    const { page } = this.board;
    this.host.style.cursor = page.topOf(bucket) ? 'pointer' : '';
    if (page.hovered === bucket) return;
    page.hovered = bucket;
    this.wake();
  }

  private wake(): void {
    this.resting = false;
    if (this.awake) return;
    this.awake = true;
    this.accumulator = 0;
    gsap.ticker.add(this.tick);
  }

  private readonly tick = (_time: number, delta: number): void => {
    this.accumulator = Math.min(this.accumulator + delta / 1000, 0.05);
    const { board } = this;
    const lively = !this.reduced;
    while (this.accumulator >= STEP) {
      if (!this.resting) board.step();
      for (const page of board.pages) page.stepMood(lively);
      this.accumulator -= STEP;
    }
    const wasResting = this.resting;
    if (!wasResting && board.calm && !gsap.isTweening(board.page)) {
      // Lands on the exact values, whatever fraction of a pixel was left.
      board.settle();
      this.resting = true;
    }
    const { page } = board;
    const { mood } = page;
    // Out of sight (another mobile view, scrolled away) nothing keeps boiling.
    const quiet = !mood.active && !(lively && (page.running >= 0 || page.hovered >= 0));
    if (this.resting && (quiet || !this.visible)) {
      this.awake = false;
      gsap.ticker.remove(this.tick);
    }
    const moody = new Set(mood.drops.map((d) => d.bucket));
    if (mood.heat > 0 || mood.spits.length) moody.add(page.boiler);
    this.draw(wasResting ? new Set([...moody, ...this.painted]) : undefined);
    this.painted = moody;
  };

  // --------------------------------------------------------------- painting

  /** The whole chart, or only some buckets of a chart at rest. */
  private draw(only?: Set<number>): void {
    const { ctx, plot } = this;
    if (!ctx || !plot || only?.size === 0) return;
    const { left, top, width, height } = plot;
    ctx.save();
    if (only) {
      const slot = width / Math.max(1, this.board.page.buckets);
      ctx.beginPath();
      for (const bucket of only) {
        const from = Math.floor(left + bucket * slot);
        ctx.rect(from, 0, Math.ceil(left + (bucket + 1) * slot) - from, plot.canvasHeight);
      }
      ctx.clip();
    }
    ctx.clearRect(0, 0, plot.canvasWidth, plot.canvasHeight);
    ctx.beginPath();
    // While pages go by, nothing crosses the hours axis.
    const edge = this.board.pages.length > 1 ? left : 0;
    ctx.rect(edge, 0, left + width + 6 - edge, top + height + 4);
    ctx.clip();
    for (const page of this.board.pages) {
      ctx.save();
      ctx.translate(left + (page.index - this.board.camera) * (width + 24), top + height);
      this.drawBlocks(ctx, page, plot, only);
      this.drawMood(ctx, page, plot);
      this.drawMarks(ctx, page, plot);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawBlocks(ctx: CanvasRenderingContext2D, page: BlockPage, plot: Plot, only?: Set<number>): void {
    const w = this.pileWidth(page, plot);
    ctx.save();
    // Blocks never show under the floor.
    ctx.beginPath();
    ctx.rect(-plot.width, -plot.height * 4, plot.width * 3, plot.height * 4);
    ctx.clip();
    for (const b of page.blocks) {
      if (only && !only.has(b.bucket)) continue;
      if (b.y > plot.height + 8 || b.y + b.h < 0) continue;
      const open = page.open[b.bucket] ?? 0;
      // The gap is taken from the bottom, so the top of the pile stays true.
      // Thin blocks (a year) touch each other, or the pile would look striped.
      const roomy = Math.min(1, Math.max(0, (b.h - 5) / 6));
      const gap = b.y < 0.5 ? 0 : Math.min(b.h * 0.3, (1.5 + 2 * open) * roomy) * page.gap;
      const h = b.h - gap;
      ctx.globalAlpha = b.alpha;
      ctx.fillStyle = css(this.colourOf(b));
      ctx.beginPath();
      ctx.roundRect(b.x - w / 2 + this.board.lean * (b.y + b.h / 2), -b.y - b.h, w, h, Math.min(0.5 + 2.5 * roomy, h / 2, w / 4));
      ctx.fill();
    }
    ctx.restore();
  }

  /** What boils and what sweats, over the bars. */
  private drawMood(ctx: CanvasRenderingContext2D, page: BlockPage, plot: Plot): void {
    const { mood } = page;
    if (!mood.active) return;
    const width = this.pileWidth(page, plot);
    const bar = (top: Block, y: number) => ({
      x: ((top.bucket + 0.5) * plot.width) / page.buckets + this.board.lean * y,
      width,
      colour: this.colourOf(top),
    });
    ctx.save();
    ctx.beginPath();
    ctx.rect(-plot.width, -plot.height * 4, plot.width * 3, plot.height * 4);
    ctx.clip();
    ctx.globalAlpha = 1;
    const running = page.topOf(page.boiler);
    const span = page.spans(page.boiler).at(-1);
    if (running && span) paintBoil(ctx, mood, bar(running, span.top), span, true);
    for (const drop of mood.drops) {
      const top = page.topOf(drop.bucket);
      if (top) paintDrop(ctx, drop, bar(top, drop.y));
    }
    ctx.restore();
  }

  /** A short shelf across each pile, a bit wider than it, cut out from what is behind. */
  private drawMarks(ctx: CanvasRenderingContext2D, page: BlockPage, plot: Plot): void {
    const slot = plot.width / Math.max(1, page.buckets);
    const w = Math.min(slot - 2, this.pileWidth(page, plot) + 5);
    const bar = (m: { bucket: number; y: number }, grow: number) => {
      const x = (m.bucket + 0.5) * slot + this.board.lean * m.y;
      ctx.beginPath();
      ctx.roundRect(x - w / 2 - grow, -m.y - 1.25 - grow, w + 2 * grow, 2.5 + 2 * grow, 1.25 + grow);
      ctx.fill();
    };
    for (const m of page.marks) {
      ctx.globalAlpha = Math.min(1, m.alpha * 1.6);
      ctx.globalCompositeOperation = 'destination-out';
      bar(m, 1.25);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = m.alpha;
      ctx.fillStyle = this.markColor;
      bar(m, 0);
    }
  }

  private pileWidth(page: BlockPage, plot: Plot): number {
    return Math.min(PILE_MAX, (plot.width / Math.max(1, page.buckets)) * PILE_SHARE);
  }

  private colourOf({ done, live }: Block): Rgb {
    const { colors } = this;
    return blend(blend(colors.short, colors.done, done), colors.live, live);
  }
}
