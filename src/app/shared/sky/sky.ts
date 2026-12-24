import type { Constellation } from './constellations';
import type { Place } from './sky-layout';

export interface FigureInput {
  figure: Constellation;
  place: Place;
  /** Share of its stars that are lit, 0..1: a finished year is 1. */
  lit: number;
  /** 1 for the closest years, less for the ones far behind. */
  depth: number;
  /** Seconds it waits before lighting up when night falls. */
  delay: number;
}

/** One constellation in the sky. Everything eases towards its target. */
export interface Figure extends FigureInput {
  x: number;
  y: number;
  scale: number;
  near: number;
  /** How much of the figure is drawn, 0..1. */
  drawn: number;
  /** How visible its unlit stars are, 0..1. */
  shown: number;
  /** Attention from the pointer, 0..1. */
  glow: number;
  /** Left over from the last star closing the figure. */
  flash: number;
  /** Flare of each star: jumps to 1 when it catches, then cools down. */
  heat: number[];
}

export interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
}

interface Pulse {
  x: number;
  y: number;
  radius: number;
  reach: number;
}

const DRAW_SECONDS = 0.7;
const HIDE_SECONDS = 0.3;
const PULSE_SPEED = 620;

/** When star `i` of `count` catches light, as a share of the drawing. */
export function igniteAt(i: number, count: number): number {
  return (i + 1) / count;
}

/** Share of a line already drawn: it lands on its later star as that catches. */
export function lineProgress(from: number, to: number, count: number, drawn: number): number {
  const end = igniteAt(Math.max(from, to), count);
  const start = Math.max(igniteAt(Math.min(from, to), count), end - 0.22);
  return Math.min(1, Math.max(0, (drawn - start) / (end - start)));
}

/** The sky as a simulation: no canvas, no DOM, no clock of its own. */
export class Sky {
  figures: Figure[] = [];
  meteors: Meteor[] = [];
  time = 0;
  /** Parallax offset in px of the closest layer; a spring follows the pointer. */
  readonly camera = { x: 0, y: 0, vx: 0, vy: 0, toX: 0, toY: 0 };
  /** Index of the figure under the pointer, or -1. */
  focus = -1;
  private night = false;
  private since = 0;
  private pulses: Pulse[] = [];

  /** Replace the figures; the ones that were already there move to their place. */
  sync(inputs: FigureInput[]): void {
    this.figures = inputs.map((input, i) => {
      const old = this.figures[i];
      if (old?.figure === input.figure && (old.shown > 0 || old.drawn > 0)) {
        return Object.assign(old, input);
      }
      return {
        ...input,
        x: input.place.x,
        y: input.place.y,
        scale: input.place.scale,
        near: input.depth,
        drawn: 0,
        shown: 0,
        glow: 0,
        flash: 0,
        heat: input.figure.stars.map(() => 0),
      };
    });
    if (this.focus >= inputs.length) this.focus = -1;
  }

  open(): void {
    if (this.night) return;
    this.night = true;
    this.since = 0;
  }

  close(): void {
    this.night = false;
    this.focus = -1;
    this.camera.toX = this.camera.toY = 0;
  }

  /** Jump to rest, for keyboard actions and reduced motion. */
  settle(): void {
    const on = this.night ? 1 : 0;
    for (const f of this.figures) {
      [f.x, f.y, f.scale, f.near] = [f.place.x, f.place.y, f.place.scale, f.depth];
      f.drawn = f.lit * on;
      f.shown = on;
      f.glow = f.flash = 0;
      f.heat.fill(0);
    }
    Object.assign(this.camera, { x: 0, y: 0, vx: 0, vy: 0, toX: 0, toY: 0 });
    this.since = 1e6;
    this.pulses = [];
    this.meteors = [];
  }

  /** A ring of light that leaves a point and flares the stars it crosses. */
  pulse(x: number, y: number, reach: number): void {
    this.pulses.push({ x, y, radius: 0, reach });
  }

