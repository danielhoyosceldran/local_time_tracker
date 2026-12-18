/**
 * A day (or part of one) not worked for a reason that is neither a public
 * holiday nor a vacation day: sick leave, a paid permit, a strike… It does not
 * consume the vacation quota; it lowers the hours expected that day.
 */
export type AbsenceKind = 'sick' | 'leave' | 'strike' | 'other';

export const ABSENCE_KINDS: readonly AbsenceKind[] = ['sick', 'leave', 'strike', 'other'];

export const ABSENCE_NOTE_MAX = 200;

export interface Absence {
  /** Local date, 'YYYY-MM-DD'. One absence per day. */
  date: string;
  kind: AbsenceKind;
  /** Hours not worked; `null` = the whole workday. */
  hours: number | null;
  note?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidAbsence(value: unknown): value is Absence {
  if (!value || typeof value !== 'object') return false;
  const a = value as Record<string, unknown>;
  if (typeof a['date'] !== 'string' || !DATE_RE.test(a['date'])) return false;
  if (!ABSENCE_KINDS.includes(a['kind'] as AbsenceKind)) return false;
  const h = a['hours'];
  if (h !== null && (typeof h !== 'number' || !Number.isFinite(h) || h <= 0 || h > 24)) return false;
  if (a['note'] !== undefined && typeof a['note'] !== 'string') return false;
  return true;
}

/** Hours an absence removes from a workday of `workdayHours`. */
export function absenceHoursOff(absence: Absence | undefined, workdayHours: number): number {
  if (!absence) return 0;
  if (absence.hours === null) return workdayHours;
  return Math.min(absence.hours, workdayHours);
}
