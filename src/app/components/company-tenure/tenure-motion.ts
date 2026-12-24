import { gsap } from 'gsap';
import { CONSTELLATIONS } from '../../shared/sky/constellations';
import { arrange, Rect, scatter } from '../../shared/sky/sky-layout';
import { FigureInput, Sky } from '../../shared/sky/sky';
import { Dust, makeDust, paintSky, sizeCanvas } from '../../shared/sky/sky-paint';

export interface TenureState {
  /** Finished years: one whole constellation each. */
  years: number;
  /** Share of the current year already gone, 0..1. */
  current: number;
}

const STEP = 1 / 120;
/** Closest years shown large; older ones hang far behind. */
const NEAR = 6;
/** A pointer just crossing the card does not bring the night. */
const INTENT = 0.08;
/** Just enough to smooth the edge of the night: it is a clean cut. */
const DUSK = 1.5;

/** Constellations shown for a length of service: finished years + current one. */
export function skyCount(years: number): number {
  return Math.min(CONSTELLATIONS.length, years + 1);
}

/**
 * Night over the seniority card. It falls from wherever the pointer came in,
 * lights one constellation per year, and leaves the way it came.
 * Knows nothing about Angular.
 */
export class TenureMotion {
  private readonly sky = new Sky();
  private readonly dusk = { radius: 0, x: 0, y: 0 };
  private readonly listeners = new AbortController();
  private readonly reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly resize: ResizeObserver;
  private state: TenureState | null = null;
  private hovered = false;
  /** The sky is over the whole window: the card waits behind it as it is. */
  private held = false;
  private dark = false;
  private intent?: gsap.core.Tween;
  private dust: Dust[] = [];
  private accumulator = 0;
  private ticking = false;
  private pointer = 'mouse';

