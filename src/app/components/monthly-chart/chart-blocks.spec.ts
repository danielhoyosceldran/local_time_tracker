import { ChartBlock, WorkedInterval, hourBlocks, intervalBlocks } from './chart-blocks';

const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime();
const work = (id: string, startTime: number, endTime: number, duration = endTime - startTime): WorkedInterval =>
  ({ id, startTime, endTime, duration });
const monday = new Date(2026, 11, 14);
const days = Array.from({ length: 8 }, (_, i) => at(14 + i, 0));
const keys = (blocks: ChartBlock[]) => blocks.map((b) => b.key).sort();

describe('chart blocks', () => {
  it('piles the intervals of a day in order, up to the hours worked', () => {
    const blocks = hourBlocks([work('b', at(15, 15), at(15, 18)), work('a', at(15, 9), at(15, 13))], days);
    expect(blocks).toEqual([
      { key: 'a:0', bucket: 1, base: 0, size: 4 },
      { key: 'b:0', bucket: 1, base: 4, size: 3 },
    ]);
  });

  it('counts the duration of the entry, not the clock', () => {
    expect(hourBlocks([work('a', at(14, 9), at(14, 18), 8 * 3_600_000)], days)[0].size).toBe(8);
  });

  it('leaves out what starts in another period', () => {
    expect(hourBlocks([work('a', at(13, 9), at(13, 10)), work('b', at(21, 9), at(21, 10))], days)).toEqual([]);
  });

  it('puts each interval at its time of day', () => {
    expect(intervalBlocks([work('a', at(15, 9), at(15, 13, 30))], monday, 7)).toEqual([
      { key: 'a:0', bucket: 1, base: 9, size: 4.5 },
    ]);
  });

  it('keeps the same keys in both modes, also across midnight', () => {
    const night = [work('n', at(15, 22), at(16, 2)), work('d', at(16, 9), at(16, 11))];
    const piled = hourBlocks(night, days);
    const floating = intervalBlocks(night, monday, 7);
    expect(keys(piled)).toEqual(keys(floating));
    // Piled on the day it started, like the hours of the chart; split at midnight when floating.
    expect(piled.filter((b) => b.bucket === 1).reduce((s, b) => s + b.size, 0)).toBe(4);
    expect(floating.find((b) => b.key === 'n:1')).toEqual({ key: 'n:1', bucket: 2, base: 0, size: 2 });
  });

  it('numbers the pieces from the start even if it is before the first day', () => {
    expect(intervalBlocks([work('n', at(13, 22), at(14, 2))], monday, 7).map((b) => b.key)).toEqual(['n:1']);
  });
});
