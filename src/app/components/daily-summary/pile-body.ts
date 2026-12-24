export interface Disc {
  x: number;
  y: number;
  r: number;
  /** 1 holds on to its neighbours, 0 (falling fast) stays on its own. */
  grip: number;
}

interface Node extends Disc {
  /** Reflection of a bead in the floor or a wall: closes the pores there. */
  ghost?: 'wall' | 'floor';
}

/** Radius of the curve that joins two beads, as a share of a whole bead's. */
const FILLET = 0.4;
/** A cavity up to the first size is filled; from the second on, left open. */
const FULL = 1;
const OPEN = 1.4;

export interface Body {
  /** SVG path. All shapes turn the same way: with the nonzero rule they add up. */
  solid: string;
  /** Pores half open to the outside, each behind the bead `disc`. */
  fading: { path: string; alpha: number; disc: number }[];
}

/**
 * What fills the space between the beads: a neck between each two neighbours,
 * tangent to both, and the pores between each three. As the beads part, the
 * necks thin out until they break and the pores the air gets into fade away,
 * so nothing jumps while they move.
 */
export function pileBody(discs: Disc[], radius: number, width: number, height: number): Body {
  const nodes = withGhosts(discs, radius, width, height);
  const near = neighbours(nodes, discs.length, radius);
  const pores = findPores(nodes, near, radius);
  letAirIn(pores, nodes, radius);

  /** Sides of a filled pore; a neck between two of them would not be seen. */
  const covered = new Map<number, number>();
  const body: Body = { solid: '', fading: [] };
  for (const { corners, sides, air } of pores) {
    const [a, b, c] = corners.map((i) => nodes[i]);
    const open = Math.max(air, 1 - Math.min(a.grip, b.grip, c.grip));
    if (open >= 1) continue;
    const path = triangle(a, b, c);
    if (open > 0) {
      body.fading.push({ path, alpha: 1 - open, disc: corners[0] });
      continue;
    }
    body.solid += path;
    for (const side of sides) covered.set(side, (covered.get(side) ?? 0) + 1);
  }
  for (let i = 0; i < discs.length; i++) {
    for (const j of near[i]) {
      if (j < i || nodes[j].ghost === 'floor' || covered.get(i * nodes.length + j) === 2) continue;
      body.solid += neck(nodes[i], nodes[j], radius);
    }
  }
  return body;
}

interface Pore {
  corners: [number, number, number];
  /** Its three sides, each as one number shared with the pore next to it. */
  sides: [number, number, number];
  /** How open it is to the outside, 0..1. */
  air: number;
}

function findPores(nodes: Node[], near: number[][], radius: number): Pore[] {
  const pores: Pore[] = [];
  const n = nodes.length;
  near.forEach((list, i) => {
    for (let s = 0; s < list.length; s++) {
      const j = list[s];
      if (j < i) continue;
      for (let t = s + 1; t < list.length; t++) {
        const k = list[t];
        // Too far apart for one ball to touch both.
        if (!within(nodes[j], nodes[k], nodes[j].r + nodes[k].r + 2 * OPEN * radius)) continue;
        const ball = ballBetween(nodes[i], nodes[j], nodes[k]);
        if (!ball || ball.r > OPEN * radius) continue;
        if (list.some((o) => o !== j && o !== k && inside(nodes[o], ball))) continue;
        pores.push({
          corners: [i, j, k],
          sides: [i * n + j, j * n + k, i * n + k],
          air: clamp01((ball.r / radius - FULL) / (OPEN - FULL)),
        });
      }
    }
  });
  return pores;
}

/** Air goes from pore to pore, no more than the beads on the way let through. */
function letAirIn(pores: Pore[], nodes: Node[], radius: number): void {
  const n = nodes.length;
  const beside = new Map<number, Pore[]>();
  for (const pore of pores) {
    for (const side of pore.sides) {
      const both = beside.get(side);
      if (both) both.push(pore);
      else beside.set(side, [pore]);
    }
  }
  const gap = (side: number) => clamp01(parting(nodes[Math.floor(side / n)], nodes[side % n], radius));
  for (const [side, both] of beside) {
    // Beyond a side between two ghosts there is only the reflection.
    if (both.length === 1 && !nodes[Math.floor(side / n)].ghost) both[0].air = Math.max(both[0].air, gap(side));
  }
  const pending = pores.filter((p) => p.air > 0);
  while (pending.length) {
    const from = pending.pop()!;
    for (const side of from.sides) {
      for (const to of beside.get(side)!) {
        if (to === from || to.air >= from.air) continue;
        const air = Math.min(from.air, gap(side));
        if (air <= to.air) continue;
        to.air = air;
        pending.push(to);
      }
    }
  }
}

/** A full circle, turning the same way as the rest. */
export function circlePath(x: number, y: number, r: number): string {
  const a = r.toFixed(1);
  const d = (r * 2).toFixed(1);
  return `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${a} ${a} 0 1 1 ${d} 0a${a} ${a} 0 1 1 -${d} 0Z`;
}

