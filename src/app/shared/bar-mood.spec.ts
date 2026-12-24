import { BarMood, STEP, Situation } from './bar-mood';

const at = (over: Partial<Situation> = {}): Situation => ({
  boiling: false, watched: false, nervous: -1, spans: () => [{ bottom: 0, top: 60 }], ...over,
});
const run = (mood: BarMood, seconds: number, situation: Situation, each?: () => void) => {
  for (let t = 0; t < seconds; t += STEP) {
    mood.step(situation);
    each?.();
  }
};
const seeded = () => {
  let s = 7;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

describe('BarMood', () => {
  it('sweats at once under the pointer, down to the floor, and dries when it leaves', () => {
    const mood = new BarMood(seeded());
    mood.step(at({ nervous: 2 }));
    expect(mood.drops.map((d) => d.bucket)).toEqual([2]);
    const first = mood.drops[0];
    const from = first.y;
    run(mood, 3, at({ nervous: 2 }), () => expect(mood.drops.every((d) => d.y > 0 && d.y <= 60)).toBeTrue());
    expect(first.y).toBeLessThan(from - 30);
    expect(mood.drops.length).toBeLessThan(20);
    run(mood, 0.35, at());
    expect(mood.active).toBeFalse();
  });

  it('drops fall from a floating block and run again on the next one', () => {
    const mood = new BarMood(seeded());
    const spans = () => [{ bottom: 0, top: 20 }, { bottom: 60, top: 80 }];
    let falling = 0;
    run(mood, 3, at({ nervous: 0, spans }), () => {
      for (const d of mood.drops) if (d.y > 20 && d.y < 60) falling = Math.max(falling, d.v);
    });
    expect(falling).toBeGreaterThan(200);
  });

  it('simmers, boils over when watched without any bubble jumping, and goes cold', () => {
    const mood = new BarMood(seeded());
    run(mood, 1, at({ boiling: true }));
    expect([mood.heat, mood.force, mood.spits.length]).toEqual([1, 0, 0]);
    let before = mood.bubbles();
    let spat = 0;
    run(mood, 1, at({ boiling: true, watched: true }), () => {
      const now = mood.bubbles();
      now.forEach((b, i) => {
        const moved = (b.climb - before[i].climb + 1) % 1;
        expect(moved).toBeLessThan(0.02);
        expect(Math.abs(b.alpha - before[i].alpha)).toBeLessThan(0.15);
      });
      before = now;
      spat = Math.max(spat, mood.spits.length);
    });
    expect(mood.force).toBe(1);
    expect(spat).toBeGreaterThan(0);
    run(mood, 0.6, at());
    expect(mood.active).toBeFalse();
  });
});
