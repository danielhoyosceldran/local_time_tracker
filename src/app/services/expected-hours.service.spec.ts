import { TestBed } from '@angular/core/testing';
import { ExpectedHoursService } from './expected-hours.service';
import { AbsenceService, ABSENCES_STORAGE_KEY } from './absence.service';
import { HolidayDatesService } from './holiday-dates.service';
import { SettingsService } from './settings.service';
import { absenceHoursOff, isValidAbsence } from '../models/absence.model';

const KEYS = [ABSENCES_STORAGE_KEY, 'timeTrackerHolidayDates', 'tt.workdayHours', 'tt.workdays'];

describe('ExpectedHoursService', () => {
  let expected: ExpectedHoursService;
  let absences: AbsenceService;
  let holidays: HolidayDatesService;

  // 2027-05-17 is a Monday; the week runs Mon 17 → Sun 23.
  const monday = new Date(2027, 4, 17);
  const sunday = new Date(2027, 4, 23);

  beforeEach(() => {
    KEYS.forEach(k => localStorage.removeItem(k));
    TestBed.configureTestingModule({});
    TestBed.inject(SettingsService).setWorkdayHours(8);
    TestBed.inject(SettingsService).setWorkdays([1, 2, 3, 4, 5]);
    expected = TestBed.inject(ExpectedHoursService);
    absences = TestBed.inject(AbsenceService);
    holidays = TestBed.inject(HolidayDatesService);
  });

  afterEach(() => KEYS.forEach(k => localStorage.removeItem(k)));

  it('expects a full workday on workdays and nothing on weekends', () => {
    expect(expected.forDate(monday)).toBe(8);
    expect(expected.forDate(sunday)).toBe(0);
    expect(expected.inRange(monday, sunday)).toBe(40);
    expect(expected.hoursOffInRange(monday, sunday)).toBe(0);
  });

  it('removes holidays and full-day absences', () => {
    holidays.addHolidayDate('2027-05-17', 'public');
    absences.set({ date: '2027-05-18', kind: 'sick', hours: null });
    expect(expected.forDate(monday)).toBe(0);
    expect(expected.inRange(monday, sunday)).toBe(24);
    expect(expected.hoursOffInRange(monday, sunday)).toBe(16);
  });

  it('subtracts only the hours of a partial absence', () => {
    absences.set({ date: '2027-05-19', kind: 'leave', hours: 2.5, note: '  doctor  ' });
    expect(expected.forDate(new Date(2027, 4, 19))).toBe(5.5);
    expect(expected.hoursOffInRange(monday, sunday)).toBe(2.5);
    expect(absences.get('2027-05-19')?.note).toBe('doctor');
  });

  it('ignores absences on non-workdays', () => {
    absences.set({ date: '2027-05-22', kind: 'strike', hours: null });
    expect(expected.hoursOffInRange(monday, sunday)).toBe(0);
  });

  it('keeps one absence per day and survives a reload', () => {
    absences.set({ date: '2027-05-20', kind: 'sick', hours: null });
    absences.set({ date: '2027-05-20', kind: 'strike', hours: 3 });
    absences.reloadFromStorage();
    expect(absences.getAll()).toEqual([{ date: '2027-05-20', kind: 'strike', hours: 3 }]);
    expect(absences.remove('2027-05-20')).toBeTrue();
    expect(absences.getAll()).toEqual([]);
  });

  it('drops invalid stored absences instead of failing', () => {
    localStorage.setItem(ABSENCES_STORAGE_KEY, JSON.stringify([
      { date: '2027-05-20', kind: 'sick', hours: null },
      { date: 'nope', kind: 'sick', hours: null },
      { date: '2027-05-21', kind: 'party', hours: 2 },
      { date: '2027-05-24', kind: 'leave', hours: -1 },
    ]));
    absences.reloadFromStorage();
    expect(absences.getAll().map(a => a.date)).toEqual(['2027-05-20']);
  });
});

describe('absence model', () => {
  it('caps the hours off at the workday', () => {
    expect(absenceHoursOff(undefined, 8)).toBe(0);
    expect(absenceHoursOff({ date: '2027-01-04', kind: 'other', hours: null }, 7)).toBe(7);
    expect(absenceHoursOff({ date: '2027-01-04', kind: 'other', hours: 10 }, 7)).toBe(7);
  });

  it('validates shape', () => {
    expect(isValidAbsence({ date: '2027-01-04', kind: 'leave', hours: 1.5 })).toBeTrue();
    expect(isValidAbsence({ date: '2027-01-04', kind: 'leave', hours: 0 })).toBeFalse();
    expect(isValidAbsence(null)).toBeFalse();
  });
});
