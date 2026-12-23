import { Bead, BeadPile } from './bead-pile';

const bead = (index: number, x: number, y: number): Bead => ({
  index, x, y, vx: 0, vy: 0, size: 1, state: 'free', lit: false, done: 0, ember: 0, glow: 0,
});

describe('BeadPile', () => {
  let pile: BeadPile;

  beforeEach(() => {
    pile = new BeadPile();
    pile.width = 240;
    pile.height = 360;
    pile.radius = 14;
    for (let i = 0; i < 96; i++) pile.beads.push(bead(i, 20 + (i % 7) * 33 + ((i * 7) % 5) - 2, -20 - Math.floor(i / 7) * 33));
  });

  it('comes to rest inside the box, without overlaps, and stays asleep', () => {
    pile.stir();
    let steps = 0;
    expect(pile.resting().size).toBe(0);
    while (!pile.calm && steps < 1200) { pile.step(); steps++; }
    expect(steps).toBeLessThan(1200);
    expect(pile.resting().size).toBe(96);
    for (const a of pile.beads) {
      const r = pile.radiusOf(a);
      expect(a.x).toBeGreaterThanOrEqual(r - 0.5);
      expect(a.x).toBeLessThanOrEqual(240 - r + 0.5);
      expect(a.y).toBeLessThanOrEqual(360 - r + 0.5);
      expect(a.y).toBeGreaterThan(0);
      for (const b of pile.beads) {
        if (a === b) continue;
        const gap = Math.hypot(a.x - b.x, a.y - b.y) - r - pile.radiusOf(b);
        expect(gap).toBeGreaterThan(-pile.radius * 0.35);
      }
    }
  });

  it('lets a leaving bead go through the others', () => {
    pile.settle();
    pile.beads[10].state = 'leaving';
    pile.stir();
    for (let i = 0; i < 360; i++) pile.step();
    expect(pile.beads.length).toBe(95);
  });
});
