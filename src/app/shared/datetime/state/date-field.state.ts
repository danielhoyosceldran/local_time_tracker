// Headless controller for a date field: typed text, committed value and the
// month the popover shows. Signals only, no DOM, no template.
import { computed, signal } from '@angular/core';
import {
  LocalDate, Weekday, addDays, addMonths, compareDates, formatDate, localDateOf, sameDate,
} from '../core/local-date';
import { MonthCell, buildMonthGrid } from '../core/month-grid';
import { parseDate } from '../core/parse';
import { KeyInput, KeyOutcome } from './time-field.state';

export interface DateFieldConfig {
  firstDay: () => Weekday;
  /** A required field goes back to its value when cleared; an optional one becomes empty. */
  required: () => boolean;
  /** Latest pickable day, if any. */
  max?: () => LocalDate | null;
  /** Picking a day closes the popover (a date-only field) or not (date + time). */
  closeOnPick: () => boolean;
  today?: () => LocalDate;
  onChange: (value: LocalDate | null) => void;
}

/** Why the typed text was not accepted. */
export type DateError = 'format' | 'late' | null;

export interface PickerDay extends MonthCell {
  isDisabled: boolean;
  isActive: boolean;
}

export class DateFieldState {
  readonly value = signal<LocalDate | null>(null);
  private readonly draft = signal<string | null>(null);
  readonly error = signal<DateError>(null);
  readonly open = signal(false);
  /** Keyboard cursor in the grid; the popover shows its month. */
  readonly active = signal<LocalDate>({ y: 1970, m: 1, d: 1 });
  private valueAtOpen: LocalDate | null = null;

  readonly text = computed(() => {
    const draft = this.draft();
    if (draft !== null) return draft;
    const v = this.value();
    return v ? formatDate(v) : '';
  });

  readonly invalid = computed(() => this.error() !== null);

  readonly days = computed<PickerDay[]>(() => {
    const { y, m } = this.active();
    const active = this.active();
    return buildMonthGrid(y, m, this.config.firstDay(), this.today(), this.value()).map(cell => ({
      ...cell,
      isDisabled: cell.date !== null && this.isAfterMax(cell.date),
      isActive: sameDate(cell.date, active),
    }));
  });

  /** False once the popover has moved away from today's month. */
  readonly showingCurrentMonth = computed(() => {
    const a = this.active();
    const t = this.today();
    return a.y === t.y && a.m === t.m;
  });

  constructor(private readonly config: DateFieldConfig) {
    // Field initialisers run before `config` is set, so today is read here.
    this.active.set(this.today());
  }

  today(): LocalDate {
    return this.config.today?.() ?? localDateOf(new Date());
  }

  max(): LocalDate | null {
    return this.config.max?.() ?? null;
  }

  setValue(value: LocalDate | null): void {
    this.value.set(value);
    this.draft.set(null);
    this.error.set(null);
  }

  type(text: string): void {
    this.draft.set(text);
    this.error.set(null);
  }

  get dirty(): boolean {
    return this.draft() !== null;
  }

  commit(): void {
    const draft = this.draft();
    if (draft === null) return;
    const result = parseDate(draft, this.today());
    if (result.kind === 'ok') {
      if (this.isAfterMax(result.value)) {
        this.error.set('late');
        return;
      }
      this.draft.set(null);
      this.error.set(null);
      this.apply(result.value);
    } else if (result.kind === 'empty') {
      this.draft.set(null);
      this.error.set(null);
      if (!this.config.required()) this.apply(null);
    } else {
      this.error.set('format');
    }
  }

  revert(): void {
    this.draft.set(null);
    this.error.set(null);
  }

  /** Arrow keys on the input: one day, or one month with Shift. Never past `max`. */
  step(direction: 1 | -1, byMonth = false): void {
    let base = this.value();
    const draft = this.draft();
    if (draft !== null) {
      const parsed = parseDate(draft, this.today());
      if (parsed.kind === 'ok') base = parsed.value;
    }
    base ??= this.today();
    const next = byMonth ? addMonths(base, direction) : addDays(base, direction);
    this.revert();
    this.apply(this.clamp(next));
  }

  openPopover(): void {
    this.commit();
    this.valueAtOpen = this.value();
    this.active.set(this.clamp(this.value() ?? this.today()));
    this.open.set(true);
  }

  closePopover(): void {
    this.open.set(false);
  }

  /** Close and put back the value from when it opened. */
  cancelPopover(): void {
    this.open.set(false);
    if (!sameDate(this.valueAtOpen, this.value())) this.apply(this.valueAtOpen);
  }

  /** The value the popover opened with (for fields that restore more than the date). */
  get openedWith(): LocalDate | null {
    return this.valueAtOpen;
  }

  showMonth(delta: number): void {
    this.active.set(addMonths(this.active(), delta));
  }

  showCurrentMonth(): void {
    this.active.set(this.clamp(this.today()));
  }

  pick(date: LocalDate): void {
    if (this.isAfterMax(date)) return;
    this.revert();
    this.active.set(date);
    this.apply(date);
    if (this.config.closeOnPick()) this.closePopover();
  }

  pickToday(): void {
    this.pick(this.clamp(this.today()));
  }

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

  /**
   * Keys in the month grid: arrows move a day / a week, Page Up/Down a month
   * (a year with Shift), Home/End to the ends of the week, Enter/Space picks.
   */
  handleGridKey(e: KeyInput): boolean {
    const a = this.active();
    const column = (new Date(a.y, a.m - 1, a.d).getDay() - this.config.firstDay() + 7) % 7;
    let next: LocalDate | null = null;
    switch (e.key) {
      case 'ArrowLeft': next = addDays(a, -1); break;
      case 'ArrowRight': next = addDays(a, 1); break;
      case 'ArrowUp': next = addDays(a, -7); break;
      case 'ArrowDown': next = addDays(a, 7); break;
      case 'PageUp': next = addMonths(a, e.shiftKey ? -12 : -1); break;
      case 'PageDown': next = addMonths(a, e.shiftKey ? 12 : 1); break;
      case 'Home': next = addDays(a, -column); break;
      case 'End': next = addDays(a, 6 - column); break;
      case 'Enter':
      case ' ':
        this.pick(a);
        return true;
      default:
        return false;
    }
    this.active.set(next);
    return true;
  }

  private isAfterMax(date: LocalDate): boolean {
    const max = this.max();
    return max !== null && compareDates(date, max) > 0;
  }

  private clamp(date: LocalDate): LocalDate {
    return this.isAfterMax(date) ? (this.max() as LocalDate) : date;
  }

  private apply(next: LocalDate | null): void {
    if (sameDate(next, this.value())) return;
    this.value.set(next);
    this.config.onChange(next);
  }
}