  /**
   * A meteor shower. Real ones have a radiant, the point of a constellation
   * every trail seems to come from: this is it.
   */
  shower(x: number, y: number, count: number, from: number, random = Math.random): void {
    for (let i = 0; i < count; i++) {
      const angle = ((i + random() * 0.8) / count) * Math.PI * 2;
      const speed = 420 + random() * 480;
      this.meteors.push({
        x: x + Math.cos(angle) * from,
        y: y + Math.sin(angle) * from * 0.8,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        // Negative age: they leave one after another, not as an explosion.
        age: -random() * 1.5,
        life: 0.7 + random() * 0.6,
        size: 1 + random() * 1.4,
      });
    }
  }

  /** The figure with a star next to the point, closest years first. */
  hit(x: number, y: number, reach: number): number {
    let best = -1;
    let bestDistance = Infinity;
    this.figures.forEach((f, i) => {
      if (f.shown < 0.5) return;
      for (let s = 0; s < f.figure.stars.length; s++) {
        const at = this.starAt(f, s);
        // Far figures only win when they are clearly what is being pointed at.
        const distance = Math.hypot(at.x - x, at.y - y) / (f.depth < 1 ? 0.5 : 1);
        if (distance < reach && distance < bestDistance) [best, bestDistance] = [i, distance];
      }
    });
    return best;
  }

  starAt(f: Figure, index: number): { x: number; y: number } {
    const star = f.figure.stars[index];
    return {
      x: f.x + star.x * f.scale + this.camera.x * f.near,
      y: f.y + star.y * f.scale + this.camera.y * f.near,
    };
  }

  /** Nothing left to paint: night is over and every star is out. */
  get asleep(): boolean {
    return (
      !this.night &&
      !this.meteors.length &&
      this.figures.every((f) => f.drawn === 0 && f.shown === 0)
    );
  }

  step(dt: number): void {
    this.time += dt;
    this.since += dt;

    const c = this.camera;
    c.vx += (90 * (c.toX - c.x) - 15 * c.vx) * dt;
    c.vy += (90 * (c.toY - c.y) - 15 * c.vy) * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;

    this.figures.forEach((f, i) => this.stepFigure(f, i === this.focus, dt));

    for (const pulse of this.pulses) {
      const before = pulse.radius;
      pulse.radius += PULSE_SPEED * dt;
      const strength = 1 - pulse.radius / pulse.reach;
      for (const f of this.figures) {
        for (let s = 0; s < f.heat.length; s++) {
          if (igniteAt(s, f.heat.length) > f.drawn + 1e-6) continue;
          const at = this.starAt(f, s);
          const distance = Math.hypot(at.x - pulse.x, at.y - pulse.y);
          if (distance > before && distance <= pulse.radius) f.heat[s] = Math.max(f.heat[s], strength);
        }
      }
    }
    this.pulses = this.pulses.filter((pulse) => pulse.radius < pulse.reach);

    for (const m of this.meteors) {
      m.age += dt;
      if (m.age < 0) continue;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
    }
    this.meteors = this.meteors.filter((m) => m.age < m.life);
  }

  private stepFigure(f: Figure, focused: boolean, dt: number): void {
    const follow = 1 - Math.exp(-9 * dt);
    f.x += (f.place.x - f.x) * follow;
    f.y += (f.place.y - f.y) * follow;
    f.scale += (f.place.scale - f.scale) * follow;
    f.near += (f.depth - f.near) * follow;
    f.glow += ((focused ? 1 : 0) - f.glow) * (1 - Math.exp(-14 * dt));
    f.flash *= Math.exp(-1.8 * dt);

    const awake = this.night && this.since >= f.delay;
    const shown = awake ? 1 : this.night ? f.shown : 0;
    f.shown = approach(f.shown, shown, dt / (this.night ? 0.3 : HIDE_SECONDS));

    const before = f.drawn;
    const target = awake ? f.lit : this.night ? Math.min(f.drawn, f.lit) : 0;
    f.drawn = approach(f.drawn, target, dt / (target > f.drawn ? DRAW_SECONDS : HIDE_SECONDS));
    const count = f.heat.length;
    for (let s = 0; s < count; s++) {
      f.heat[s] *= Math.exp(-4.5 * dt);
      const at = igniteAt(s, count) - 1e-6;
      if (before < at && f.drawn >= at) f.heat[s] = 1;
    }
    if (before < 1 && f.drawn === 1) f.flash = 1;
  }
}

function approach(value: number, target: number, by: number): number {
  return value < target ? Math.min(target, value + by) : Math.max(target, value - by);
}
