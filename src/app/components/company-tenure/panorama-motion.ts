import { gsap } from 'gsap';
import { CONSTELLATIONS } from '../../shared/sky/constellations';
import { Place, Rect, spread } from '../../shared/sky/sky-layout';
import { Sky } from '../../shared/sky/sky';
import { Dust, makeDust, paintSky, sizeCanvas } from '../../shared/sky/sky-paint';
import { skyCount, TenureMotion, TenureState } from './tenure-motion';

const STEP = 1 / 120;
const OPEN_SECONDS = 0.6;
const CLOSE_SECONDS = 0.45;
/** Just enough to smooth the edge of the night: it is a clean cut. */
const DUSK = 1.5;

const mix = (from: number, to: number, t: number) => from + (to - from) * t;

/** Where an element of the card sits on screen, for its copy to leave from. */
interface Spot {
  x: number;
  y: number;
  height: number;
}

/** A background star: `u`,`v` is its place as a share of the window (0..1). */
interface Speck extends Dust {
  u: number;
  v: number;
  peak: number;
  /** Already on the card, so it does not fade in. */
  old: boolean;
}

/**
 * The sky of the seniority card over the whole window. It is the same sky: the
 * card grows until it fills the screen and every star travels to its new place;
 * closing plays the same path back. Knows nothing about Angular.
 */
