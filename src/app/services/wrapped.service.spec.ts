import { TestBed } from '@angular/core/testing';
import { STORAGE_KEY } from './time-entry';
import { WRAPPED_AUTO_SHOWN_KEY, WrappedService } from './wrapped.service';
import { TimeEntry } from '../models/time-entry.model';
import { WRAPPED_START_DAY } from '../utils/wrapped';

const KEY = 'wrapped_2026';

/** `n` workdays from Monday 5 January 2026, 9:00 to 17:00. */
function seedWorkdays(n: number): void {
  const entries: TimeEntry[] = [];
  for (let d = new Date(2026, 0, 5); entries.length < n; d.setDate(d.getDate() + 1)) {
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const startTime = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9).getTime();
    const endTime = startTime + 8 * 3_600_000;
    entries.push({ id: `w${entries.length}`, title: null, description: null, startTime, endTime, duration: endTime - startTime });
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

function load(date: Date): WrappedService {
  jasmine.clock().mockDate(date);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({});
  const service = TestBed.inject(WrappedService);
  TestBed.tick();
  return service;
}

describe('WrappedService', () => {
  const clear = () => [STORAGE_KEY, KEY, WRAPPED_AUTO_SHOWN_KEY].forEach(k => localStorage.removeItem(k));

  beforeEach(() => {
    clear();
    jasmine.clock().install();
  });

  afterEach(() => {
    jasmine.clock().uninstall();
    clear();
  });

  it('offers nothing outside the window', () => {
    seedWorkdays(40);
    const service = load(new Date(2026, 11, WRAPPED_START_DAY - 1, 9));
    expect(service.data()).toBeNull();
    expect(service.deciding()).toBeFalse();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('computes and stores the summary once, and opens it only on the first load', () => {
    seedWorkdays(40);
    const first = load(new Date(2026, 11, 20, 9));
    expect(first.data()?.daysWorked).toBe(40);
    expect(localStorage.getItem(KEY)).not.toBeNull();
    expect(first.open()).toBeTrue();
    expect(first.deciding()).toBeFalse();
    expect(localStorage.getItem(WRAPPED_AUTO_SHOWN_KEY)).toBe('2026');

    // Later loads read the stored summary as it was, without opening it.
    seedWorkdays(25);
    const later = load(new Date(2027, 0, 10, 9));
    expect(later.data()?.daysWorked).toBe(40);
    expect(later.open()).toBeFalse();
    expect(later.deciding()).toBeFalse();
  });

  it('stores nothing without enough worked days and lets the release notes through', () => {
    seedWorkdays(5);
    const service = load(new Date(2026, 11, 22, 9));
    expect(service.data()).toBeNull();
    expect(service.deciding()).toBeFalse();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
