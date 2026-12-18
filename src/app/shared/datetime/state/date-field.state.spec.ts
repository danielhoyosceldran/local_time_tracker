import { LocalDate, formatDate } from '../core/local-date';
import { DateFieldState } from './date-field.state';

const TODAY = { y: 2026, m: 12, d: 18 };

function setup(opts: { required?: boolean; max?: LocalDate | null; closeOnPick?: boolean } = {}) {
  const changes: (string | null)[] = [];
  const state = new DateFieldState({
    firstDay: () => 1,
    required: () => opts.required ?? true,
    max: () => opts.max ?? null,
    closeOnPick: () => opts.closeOnPick ?? true,
    today: () => TODAY,
    onChange: v => changes.push(v ? formatDate(v) : null),
  });
  state.setValue({ y: 2026, m: 12, d: 15 });
  return { state, changes };
}

const key = (k: string, shiftKey = false) => ({ key: k, shiftKey, altKey: false });

describe('DateFieldState', () => {
  it('commits typed dates with the current year filled in', () => {
    const { state, changes } = setup();
    state.type('3/1');
    state.commit();
    expect(changes).toEqual(['03/01/2026']);
    expect(state.text()).toBe('03/01/2026');
  });

  it('keeps impossible dates on screen as a format error', () => {
    const { state, changes } = setup();
    state.type('31/2');
    state.commit();
    expect(state.error()).toBe('format');
    expect(state.text()).toBe('31/2');
    expect(changes).toEqual([]);
  });

  it('refuses days after max with their own error', () => {
    const { state, changes } = setup({ max: TODAY });
    state.type('19/12/2026');
    state.commit();
    expect(state.error()).toBe('late');
    expect(changes).toEqual([]);
  });

  it('clears an optional field, reverts a required one', () => {
    const optional = setup({ required: false });
    optional.state.type('');
    optional.state.commit();
    expect(optional.changes).toEqual([null]);

    const required = setup();
    required.state.type('');
    required.state.commit();
    expect(required.state.text()).toBe('15/12/2026');
    expect(required.changes).toEqual([]);
  });

  it('steps a day, a month with Shift, and stops at max', () => {
    const { state, changes } = setup({ max: TODAY });
    state.handleInputKey(key('ArrowUp'));
    state.handleInputKey(key('ArrowDown', true));
    state.setValue(TODAY);
    state.handleInputKey(key('ArrowUp'));
    expect(changes).toEqual(['16/12/2026', '16/11/2026']);
  });

  it('opens on the value month and walks the grid with the keyboard', () => {
    const { state } = setup();
    state.openPopover();
    expect(state.active()).toEqual({ y: 2026, m: 12, d: 15 });
    state.handleGridKey(key('ArrowDown'));
    expect(state.active()).toEqual({ y: 2026, m: 12, d: 22 });
    state.handleGridKey(key('Home'));
    expect(state.active()).toEqual({ y: 2026, m: 12, d: 21 }); // Monday
    state.handleGridKey(key('PageDown'));
    expect(state.active()).toEqual({ y: 2027, m: 1, d: 21 });
    expect(state.showingCurrentMonth()).toBeFalse();
  });

  it('picks with Enter and closes when configured to', () => {
    const { state, changes } = setup();
    state.openPopover();
    state.handleGridKey(key('ArrowRight'));
    state.handleGridKey(key('Enter'));
    expect(changes).toEqual(['16/12/2026']);
    expect(state.open()).toBeFalse();
  });

  it('stays open after a pick in a date + time field', () => {
    const { state } = setup({ closeOnPick: false });
    state.openPopover();
    state.pick({ y: 2026, m: 12, d: 1 });
    expect(state.open()).toBeTrue();
  });

  it('marks days after max as disabled and ignores picks on them', () => {
    const { state, changes } = setup({ max: TODAY });
    state.openPopover();
    const day19 = state.days().find(d => d.date?.d === 19)!;
    expect(day19.isDisabled).toBeTrue();
    state.pick({ y: 2026, m: 12, d: 19 });
    expect(changes).toEqual([]);
  });

  it('cancel restores the value it opened with', () => {
    const { state, changes } = setup({ closeOnPick: false });
    state.openPopover();
    state.pick({ y: 2026, m: 12, d: 1 });
    state.cancelPopover();
    expect(changes).toEqual(['01/12/2026', '15/12/2026']);
  });
});
