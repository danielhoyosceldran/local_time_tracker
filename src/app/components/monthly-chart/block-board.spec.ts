import { Goal, BlockBoard, BlockPage, Layout, STEP, Target } from './block-board';

const t = (key: string, bucket: number, y: number, h: number): Target => ({ key, bucket, x: bucket * 20 + 10, y, h });
const goal = (y: number | null, reached = false): Goal => ({ y, reached, faint: false });
const layout = (targets: Target[], over: Partial<Layout> = {}): Layout => ({
  targets, goals: [goal(60, true), goal(60), goal(null)], running: -1, piled: true, height: 200, fresh: true, delay: () => 0, ...over,
});
const pile = [t('a', 0, 0, 40), t('b', 0, 40, 30), t('c', 1, 0, 50)];
const floating = [t('a', 0, 90, 20), t('b', 0, 150, 15), t('c', 1, 100, 25)];

function run(page: { step(): void; calm: boolean }, seconds = 4): number {
  let steps = 0;
  while (!page.calm && steps * STEP < seconds) {
    page.step();
    steps++;
  }
  return steps * STEP;
}
const expectInPlace = (page: BlockPage, targets: Target[]) => {
  expect(page.calm).toBeTrue();
  expect(page.blocks.length).toBe(targets.length);
  for (const target of targets) {
    const b = page.blocks.find((x) => x.key === target.key)!;
    expect(b.x).toBeCloseTo(target.x, 0);
    expect(b.y).toBeCloseTo(target.y, 0);
    expect(b.h).toBeCloseTo(target.h, 0);
  }
};

describe('BlockPage', () => {
  it('drops the blocks into a pile, that turns green only where it reaches its mark', () => {
    const page = new BlockPage(0);
    page.layout(layout(pile));
    expect(run(page)).toBeLessThan(2);
    expectInPlace(page, pile);
    expect(page.blocks.map((b) => [b.key, b.done])).toEqual([['a', 1], ['c', 0], ['b', 1]]);
    expect(page.marks.map((m) => [m.bucket, m.y])).toEqual([[0, 60], [1, 60]]);
  });

  it('goes from piled to floating and back, interrupted halfway, without jumps', () => {
    const page = new BlockPage(0);
    page.layout(layout(pile));
    page.settle();
    for (const [targets, piled] of [[floating, false], [pile, true], [floating, false], [pile, true]] as const) {
      page.layout(layout([...targets], { piled }));
      for (let i = 0; i < 18; i++) {
        const before = page.blocks.map((b) => b.y);
        page.step();
        page.blocks.forEach((b, j) => expect(Math.abs(b.y - before[j])).toBeLessThan(16));
      }
    }
    run(page);
    expectInPlace(page, pile);
  });

  it('merges days into one pile and spreads them again', () => {
    const page = new BlockPage(0);
    page.layout(layout(pile));
    page.settle();
    const merged = [t('a', 0, 0, 8), t('b', 0, 8, 6), t('c', 0, 14, 10)];
    page.layout(layout(merged, { goals: [goal(20)] }));
    run(page);
    expectInPlace(page, merged);
    page.layout(layout(pile));
    run(page);
    expectInPlace(page, pile);
  });

  it('drops the pile when a block under it is deleted, and lifts it when one is inserted', () => {
    const page = new BlockPage(0);
    page.layout(layout(pile));
    page.settle();
    const without = [t('b', 0, 0, 30), t('c', 1, 0, 50)];
    page.layout(layout(without, { fresh: false }));
    run(page);
    expectInPlace(page, without);
    page.layout(layout(pile, { fresh: false }));
    run(page);
    expectInPlace(page, pile);
  });

  it('stays calm when the same layout comes again', () => {
    const page = new BlockPage(0);
    page.layout(layout(pile));
    page.settle();
    page.layout(layout(pile, { fresh: false }));
    expect(page.calm).toBeTrue();
  });

  it('goes back to the first colour when a deletion leaves it short of the goal', () => {
    const page = new BlockPage(0);
    page.layout(layout(pile));
    page.settle();
    page.layout(layout([t('a', 0, 0, 40), t('c', 1, 0, 50)], { fresh: false, goals: [goal(60), goal(60), goal(null)] }));
    run(page);
    expect(page.blocks.map((b) => b.done)).toEqual([0, 0]);
  });

  it('keeps the bar that was counted boiling while it cools down', () => {
    const page = new BlockPage(0);
    page.layout(layout(pile, { running: 1 }));
    page.settle();
    for (let i = 0; i < 60; i++) page.stepMood(true);
    expect(page.mood.heat).toBe(1);
    page.layout(layout(pile, { running: -1, fresh: false }));
    page.stepMood(true);
    expect(page.boiler).toBe(1);
    expect(page.mood.heat).toBeGreaterThan(0.9);
    for (let i = 0; i < 30; i++) page.stepMood(true);
    expect(page.mood.active).toBeFalse();
  });

  it('comes to rest when it is empty', () => {
    const page = new BlockPage(0);
    page.layout(layout(pile));
    page.layout(layout([]));
    run(page);
    expectInPlace(page, []);
  });
});

describe('BlockBoard', () => {
  it('ends on the last page after several quick turns', () => {
    const board = new BlockBoard();
    board.page.layout(layout(pile));
    for (const direction of [1, 1, -1, 1, 1] as const) {
      board.turn(direction).layout(layout(pile));
      board.page.settle();
      for (let i = 0; i < 10; i++) board.step();
    }
    expect(run(board)).toBeLessThan(2.5);
    expect(board.pages.length).toBe(1);
    expect(board.camera).toBe(3);
    expect(board.lean).toBe(0);
  });
});