  constructor(
    private readonly card: HTMLElement,
    private readonly night: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly events: { onFocus(index: number): void },
  ) {
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) =>
      card.addEventListener(type, fn, { signal: this.listeners.signal, passive: true });
    on('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.hovered = true;
      this.place(e);
      this.intent?.kill();
      this.intent = gsap.delayedCall(INTENT, () => this.refresh());
    });
    on('pointermove', (e) => e.pointerType === 'mouse' && this.look(e));
    on('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.hovered = false;
      this.intent?.kill();
      this.place(e);
      this.refresh();
    });
    on('pointerdown', (e) => (this.pointer = e.pointerType));

    this.resize = new ResizeObserver(() => this.layout());
    this.resize.observe(card);
    this.paintNight();
  }

  /** The time served, or null while there is nothing to show (or it is edited). */
  update(state: TenureState | null): void {
    this.state = state;
    if (state) this.layout();
    this.refresh();
  }

  // -------------------------------------------------------------- panorama

  /** Freeze while the panorama is open. True if the card is fully at night. */
  hold(): boolean {
    const covered = this.dark && this.dusk.radius >= this.fullRadius() - 1;
    this.held = true;
    this.intent?.kill();
    this.focus(-1);
    if (covered) this.sleep();
    return covered;
  }

  /** What the panorama needs to start or end exactly on the card, on screen. */
  snapshot() {
    const box = this.night.getBoundingClientRect();
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    const { camera } = this.sky;
    const spots: Record<string, { x: number; y: number; height: number }> = {};
    this.night.querySelectorAll<HTMLElement>('[data-fly]').forEach((el) => {
      const r = el.getBoundingClientRect();
      spots[el.dataset['fly']!] = { x: r.x + r.width / 2, y: r.y + r.height / 2, height: r.height };
    });
    return {
      rect: { x: box.x, y: box.y, width: box.width, height: box.height } as Rect,
      spots,
      starSize: this.starSize,
      dust: this.dust.map((d) => ({ ...d, x: d.x / width, y: d.y / height })),
      figures: this.sky.figures.map((f) => ({
        x: box.x + f.x + camera.x * f.near,
        y: box.y + f.y + camera.y * f.near,
        scale: f.scale,
        near: f.near,
        drawn: f.drawn,
        shown: f.shown,
      })),
    };
  }

  /** Get the night card ready to be landed on. False if there is none (touch). */
  land(): boolean {
    if (this.pointer !== 'mouse' || !this.state || !this.card.offsetWidth) return false;
    gsap.killTweensOf(this.dusk);
    this.dark = true;
    this.sky.open();
    this.sky.settle();
    this.dusk.radius = this.fullRadius();
    this.paintNight();
    this.paint();
    this.sleep();
    return true;
  }

  /** The panorama is gone. Night stays only if the pointer is over the card. */
  release(pointer: { x: number; y: number } | null): void {
    if (!this.held) return;
    this.held = false;
    const box = this.card.getBoundingClientRect();
    this.hovered =
      this.pointer === 'mouse' &&
      !!pointer &&
      pointer.x >= box.left &&
      pointer.x <= box.right &&
      pointer.y >= box.top &&
      pointer.y <= box.bottom;
    this.refresh();
    if (this.dark) this.wake();
  }

  destroy(): void {
    this.listeners.abort();
    this.resize.disconnect();
    this.intent?.kill();
    gsap.killTweensOf([this.dusk, this.night]);
    gsap.ticker.remove(this.tick);
  }

  // ----------------------------------------------------------------- night

  private get reduced(): boolean {
    return this.reduceQuery.matches;
  }

  private refresh(instant = false): void {
    if (this.held) return;
    const dark = !!this.state && this.hovered && this.card.offsetWidth > 0;
    if (dark === this.dark) return;
    this.dark = dark;
    if (dark) this.layout();
    if (!dark) this.focus(-1);
    if (dark) this.sky.open();
    else this.sky.close();

    const full = this.fullRadius();
    const radius = dark ? full : 0;
    if (instant || this.reduced) {
      this.sky.settle();
      gsap.killTweensOf([this.dusk, this.night]);
      if (instant) {
        this.dusk.radius = radius;
        gsap.set(this.night, { opacity: 1 });
      } else {
        // Reduced motion: the whole night fades, nothing travels.
        const from = this.dusk.radius > 0 ? Number(gsap.getProperty(this.night, 'opacity')) : 0;
        this.dusk.radius = full;
        gsap.fromTo(this.night, { opacity: from }, {
          opacity: dark ? 1 : 0,
          duration: 0.2,
          ease: 'power1.out',
          onComplete: () => {
            if (dark) return;
            this.dusk.radius = 0;
            gsap.set(this.night, { opacity: 1 });
            this.paintNight();
          },
        });
      }
      this.paintNight();
      this.paint();
      if (dark && !this.reduced) this.wake();
      return;
    }
    // Night already covers the card: dawn may start from any point of it.
    if (!dark) this.dusk.radius = Math.min(this.dusk.radius, full);
    gsap.to(this.dusk, {
      radius,
      duration: dark ? 0.6 : 0.4,
      ease: dark ? 'power3.out' : 'power2.out',
      overwrite: true,
      onUpdate: () => this.paintNight(),
    });
    this.wake();
  }

  /** Where the night starts from. Only moves when the edge is out of sight. */
  private place(event: MouseEvent): void {
    const covered = this.dusk.radius >= this.fullRadius() - 1;
    if (this.dusk.radius > 0 && !covered) return;
    Object.assign(this.dusk, this.toCard(event));
    if (covered) this.dusk.radius = this.fullRadius();
  }

  private fullRadius(): number {
    const { clientWidth: w, clientHeight: h } = this.card;
    const { x, y } = this.dusk;
    return Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + DUSK;
  }

  private paintNight(): void {
    const { radius, x, y } = this.dusk;
    const style = this.night.style;
    style.visibility = radius > 0 ? 'visible' : 'hidden';
    const mask =
      radius >= this.fullRadius() - 1
        ? 'none'
        : `radial-gradient(circle at ${x.toFixed(1)}px ${y.toFixed(1)}px, #000 ${Math.max(0, radius - DUSK).toFixed(1)}px, transparent ${radius.toFixed(1)}px)`;
    style.maskImage = mask;
  }

  // ------------------------------------------------------------------- sky

  private look(event: PointerEvent): void {
    if (!this.dark || this.reduced) {
      if (this.dark) this.focus(this.hit(event));
      return;
    }
    const { x, y } = this.toCard(event);
    // The sky leans away from the pointer; near years more than far ones.
    this.sky.camera.toX = (0.5 - x / this.card.clientWidth) * 9;
    this.sky.camera.toY = (0.5 - y / this.card.clientHeight) * 7;
    this.focus(this.hit(event));
  }

  private hit(event: PointerEvent): number {
    const { x, y } = this.toCard(event);
    return this.sky.hit(x, y, 18);
  }

  private focus(index: number): void {
    if (index === this.sky.focus) return;
    this.sky.focus = index;
    this.events.onFocus(index);
    if (this.reduced) {
      this.sky.figures.forEach((f, i) => (f.glow = i === index ? 1 : 0));
      this.paint();
    }
  }

  private toCard(event: MouseEvent): { x: number; y: number } {
    const box = this.card.getBoundingClientRect();
    // The card shrinks a little while pressed: undo that scale.
    const scale = box.width / this.card.offsetWidth || 1;
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
  }

  private layout(): void {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) {
      // Hidden mobile view: nothing to light until it is shown again.
      this.hovered = false;
      return this.refresh(true);
    }
    if (!this.state) return;
    const { years, current } = this.state;
    const count = skyCount(years);
    const figures = CONSTELLATIONS.slice(0, count);
    const split = Math.max(0, count - NEAR);
    const stage = this.stage();
    const near = arrange(figures.slice(split), stage, Math.min(24, stage.width * 0.04));
    const sizes = near.map((p, i) => ({
      x: p.x,
      y: p.y,
      width: figures[split + i].width * p.scale,
      height: figures[split + i].height * p.scale,
    }));
    const sky: Rect = { x: 8, y: 8, width: width - 16, height: height - 16 };
    const far = split
      ? scatter(
          figures.slice(0, split),
          sky,
          [...sizes, ...this.labels(), { x: 0, y: stage.y + stage.height, width, height }],
          Math.max(12, Math.min(34, Math.sqrt((width * height) / (split * 9)))),
        )
      : [];
    const pace = Math.min(0.09, 0.8 / count);
    const inputs: FigureInput[] = figures.map((figure, i) => ({
      figure,
      place: i < split ? far[i] : near[i - split],
      lit: i < years ? 1 : current,
      depth: i < split ? 0.3 : 1,
      // Oldest year first: the night tells the story in order.
      delay: 0.1 + i * pace,
    }));
    this.sky.sync(inputs);
    this.dust = makeDust({ x: 0, y: 0, width, height }, Math.min(160, Math.round((width * height) / 700)));
    if (this.dark && this.reduced) this.sky.settle();
    if (this.dark) {
      if (this.dusk.radius > 0 && !gsap.isTweening(this.dusk)) this.dusk.radius = this.fullRadius();
      this.paintNight();
      this.paint();
      this.wake();
    }
  }

  /** The part of the card left free by the figures, in card pixels. */
  private stage(): Rect {
    const el = this.night.querySelector<HTMLElement>('[data-stage]')!;
    return { x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
  }

  /** Title and edit icon: the far years stay out from behind them. */
  private labels(): Rect[] {
    return Array.from(this.night.querySelectorAll<HTMLElement>('[data-label]'), (el) => ({
      x: el.offsetLeft - 26,
      y: el.offsetTop - 4,
      width: el.offsetWidth + 34,
      height: el.offsetHeight + 8,
    }));
  }

  private wake(): void {
    if (this.ticking || this.reduced) return;
    this.ticking = true;
    this.accumulator = 0;
    gsap.ticker.add(this.tick);
  }

  private sleep(): void {
    this.ticking = false;
    gsap.ticker.remove(this.tick);
  }

  private readonly tick = (_time: number, delta: number): void => {
    this.accumulator = Math.min(this.accumulator + delta / 1000, 0.05);
    while (this.accumulator >= STEP) {
      this.sky.step(STEP);
      this.accumulator -= STEP;
    }
    if (this.sky.asleep && this.dusk.radius === 0) {
      this.sleep();
      return;
    }
    this.paint();
  };

  private get starSize(): number {
    return Math.min(1.7, Math.max(1.2, this.canvas.clientWidth / 220));
  }

  private paint(): void {
    const ctx = sizeCanvas(this.canvas);
    if (!ctx) return;
    ctx.clearRect(0, 0, this.canvas.clientWidth, this.canvas.clientHeight);
    paintSky(ctx, this.sky, {
      dust: this.dust,
      dustAlpha: 1,
      starSize: this.starSize,
      twinkle: !this.reduced,
    });
  }
}
