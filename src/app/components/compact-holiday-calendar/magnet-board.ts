/** Fixed step of the simulation, in seconds. */
export const STEP = 1 / 120;

/** Height a magnet falls from when nobody was holding it. */
export const DROP_HEIGHT = 1.3;

/** Pull of the board: weak far away, strong at the end. That is the snap. */
const PULL = 130;
const MAGNETISM = 26;
const GAP = 0.35;
/** Contact with the board: stiff, with one small rebound. */
const CONTACT = 6000;
const CONTACT_DAMPING = 54;
/** Each magnet clings to its own day, and touching magnets to each other. */
const HOME = 500;
const HOME_DAMPING = 13;
const LINK = 1200;
const MAX_SPEED = 170;
/** How much of the board's own movement the magnets fail to follow. */
const INERTIA = 0.045;
const REACH = 6;

export interface Magnet {
  id: string;
  /** Centre of its day on the board, in cells. */
  cx: number;
  cy: number;
  /** Offset from its day, in px. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Height over the board: 0 is stuck, 1 is in the hand. */
  z: number;
  vz: number;
  /** While set, something holds it at this height. */
  hold: number | null;
  /** Seconds left before `launch` applies. */
  delay: number;
  /** Upward speed it gets when the delay ends. */
  launch: number;
  /** Which way it leans while it is in the air, in degrees. */
  tiltX: number;
  tiltY: number;
}

export interface Spring {
  value: number;
  velocity: number;
  target: number;
}

const spring = (): Spring => ({ value: 0, velocity: 0, target: 0 });

function advance(s: Spring, stiffness: number, damping: number): number {
  const acceleration = stiffness * (s.target - s.value) - damping * s.velocity;
  s.velocity += acceleration * STEP;
  s.value += s.velocity * STEP;
  return acceleration;
}

function atRest(s: Spring, distance: number, speed: number): boolean {
  if (Math.abs(s.target - s.value) > distance || Math.abs(s.velocity) > speed) return false;
  s.value = s.target;
  s.velocity = 0;
  return true;
}

/**
 * A steel year planner. Every marked day is a magnet that falls onto its cell,
 * knocks the magnets it touches and draws the ones nearby. Pure physics: no
 * DOM, no colours, no dates.
 */
export class MagnetBoard {
  readonly magnets = new Map<string, Magnet>();
  /** Sideways position of the board, in px: changing year slides it. */
  readonly track = spring();
  /** The magnet held by the pointer. */
  readonly hand = { x: spring(), y: spring(), z: spring() };
  private links: [Magnet, Magnet][] = [];

  /** `onClack` gets how hard it landed: about 1 for a normal drop. */
  constructor(private readonly onClack: (id: string, impact: number) => void = () => {}) {}

  /** Set which days hold a magnet. The ones already there keep their motion. */
  place(days: { id: string; cx: number; cy: number }[]): void {
    const next = days.map(({ id, cx, cy }): Magnet => {
      const known = this.magnets.get(id);
      if (known) return Object.assign(known, { cx, cy });
      return {
        id, cx, cy, x: 0, y: 0, vx: 0, vy: 0, z: 0, vz: 0,
        hold: null, delay: 0, launch: 0, tiltX: 0, tiltY: 0,
      };
    });
    this.magnets.clear();
    next.forEach(m => this.magnets.set(m.id, m));
    this.links = [];
    next.forEach((a, i) => {
      for (let j = i + 1; j < next.length; j++) if (touching(a, next[j])) this.links.push([a, next[j]]);
    });
  }

  /** Let a magnet go from some height, optionally from a moving hand. */
  drop(id: string, from: Partial<Magnet> = {}): void {
    const magnet = this.magnets.get(id);
    if (magnet) Object.assign(magnet, { z: DROP_HEIGHT, vz: 0, hold: null, launch: 0 }, from);
  }

  /** Hold a magnet at a height (negative presses it in); null lets it go. */
  hold(id: string, height: number | null): void {
    const magnet = this.magnets.get(id);
    if (magnet) magnet.hold = height;
  }

  /** Jump off the board after a delay, to fall back again. */
  hop(id: string, delay: number, speed: number): void {
    const magnet = this.magnets.get(id);
    if (magnet && magnet.z < 0.05) Object.assign(magnet, { delay, launch: speed });
  }

