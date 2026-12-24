import { BarMood, Drop, Span } from './bar-mood';

export type Rgb = [number, number, number];
export const blend = (a: Rgb, b: Rgb, t: number) => a.map((c, i) => c + (b[i] - c) * t) as Rgb;
export const css = (colour: Rgb) => `rgb(${colour.map(Math.round).join(' ')})`;
const shade = (colour: Rgb) => blend(colour, [0, 0, 0], 0.55);

/** A bar on a canvas whose origin is on the floor. `x` is its centre. */
export interface PaintedBar {
  x: number;
  width: number;
  colour: Rgb;
}

/** Size of a dot, against the one of a wide bar: those of a year are narrow. */
const unitOf = (width: number) => Math.min(1, width / 18);

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Swells of the surface in the colour of the bar, bubbles in a darker one.
 * @param clipped The bar is on this same canvas: bubbles show only over it, not in its gaps.
 */
export function paintBoil(ctx: CanvasRenderingContext2D, mood: BarMood, { x, width: w, colour }: PaintedBar, span: Span, clipped = false): void {
  if (mood.heat <= 0) return;
  const unit = unitOf(w);
  const strength = 1 + mood.force;
  ctx.save();
  ctx.fillStyle = css(colour);
  for (const bump of mood.bumps()) {
    const ry = 3 * strength;
    const rise = 3.5 * strength * bump.swell - 1;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x + bump.x * w * 0.8, -span.top + ry - rise, Math.min(w * 0.22, 7), ry, 0, 0, Math.PI * 2);
    // Under the surface it would cover the gap with the next block.
    ctx.clip();
    ctx.fillRect(x - w, -span.top - 20, w * 2, 21);
    ctx.restore();
  }
  for (const spit of mood.spits) {
    dot(ctx, x + spit.x * w + spit.vx * 0.1 * Math.min(1, spit.y / 6), -span.top - spit.y, 1.6 * unit * spit.size);
  }
  ctx.fillStyle = css(shade(colour));
  if (clipped) ctx.globalCompositeOperation = 'source-atop';
  const depth = span.top - span.bottom;
  for (const bubble of mood.bubbles()) {
    ctx.globalAlpha = 0.4 * bubble.alpha;
    const drift = 1.5 * Math.sin(bubble.climb * Math.PI);
    dot(ctx, x + bubble.x * w * 0.86 + drift, -span.bottom - bubble.climb * depth,
      Math.min(depth / 2, unit * (0.9 + 0.9 * bubble.climb) * (1 + 0.35 * mood.force)));
  }
  ctx.restore();
}

export function paintDrop(ctx: CanvasRenderingContext2D, drop: Drop, { x: centre, width, colour }: PaintedBar): void {
  const r = 2.3 * unitOf(width) * drop.size * drop.grown * drop.grown * (3 - 2 * drop.grown);
  // The faster, the longer.
  const tail = r * (1 + Math.min(2.2, drop.v / 45));
  const x = centre + drop.x * width;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, -drop.y, r, 0, Math.PI);
  ctx.quadraticCurveTo(x - r, -drop.y - r * 0.7, x, -drop.y - tail);
  ctx.quadraticCurveTo(x + r, -drop.y - r * 0.7, x + r, -drop.y);
  // Out of the bar it shows as a drop of it; over the bar, by its shade.
  ctx.globalAlpha = drop.alpha;
  ctx.fillStyle = css(colour);
  ctx.fill();
  ctx.globalAlpha = 0.45 * drop.alpha;
  ctx.fillStyle = css(shade(colour));
  ctx.fill();
  ctx.restore();
}
