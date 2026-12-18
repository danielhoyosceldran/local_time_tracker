import { ClockFormat } from '../core/clock-time';
import { TimeFieldState } from './time-field.state';

function setup(format: ClockFormat = '24h', step = 15) {
  const changes: string[] = [];
  const state = new TimeFieldState({ format: () => format, step: () => step, onChange: v => changes.push(v) });
  state.setValue('09:00');
  return { state, changes };
}

const key = (k: string, extra: Partial<{ shiftKey: boolean; altKey: boolean }> = {}) => ({
  key: k, shiftKey: false, altKey: false, ...extra,
});

describe('TimeFieldState', () => {
  it('shows the value in the chosen clock', () => {
    expect(setup('24h').state.text()).toBe('09:00');
    const twelve = setup('12h');
    twelve.state.setValue('21:30');
    expect(twelve.state.text()).toBe('9:30 PM');
  });

  it('commits valid typing and emits once', () => {
    const { state, changes } = setup();
    state.type('1745');
    expect(changes).toEqual([]);
    state.commit();
    expect(state.text()).toBe('17:45');
    expect(changes).toEqual(['17:45']);
  });

  it('keeps invalid text on screen without changing the value', () => {
    const { state, changes } = setup();
    state.type('25:00');
    state.commit();
    expect(state.invalid()).toBeTrue();
    expect(state.text()).toBe('25:00');
    expect(changes).toEqual([]);
    state.type('2');
    expect(state.invalid()).toBeFalse();
  });

  it('goes back to the value when the text is cleared', () => {
    const { state, changes } = setup();
    state.type('');
    state.commit();
    expect(state.text()).toBe('09:00');
    expect(changes).toEqual([]);
  });

  it('steps with the arrow keys, by hour with Shift', () => {
    const { state, changes } = setup();
    expect(state.handleInputKey(key('ArrowUp'))).toBe('handled');
    expect(state.handleInputKey(key('ArrowDown', { shiftKey: true }))).toBe('handled');
    expect(changes).toEqual(['09:15', '08:15']);
  });

  it('steps from valid typed text', () => {
    const { state, changes } = setup();
    state.type('1000');
    state.handleInputKey(key('ArrowUp'));
    expect(changes).toEqual(['10:15']);
  });

  it('reverts typing with Escape, and lets Escape through when clean', () => {
    const { state } = setup();
    state.type('11');
    expect(state.handleInputKey(key('Escape'))).toBe('handled');
    expect(state.text()).toBe('09:00');
    expect(state.handleInputKey(key('Escape'))).toBe('ignored');
  });

  it('picks hour then minute from the popover and closes on the minute', () => {
    const { state, changes } = setup();
    state.openPopover();
    state.pickHour(13);
    expect(state.open()).toBeTrue();
    state.pickMinute(30);
    expect(state.open()).toBeFalse();
    expect(changes).toEqual(['13:00', '13:30']);
  });

  it('keeps AM/PM when picking a 12-hour hour', () => {
    const { state, changes } = setup('12h');
    state.setValue('21:00');
    state.pickHour(3);
    state.pickMeridiem('am');
    expect(changes).toEqual(['15:00', '03:00']);
  });

  it('cancelling the popover restores the value it opened with', () => {
    const { state, changes } = setup();
    state.openPopover();
    state.pickHour(14);
    expect(state.handleInputKey(key('Escape'))).toBe('close');
    expect(state.text()).toBe('09:00');
    expect(changes).toEqual(['14:00', '09:00']);
  });

  it('offers an off-grid current minute in the column', () => {
    const { state } = setup('24h', 15);
    state.setValue('09:07');
    expect(state.minutes()).toEqual([0, 7, 15, 30, 45]);
  });
});