function withGhosts(discs: Disc[], radius: number, width: number, height: number): Node[] {
  const nodes: Node[] = [...discs];
  const reach = radius * (1 + OPEN);
  discs.forEach((real, i) => {
    // Two beads and their exact reflections can be split into pores in two ways,
    // and both would be found. A hair of difference leaves only one.
    const d = { ...real, r: real.r + 0.02 * (1 + ((i * 0.618034) % 1)) };
    const left = d.x < reach;
    const right = d.x > width - reach;
    const floor = d.y > height - reach;
    const side = left ? -d.x : 2 * width - d.x;
    if (left || right) nodes.push({ ...d, x: side, ghost: 'wall' });
    if (floor) nodes.push({ ...d, y: 2 * height - d.y, ghost: 'floor' });
    if (floor && (left || right)) nodes.push({ ...d, x: side, y: 2 * height - d.y, ghost: 'floor' });
  });
  return nodes;
}

/** For each real bead, the others close enough to share a pore, in order. */
function neighbours(nodes: Node[], real: number, radius: number): number[][] {
  const near: number[][] = Array.from({ length: real }, () => []);
  for (let i = 0; i < real; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const reach = nodes[i].r + nodes[j].r + 2 * OPEN * radius;
      const dx = nodes[j].x - nodes[i].x;
      const dy = nodes[j].y - nodes[i].y;
      if (Math.abs(dy) > reach || dx * dx + dy * dy > reach * reach) continue;
      near[i].push(j);
      if (j < real) near[j].push(i);
    }
  }
  for (const list of near) list.sort((a, b) => a - b);
  return near;
}

interface Ball {
  x: number;
  y: number;
  r: number;
}

/** The ball that fits between three beads, touching all of them. */
function ballBetween(a: Node, b: Node, c: Node): Ball | null {
  // |p - a| = a.r + r, and the same for b and c: subtracting, p is linear in r.
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const cx = c.x - a.x;
  const cy = c.y - a.y;
  const det = 2 * (bx * cy - by * cx);
  if (Math.abs(det) < 1e-3) return null;
  const kb = bx * bx + by * by + a.r * a.r - b.r * b.r;
  const kc = cx * cx + cy * cy + a.r * a.r - c.r * c.r;
  const lb = 2 * (a.r - b.r);
  const lc = 2 * (a.r - c.r);
  const x0 = (kb * cy - kc * by) / det;
  const x1 = (lb * cy - lc * by) / det;
  const y0 = (bx * kc - cx * kb) / det;
  const y1 = (bx * lc - cx * lb) / det;
  const qa = x1 * x1 + y1 * y1 - 1;
  const qb = x0 * x1 + y0 * y1 - a.r;
  const qc = x0 * x0 + y0 * y0 - a.r * a.r;
  const root = qb * qb - qa * qc;
  if (root < 0 || Math.abs(qa) < 1e-9) return null;
  const s = Math.sqrt(root);
  const least = -Math.min(a.r, b.r, c.r);
  const r1 = (-qb - s) / qa;
  const r2 = (-qb + s) / qa;
  const r = r1 > least && (r1 < r2 || r2 <= least) ? r1 : r2;
  if (r <= least) return null;
  return { x: a.x + x0 + x1 * r, y: a.y + y0 + y1 * r, r };
}

function inside(node: Node, pore: Ball): boolean {
  return within(node, pore, node.r + pore.r - 1e-6);
}

function within(a: { x: number; y: number }, b: { x: number; y: number }, reach: number): boolean {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return reach > 0 && dx * dx + dy * dy < reach * reach;
}

function triangle(a: Node, b: Node, c: Node): string {
  const turns = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return `M${at(a)}L${at(turns > 0 ? b : c)}L${at(turns > 0 ? c : b)}Z`;
}

/** Where the balls that shape the neck go, or null if the beads are too far. */
function joint(a: Node, b: Node, radius: number) {
  const q = FILLET * radius * Math.min(a.grip, b.grip);
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (q < 0.1 || !d) return null;
  const along = ((a.r + q) ** 2 - (b.r + q) ** 2 + d * d) / (2 * d);
  const off = Math.sqrt((a.r + q) ** 2 - along * along);
  // Two balls that meet leave no neck between them (NaN: out of reach).
  return off > q ? { q, along, off, ux: (b.x - a.x) / d, uy: (b.y - a.y) / d } : null;
}

/** 0 while two beads hold together, 1 when the neck between them breaks. */
function parting(a: Node, b: Node, radius: number): number {
  const q = FILLET * radius;
  const reach = Math.sqrt(a.r * (a.r + 2 * q)) + Math.sqrt(b.r * (b.r + 2 * q));
  const start = (a.r + b.r) * 0.05 + reach * 0.95;
  return (Math.hypot(b.x - a.x, b.y - a.y) - start) / (reach - start);
}

function neck(a: Node, b: Node, radius: number): string {
  const j = joint(a, b, radius);
  if (!j) return '';
  const touch = (n: Node, side: number) => {
    const x = a.x + j.ux * j.along - j.uy * j.off * side;
    const y = a.y + j.uy * j.along + j.ux * j.off * side;
    const t = n.r / (n.r + j.q);
    return at({ x: n.x + (x - n.x) * t, y: n.y + (y - n.y) * t });
  };
  const arc = `A${j.q.toFixed(1)} ${j.q.toFixed(1)} 0 0 0 `;
  return `M${at(a)}L${touch(a, -1)}${arc}${touch(b, -1)}L${at(b)}L${touch(b, 1)}${arc}${touch(a, 1)}Z`;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function at(p: { x: number; y: number }): string {
  return `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
}
