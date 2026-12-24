import { BarMood, STEP, Span } from '../../shared/bar-mood';

export { STEP };
const GRAVITY = 3400;
const BOUNCE = 0.2;
/** px/s */
const MAX_BOUNCE = 170;
/** Slower than this (px/s), a landing does not bounce. */
const REST_SPEED = 90;
/** A block this far (px) under its place is lifted to it instead of snapping. */
const UNDER = 6;

/** Where a block must end up, in px: centre from the left, bottom from the floor. */
export interface Target {
  key: string;
  bucket: number;
  x: number;
  y: number;
  h: number;
}

export interface Block extends Target {
  vx: number;
  vy: number;
  vh: number;
  tx: number;
  ty: number;
  th: number;
  /** Seconds left before it starts to move. */
  wait: number;
  move: 'fall' | 'float' | 'sink';
  landed: boolean;
  leaving: boolean;
  alpha: number;
  /** Colour: 0 short of the goal, 1 goal reached. */
  done: number;
  /** Colour: 1 in the bucket being counted. */
  live: number;
}

/** What a bucket had to reach. */
export interface Goal {
  /** Height of its mark in px, or null without one. */
  y: number | null;
  reached: boolean;
  /** Still to come, or before the first entry: its mark is fainter. */
  faint: boolean;
}

/** The mark of a goal, a shelf across the pile. */
export interface Mark {
  bucket: number;
  y: number;
  vy: number;
  ty: number;
  alpha: number;
  to: number;
}

export interface Layout {
  targets: Target[];
  /** One per bucket. */
  goals: Goal[];
  /** Bucket being counted, or -1. */
  running: number;
  /** Blocks pile up under gravity; otherwise each floats at its height. */
  piled: boolean;
  height: number;
  /** Another mode or period: everything moves, in a wave given by `delay`. */
  fresh: boolean;
  delay: (x: number) => number;
}

const near = (a: number, b: number, d: number) => Math.abs(a - b) < d;

/** One period of the chart: its blocks and the marks they had to reach. */
export class BlockPage {
  blocks: Block[] = [];
  marks: Mark[] = [];
  /** 0–1 per bucket: how much the pile under the pointer opens up. */
  open: number[] = [];
  hovered = -1;
  piled = true;
  running = -1;
  /** The bar that boils, or that still cools down after its timer stopped. */
  boiler = -1;
  readonly mood = new BarMood();
  /** 0–1, tweened by the engine: the gap between the blocks of a pile. */
  gap = 1;
  private goals: Goal[] = [];
  private columns: Block[][] = [];

  constructor(readonly index: number) {}

  get buckets(): number {
    return this.goals.length;
  }

  layout({ targets, goals, running, piled, height, fresh, delay }: Layout): void {
    this.piled = piled;
    this.running = running;
    if (running >= 0 || this.goals.length !== goals.length) this.boiler = running;
    const previous = new Map(this.blocks.filter((b) => !b.leaving).map((b) => [b.key, b]));
    const gone = this.blocks.filter((b) => b.leaving);
    const sameBuckets = this.goals.length === goals.length;
    this.goals = goals;
    this.columns = goals.map(() => []);
    const next: Block[] = [];

    for (const t of [...targets].sort((a, b) => a.y - b.y)) {
      let block = previous.get(t.key);
      previous.delete(t.key);
      const column = this.columns[t.bucket];
      const created = !block;
      block ??= this.create(t);
      Object.assign(block, { bucket: t.bucket, tx: t.x, ty: t.y, th: t.h });
      if (created) block.y = height + 12 + t.y * 1.6 + column.length * 10;
      if (fresh) {
        block.wait = delay(t.x);
        block.landed = false;
      }
      block.move = piled && block.y >= t.y - UNDER ? 'fall' : 'float';
      column.push(block);
      next.push(block);
    }
    // Something was inserted under others: it slides in, it can't fall through them.
    if (!fresh && piled) {
      for (const column of this.columns) {
        column.forEach((b, i) => {
          if (b.landed || i === column.length - 1 || !column.slice(i + 1).some((above) => above.landed)) return;
          Object.assign(b, { x: b.tx + 22, y: b.ty, alpha: 0, landed: true });
        });
      }
    }
    for (const block of previous.values()) {
      block.leaving = true;
      block.wait = 0;
      if (fresh) block.move = 'sink';
      else block.tx += 22;
      gone.push(block);
    }
    this.blocks = [...gone, ...next];

    // The marks of another period leave where they are; the rest move to their new height.
    const kept = new Map(this.marks.filter((m) => m.to > 0 && sameBuckets).map((m) => [m.bucket, m]));
    for (const mark of this.marks) mark.to = 0;
    goals.forEach(({ y, faint }, bucket) => {
      if (y === null) return;
      let mark = kept.get(bucket);
      if (!mark) this.marks.push((mark = { bucket, y: y + 10, vy: 0, ty: y, alpha: 0, to: 1 }));
      mark.ty = y;
      mark.to = faint ? 0.4 : 1;
    });
    if (!sameBuckets) this.open = goals.map(() => 0);
  }

