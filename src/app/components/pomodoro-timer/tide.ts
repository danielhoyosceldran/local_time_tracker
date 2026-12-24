import { gsap } from 'gsap';

const COLUMNS = 48;
const STEP = 1 / 120;
const DRY = -0.04;

interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

/**
 * A small water simulation rendered as a `clip-path`.
 *
 * `front` holds a colour-inverted copy of the card, so clipping it to the water
 * makes everything below the surface (and inside each droplet) change colour.
 * The level is a spring and the surface is a row of coupled springs, so every
 * interaction can interrupt the previous one without a jump.
 */
export class Tide {
  private readonly y = new Float32Array(COLUMNS);
  private readonly v = new Float32Array(COLUMNS);
  private drops: Drop[] = [];
  private width = 0;
  private height = 0;
  private level = DRY;
  private levelVelocity = 0;
  private target = DRY;
  private time = 0;
  private accumulator = 0;
  private awake = false;
  private skipFrame = false;
  /** Ambient swell amount, tweened by GSAP: 0 is a still surface, 1 is running. */
  private readonly ambient = { swell: 0 };
  private readonly resize: ResizeObserver;

  constructor(
    host: HTMLElement,
    private readonly front: HTMLElement,
    private readonly back: HTMLElement,
    private readonly reduced: () => boolean,
  ) {
    this.measure(host);
    this.resize = new ResizeObserver(() => {
      const wasHidden = !this.width;
      this.measure(host);
      // Nobody saw what happened meanwhile: show the water where it is now.
      if (wasHidden && this.width) {
        this.settle();
        this.wake();
      }
      this.render();
    });
    this.resize.observe(host);
    this.render();
  }

  /** Jump to a level (0..1 of the card height) without animating. */
  set(level: number): void {
    this.level = level;
    this.levelVelocity = 0;
    this.target = level;
    this.render();
  }

  rise(level: number): void {
    const wasDry = this.target <= 0;
    this.target = level;
    if (!this.reduced()) return this.wake();
    this.set(level);
    if (wasDry) gsap.fromTo(this.layers, { opacity: 0 }, { opacity: 1, duration: 0.2, overwrite: true });
  }

  drain(): void {
    if (!this.reduced()) {
      this.target = DRY;
      return this.wake();
    }
    this.target = DRY;
    gsap.to(this.layers, {
      opacity: 0,
      duration: 0.2,
      overwrite: true,
      onComplete: () => {
        this.set(DRY);
        gsap.set(this.layers, { opacity: 1 });
      },
    });
  }

  swell(amount: number): void {
    gsap.to(this.ambient, {
      swell: this.reduced() ? 0 : amount,
      duration: amount ? 0.8 : 0.5,
      ease: 'power2.out',
      overwrite: true,
    });
    this.wake();
  }

  /** Push the surface at `x` (0..1). Negative force pushes down. */
  splash(x: number, force: number, spread = 3): void {
    if (this.reduced()) return;
    const centre = x * (COLUMNS - 1);
    for (let i = 0; i < COLUMNS; i++) {
      this.v[i] += force * Math.exp(-((i - centre) ** 2) / (2 * spread * spread));
    }
    this.wake();
  }

  /** Tilt the whole body of water. 1 throws it right, -1 left. */
  slosh(direction: number, force = 70): void {
    if (this.reduced()) return;
    for (let i = 0; i < COLUMNS; i++) {
      this.v[i] -= direction * force * Math.cos((Math.PI * i) / (COLUMNS - 1));
    }
    this.wake();
  }

  /** Throw droplets out of the surface around `x` (0..1). */
  spray(x: number, count: number, spread: number, power: number): void {
    if (this.reduced() || !this.width) return;
    const surface = Math.max(0, this.surfaceAt(x));
    for (let i = 0; i < count; i++) {
      this.drops.push({
        x: gsap.utils.clamp(4, this.width - 4, (x + gsap.utils.random(-spread, spread)) * this.width),
        y: surface,
        vx: gsap.utils.random(-70, 70),
        vy: power * gsap.utils.random(0.55, 1),
        r: gsap.utils.random(1.5, 4.5),
      });
    }
    this.wake();
  }

  /** Distance in px from the bottom of the card to the surface at `x` (0..1). */
  surfaceAt(x: number): number {
    const column = Math.round(gsap.utils.clamp(0, 1, x) * (COLUMNS - 1));
    return this.level * this.height + this.y[column];
  }

  get wet(): boolean {
    return this.level > 0;
  }

  destroy(): void {
    this.resize.disconnect();
    gsap.ticker.remove(this.tick);
    gsap.killTweensOf([this.ambient, ...this.layers]);
  }

  private get layers(): HTMLElement[] {
    return [this.front, this.back];
  }

  private measure(host: HTMLElement): void {
    this.width = host.clientWidth;
    this.height = host.clientHeight;
    if (!this.width) this.drops = [];
  }

