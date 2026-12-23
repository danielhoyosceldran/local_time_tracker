import { Disc, pileBody } from './pile-body';

const disc = (x: number, y: number, grip = 1): Disc => ({ x, y, r: 10, grip });
const body = (...discs: Disc[]) => pileBody(discs, 10, 400, 400);

describe('pileBody', () => {
  it('joins two beads with a neck that breaks as they part', () => {
    expect(body(disc(100, 100), disc(120, 100)).solid).toContain('A4.0');
    expect(body(disc(100, 100), disc(130, 100)).solid).toBe('');
  });

  it('does not join beads falling fast', () => {
    expect(body(disc(100, 100, 0), disc(120, 100, 0))).toEqual({ solid: '', fading: [] });
  });

  it('fills an enclosed pore and lets it fade when a side opens', () => {
    const top = (gap: number) => body(disc(100 - gap / 2, 100), disc(120 + gap / 2, 100), disc(110, 117));
    expect(top(0).fading.length).toBe(0);
    expect(top(0).solid).toContain('Z');
    // The neck between two equal beads breaks at a gap of 6.8 px.
    const half = top(6.5).fading;
    expect(half.length).toBe(1);
    expect(half[0].alpha).toBeGreaterThan(0);
    expect(half[0].alpha).toBeLessThan(1);
    expect(top(8).fading.length).toBe(0);
  });

  it('keeps a cavity closed while the ring around it holds', () => {
    const ring = Array.from({ length: 6 }, (_, i) => {
      const reach = 19 + 0.1 * i;
      return disc(200 + reach * Math.cos((i * Math.PI) / 3), 200 + reach * Math.sin((i * Math.PI) / 3));
    });
    const inside = (discs: Disc[]) => {
      const path = new Path2D(body(...discs).solid);
      return document.createElement('canvas').getContext('2d')!.isPointInPath(path, 200, 200);
    };
    expect(inside(ring)).toBeTrue();
    expect(inside(ring.slice(1))).toBeFalse();
  });
});
