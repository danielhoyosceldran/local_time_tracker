// Headless controller for a time field: what the input shows, what has been
// committed, and what the popover offers. Signals only, no DOM, no template,
// so the look (ui/) can change without touching the behaviour, and back.
import { computed, signal } from '@angular/core';
import {
  ClockFormat, ClockTime, Meridiem, fromHHmm, fromMinutes, toMinutes, hour12, hourFrom12, hourOptions, meridiemOf,
  minuteOptions, sameTime, stepTime, toHHmm,
} from '../core/clock-time';
import { formatTime, parseTime } from '../core/parse';

export interface TimeFieldConfig {
  format: () => ClockFormat;
  /** Minutes per step for the arrow keys and the minute column. */
  step: () => number;
  /** Called with the new "HH:mm" every time the user changes the value. */
  onChange: (value: string) => void;
}

/** The keyboard facts the controller needs; a KeyboardEvent satisfies it. */
export interface KeyInput {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
}

export type KeyOutcome = 'handled' | 'open' | 'close' | 'ignored';

export class TimeFieldState {
  /** Committed value. */
  readonly value = signal<ClockTime | null>(null);
  /** What the user is typing, while it differs from the committed value. */
  private readonly draft = signal<string | null>(null);
  readonly invalid = signal(false);
  readonly open = signal(false);
  /** Value when the popover opened, so Escape can put it back. */
  private valueAtOpen: ClockTime | null = null;

  /** Text for the input. */
  readonly text = computed(() => {
    const draft = this.draft();
    if (draft !== null) return draft;
    const v = this.value();
    return v ? formatTime(v, this.config.format()) : '';
  });

  readonly hours = computed(() => hourOptions(this.config.format()));
  readonly minutes = computed(() => minuteOptions(this.config.step(), this.value()?.m));
  /** Hour as shown in the column (1–12 on a 12-hour clock). */
  readonly shownHour = computed(() => {
    const v = this.value();
    if (!v) return null;
    return this.config.format() === '12h' ? hour12(v.h) : v.h;
  });
  readonly meridiem = computed<Meridiem | null>(() => {
    const v = this.value();
    return v ? meridiemOf(v) : null;
  });

  constructor(private readonly config: TimeFieldConfig) {}

  /** Value from outside (binding or form). Drops any half-typed text. */
  setValue(hhmm: string | null): void {
    this.value.set(fromHHmm(hhmm));
    this.draft.set(null);
    this.invalid.set(false);
  }

  /** The user typed. Nothing is committed until `commit()`. */
  type(text: string): void {
    this.draft.set(text);
    this.invalid.set(false);
  }

  get dirty(): boolean {
    return this.draft() !== null;
  }

  /**
   * Interprets the typed text. Valid → committed. Empty → back to the
   * committed value (every time field is required). Invalid → the text stays
   * on screen, marked, and the value does not change.
   */
  commit(): void {
    const draft = this.draft();
    if (draft === null) return;
    const result = parseTime(draft, this.config.format(), this.meridiem() ?? 'am');
    if (result.kind === 'ok') {
      this.draft.set(null);
      this.invalid.set(false);
      this.apply(result.value);
    } else if (result.kind === 'empty') {
      this.revert();
    } else {
      this.invalid.set(true);
    }
  }

  /** Forget the typed text. */
  revert(): void {
    this.draft.set(null);
    this.invalid.set(false);
  }

  /** Arrow keys: one step, or one hour with Shift. Starts from valid typed text. */
  step(direction: 1 | -1, byHour = false): void {
    let base = this.value();
    const draft = this.draft();
    if (draft !== null) {
      const parsed = parseTime(draft, this.config.format(), this.meridiem() ?? 'am');
      if (parsed.kind === 'ok') base = parsed.value;
    }
    base ??= { h: 0, m: 0 };
    this.draft.set(null);
    this.invalid.set(false);
    // A whole hour keeps the minutes (09:07 → 10:07); a step lands on the grid.
    this.apply(byHour ? fromMinutes(toMinutes(base) + direction * 60) : stepTime(base, direction, this.config.step()));
  }

  openPopover(): void {
    this.commit();
    this.valueAtOpen = this.value();
    this.open.set(true);
  }

  /** Close keeping whatever was picked. */
  closePopover(): void {
    this.open.set(false);
  }

  /** Close and put back the value from when it opened. */
  cancelPopover(): void {
    this.open.set(false);
    if (this.valueAtOpen && !sameTime(this.valueAtOpen, this.value())) this.apply(this.valueAtOpen);
  }

  /** Popover: an hour as shown in the column. Keeps minutes and AM/PM. */
  pickHour(shown: number): void {
    const current = this.value() ?? { h: 0, m: 0 };
    const h = this.config.format() === '12h' ? hourFrom12(shown, meridiemOf(current)) : shown;
    this.revert();
    this.apply({ h, m: current.m });
  }

  /** Popover: a minute. This finishes the choice, so it closes. */
  pickMinute(m: number): void {
    const current = this.value() ?? { h: 0, m: 0 };
    this.revert();
    this.apply({ h: current.h, m });
    this.closePopover();
  }

  pickMeridiem(meridiem: Meridiem): void {
    const current = this.value() ?? { h: 0, m: 0 };
    this.revert();
    this.apply({ h: hourFrom12(hour12(current.h), meridiem), m: current.m });
  }

  /** Popover: "Now". */
  pickNow(now: Date = new Date()): void {
    this.revert();
    this.apply({ h: now.getHours(), m: now.getMinutes() });
    this.closePopover();
  }

  /** Keys on the text input. The component does the DOM side of the outcome. */
  handleInputKey(e: KeyInput): KeyOutcome {
    if (e.altKey && e.key === 'ArrowDown') return 'open';
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      this.step(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
      return 'handled';
    }
    if (e.key === 'Enter') {
      if (!this.dirty) return 'ignored';
      this.commit();
      return 'handled';
    }
    if (e.key === 'Escape') {
      if (this.open()) {
        this.cancelPopover();
        return 'close';
      }
      if (!this.dirty) return 'ignored';
      this.revert();
      return 'handled';
    }
    return 'ignored';
  }

  private apply(next: ClockTime): void {
    if (sameTime(next, this.value())) return;
    this.value.set(next);
    this.config.onChange(toHHmm(next));
  }
}