  private wake(): void {
    // A hidden card (another mobile view) has no size: it wakes when shown.
    if (this.awake || !this.width) return;
    this.awake = true;
    this.accumulator = 0;
    gsap.ticker.add(this.tick);
  }

  private sleep(): void {
    this.awake = false;
    gsap.ticker.remove(this.tick);
  }

  /** Still water at its level. */
  private settle(): void {
    this.y.fill(0);
    this.v.fill(0);
    this.level = this.target;
    this.levelVelocity = 0;
  }

  private readonly tick = (_time: number, delta: number): void => {
    if (!this.width) return this.sleep();
    this.accumulator = Math.min(this.accumulator + delta / 1000, 0.05);
    while (this.accumulator >= STEP) {
      this.simulate();
      this.accumulator -= STEP;
    }

    const calm = this.isCalm();
    if (calm && this.ambient.swell === 0 && !gsap.isTweening(this.ambient)) {
      this.settle();
      this.sleep();
      return this.render();
    }
    // Only the slow ambient swell is moving: half the frames are enough.
    this.skipFrame = calm && !this.skipFrame;
    if (!this.skipFrame) this.render();
  };

  private isCalm(): boolean {
    if (this.drops.length) return false;
    if (Math.abs(this.target - this.level) > 0.001 || Math.abs(this.levelVelocity) > 0.002) return false;
    for (let i = 0; i < COLUMNS; i++) {
      if (Math.abs(this.y[i]) > 0.1 || Math.abs(this.v[i]) > 1) return false;
    }
    return true;
  }

  private simulate(): void {
    const { y, v } = this;
    this.time += STEP;

    this.levelVelocity += (48 * (this.target - this.level) - 9.5 * this.levelVelocity) * STEP;
    this.level += this.levelVelocity * STEP;

    for (let i = 0; i < COLUMNS; i++) {
      const left = y[i ? i - 1 : 0];
      const right = y[i < COLUMNS - 1 ? i + 1 : i];
      v[i] += (3200 * (left + right - 2 * y[i]) - 14 * y[i] - 2.4 * v[i]) * STEP;
    }
    for (let i = 0; i < COLUMNS; i++) y[i] += v[i] * STEP;

    this.drops = this.drops.filter((drop) => {
      drop.vy -= 900 * STEP;
      drop.x += drop.vx * STEP;
      drop.y += drop.vy * STEP;
      if (drop.x < drop.r || drop.x > this.width - drop.r) drop.vx *= -0.6;
      const x = drop.x / this.width;
      const landed = drop.vy < 0 && drop.y < Math.max(-drop.r, this.surfaceAt(x));
      if (landed && this.wet) this.splash(x, -14 * drop.r, 1.2);
      return !landed;
    });
  }

  private render(): void {
    const hidden = this.level <= 0 && !this.drops.length;
    for (const layer of this.layers) layer.style.visibility = hidden ? 'hidden' : 'visible';
    if (hidden) return;
    this.front.style.clipPath = `path("${this.surfacePath(false)}${this.dropsPath()}")`;
    this.back.style.clipPath = `path("${this.surfacePath(true)}")`;
  }

  private surfacePath(isBack: boolean): string {
    const { width, height, time } = this;
    const base = this.level * height;
    if (base <= 0) return 'M0 0';
    // Waves fade out as the water gets shallow, so it never peeks over a dry floor.
    const depth = Math.min(1, base / 14);
    const swell = this.ambient.swell;
    const phase = isBack ? 2.1 : 0;
    const at = (i: number): [number, number] => {
      const x = (i / (COLUMNS - 1)) * width;
      const wave = isBack ? this.y[COLUMNS - 1 - i] * 0.6 : this.y[i];
      const ambient = 2.4 * Math.sin(x * 0.028 + time * 1.7 + phase) + 1.4 * Math.sin(x * 0.047 - time * 1.2 + phase);
      const lift = isBack ? 5 * swell : 0;
      return [x, height - Math.max(0, base + (wave + ambient * swell + lift) * depth)];
    };

    let [px, py] = at(0);
    let path = `M0 ${height}L0 ${py.toFixed(1)}`;
    for (let i = 1; i < COLUMNS; i++) {
      const [x, y] = at(i);
      path += `Q${px.toFixed(1)} ${py.toFixed(1)} ${((px + x) / 2).toFixed(1)} ${((py + y) / 2).toFixed(1)}`;
      [px, py] = [x, y];
    }
    return `${path}L${width} ${py.toFixed(1)}L${width} ${height}Z`;
  }

  private dropsPath(): string {
    return this.drops
      .map(({ x, y, r }) => {
        const d = (r * 2).toFixed(1);
        const a = r.toFixed(1);
        return `M${(x - r).toFixed(1)} ${(this.height - y).toFixed(1)}a${a} ${a} 0 1 1 ${d} 0a${a} ${a} 0 1 1 -${d} 0Z`;
      })
      .join('');
  }
}
