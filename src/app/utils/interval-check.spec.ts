import { GAP_HINT_MAX_MS, checkInterval } from './interval-check';

const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m).getTime();
const entry = (id: string, from: number, to: number) => ({ id, title: id, startTime: from, endTime: to });

describe('checkInterval', () => {
  const day = [entry('morning', at(9), at(13)), entry('afternoon', at(14), at(18))];

  it('finds intervals that share time, oldest first', () => {
    const r = checkInterval(at(12), at(15), day);
    expect(r.overlaps.map(e => e.id)).toEqual(['morning', 'afternoon']);
  });

  it('does not treat touching intervals as overlapping', () => {
    const r = checkInterval(at(13), at(14), day);
    expect(r.overlaps).toEqual([]);
    expect(r.gapBefore).toBeNull();
    expect(r.gapAfter).toBeNull();
  });

  it('ignores overlaps of a few seconds, but not short intervals inside', () => {
    expect(checkInterval(at(13) - 20_000, at(13, 30), day).overlaps).toEqual([]);
    const blip = [entry('blip', at(10), at(10) + 30_000)];
    expect(checkInterval(at(9), at(11), blip).overlaps.map(e => e.id)).toEqual(['blip']);
  });

  it('ignores the interval being edited', () => {
    expect(checkInterval(at(9), at(13, 30), day, { ignoreId: 'morning' }).overlaps).toEqual([]);
  });

  it('hints at short gaps on both sides', () => {
    const r = checkInterval(at(13, 5), at(13, 50), day);
    expect(r.gapBefore?.entry.id).toBe('morning');
    expect(r.gapBefore?.gapMs).toBe(5 * 60_000);
    expect(r.gapAfter?.entry.id).toBe('afternoon');
    expect(r.gapAfter?.gapMs).toBe(10 * 60_000);
  });

  it('does not hint at real breaks or sub-minute gaps', () => {
    const lunch = checkInterval(at(13) + GAP_HINT_MAX_MS + 60_000, at(13, 40), day);
    expect(lunch.gapBefore).toBeNull();
    const seconds = checkInterval(at(13) + 30_000, at(13, 30), day);
    expect(seconds.gapBefore).toBeNull();
  });

  it('only looks for gaps on the same day', () => {
    const yesterday = [entry('late', at(9) - 24 * 3600_000, at(23, 58) - 24 * 3600_000)];
    expect(checkInterval(at(0, 5), at(1), yesterday).gapBefore).toBeNull();
  });

  it('returns nothing for an empty or reversed range', () => {
    expect(checkInterval(at(15), at(15), day).overlaps).toEqual([]);
    expect(checkInterval(at(16), at(15), day).overlaps).toEqual([]);
  });
});
