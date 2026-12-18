/**
 * Checks a candidate interval against the ones already recorded, before it is
 * saved: overlaps count the same time twice, and a few minutes between two
 * intervals of the same day are usually a typo rather than a real break.
 * Pure logic, no Angular.
 */

/** The parts of an entry this check needs (completed entries and the running timer). */
export interface IntervalLike {
  id: string;
  title: string | null;
  startTime: number;
  endTime: number;
}

export interface IntervalGap {
  /** The neighbouring interval on the same day. */
  entry: IntervalLike;
  /** Time between it and the candidate, in ms (always > 0). */
  gapMs: number;
}

export interface IntervalCheck {
  /** Intervals sharing time with the candidate, oldest first. */
  overlaps: IntervalLike[];
  /** Short gap between the previous interval's end and the candidate's start. */
  gapBefore: IntervalGap | null;
  /** Short gap between the candidate's end and the next interval's start. */
  gapAfter: IntervalGap | null;
}

/** Gaps up to this long are hinted at; longer ones are real breaks. */
export const GAP_HINT_MAX_MS = 15 * 60_000;
/** Below a minute the pickers can't even show the difference: not a gap. */
export const GAP_HINT_MIN_MS = 60_000;
/** Same for overlaps: seconds shared with an entry stopped at 13:00:20 don't count. */
export const OVERLAP_MIN_MS = 60_000;

export const NO_CONFLICTS: IntervalCheck = { overlaps: [], gapBefore: null, gapAfter: null };

function localDay(ts: number): string {
  return new Date(ts).toLocaleDateString('en-CA');
}

export function checkInterval(
  start: number,
  end: number,
  others: readonly IntervalLike[],
  options: { ignoreId?: string; maxGapMs?: number } = {},
): IntervalCheck {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return NO_CONFLICTS;
  const maxGap = options.maxGapMs ?? GAP_HINT_MAX_MS;
  const candidates = others.filter(e => e.id !== options.ignoreId && e.endTime > e.startTime);

  // Touching (one ends exactly when the other starts) is not an overlap.
  const shared = (e: IntervalLike) => Math.min(end, e.endTime) - Math.max(start, e.startTime);
  const overlaps = candidates
    .filter(e => shared(e) >= Math.min(OVERLAP_MIN_MS, end - start, e.endTime - e.startTime))
    .sort((a, b) => a.startTime - b.startTime);

  let gapBefore: IntervalGap | null = null;
  let gapAfter: IntervalGap | null = null;
  const startDay = localDay(start);
  const endDay = localDay(end);
  for (const e of candidates) {
    if (e.endTime <= start && localDay(e.endTime) === startDay) {
      const gapMs = start - e.endTime;
      if (!gapBefore || gapMs < gapBefore.gapMs) gapBefore = { entry: e, gapMs };
    }
    if (e.startTime >= end && localDay(e.startTime) === endDay) {
      const gapMs = e.startTime - end;
      if (!gapAfter || gapMs < gapAfter.gapMs) gapAfter = { entry: e, gapMs };
    }
  }
  const hint = (g: IntervalGap | null) =>
    g && g.gapMs >= GAP_HINT_MIN_MS && g.gapMs <= maxGap ? g : null;

  return { overlaps, gapBefore: hint(gapBefore), gapAfter: hint(gapAfter) };
}

export function hasConflicts(check: IntervalCheck): boolean {
  return check.overlaps.length > 0 || !!check.gapBefore || !!check.gapAfter;
}

/** Completed entries plus the running timer, which counts up to `now`. */
export function recordedIntervals(
  entries: readonly IntervalLike[],
  running: { id: string; title: string | null; startTime: number } | null,
  now = Date.now(),
): IntervalLike[] {
  if (!running || running.startTime >= now) return [...entries];
  return [...entries, { id: running.id, title: running.title, startTime: running.startTime, endTime: now }];
}
