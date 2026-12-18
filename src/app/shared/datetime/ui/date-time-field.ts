import {
  ChangeDetectionStrategy, Component, ElementRef, computed, effect, forwardRef, inject, input, output,
  signal, untracked, viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { SettingsService } from '../../../services/settings.service';
import { TranslatePipe, TranslationService } from '../../../i18n';
import { EnterMotionDirective } from '../../enter-motion.directive';
import { ClockFormat, clockTimeOf, toHHmm } from '../core/clock-time';
import { Weekday, localDateOf, toDate } from '../core/local-date';
import { DateFieldState } from '../state/date-field.state';
import { TimeFieldState } from '../state/time-field.state';
import { FloatingDirective } from './floating';
import { MonthCalendarComponent } from './month-calendar';
import { TimeColumnsComponent } from './time-columns';

let nextId = 0;

/**
 * Date + time in one control: two text boxes (dd/mm/yyyy │ hh:mm) that are
 * typed separately, and one popover with the month and the time columns.
 * Picking a day keeps the popover open (the time usually follows); picking a
 * minute closes it. Value is a `Date`.
 *
 * Works with `[value]` / `(valueChange)` and with Angular forms.
 */
@Component({
  selector: 'app-date-time-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, EnterMotionDirective, FloatingDirective, MonthCalendarComponent, TimeColumnsComponent],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DateTimeFieldComponent), multi: true }],
  host: {
    class: 'flex flex-col',
    '(focusout)': 'onFocusOut($event)',
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
  },
  template: `
    <div
      #shell
      role="group"
      [attr.aria-label]="label() || null"
      class="tt-field flex items-stretch rounded-lg border bg-white transition-colors"
      [class]="invalid() ? 'border-rose-400' : 'border-slate-300 hover:border-slate-400'"
      [class.h-8]="size() === 'sm'"
      [class.h-9]="size() === 'md'"
      [class.tt-disabled]="disabled()"
    >
      <input
        #dateInput
        type="text"
        autocomplete="off"
        spellcheck="false"
        [value]="date.text()"
        [disabled]="disabled()"
        [placeholder]="'picker.dateHint' | t"
        inputmode="decimal"
        [attr.aria-label]="partLabel('picker.date')"
        [attr.aria-describedby]="date.invalid() ? errorId : null"
        [attr.aria-invalid]="date.invalid() || null"
        [style.min-width]="'calc(10ch + 1rem)'"
        (input)="date.type(dateInput.value)"
        (keydown)="onDateKey($event)"
        (blur)="date.commit(); onTouched()"
        class="min-w-0 flex-1 rounded-l-lg bg-transparent px-2 font-mono text-sm font-medium tabular-nums text-slate-800 placeholder-slate-400"
      />
      <span aria-hidden="true" class="my-1.5 w-px shrink-0 bg-slate-200"></span>
      <input
        #timeInput
        type="text"
        autocomplete="off"
        spellcheck="false"
        [value]="time.text()"
        [disabled]="disabled()"
        [placeholder]="(fmt() === '12h' ? 'picker.timeHint12' : 'picker.timeHint24') | t"
        [attr.inputmode]="fmt() === '12h' ? 'text' : 'decimal'"
        [attr.aria-label]="partLabel('picker.time')"
        [attr.aria-describedby]="time.invalid() ? errorId : null"
        [attr.aria-invalid]="time.invalid() || null"
        [style.width]="timeWidth()"
        (input)="time.type(timeInput.value)"
        (keydown)="onTimeKey($event)"
        (blur)="time.commit(); onTouched()"
        class="min-w-0 shrink-0 bg-transparent px-2 font-mono text-sm font-medium tabular-nums text-slate-800 placeholder-slate-400"
      />
      <button
        type="button"
        [disabled]="disabled()"
        [attr.aria-label]="'picker.chooseDateTime' | t"
        [attr.aria-expanded]="open()"
        aria-haspopup="dialog"
        [attr.aria-controls]="open() ? popoverId : null"
        (click)="togglePopover()"
        class="grid w-7 shrink-0 place-items-center rounded-r-lg text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600 active:scale-95"
        [class.text-indigo-600]="open()"
      >
        <svg aria-hidden="true" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
          <path stroke-linecap="round" d="M8 3v4M16 3v4M3.5 10h17" />
        </svg>
      </button>
    </div>

    @if (errorText(); as message) {
      <p appEnter="reveal" [id]="errorId" class="mt-1 text-xs leading-tight text-rose-600">{{ message }}</p>
    }

    @if (open()) {
      <div
        popover="manual"
        [appFloating]="shell"
        (shown)="calendar.focusActive(); columns.reveal(false)"
        animate.leave="tt-leave"
        role="dialog"
        [id]="popoverId"
        [attr.aria-label]="'picker.chooseDateTime' | t"
        (keydown.escape)="onPopoverEscape($event)"
        class="tt-popover rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-md shadow-slate-200/50"
      >
        <div class="flex flex-wrap items-start gap-3">
          <app-month-calendar
            #calendar
            [days]="date.days()"
            [active]="date.active()"
            [firstDay]="firstDay()"
            [showingCurrentMonth]="date.showingCurrentMonth()"
            (pick)="date.pick($event)"
            (shiftMonth)="date.showMonth($event)"
            (backToToday)="date.showCurrentMonth()"
            (gridKey)="onGridKey($event)"
          />
          <app-time-columns
            #columns
            class="tt-time-tall border-l border-slate-100 pl-3"
            [format]="fmt()"
            [hours]="time.hours()"
            [minutes]="time.minutes()"
            [hour]="time.shownHour()"
            [minute]="time.value()?.m ?? null"
            [meridiem]="time.meridiem()"
            (hourPick)="time.pickHour($event)"
            (minutePick)="time.pickMinute($event); closePopover(); focus(timeInput)"
            (meridiemPick)="time.pickMeridiem($event)"
          />
        </div>
        <div class="mt-2 border-t border-slate-100 pt-2">
          <button type="button" (click)="pickNow(); focus(timeInput)"
            class="rounded px-1.5 py-0.5 text-xs font-semibold text-indigo-600 transition-colors hover:bg-indigo-50 hover:text-indigo-700"
          >{{ 'picker.now' | t }}</button>
        </div>
      </div>
    }
  `,
})
export class DateTimeFieldComponent implements ControlValueAccessor {
  private readonly settings = inject(SettingsService);
  private readonly translation = inject(TranslationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly value = input<Date | null>(null);
  readonly valueChange = output<Date>();
  /** Overrides the user's 12h/24h setting. */
  readonly format = input<ClockFormat | null>(null);
  /** Minutes per arrow-key step and between minute options. */
  readonly step = input(1);
  readonly size = input<'sm' | 'md'>('sm');
  /** Accessible name of the whole control ("Start", "End"…). */
  readonly label = input('');

  protected readonly disabled = signal(false);
  protected readonly fmt = computed(() => this.format() ?? this.settings.timeFormat());
  protected readonly firstDay = computed(() => this.settings.firstDayOfWeek() as Weekday);

  private readonly id = nextId++;
  protected readonly errorId = `tt-datetime-${this.id}-error`;
  protected readonly popoverId = `tt-datetime-${this.id}-popover`;

  private readonly dateInputEl = viewChild.required<ElementRef<HTMLInputElement>>('dateInput');

  protected onTouched: () => void = () => {};
  private onFormChange: (value: Date) => void = () => {};
  private usingForms = false;
  private openedWith: Date | null = null;

  protected readonly date = new DateFieldState({
    firstDay: () => this.firstDay(),
    required: () => true,
    closeOnPick: () => false,
    onChange: () => this.emitCombined(),
  });

  protected readonly time = new TimeFieldState({
    format: () => this.fmt(),
    step: () => this.step(),
    onChange: () => this.emitCombined(),
  });

  protected readonly open = computed(() => this.date.open());
  protected readonly invalid = computed(() => this.date.invalid() || this.time.invalid());
  protected readonly timeWidth = computed(() => `calc(${this.fmt() === '12h' ? 8 : 5}ch + 1rem)`);

  protected readonly errorText = computed(() => {
    if (this.date.error()) return this.translation.t('picker.dateInvalid');
    if (this.time.invalid()) return this.translation.t(this.fmt() === '12h' ? 'picker.timeInvalid12' : 'picker.timeInvalid24');
    return null;
  });

  constructor() {
    // [value] binding. With Angular forms the form owns the value (writeValue),
    // so the unbound input's null must not overwrite it.
    effect(() => {
      const v = this.value();
      if (this.usingForms) return;
      untracked(() => this.setParts(v));
    });
  }

  // ── ControlValueAccessor ────────────────────────────────────────────
  writeValue(value: Date | null): void {
    this.setParts(value);
  }
  registerOnChange(fn: (value: Date) => void): void {
    this.usingForms = true;
    this.onFormChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
    if (disabled) this.closePopover();
  }

  // ── Inputs ──────────────────────────────────────────────────────────
  protected partLabel(key: 'picker.date' | 'picker.time'): string {
    const part = this.translation.t(key);
    return this.label() ? `${this.label()} · ${part}` : part;
  }

  protected onDateKey(e: KeyboardEvent): void {
    this.afterKey(e, this.date.handleInputKey(e));
  }

  protected onTimeKey(e: KeyboardEvent): void {
    this.afterKey(e, this.time.handleInputKey(e));
  }

  private afterKey(e: KeyboardEvent, outcome: string): void {
    if (outcome === 'ignored') return;
    e.preventDefault();
    if (e.key === 'Escape') e.stopPropagation();
    if (outcome === 'open') this.openPopover();
  }

  // ── Popover ─────────────────────────────────────────────────────────
  protected togglePopover(): void {
    if (this.open()) this.closePopover();
    else this.openPopover();
  }

  private openPopover(): void {
    this.time.commit();
    this.date.openPopover();
    this.openedWith = this.combined();
  }

  protected closePopover(): void {
    this.date.closePopover();
  }

  protected onGridKey(e: KeyboardEvent): void {
    if (this.date.handleGridKey(e)) e.preventDefault();
  }

  protected pickNow(): void {
    const now = new Date();
    this.setParts(now);
    this.emitCombined();
    this.closePopover();
  }

  protected onPopoverEscape(e: Event): void {
    e.preventDefault();
    e.stopPropagation();
    this.closePopover();
    const before = this.openedWith;
    const current = this.combined();
    if (before && current?.getTime() !== before.getTime()) {
      this.setParts(before);
      this.emitCombined();
    }
    this.focus(this.dateInputEl().nativeElement);
  }

  protected onFocusOut(e: FocusEvent): void {
    const to = e.relatedTarget as Node | null;
    if (this.open() && to && !this.host.nativeElement.contains(to)) this.closePopover();
  }

  protected onDocumentPointerDown(e: PointerEvent): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.closePopover();
  }

  protected focus(el: HTMLElement): void {
    el.focus({ preventScroll: true });
  }

  // ── Value ───────────────────────────────────────────────────────────
  private setParts(value: Date | null): void {
    this.date.setValue(value ? localDateOf(value) : null);
    this.time.setValue(value ? toHHmm(clockTimeOf(value)) : null);
  }

  private combined(): Date | null {
    const d = this.date.value();
    if (!d) return null;
    return toDate(d, this.time.value() ?? { h: 0, m: 0 });
  }

  private emitCombined(): void {
    const next = this.combined();
    if (!next) return;
    this.valueChange.emit(next);
    this.onFormChange(next);
  }
}
