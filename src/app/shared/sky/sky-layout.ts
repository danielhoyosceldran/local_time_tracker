import type { Constellation } from './constellations';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where a constellation hangs: top-left corner and pixels per unit (0–100). */
export interface Place {
  x: number;
  y: number;
  scale: number;
}

/** Repeatable randomness: the sky is the same every time it is looked at. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Centre one figure in a rectangle, as large as it fits. */
export function fit(figure: Constellation, box: Rect, maxScale = Infinity): Place {
  const scale = Math.max(
    0,
    Math.min(maxScale, box.width / figure.width, box.height / figure.height),
  );
  return {
    x: box.x + (box.width - figure.width * scale) / 2,
    y: box.y + (box.height - figure.height * scale) / 2,
    scale,
  };
}

/** The closest years, in reading order, on the grid that shows them largest. */
export function arrange(figures: readonly Constellation[], stage: Rect, gap: number): Place[] {
  let best: Place[] = [];
  let bestSize = -1;
  for (let columns = 1; columns <= figures.length; columns++) {
    const rows = Math.ceil(figures.length / columns);
    const width = stage.width / columns;
    const height = stage.height / rows;
    const places = figures.map((figure, i) => {
      const row = Math.floor(i / columns);
      const inRow = Math.min(columns, figures.length - row * columns);
      const x = stage.x + (stage.width - inRow * width) / 2 + (i % columns) * width;
      return fit(figure, {
        x: x + gap / 2,
        y: stage.y + row * height + gap / 2,
        width: Math.max(0, width - gap),
        height: Math.max(0, height - gap),
      });
    });
    const size = places.reduce((sum, place) => sum + Math.sqrt(place.scale), 0);
    if (size > bestSize) [best, bestSize] = [places, size];
  }
  return best;
}

/**
 * The same grid over a whole window, loosened so it reads as a sky and not as a
 * table: each figure drifts inside the room its cell has left. `box` is the cell
 * and `label` the height kept free under each figure for its name.
 */
export function spread(
  figures: readonly Constellation[],
  stage: Rect,
  gap: number,
  label: number,
  maxScale: number,
  seed = 5,
): { place: Place; box: Rect }[] {
  const random = seeded(seed);
  let best: { place: Place; box: Rect }[] = [];
  let bestSize = -1;
  for (let columns = 1; columns <= figures.length; columns++) {
    const rows = Math.ceil(figures.length / columns);
    const width = stage.width / columns;
    const height = stage.height / rows;
    const cells = figures.map((figure, i) => {
      const row = Math.floor(i / columns);
      const inRow = Math.min(columns, figures.length - row * columns);
      const box = {
        x: stage.x + (stage.width - inRow * width) / 2 + (i % columns) * width,
        y: stage.y + row * height,
        width,
        height,
      };
      const room = { x: 0, y: 0, width: Math.max(1, width - gap), height: Math.max(1, height - label - gap / 2) };
      return { box, scale: fit(figure, room, maxScale).scale };
    });
    const size = cells.reduce((sum, cell) => sum + Math.sqrt(cell.scale), 0);
    if (size <= bestSize) continue;
    bestSize = size;
    best = cells.map(({ box, scale }) => ({ box, place: { x: box.x, y: box.y, scale } }));
  }
  best.forEach(({ box, place }, i) => {
    const freeX = box.width - figures[i].width * place.scale;
    const freeY = box.height - label - figures[i].height * place.scale;
    // Never against the edges: neighbours keep their distance.
    place.x += freeX * (0.5 + (random() - 0.5) * 0.36);
    place.y += freeY * (0.5 + (random() - 0.5) * 0.6);
  });
  return best;
}

/**
 * The far sky: small figures spread over the box, each where it finds the most
 * room among the ones already placed and away from `avoid`.
 */
export function scatter(
  figures: readonly Constellation[],
  box: Rect,
  avoid: readonly Rect[],
  size: number,
  seed = 7,
): Place[] {
  const random = seeded(seed);
  const placed: { x: number; y: number }[] = [];
  return figures.map((figure) => {
    const scale = size / 100;
    const width = figure.width * scale;
    const height = figure.height * scale;
    let best = { x: box.x, y: box.y };
    let bestScore = -Infinity;
    for (let i = 0; i < 60; i++) {
      const x = box.x + random() * Math.max(0, box.width - width);
      const y = box.y + random() * Math.max(0, box.height - height);
      const cx = x + width / 2;
      const cy = y + height / 2;
      let room = Infinity;
      for (const other of placed) room = Math.min(room, Math.hypot(cx - other.x, cy - other.y));
      let covered = 0;
      for (const rect of avoid) {
        const w = Math.min(x + width, rect.x + rect.width) - Math.max(x, rect.x);
        const h = Math.min(y + height, rect.y + rect.height) - Math.max(y, rect.y);
        if (w > 0 && h > 0) covered += (w * h) / (width * height);
      }
      const score = Math.min(room, size * 4) - covered * size * 6;
      if (score > bestScore) [best, bestScore] = [{ x, y }, score];
    }
    placed.push({ x: best.x + width / 2, y: best.y + height / 2 });
    return { ...best, scale };
  });
}
