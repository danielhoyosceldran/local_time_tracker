import { CONSTELLATION_IDS, CONSTELLATIONS, constellationOfYear } from './constellations';
import { arrange, fit, Rect, scatter, spread } from './sky-layout';
import { FigureInput, igniteAt, lineProgress, Sky } from './sky';

const run = (sky: Sky, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 120) sky.step(1 / 120);
};

const input = (i: number, lit = 1): FigureInput => ({
  figure: CONSTELLATIONS[i],
  place: { x: i * 100, y: 0, scale: 0.8 },
  lit,
  depth: 1,
  delay: 0,
});

describe('constellations', () => {
  it('has fifty different, well-formed constellations', () => {
    expect(CONSTELLATIONS.length).toBe(50);
    expect(CONSTELLATIONS.map((c) => c.id)).toEqual([...CONSTELLATION_IDS]);
    for (const c of CONSTELLATIONS) {
      expect(c.stars.length).toBeGreaterThan(1);
      for (const s of c.stars) {
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x).toBeLessThanOrEqual(c.width);
        expect(s.y).toBeGreaterThanOrEqual(0);
        expect(s.y).toBeLessThanOrEqual(c.height);
        expect(Number.isFinite(s.magnitude + s.colour)).toBeTrue();
      }
      // Every star belongs to the figure.
      const joined = new Set(c.lines.flat());
      expect(joined.size).withContext(c.id).toBe(c.stars.length);
    }
  });

  it('gives each year its own, and stops at the last one', () => {
    expect(constellationOfYear(1).id).toBe('Ori');
    expect(constellationOfYear(50).id).toBe('Lac');
    expect(constellationOfYear(63).id).toBe('Lac');
  });
});

describe('sky layout', () => {
  const box: Rect = { x: 10, y: 20, width: 220, height: 90 };

  it('arranges the closest years inside the stage without overlaps', () => {
    for (let n = 1; n <= 6; n++) {
      const figures = CONSTELLATIONS.slice(0, n);
      const places = arrange(figures, box, 10);
      const rects = places.map((p, i) => ({
        l: p.x, t: p.y, r: p.x + figures[i].width * p.scale, b: p.y + figures[i].height * p.scale,
      }));
      rects.forEach((a, i) => {
        expect(a.l).toBeGreaterThanOrEqual(box.x);
        expect(a.r).toBeLessThanOrEqual(box.x + box.width);
        expect(a.t).toBeGreaterThanOrEqual(box.y);
        expect(a.b).toBeLessThanOrEqual(box.y + box.height);
        rects.slice(i + 1).forEach((b) =>
          expect(a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t).toBeTrue());
      });
    }
  });

  it('spreads any number of years over a window, each inside its cell with room for its name', () => {
    for (const stage of [{ x: 40, y: 88, width: 1320, height: 700 }, { x: 12, y: 72, width: 351, height: 640 }]) {
      for (const n of [1, 2, 7, 23, 50]) {
        const figures = CONSTELLATIONS.slice(0, n);
        const label = 30;
        spread(figures, stage, 20, label, 3.8).forEach(({ place, box }, i) => {
          expect(place.scale).toBeGreaterThan(0);
          expect(place.x).toBeGreaterThanOrEqual(box.x);
          expect(place.x + figures[i].width * place.scale).toBeLessThanOrEqual(box.x + box.width);
          expect(place.y).toBeGreaterThanOrEqual(box.y);
          expect(place.y + figures[i].height * place.scale + label).toBeLessThanOrEqual(box.y + box.height + 1e-6);
          expect(box.y + box.height).toBeLessThanOrEqual(stage.y + stage.height + 1e-6);
        });
      }
    }
  });

  it('scatters the far years always in the same places, inside the box', () => {
    const figures = CONSTELLATIONS.slice(0, 44);
    const one = scatter(figures, box, [], 20);
    expect(scatter(figures, box, [], 20)).toEqual(one);
    one.forEach((p, i) => {
      expect(p.x + figures[i].width * p.scale).toBeLessThanOrEqual(box.x + box.width + 1e-6);
      expect(p.y + figures[i].height * p.scale).toBeLessThanOrEqual(box.y + box.height + 1e-6);
    });
  });

  it('never gives a negative size to a figure without room', () => {
    expect(fit(CONSTELLATIONS[0], { x: 0, y: 0, width: -5, height: 10 }).scale).toBe(0);
  });
});

describe('Sky', () => {
  it('draws finished years whole and the current one up to its month', () => {
    const sky = new Sky();
    sky.sync([input(0), input(1, 0.5)]);
    sky.open();
    run(sky, 2);
    expect(sky.figures.map((f) => f.drawn)).toEqual([1, 0.5]);
    expect(sky.figures.map((f) => f.shown)).toEqual([1, 1]);
  });

  it('goes back without jumps when it is interrupted halfway', () => {
    const sky = new Sky();
    sky.sync([input(0)]);
    sky.open();
    run(sky, 0.35);
    const before = sky.figures[0].drawn;
    expect(before).toBeGreaterThan(0.3);
    expect(before).toBeLessThan(0.7);
    sky.close();
    sky.step(1 / 120);
    expect(before - sky.figures[0].drawn).toBeLessThan(0.05);
    run(sky, 1);
    expect(sky.asleep).toBeTrue();
  });

  it('keeps the figures already lit when the date changes', () => {
    const sky = new Sky();
    sky.sync([input(0), input(1, 0.5)]);
    sky.open();
    run(sky, 2);
    sky.sync([input(0), input(1), input(2, 0.1)]);
    expect(sky.figures[1].drawn).toBe(0.5);
    run(sky, 2);
    expect(sky.figures.map((f) => f.drawn)).toEqual([1, 1, 0.1]);
  });

  it('settles at once', () => {
    const sky = new Sky();
    sky.sync([input(0), input(1, 0.4)]);
    sky.open();
    sky.settle();
    expect(sky.figures.map((f) => f.drawn)).toEqual([1, 0.4]);
    sky.close();
    sky.settle();
    expect(sky.asleep).toBeTrue();
  });

  it('flares the stars a pulse crosses, but not the months to come', () => {
    const sky = new Sky();
    sky.sync([input(0, 0.5)]);
    sky.open();
    sky.settle();
    sky.pulse(0, 0, 1000);
    const peak = sky.figures[0].heat.map(() => 0);
    for (let i = 0; i < 60; i++) {
      sky.step(1 / 120);
      sky.figures[0].heat.forEach((h, s) => (peak[s] = Math.max(peak[s], h)));
    }
    peak.forEach((h, s) => expect(h > 0).toBe(igniteAt(s, peak.length) <= 0.5));
  });

  it('finds the constellation under the pointer', () => {
    const sky = new Sky();
    sky.sync([input(0), input(1)]);
    sky.open();
    sky.settle();
    const at = sky.starAt(sky.figures[1], 0);
    expect(sky.hit(at.x + 3, at.y, 18)).toBe(1);
    expect(sky.hit(-200, -200, 18)).toBe(-1);
  });

  it('ends its meteor showers', () => {
    const sky = new Sky();
    sky.shower(0, 0, 20, 10);
    run(sky, 4);
    expect(sky.meteors.length).toBe(0);
  });

  it('lands each line on its star as it catches light', () => {
    expect(lineProgress(1, 2, 5, igniteAt(2, 5))).toBeCloseTo(1);
    expect(lineProgress(1, 2, 5, igniteAt(1, 5))).toBeCloseTo(0);
  });
});
