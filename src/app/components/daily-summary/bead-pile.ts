/** Fixed physics step, in seconds. */
export const STEP = 1 / 120;
const GRAVITY = 1800;
const ITERATIONS = 6;
const MAX_SPEED = 1500;
/** Share of the overlap with the mouse undone per iteration: a nudge. */
const PUSH = 0.025;
/** A touching bead that moves less than this in a step (px) is at rest. */
const STILL = 0.06;
/** Falling slower than this (px/s) on top of others, it has landed. */
const LANDED = 120;

export interface Bead {
  readonly index: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Share of a whole bead already earned (0..1, by area). */
  size: number;
  /** `leaving` beads rise out of the card, through the others. */
  state: 'free' | 'leaving';
  /** It has come to a stop on the pile at least once. */
  landed: boolean;
  /** It is the one being earned right now. */
  lit: boolean;
  /** Paint only: 0 indigo, 1 emerald. */
  done: number;
  /** Paint only: 1 burning (being earned), 0 cold. */
  ember: number;
  /** Paint only: a passing flash. */
  glow: number;
}

interface Body {
  bead: Bead;
  r: number;
  px: number;
  py: number;
  touching: boolean;
}

/**
 * Rigid beads piling up in a box. Pure simulation: no DOM, no clock.
 *
 * Position-based: every step moves the beads, pushes the overlaps apart and
 * reads the velocity back from the movement, so any interaction can interrupt
 * any other without a jump.
 */
export class BeadPile {
  beads: Bead[] = [];
  width = 0;
  height = 0;
  /** Radius of a whole bead. */
  radius = 10;
  /** The mouse, as a soft ball that pushes the beads aside. */
  pointer: { x: number; y: number; r: number } | null = null;
  /** Nothing has moved for a while. */
  calm = true;

  private quietSteps = 0;
  /** Seconds since the last stimulus; a long unrest is slowly put to sleep. */
  private unrest = 0;

  /** Slightly different sizes keep the pile from locking into a grid. */
  radiusOf(bead: Bead): number {
    const jitter = 0.88 + 0.24 * ((bead.index * 0.618034) % 1);
    return this.radius * jitter * Math.sqrt(bead.size);
  }

  stir(): void {
    this.calm = false;
    this.quietSteps = 0;
    this.unrest = 0;
  }

  /** Push the beads away from a point, a little upwards. */
  shock(x: number, y: number, power: number, reach: number): void {
    for (const b of this.beads) {
      if (b.state !== 'free') continue;
      const dx = b.x - x;
      const dy = b.y - y;
      const d = Math.hypot(dx, dy) || 1;
      const f = power * Math.exp(-((d / reach) ** 2));
      if (f < 2) continue;
      b.vx += (dx / d) * f;
      b.vy += (dy / d) * f - f * 0.5;
    }
    this.stir();
  }

  /** Jump to the resting state without showing the way there. */
  settle(): void {
    this.beads = this.beads.filter((b) => b.state !== 'leaving');
    const { pointer } = this;
    this.pointer = null;
    this.stir();
    for (let i = 0; i < 720 && !this.calm; i++) this.step();
    this.pointer = pointer;
    this.calm = true;
  }

  step(): void {
    this.unrest += STEP;
    let moving = false;
    const bodies: Body[] = [];

    for (const b of this.beads) {
      b.vy += (b.state === 'leaving' ? -GRAVITY : GRAVITY) * STEP;
      if (b.state === 'leaving') moving = true;
      const speed = Math.hypot(b.vx, b.vy);
      if (speed > MAX_SPEED) {
        b.vx *= MAX_SPEED / speed;
        b.vy *= MAX_SPEED / speed;
      }
      if (b.state === 'free') {
        bodies.push({ bead: b, r: this.radiusOf(b), px: b.x, py: b.y, touching: false });
      }
      b.x += b.vx * STEP;
      b.y += b.vy * STEP;
    }
    this.beads = this.beads.filter((b) => b.state !== 'leaving' || b.y > -3 * this.radius);

    const pairs = this.closePairs(bodies);
    for (let k = 0; k < ITERATIONS; k++) this.separate(bodies, pairs);

    const still = STILL + Math.max(0, this.unrest - 2.5) * 0.1;
    for (const body of bodies) {
      const { bead } = body;
      const dx = bead.x - body.px;
      const dy = bead.y - body.py;
      if (body.touching && Math.hypot(dx, dy) < still) {
        bead.x = body.px;
        bead.y = body.py;
        bead.vx = bead.vy = 0;
        bead.landed = true;
        continue;
      }
      moving = true;
      const drag = body.touching ? 0.985 : 1;
      bead.vx = (dx / STEP) * drag;
      bead.vy = (dy / STEP) * drag;
      if (body.touching && Math.abs(bead.vy) < LANDED) bead.landed = true;
    }

    this.quietSteps = moving ? 0 : this.quietSteps + 1;
    this.calm = this.quietSteps > 12;
  }

  /**
   * Beads that touch, or could come to touch while the overlaps of this step
   * are undone. Found once per step: the rest need no check on each iteration.
   */
  private closePairs(bodies: Body[]): Body[] {
    const pairs: Body[] = [];
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        const reach = a.r + b.r + this.radius;
        const dy = b.bead.y - a.bead.y;
        if (dy > reach || dy < -reach) continue;
        const dx = b.bead.x - a.bead.x;
        if (dx * dx + dy * dy < reach * reach) pairs.push(a, b);
      }
    }
    return pairs;
  }

  /** @param pairs flat list: each bead of a pair after the other. */
  private separate(bodies: Body[], pairs: Body[]): void {
    const { width, height, pointer } = this;
    for (let i = 0; i < pairs.length; i += 2) {
      const a = pairs[i];
      const b = pairs[i + 1];
      const min = a.r + b.r;
      const dy = b.bead.y - a.bead.y;
      const dx = b.bead.x - a.bead.x;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 0.01;
      // Lighter beads give way; a capped push never makes them explode.
      const push = Math.min(min - d, this.radius * 0.25) / d;
      const share = (b.r * b.r) / (a.r * a.r + b.r * b.r || 1);
      a.bead.x -= dx * push * share;
      a.bead.y -= dy * push * share;
      b.bead.x += dx * push * (1 - share);
      b.bead.y += dy * push * (1 - share);
      a.touching = b.touching = true;
    }
    for (const body of bodies) {
      const { bead, r } = body;
      if (pointer) {
        const dx = bead.x - pointer.x;
        const dy = bead.y - pointer.y;
        const min = r + pointer.r;
        const d = Math.hypot(dx, dy) || 0.01;
        if (d < min) {
          bead.x += (dx / d) * (min - d) * PUSH;
          bead.y += (dy / d) * (min - d) * PUSH;
        }
      }
      if (bead.x < r) bead.x = r;
      else if (bead.x > width - r) bead.x = width - r;
      if (bead.y > height - r) {
        bead.y = height - r;
        body.touching = true;
      }
    }
  }
}
