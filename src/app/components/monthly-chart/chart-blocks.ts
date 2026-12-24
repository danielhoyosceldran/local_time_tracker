import { splitIntervalsByDay } from '../../utils/day-intervals';

export interface WorkedInterval {
  id: string;
  startTime: number;
  endTime: number;
  /** Worked time in ms; what the hours view counts. */
  duration: number;
}

/** A worked interval as a block standing on a bucket (a day, or a week of the year). */
export interface ChartBlock {
  /** The same piece of work has the same key in every mode and period. */
  key: string;
  bucket: number;
  /** Hours from the floor to the bottom of the block, and its height in hours. */
  base: number;
  size: number;
}

const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
/** Calendar days between two moments; rounded because DST days last 23 or 25 h. */
const daysBetween = (from: number, to: number) => Math.round((midnight(to) - midnight(from)) / 86_400_000);

/**
 * Each interval at its time of day. One that crosses midnight is a block per
 * day, numbered from the day it started.
 */
export function intervalBlocks(intervals: readonly WorkedInterval[], firstDay: Date, dayCount: number): ChartBlock[] {
  const from = midnight(firstDay.getTime());
  const to = new Date(firstDay.getFullYear(), firstDay.getMonth(), firstDay.getDate() + dayCount).getTime();
  return intervals
    .filter((i) => i.endTime > from && i.startTime < to)
    .flatMap((i) => {
      const offset = daysBetween(from, i.startTime);
      return splitIntervalsByDay([i], firstDay, dayCount).map(({ day, start, end }) => ({
        key: `${i.id}:${day - offset}`,
        bucket: day,
        base: start,
        size: end - start,
      }));
    });
}

/**
 * The same blocks piled up in the bucket where each interval starts, so the top
 * of a pile is exactly the hours worked in it.
 * @param starts Start of every bucket, plus the end of the last one.
 */
export function hourBlocks(intervals: readonly WorkedInterval[], starts: readonly number[]): ChartBlock[] {
  const last = starts.length - 1;
  const tops = new Array<number>(last).fill(0);
  const blocks: ChartBlock[] = [];
  const inRange = intervals
    .filter((i) => i.startTime >= starts[0] && i.startTime < starts[last] && i.duration > 0)
    .sort((a, b) => a.startTime - b.startTime);
  let bucket = 0;
  for (const i of inRange) {
    while (i.startTime >= starts[bucket + 1]) bucket++;
    const hours = i.duration / 3_600_000;
    for (const { part, share } of parts(i)) {
      blocks.push({ key: `${i.id}:${part}`, bucket, base: tops[bucket], size: hours * share });
      tops[bucket] += hours * share;
    }
  }
  return blocks;
}

/** How an interval divides at midnight. */
function parts(i: WorkedInterval): { part: number; share: number }[] {
  const nights = daysBetween(i.startTime, i.endTime);
  if (nights <= 0) return [{ part: 0, share: 1 }];
  const pieces = splitIntervalsByDay([i], new Date(i.startTime), nights + 1);
  const total = pieces.reduce((sum, p) => sum + p.end - p.start, 0);
  if (!total) return [{ part: 0, share: 1 }];
  return pieces.map((p) => ({ part: p.day, share: (p.end - p.start) / total }));
}