export class PanoramaMotion {
  private readonly sky = new Sky();
  /** 0: exactly the card. 1: the whole window. */
  private readonly view = { grown: 1, labels: 1, radius: Infinity };
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly listeners = new AbortController();
  private readonly backdrop: HTMLElement;
  private readonly labels: HTMLElement;
  private readonly flying: HTMLElement[];
  private state: TenureState;
  private isOpen = true;
  /** Point the night fell from, when the card itself was not at night. */
  private tap: { x: number; y: number } | null = null;
  private card!: ReturnType<TenureMotion['snapshot']>;
  private spots: { from: Spot; to: Spot }[] = [];
  private places: Place[] = [];
  private starSize = 2.4;
  private dust: Speck[] = [];
  private accumulator = 0;
  private pointer: { x: number; y: number } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly origin: TenureMotion,
    state: TenureState,
    event: MouseEvent,
    private readonly events: { onFocus(index: number): void; onClosed(): void },
  ) {
    this.state = state;
    this.backdrop = root.querySelector('[data-backdrop]')!;
    this.labels = root.querySelector('[data-names]')!;
    this.flying = Array.from(root.querySelectorAll<HTMLElement>('[data-fly]'));

    const signal = this.listeners.signal;
    root.addEventListener('pointermove', (e) => this.look(e), { signal, passive: true });
    window.addEventListener('resize', () => this.measure(), { signal });

    const keyboard = event.detail === 0;
    const at = { x: event.clientX, y: event.clientY };
    if (!keyboard) this.pointer = at;
    const covered = origin.hold();
    if (!covered && !keyboard) this.tap = at;
    this.card = origin.snapshot();
    this.measure();
    this.sky.open();
    if (covered) {
      // Take the stars exactly as they are, even half drawn.
      this.sky.figures.forEach((f, i) => {
        f.drawn = this.card.figures[i].drawn;
        f.shown = this.card.figures[i].shown;
      });
    }

    if (keyboard || this.reduced) {
      this.sky.settle();
      this.frame();
      if (!keyboard) gsap.fromTo(root, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: 'power1.out' });
    } else {
      this.view.labels = 0;
      if (covered) {
        this.view.grown = 0;
        // The press is answered at once: its light runs ahead of the window.
        this.sky.pulse(at.x, at.y, this.reach());
      } else {
        this.view.radius = 0;
      }
      this.frame();
      this.grow();
    }
    if (!this.reduced) gsap.ticker.add(this.tick);
  }

  get opened(): boolean {
    return this.isOpen;
  }

  update(state: TenureState): void {
    this.state = state;
    this.measure();
  }

  /** Back to the card. Can be reversed halfway with `reopen`. */
  close(instant: boolean): void {
    this.isOpen = false;
    this.focus(-1);
    this.sky.camera.toX = this.sky.camera.toY = 0;
    gsap.killTweensOf([this.view, this.root]);
    if (instant) return this.finish();
    if (this.reduced) {
      gsap.to(this.root, { opacity: 0, duration: 0.15, ease: 'power1.out', onComplete: () => this.finish() });
      return;
    }
    // Opened with a mouse, there is a night card to go back to; after a tap the
    // card is in daylight, and the night leaves through the same point.
    if (this.origin.land()) {
      this.tap = null;
      this.card = this.origin.snapshot();
      this.measure();
      gsap.to(this.view, {
        grown: 0,
        duration: CLOSE_SECONDS,
        ease: 'power3.inOut',
        onComplete: () => this.finish(),
      });
    } else {
      this.tap ??= this.pointer ?? { x: this.root.clientWidth / 2, y: this.root.clientHeight / 2 };
      this.view.radius = Math.min(this.view.radius, this.fullRadius());
      gsap.to(this.view, {
        radius: 0,
        duration: CLOSE_SECONDS,
        ease: 'power2.out',
        onComplete: () => this.finish(),
      });
    }
    gsap.to(this.view, { labels: 0, duration: 0.12, ease: 'power1.out' });
  }

  reopen(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    gsap.killTweensOf([this.view, this.root]);
    if (this.reduced) gsap.to(this.root, { opacity: 1, duration: 0.15, ease: 'power1.out' });
    else this.grow();
  }

  destroy(): void {
    this.listeners.abort();
    gsap.killTweensOf([this.view, this.root]);
    gsap.ticker.remove(this.tick);
  }

  private grow(): void {
    if (this.tap) {
      gsap.to(this.view, {
        radius: this.fullRadius(),
        duration: OPEN_SECONDS,
        ease: 'power3.out',
        onComplete: () => (this.view.radius = Infinity),
      });
    }
    gsap.to(this.view, { grown: 1, duration: OPEN_SECONDS, ease: 'power3.inOut' });
    gsap.to(this.view, { labels: 1, duration: 0.3, delay: OPEN_SECONDS * 0.75, ease: 'power1.out' });
  }

  private finish(): void {
    this.destroy();
    this.origin.release(this.pointer);
    this.events.onClosed();
  }

  // --------------------------------------------------------------- geometry

  private reach(): number {
    return Math.hypot(this.root.clientWidth, this.root.clientHeight);
  }

  private fullRadius(): number {
    return this.reach() + DUSK;
  }

  /** Resting place in the window, without the transform that flies it there. */
  private offset(el: HTMLElement): { left: number; top: number } {
    let left = 0;
    let top = 0;
    for (let at: HTMLElement | null = el; at && at !== this.root; at = at.offsetParent as HTMLElement | null) {
      left += at.offsetLeft;
      top += at.offsetTop;
    }
    return { left, top };
  }

  private measure(): void {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    const small = width < 640;
    const { years, current } = this.state;
    const figures = CONSTELLATIONS.slice(0, skyCount(years));

    this.spots = this.flying.map((el) => {
      const { left, top } = this.offset(el);
      const to = { x: left + el.offsetWidth / 2, y: top + el.offsetHeight / 2, height: el.offsetHeight };
      return { from: this.card.spots[el.dataset['fly']!] ?? to, to };
    });

    const data = this.flying.find((el) => el.dataset['fly'] === 'data')!;
    const top = small ? 72 : 88;
    const side = small ? 12 : 40;
    const stage: Rect = {
      x: side,
      y: top,
      width: width - side * 2,
      height: Math.max(80, this.offset(data).top - top - 12),
    };
    const cells = spread(figures, stage, small ? 20 : 48, small ? 30 : 38, small ? 2.4 : 3.8);
    this.places = cells.map((cell) => cell.place);
    // Many years make small figures: finer stars keep their shapes clear.
    const scale = this.places.reduce((sum, place) => sum + place.scale, 0) / figures.length;
    this.starSize = (small ? 1.5 : 2.4) * Math.min(1, Math.max(0.65, scale / 2));

    Array.from(this.labels.children).forEach((node, i) => {
      const cell = cells[i];
      if (!cell) return;
      const el = node as HTMLElement;
      const { place, box } = cell;
      const centre = place.x + (figures[i].width * place.scale) / 2;
      const room = 2 * Math.min(centre - box.x, box.x + box.width - centre) - 4;
      el.style.width = `${room.toFixed(1)}px`;
      el.style.transform = `translate(${(centre - room / 2).toFixed(1)}px, ${(place.y + figures[i].height * place.scale + (small ? 5 : 10)).toFixed(1)}px)`;
    });

    const pace = Math.min(0.09, 0.8 / figures.length);
    this.sky.sync(
      figures.map((figure, i) => ({
        figure,
        place: this.places[i],
        lit: i < years ? 1 : current,
        depth: 1,
        delay: this.tap ? 0.1 + i * pace : 0,
      })),
    );

    // The dust of the card spreads out with it; the rest fades in between.
    const box = { x: 0, y: 0, width: 1, height: 1 };
    const count = Math.min(520, Math.round((width * height) / 2800));
    const speck = (d: Dust, old: boolean): Speck => ({ ...d, u: d.x, v: d.y, peak: d.alpha, old });
    this.dust = [
      ...this.card.dust.map((d) => speck(d, true)),
      ...makeDust(box, Math.max(0, count - this.card.dust.length), 11).map((d) => speck(d, false)),
    ];
    this.frame();
  }

  // ------------------------------------------------------------------ frame

  private look(event: PointerEvent): void {
    this.pointer = { x: event.clientX, y: event.clientY };
    if (!this.isOpen || event.pointerType !== 'mouse') return;
    if (!this.reduced) {
      this.sky.camera.toX = (0.5 - event.clientX / this.root.clientWidth) * 26;
      this.sky.camera.toY = (0.5 - event.clientY / this.root.clientHeight) * 18;
    }
    if (this.view.grown > 0.9) this.focus(this.sky.hit(event.clientX, event.clientY, 34));
  }

  private focus(index: number): void {
    if (index === this.sky.focus) return;
    this.sky.focus = index;
    this.events.onFocus(index);
    if (this.reduced) {
      this.sky.figures.forEach((f, i) => (f.glow = i === index ? 1 : 0));
      this.frame();
    }
  }

  private readonly tick = (_time: number, delta: number): void => {
    this.accumulator = Math.min(this.accumulator + delta / 1000, 0.05);
    while (this.accumulator >= STEP) {
      this.sky.step(STEP);
      this.accumulator -= STEP;
    }
    this.frame();
  };

  /** Everything that depends on how far the window has grown. */
  private frame(): void {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    const t = this.view.grown;
    const { rect } = this.card;
    const x = mix(rect.x, 0, t);
    const y = mix(rect.y, 0, t);
    const w = mix(rect.width, width, t);
    const h = mix(rect.height, height, t);

    const style = this.root.style;
    style.clipPath =
      t === 1
        ? 'none'
        : `inset(${y.toFixed(1)}px ${(width - x - w).toFixed(1)}px ${(height - y - h).toFixed(1)}px ${x.toFixed(1)}px round ${mix(15, 0, t).toFixed(1)}px)`;
    const { radius } = this.view;
    style.maskImage =
      !this.tap || this.reduced || radius === Infinity
        ? 'none'
        : `radial-gradient(circle at ${this.tap.x}px ${this.tap.y}px, #000 ${Math.max(0, radius - DUSK).toFixed(1)}px, transparent ${radius.toFixed(1)}px)`;
    this.backdrop.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${w / width}, ${h / height})`;

    this.flying.forEach((el, i) => {
      const { from, to } = this.spots[i];
      const scale = mix(from.height / to.height, 1, t);
      el.style.transform = `translate(${mix(from.x - to.x, 0, t).toFixed(2)}px, ${mix(from.y - to.y, 0, t).toFixed(2)}px) scale(${scale.toFixed(4)})`;
    });

    this.sky.figures.forEach((f, i) => {
      const from = this.card.figures[i];
      const to = this.places[i];
      if (from) {
        f.x = mix(from.x, to.x, t);
        f.y = mix(from.y, to.y, t);
        f.scale = mix(from.scale, to.scale, t);
        f.near = f.depth = mix(from.near, 1, t);
        f.place = { x: f.x, y: f.y, scale: f.scale };
      }
    });

    for (const d of this.dust) {
      d.x = x + d.u * w;
      d.y = y + d.v * h;
      d.alpha = d.peak * (d.old ? 1 : t);
    }

    const { camera } = this.sky;
    this.labels.style.opacity = this.view.labels.toFixed(3);
    this.labels.style.transform = `translate(${camera.x.toFixed(2)}px, ${camera.y.toFixed(2)}px)`;

    const ctx = sizeCanvas(this.canvas, 1.5);
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    paintSky(ctx, this.sky, {
      dust: this.dust,
      dustAlpha: mix(1, 1.4, t),
      starSize: mix(this.card.starSize, this.starSize, t),
      twinkle: !this.reduced,
    });
  }
}