  step(): void {
    for (const b of this.blocks) {
      const live = this.liveOf(b);
      b.live = b.live < live ? Math.min(live, b.live + STEP / 0.18) : Math.max(live, b.live - STEP / 0.18);
      b.alpha = b.leaving ? Math.max(0, b.alpha - STEP / 0.18) : Math.min(1, b.alpha + STEP / 0.18);
      if (b.move === 'sink') {
        b.vy -= GRAVITY * STEP;
        b.y += b.vy * STEP;
      }
    }
    if (this.blocks.some((b) => b.leaving && b.alpha === 0)) {
      this.blocks = this.blocks.filter((b) => !b.leaving || b.alpha > 0);
    }
    for (const b of this.blocks) {
      if (b.leaving && b.move !== 'sink') this.slide(b);
    }

    for (const column of this.columns) {
      let below: Block | undefined;
      for (const b of column) {
        if (b.wait > 0) b.wait -= STEP;
        else {
          this.slide(b);
          this.grow(b);
          if (b.move === 'fall') this.fall(b, below);
          else this.float(b);
        }
        below = b;
      }
    }

    this.columns.forEach((column, i) => this.colour(column, i));
    this.stepMarks();
    const ease = (v: number, to: number) => (near(v, to, 0.01) ? to : v + (to - v) * 0.12);
    this.open.forEach((v, i) => (this.open[i] = ease(v, i === this.hovered ? 1 : 0)));
  }

  /** The bars that boil or sweat: apart from the physics, which rests meanwhile. */
  stepMood(lively: boolean): void {
    const inPlace = (bucket: number) => !!this.columns[bucket]?.length && this.columns[bucket].every((b) => b.landed);
    this.mood.step({
      boiling: lively && inPlace(this.running),
      watched: this.hovered === this.running,
      nervous: lively && this.hovered !== this.running && inPlace(this.hovered) ? this.hovered : -1,
      spans: (bucket) => this.spans(bucket),
    });
  }

  /** A pile is a single stretch; floating blocks are one each. From the floor up. */
  spans(bucket: number): Span[] {
    const column = this.columns[bucket] ?? [];
    if (!this.piled) return column.map((b) => ({ bottom: b.y, top: b.y + b.h }));
    const top = column[column.length - 1];
    return top ? [{ bottom: 0, top: top.y + top.h }] : [];
  }

  topOf(bucket: number): Block | undefined {
    return this.columns[bucket]?.at(-1);
  }

  get calm(): boolean {
    return (
      this.blocks.every(
        (b) =>
          !b.leaving && b.wait <= 0 && b.landed && b.alpha === 1 && b.done === this.colourOf(b) && b.live === this.liveOf(b) &&
          b.x === b.tx && b.h === b.th && near(b.y, b.ty, 0.3) && near(b.vy, 0, 1),
      ) &&
      this.marks.every((m) => m.alpha === m.to && m.y === m.ty && m.vy === 0) &&
      this.open.every((v, i) => v === (i === this.hovered ? 1 : 0))
    );
  }

  /** Everything in its place at once. */
  settle(): void {
    this.blocks = this.blocks.filter((b) => !b.leaving);
    for (const b of this.blocks) {
      Object.assign(b, { x: b.tx, y: b.ty, h: b.th, vx: 0, vy: 0, vh: 0, wait: 0, alpha: 1, landed: true, done: this.colourOf(b), live: this.liveOf(b) });
    }
    this.marks = this.marks.filter((m) => m.to > 0);
    for (const m of this.marks) Object.assign(m, { y: m.ty, vy: 0, alpha: m.to });
  }

  /** Move everything without animating, when the plot itself moved. */
  shift(dx: number, dy: number): void {
    for (const b of this.blocks) {
      b.x += dx;
      b.y += dy;
    }
  }

  private create(t: Target): Block {
    return {
      ...t, vx: 0, vy: 0, vh: 0, tx: t.x, ty: t.y, th: t.h,
      wait: 0, move: 'fall', landed: false, leaving: false, alpha: 1, done: 0, live: this.liveOf(t),
    };
  }

  private colourOf(b: Block): number {
    return this.goals[b.bucket]?.reached ? 1 : 0;
  }

  private liveOf({ bucket }: Target): number {
    return bucket === this.running ? 1 : 0;
  }

  /** Once the pile has landed it takes its colour, from the floor up. */
  private colour(column: Block[], bucket: number): void {
    const top = column[column.length - 1];
    if (!top || column.some((b) => !b.landed) || !near(top.y, top.ty, 4)) return;
    const to = this.colourOf(top);
    for (const b of column) {
      if (b.done !== to) {
        // The colour gets to the mark: it nods.
        if (b === top && to === 1 && b.done === 0) {
          for (const m of this.marks) if (m.bucket === bucket && m.to > 0) m.vy += 70;
        }
        b.done = to > b.done ? Math.min(to, b.done + STEP / 0.18) : Math.max(to, b.done - STEP / 0.18);
      }
      if (Math.abs(b.done - to) > 0.8) return;
    }
  }

