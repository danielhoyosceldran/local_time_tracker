import type { Rect } from './sky-layout';
import { seeded } from './sky-layout';
import { Figure, igniteAt, lineProgress, Sky } from './sky';

type Rgb = readonly [number, number, number];

/**
 * Star colours by B−V index. The sky is flat, white stars on one violet: the
 * real colours only show in the light a star gives off when something happens.
 */
const TINTS: [number, Rgb][] = [
  [0, [178, 204, 255]],
  [0.4, [236, 242, 255]],
  [0.9, [255, 243, 214]],
  [1.3, [255, 214, 160]],
  [Infinity, [255, 180, 128]],
];
const LINE: Rgb = [139, 92, 246]; // violet-500
const LINE_LIT: Rgb = [221, 214, 254]; // violet-200
const GOLD: Rgb = [253, 224, 141];

const rgba = (c: Rgb, alpha: number) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
const tintOf = (colour: number) => TINTS.findIndex(([limit]) => colour <= limit);

const halos = new Map<number, HTMLCanvasElement>();

/** The glow around a star, painted once per colour and stamped from then on. */
function halo(tint: number): HTMLCanvasElement {
  let sprite = halos.get(tint);
  if (sprite) return sprite;
  sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const ctx = sprite.getContext('2d')!;
  const light = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  const [, rgb] = TINTS[tint];
  light.addColorStop(0, rgba(rgb, 0.9));
  light.addColorStop(0.18, rgba(rgb, 0.42));
  light.addColorStop(0.5, rgba(rgb, 0.1));
  light.addColorStop(1, rgba(rgb, 0));
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 64, 64);
  halos.set(tint, sprite);
  return sprite;
}

export interface Dust {
  x: number;
  y: number;
  size: number;
  alpha: number;
}

/** Anonymous stars that fill the background. */
export function makeDust(box: Rect, count: number, seed = 3): Dust[] {
  const random = seeded(seed);
  return Array.from({ length: count }, () => ({
    x: box.x + random() * box.width,
    y: box.y + random() * box.height,
    size: 0.4 + random() ** 3 * 0.9,
    alpha: 0.18 + random() * 0.42,
  }));
}

export interface PaintOptions {
  dust: Dust[];
  /** Opacity of the dust, 0..1. */
  dustAlpha: number;
  /** Size of the brightest stars, 1 on a small card. */
  starSize: number;
  twinkle: boolean;
}

export function paintSky(ctx: CanvasRenderingContext2D, sky: Sky, o: PaintOptions): void {
  ctx.fillStyle = '#8b5cf6';
  o.dust.forEach((d, i) => {
    const shimmer = o.twinkle ? 0.75 + 0.25 * Math.sin(sky.time * (0.8 + (i % 7) * 0.25) + i) : 1;
    ctx.globalAlpha = Math.min(1, d.alpha * o.dustAlpha * shimmer);
    ctx.beginPath();
    ctx.arc(d.x + sky.camera.x * 0.15, d.y + sky.camera.y * 0.15, d.size, 0, 7);
    ctx.fill();
  });
  // The far years first, so the close ones sit in front.
  for (const f of sky.figures) if (f.depth < 1) paintFigure(ctx, sky, f, o);
  for (const f of sky.figures) if (f.depth >= 1) paintFigure(ctx, sky, f, o);
  paintMeteors(ctx, sky);
  ctx.globalAlpha = 1;
}

function paintFigure(ctx: CanvasRenderingContext2D, sky: Sky, f: Figure, o: PaintOptions): void {
  if (f.shown <= 0 && f.drawn <= 0) return;
  const { stars, lines } = f.figure;
  const count = stars.length;
  const at = stars.map((_, i) => sky.starAt(f, i));
  // Far years are dimmer and smaller, and come forward when pointed at.
  const presence = Math.min(1, 0.35 + 0.65 * f.near + 0.5 * f.glow);
  const bright = Math.max(f.glow, f.flash);
  // Stars shrink with a small figure, or their glow would blur its shape.
  const fine = Math.min(1, Math.max(0.6, (f.scale * 100) / 75));

  const rgb = LINE.map((c, i) => {
    const lit = c + (LINE_LIT[i] - c) * f.glow;
    return lit + (GOLD[i] - lit) * f.flash;
  }) as unknown as Rgb;
  ctx.strokeStyle = rgba(rgb, 1);
  ctx.lineCap = 'round';
  ctx.globalAlpha = Math.min(1, (0.85 + 0.15 * bright) * presence);
  ctx.lineWidth = (1 + 0.5 * bright) * Math.max(0.7, o.starSize * (0.55 + 0.45 * f.near));
  ctx.beginPath();
  for (const [a, b] of lines) {
    const progress = lineProgress(a, b, count, f.drawn);
    if (progress <= 0) continue;
    const [from, to] = a < b ? [at[a], at[b]] : [at[b], at[a]];
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(from.x + (to.x - from.x) * progress, from.y + (to.y - from.y) * progress);
  }
  ctx.stroke();

  stars.forEach((star, i) => {
    const { x, y } = at[i];
    const size = o.starSize * fine * (0.5 + 0.5 * f.near) * Math.max(0.55, 2 - star.magnitude * 0.3);
    if (igniteAt(i, count) > f.drawn + 1e-6) {
      // A month still to come: a faint point waiting for its turn.
      ctx.globalAlpha = f.shown * presence;
      ctx.fillStyle = '#7c3aed';
      ctx.beginPath();
      ctx.arc(x, y, size * 0.6, 0, 7);
      ctx.fill();
      return;
    }
    const twinkle = o.twinkle ? 1 + 0.16 * Math.sin(sky.time * (2.1 + (i % 5) * 0.7) + i * 2.4) : 1;
    const heat = f.heat[i];
    const tint = tintOf(star.colour);
    const glow = Math.min(1, 0.9 * bright + heat);
    const spread = size * (7 + 5 * bright + 9 * heat) * twinkle;
    if (glow > 0.01) {
      ctx.globalAlpha = glow * presence;
      ctx.drawImage(halo(tint), x - spread / 2, y - spread / 2, spread, spread);
    }
    ctx.globalAlpha = presence;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, size * (1 + 0.7 * heat), 0, 7);
    ctx.fill();
  });
}

function paintMeteors(ctx: CanvasRenderingContext2D, sky: Sky): void {
  ctx.lineCap = 'round';
  for (const m of sky.meteors) {
    if (m.age <= 0) continue;
    const t = m.age / m.life;
    const tail = Math.min(m.age, 0.16);
    const x = m.x - m.vx * tail;
    const y = m.y - m.vy * tail;
    const trail = ctx.createLinearGradient(m.x, m.y, x, y);
    trail.addColorStop(0, 'rgba(255, 251, 235, 1)');
    trail.addColorStop(0.3, rgba(GOLD, 0.6));
    trail.addColorStop(1, rgba(LINE_LIT, 0));
    ctx.globalAlpha = Math.min(1, t * 8) * (1 - t * t);
    ctx.strokeStyle = trail;
    ctx.lineWidth = m.size;
    ctx.beginPath();
    ctx.moveTo(m.x, m.y);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
}

/** Match a canvas to its box in device pixels. False if it has no size. */
export function sizeCanvas(canvas: HTMLCanvasElement, maxRatio = 2): CanvasRenderingContext2D | null {
  const ratio = Math.min(maxRatio, devicePixelRatio || 1);
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (!width || !height) return null;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
  return ctx;
}
