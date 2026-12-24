/** Simulation step in seconds. */
export const STEP = 1 / 120;

/** A solid stretch of a bar, in px from the floor. */
export interface Span {
  bottom: number;
  top: number;
}

/** A drop of sweat on a bar, or falling between two of its blocks. */
export interface Drop {
  bucket: number;
  /** Across the bar: -0.5 is its left edge and 0.5 the right one. */
  x: number;
  y: number;
  v: number;
  /** Radius as a share of the largest drop, once grown. */
  size: number;
  /** 0–1 */
  grown: number;
  alpha: number;
  /** Speed it is heading for, and seconds until it picks another: it runs, stops and runs. */
  pace: number;
  hold: number;
}

/** A spatter of the boil. `y` is over the surface. */
export interface Spit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
}

export interface Situation {
  /** The bar being counted simmers. */
  boiling: boolean;
  /** Someone is looking at it: it boils over. */
  watched: boolean;
  /** Bucket of the settled bar under the pointer, or -1. */
  nervous: number;
  spans: (bucket: number) => Span[];
}

/** Where each bubble climbs (share of the width), its seconds, and its head start. */
const BUBBLES = [
  [0.16, 1.7, 0], [0.66, 2.1, 0.8], [0.38, 1.5, 1.1], [0.8, 1.9, 1.6], [0.52, 2.3, 0.3],
  // Only with the strong boil.
  [0.27, 1.6, 0.6], [0.72, 1.4, 0.5], [0.46, 1.8, 0.9], [0.9, 1.5, 0.2], [0.1, 1.7, 1.2],
] as const;
const GENTLE = 5;
const BUMPS = [[0.2, 1.3, 0], [0.75, 1.7, 0.6], [0.48, 1.5, 1.1]] as const;

const smooth = (t: number) => t * t * (3 - 2 * t);
const towards = (v: number, to: number, step: number) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));

/** How the bars of a chart feel: the one being counted boils, the one looked at sweats. */
export class BarMood {
  /** 0–1: the simmer coming and going. */
  heat = 0;
  /** 0–1: from a simmer to a strong boil. */
  force = 0;
  drops: Drop[] = [];
  spits: Spit[] = [];
  /** Runs faster the stronger it boils, so the change never makes a bubble jump. */
  private clock = 0;
  private nextDrop = 0;
  private nextSpit = 0;
  private lastNervous = -1;

  constructor(private readonly random: () => number = Math.random) {}

  get active(): boolean {
    return this.heat > 0 || this.drops.length > 0 || this.spits.length > 0;
  }

  step({ boiling, watched, nervous, spans }: Situation): void {
    this.heat = towards(this.heat, boiling ? 1 : 0, STEP / (boiling ? 0.3 : 0.15));
    this.force = towards(this.force, boiling && watched ? 1 : 0, STEP / 0.25);
    this.clock += STEP * (1 + 1.2 * this.force);
    this.spatter();
    this.sweat(nervous, spans);
    for (const drop of this.drops) this.run(drop, drop.bucket === nervous, spans(drop.bucket));
    this.drops = this.drops.filter((d) => d.alpha > 0);
  }

  /** `climb` goes from 0 at the bottom to 1 at the surface. */
  bubbles(): { x: number; climb: number; alpha: number }[] {
    return BUBBLES.map(([x, seconds, start], i) => {
      const climb = ((this.clock + start) / seconds) % 1;
      const alpha = Math.min(1, climb / 0.25, (1 - climb) / 0.15);
      return { x: x - 0.5, climb, alpha: alpha * this.heat * (i < GENTLE ? 1 : this.force) };
    });
  }

  /** `swell` goes from 0 (flat) to 1. */
  bumps(): { x: number; swell: number }[] {
    return BUMPS.map(([x, seconds, start]) => {
      const t = ((this.clock + start) / seconds) % 1;
      const swell = t < 0.35 ? 0 : t < 0.65 ? smooth((t - 0.35) / 0.3) : smooth((1 - t) / 0.35);
      return { x: x - 0.5, swell: swell * this.heat };
    });
  }

  private spatter(): void {
    this.nextSpit -= STEP;
    if (this.force > 0.6 && this.nextSpit <= 0) {
      this.nextSpit = 0.09 + this.random() * 0.16;
      this.spits.push({
        x: this.random() * 0.8 - 0.4,
        y: 0,
        vx: this.random() * 30 - 15,
        vy: 55 + this.random() * 50,
        size: 0.6 + this.random() * 0.4,
      });
    }
    for (const s of this.spits) {
      s.vy -= 480 * STEP;
      s.y += s.vy * STEP;
    }
    this.spits = this.spits.filter((s) => s.y > 0 || s.vy > 0);
  }

  private sweat(bucket: number, spans: (bucket: number) => Span[]): void {
    // Caught by surprise: the first drops come out at once.
    if (bucket !== this.lastNervous) this.nextDrop = 0;
    this.lastNervous = bucket;
    if (bucket < 0) return;
    this.nextDrop -= STEP;
    if (this.nextDrop > 0) return;
    this.nextDrop = 0.12 + this.random() * 0.2;
    const all = spans(bucket);
    const span = all[Math.floor(this.random() * all.length)];
    if (!span) return;
    this.drops.push({
      bucket,
      x: this.random() - 0.5,
      // Off the forehead: near the top.
      y: span.top - Math.min(3, (span.top - span.bottom) / 2) - this.random() * Math.min(14, (span.top - span.bottom) * 0.25),
      v: 0,
      size: 0.6 + this.random() * 0.4,
      grown: 0,
      alpha: 1,
      pace: 0,
      hold: 0.18 + this.random() * 0.2,
    });
  }

  private run(d: Drop, watched: boolean, spans: Span[]): void {
    d.grown = Math.min(1, d.grown + STEP / 0.2);
    // Nobody is looking any more: it dries.
    if (!watched) d.alpha = Math.max(0, d.alpha - STEP / 0.3);
    if (spans.some((s) => d.y >= s.bottom && d.y <= s.top)) {
      d.hold -= STEP;
      if (d.hold <= 0) {
        d.pace = d.pace > 40 ? 8 + this.random() * 14 : 60 + this.random() * 70;
        d.hold = 0.12 + this.random() * 0.25;
      }
      d.v += (d.pace - d.v) * 0.09;
    } else {
      d.v += 900 * STEP;
    }
    d.y -= d.v * STEP;
    if (d.y <= 0) d.alpha = 0;
  }
}