  private stepMarks(): void {
    for (const m of this.marks) {
      m.alpha = m.alpha < m.to ? Math.min(m.to, m.alpha + STEP / 0.2) : Math.max(m.to, m.alpha - STEP / 0.15);
      m.vy += (420 * (m.ty - m.y) - 26 * m.vy) * STEP;
      m.y += m.vy * STEP;
      if (near(m.y, m.ty, 0.1) && near(m.vy, 0, 2)) [m.y, m.vy] = [m.ty, 0];
    }
    if (this.marks.some((m) => m.to === 0 && m.alpha === 0)) this.marks = this.marks.filter((m) => m.to > 0 || m.alpha > 0);
  }

  private slide(b: Block): void {
    b.vx += (240 * (b.tx - b.x) - 28 * b.vx) * STEP;
    b.x += b.vx * STEP;
    if (near(b.x, b.tx, 0.1) && near(b.vx, 0, 2)) [b.x, b.vx] = [b.tx, 0];
  }

  private grow(b: Block): void {
    b.vh += (420 * (b.th - b.h) - 41 * b.vh) * STEP;
    b.h += b.vh * STEP;
    if (near(b.h, b.th, 0.05) && near(b.vh, 0, 1)) [b.h, b.vh] = [b.th, 0];
  }

  private fall(b: Block, below?: Block): void {
    // One still on its way up to its place does not hold anything yet.
    const floor = !below ? 0 : below.move === 'fall' ? below.y + below.h : b.ty;
    b.vy -= GRAVITY * STEP;
    b.y += b.vy * STEP;
    if (b.y > floor) return;
    b.y = floor;
    if (below && !below.landed) {
      // Caught up with one that is still in the air: they go down together.
      b.vy = Math.max(b.vy, below.vy);
      return;
    }
    // A small bounce, and only on something still: in a tall pile they would add up.
    const firm = !below || near(below.vy, 0, 1);
    b.vy = firm && -b.vy > REST_SPEED ? Math.min(MAX_BOUNCE, -b.vy * BOUNCE) : 0;
    b.landed = true;
  }

  private float(b: Block): void {
    const damping = this.piled ? 28 : 21;
    b.vy += (190 * (b.ty - b.y) - damping * b.vy) * STEP;
    b.y += b.vy * STEP;
    if (near(b.y, b.ty, 2)) b.landed = true;
    if (!near(b.y, b.ty, 0.2) || !near(b.vy, 0, 4)) return;
    [b.y, b.vy] = [b.ty, 0];
    if (this.piled) b.move = 'fall';
  }

}

/** The pages laid side by side, and the camera that goes from one to another. */
export class BlockBoard {
  pages = [new BlockPage(0)];
  camera = 0;
  /** Sideways px a block leans per px of height, from the inertia of the page. */
  lean = 0;
  private cameraSpeed = 0;
  private leanSpeed = 0;

  get page(): BlockPage {
    return this.pages[this.pages.length - 1];
  }

  /** A new page on the right (1) or on the left (-1), and the camera goes to it. */
  turn(direction: 1 | -1): BlockPage {
    this.pages.push(new BlockPage(this.page.index + direction));
    return this.page;
  }

  step(): void {
    for (const page of this.pages) page.step();
    const to = this.page.index;
    this.cameraSpeed += (150 * (to - this.camera) - 23 * this.cameraSpeed) * STEP;
    this.camera += this.cameraSpeed * STEP;
    const pull = Math.max(-0.22, Math.min(0.22, this.cameraSpeed * 0.05));
    this.leanSpeed += (260 * (pull - this.lean) - 13 * this.leanSpeed) * STEP;
    this.lean += this.leanSpeed * STEP;
    if (near(this.camera, to, 0.0004) && near(this.cameraSpeed, 0, 0.004)) {
      [this.camera, this.cameraSpeed] = [to, 0];
      if (near(this.lean, 0, 0.001) && near(this.leanSpeed, 0, 0.02)) [this.lean, this.leanSpeed] = [0, 0];
    }
    if (this.pages.length > 1) {
      this.pages = this.pages.filter((p) => p.index === to ? p === this.page : near(p.index, this.camera, 1));
    }
  }

  get calm(): boolean {
    return this.pages.length === 1 && this.camera === this.page.index && this.cameraSpeed === 0
      && this.lean === 0 && this.page.calm;
  }

  settle(): void {
    this.pages = [this.page];
    this.page.settle();
    this.camera = this.page.index;
    this.cameraSpeed = this.lean = this.leanSpeed = 0;
  }
}
