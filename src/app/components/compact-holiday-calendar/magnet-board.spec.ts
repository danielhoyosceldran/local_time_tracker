import { DROP_HEIGHT, MagnetBoard, STEP } from './magnet-board';

/** Runs until everything rests; returns the seconds it took. */
function run(board: MagnetBoard, each: () => void = () => {}, limit = 5): number {
  for (let t = STEP; t < limit; t += STEP) {
    const calm = board.step();
    each();
    if (calm) return t;
  }
  return Infinity;
}

const row = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `d${i}`, cx: i, cy: 0 }));

describe('MagnetBoard', () => {
  it('starts asleep', () => {
    const board = new MagnetBoard();
    board.place(row(5));
    expect(board.step()).toBeTrue();
  });

  it('snaps a dropped magnet to its day quickly, then sleeps', () => {
    const hits: number[] = [];
    let time = 0;
    let landedAt = 0;
    const board = new MagnetBoard((_, impact) => {
      hits.push(impact);
      landedAt ||= time;
    });
    board.place(row(1));
    board.drop('d0');
    expect(run(board, () => (time += STEP))).toBeLessThan(1);
    expect(hits.length).toBe(1);
    expect(hits[0]).toBeGreaterThan(0.6);
    expect(landedAt).toBeLessThan(0.2);
    expect(board.magnets.get('d0')!.z).toBe(0);
  });

  it('passes the knock along a run of touching magnets', () => {
    const board = new MagnetBoard();
    board.place(row(5));
    board.drop('d0');
    const peak = [0, 0, 0, 0, 0];
    run(board, () => {
      [...board.magnets.values()].forEach((m, i) => (peak[i] = Math.max(peak[i], m.x)));
    });
    expect(peak[1]).toBeGreaterThan(1);
    expect(peak[4]).toBeGreaterThan(0.5);
    for (const m of board.magnets.values()) expect(m.x).toBe(0);
  });

  it('does not drag its neighbours while it is in the air', () => {
    const board = new MagnetBoard();
    board.place(row(2));
    board.drop('d0', { x: 20, z: 0.8 });
    for (let i = 0; i < 5; i++) board.step();
    expect(board.magnets.get('d0')!.z).toBeGreaterThan(0.05);
    expect(board.magnets.get('d1')!.x).toBe(0);
  });

  it('draws the magnets that are near but do not touch', () => {
    const board = new MagnetBoard();
    board.place([{ id: 'a', cx: 0, cy: 0 }, { id: 'b', cx: 2, cy: 0 }]);
    board.knock(0, 0, 1);
    board.step();
    expect(board.magnets.get('b')!.x).toBeLessThan(0);
  });

  it('keeps a held magnet up without staying awake, and drops it when let go', () => {
    const board = new MagnetBoard();
    board.place(row(1));
    board.hold('d0', 0.3);
    expect(run(board)).toBeLessThan(1);
    expect(board.magnets.get('d0')!.z).toBe(0.3);
    board.hold('d0', null);
    run(board);
    expect(board.magnets.get('d0')!.z).toBe(0);
  });

  it('keeps position and speed when the days change half way', () => {
    const board = new MagnetBoard();
    board.place(row(2));
    board.drop('d0');
    for (let i = 0; i < 25; i++) board.step();
    const before = { ...board.magnets.get('d1')! };
    board.place(row(3));
    expect(board.magnets.get('d1')).toEqual(before);
  });

  it('stays bounded under frantic dropping and still comes to rest', () => {
    const board = new MagnetBoard();
    board.place(row(20));
    let worst = 0;
    for (let i = 0; i < 200; i++) {
      board.drop(`d${i % 20}`);
      board.track.value += 240;
      for (let s = 0; s < 6; s++) board.step();
      board.track.value = Math.min(board.track.value, 900);
      for (const m of board.magnets.values()) worst = Math.max(worst, Math.abs(m.x), Math.abs(m.y));
    }
    expect(worst).toBeLessThan(15);
    expect(run(board)).toBeLessThan(3);
  });

  it('waits for its turn before falling', () => {
    const board = new MagnetBoard();
    board.place(row(1));
    board.drop('d0', { delay: 0.1 });
    for (let i = 0; i < 10; i++) board.step();
    expect(board.magnets.get('d0')!.z).toBe(DROP_HEIGHT);
    expect(run(board)).toBeLessThan(1);
  });
});