  /**
   * Something hit the board at (cx, cy). Magnets touching that point are
   * pushed away and pass the knock on; the ones further off are drawn to it.
   */
  knock(cx: number, cy: number, strength: number): void {
    for (const m of this.magnets.values()) {
      const dx = m.cx - cx;
      const dy = m.cy - cy;
      const distance = Math.hypot(dx, dy);
      if (distance < 0.5 || distance > REACH) continue;
      const push = distance < 1.2 ? 150 : -110 / (distance * distance);
      m.vx = clampSpeed(m.vx + (push * strength * dx) / distance);
      m.vy = clampSpeed(m.vy + (push * strength * dy) / distance);
    }
  }

  /** Everything where it belongs, at once. */
  settle(): void {
    for (const m of this.magnets.values()) {
      Object.assign(m, { x: 0, y: 0, vx: 0, vy: 0, z: 0, vz: 0, hold: null, delay: 0, launch: 0 });
    }
    for (const s of [this.track, this.hand.x, this.hand.y, this.hand.z]) {
      s.value = s.target;
      s.velocity = 0;
    }
  }

  /** Advance one step. Returns true once nothing moves any more. */
  step(): boolean {
    const drag = advance(this.track, 260, 29) * INERTIA * STEP;
    advance(this.hand.x, 700, 40);
    advance(this.hand.y, 700, 40);
    advance(this.hand.z, 700, 36);

    for (const [a, b] of this.links) {
      // In the air it touches nobody.
      if (a.z > 0.05 || b.z > 0.05) continue;
      const fx = LINK * (b.x - a.x) * STEP;
      const fy = LINK * (b.y - a.y) * STEP;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    const landed: [Magnet, number][] = [];
    let calm = true;
    for (const m of this.magnets.values()) {
      m.vx = clampSpeed(m.vx - drag - (HOME * m.x + HOME_DAMPING * m.vx) * STEP);
      m.vy = clampSpeed(m.vy - (HOME * m.y + HOME_DAMPING * m.vy) * STEP);
      m.x += m.vx * STEP;
      m.y += m.vy * STEP;
      if (Math.abs(m.x) + Math.abs(m.y) < 0.05 && Math.abs(m.vx) + Math.abs(m.vy) < 1) {
        m.x = m.y = m.vx = m.vy = 0;
      } else calm = false;

      const impact = this.lift(m);
      if (impact > 0) landed.push([m, impact]);
      if (m.delay > 0 || m.vz !== 0 || (m.hold === null && m.z !== 0)) calm = false;
    }
    for (const [m, impact] of landed) {
      this.knock(m.cx, m.cy, impact);
      this.onClack(m.id, impact);
    }

    const still = [
      atRest(this.track, 0.3, 4),
      atRest(this.hand.x, 0.2, 4),
      atRest(this.hand.y, 0.2, 4),
      atRest(this.hand.z, 0.005, 0.05),
    ];
    return calm && still.every(Boolean);
  }

  /** Vertical motion of one magnet. Returns how hard it hit the board, or 0. */
  private lift(m: Magnet): number {
    if (m.delay > 0) {
      m.delay -= STEP;
      if (m.delay > 0) return 0;
      m.delay = 0;
      m.vz = m.launch;
      m.launch = 0;
    }
    if (m.hold !== null) {
      m.vz += (900 * (m.hold - m.z) - 48 * m.vz) * STEP;
      m.z += m.vz * STEP;
      if (Math.abs(m.hold - m.z) < 0.005 && Math.abs(m.vz) < 0.05) {
        m.z = m.hold;
        m.vz = 0;
      }
      return 0;
    }
    if (m.z === 0 && m.vz === 0) return 0;

    const above = m.z > 0;
    if (above) m.vz -= (PULL + MAGNETISM / (m.z + GAP) ** 2) * STEP;
    else m.vz -= (CONTACT * m.z + CONTACT_DAMPING * m.vz) * STEP;
    m.z += m.vz * STEP;
    if (Math.abs(m.z) < 0.02 && Math.abs(m.vz) < 2.5) m.z = m.vz = 0;
    // Putting back a magnet that was barely lifted makes no noise.
    return above && m.z <= 0 && m.vz < -8 ? Math.min(1.2, -m.vz / 14) : 0;
  }
}

function touching(a: Magnet, b: Magnet): boolean {
  return Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy) < 1.15;
}

function clampSpeed(v: number): number {
  return Math.max(-MAX_SPEED, Math.min(MAX_SPEED, v));
}
