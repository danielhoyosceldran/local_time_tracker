import { gsap } from 'gsap';
import { BarMood, STEP, Span } from '../../shared/bar-mood';
import { Rgb, paintBoil, paintDrop } from '../../shared/bar-mood-paint';

export interface WeekBars {
  /** Per day, the solid parts of its bar as shares of the track, from the floor up. Empty without hours. */
  spans: Span[][];
  /** The day being counted, or -1. */
  running: number;
}

/** emerald-400, like the bars. */
const COLOUR: Rgb = [52, 211, 153];
/** Room around the bar, in px, for the spatters and the drops on its edges: see `.mood`. */
const ABOVE = 16;
const SIDE = 4;

/**
 * Today's bar simmers while it is counted, and boils over under the mouse; any
 * other bar sweats. Each bar has a canvas inside the wrapper WeekMotion springs,
 * so the drops go with it. Only the canvases with something on them are painted.
 */
export class WeekMood {
  private readonly mood = new BarMood();
  private bars: WeekBars = { spans: [], running: -1 };
  /** The bar that boils, or that still cools down after the timer stopped. */
  private boiler = -1;
  private hovered = -1;
  private awake = false;
  private visible = true;
  private accumulator = 0;
  private painted = new Set<number>();
  private readonly reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly sight = new IntersectionObserver((entries) => {
    this.visible = entries[entries.length - 1].isIntersecting;
    if (this.visible) this.wake();
  });

  constructor(private readonly root: HTMLElement) {
    this.sight.observe(root);
  }

  update(bars: WeekBars): void {
    this.bars = bars;
    if (bars.running >= 0) this.boiler = bars.running;
    this.wake();
  }

  /** The bar under the mouse, or -1. */
  hover(index: number): void {
    this.hovered = index;
    this.wake();
  }

  destroy(): void {
    this.sight.disconnect();
    gsap.ticker.remove(this.tick);
  }

  private wake(): void {
    if (this.awake) return;
    this.awake = true;
    this.accumulator = 0;
    gsap.ticker.add(this.tick);
  }

  private readonly tick = (_time: number, delta: number): void => {
    const { mood, hovered } = this;
    const { running, spans } = this.bars;
    const boiling = running >= 0 && !this.reduceQuery.matches;
    const nervous = hovered !== running && spans[hovered]?.length && !this.reduceQuery.matches ? hovered : -1;
    const canvases = this.root.querySelectorAll<HTMLCanvasElement>('canvas.mood');
    const track = Math.max(0, (canvases[0]?.offsetHeight ?? 0) - ABOVE);
    const inPx = (day: number) => (spans[day] ?? []).map((s) => ({ bottom: s.bottom * track, top: s.top * track }));

    this.accumulator = Math.min(this.accumulator + delta / 1000, 0.05);
    while (this.accumulator >= STEP) {
      mood.step({ boiling, watched: hovered === running, nervous, spans: inPx });
      this.accumulator -= STEP;
    }

    const moody = new Set(mood.drops.map((d) => d.bucket));
    if (mood.heat > 0) moody.add(this.boiler);
    for (const day of new Set([...moody, ...this.painted])) {
      if (canvases[day]) this.draw(canvases[day], day, inPx(day));
    }
    this.painted = moody;

    // Out of sight (another mobile view, scrolled away) nothing keeps boiling.
    if (this.visible && (mood.active || boiling || nervous >= 0)) return;
    this.awake = false;
    gsap.ticker.remove(this.tick);
  };

  private draw(canvas: HTMLCanvasElement, day: number, spans: Span[]): void {
    const ctx = canvas.getContext('2d');
    const { offsetWidth: width, offsetHeight: height } = canvas;
    if (!ctx || !width) return;
    const ratio = window.devicePixelRatio || 1;
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.translate(0, height);
    const bar = { x: width / 2, width: width - 2 * SIDE, colour: COLOUR };
    const top = spans.at(-1);
    if (day === this.boiler && top) paintBoil(ctx, this.mood, bar, top);
    for (const drop of this.mood.drops) if (drop.bucket === day) paintDrop(ctx, drop, bar);
  }
}
