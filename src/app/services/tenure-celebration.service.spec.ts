import { TenureCelebrationService } from './tenure-celebration.service';

describe('TenureCelebrationService', () => {
  const KEY = 'tt.tenureCelebrations';
  let service: TenureCelebrationService;
  let saved: string | null;

  beforeEach(() => {
    saved = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    service = new TenureCelebrationService();
  });
  afterEach(() => {
    if (saved === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, saved);
  });

  it('celebrates every year, once', () => {
    const on = (y: number, m: number, d: number) => service.checkPending('2020-03-10', new Date(y, m - 1, d));
    expect(on(2020, 9, 9)).toBeNull();
    expect(on(2020, 9, 10)?.key).toBe('6m');
    expect(on(2021, 3, 10)?.key).toBe('1y');
    expect(on(2022, 3, 9)).toBeNull();
    expect(on(2022, 3, 10)).toEqual({ key: '2y', kind: 'years', value: 2 });
    expect(on(2022, 3, 11)).toBeNull();
    expect(on(2023, 3, 10)?.key).toBe('3y');
  });

  it('only shows the latest when several were pending', () => {
    expect(service.checkPending('2010-01-01', new Date(2026, 0, 2))?.key).toBe('16y');
    expect(service.checkPending('2010-01-01', new Date(2026, 0, 2))).toBeNull();
  });
});
