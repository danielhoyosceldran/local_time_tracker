import {
  ChangeDetectionStrategy, Component, ElementRef, computed, effect, forwardRef, inject, input, output,
  signal, untracked, viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { SettingsService } from '../../../services/settings.service';
import { TranslatePipe, TranslationService } from '../../../i18n';
import { EnterMotionDirective } from '../../enter-motion.directive';
import { Weekday, formatDate, fromIsoDate, toIsoDate } from '../core/local-date';
import { DateFieldState } from '../state/date-field.state';
import { FloatingDirective } from './floating';
import { MonthCalendarComponent } from './month-calendar';

let nextId = 0;

/**
 * Calendar date input. Type freely (dd/mm/yyyy, rules in core/parse.ts) or
 * pick from the month popover, which closes on a pick. Value is the storage
 * form "yyyy-MM-dd", or null when an optional field is cleared.
 *
 * Works with `[value]` / `(valueChange)` and with Angular forms.
 */
@Component({
  selector: 'app-date-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, EnterMotionDirective, FloatingDirective, MonthCalendarComponent],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DateFieldComponent), multi: true }],
  host: {
    class: 'flex flex-col',
    '(focusout)': 'onFocusOut($event)',
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
  },
  template: `
    <div
      #shell
      class="tt-field flex items-stretch rounded-lg border bg-white transition-colors"
      [class]="state.invalid() ? 'border-rose-400' : 'border-slate-300 hover:border-slate-400'"
      [class.h-8]="size() === 'sm'"
      [class.h-9]="size() === 'md'"
      [class.tt-disabled]="disabled()"
    >
      <input
        #input
        type="text"
        autocomplete="off"
        spellcheck="false"
        [id]="inputId() || ownId"
        [value]="state.text()"
        [disabled]="disabled()"
        [placeholder]="'picker.dateHint' | t"
        inputmode="decimal"
        [attr.aria-label]="label() || null"
        [attr.aria-describedby]="state.invalid() ? errorId : null"
        [attr.aria-invalid]="state.invalid() || null"
        [style.min-width]="'calc(10ch + 1rem)'"
        (input)="state.type(input.value)"
        (keydown)="onInputKey($event)"
        (blur)="state.commit(); onTouched()"
        class="min-w-0 flex-1 rounded-l-lg bg-transparent px-2 font-mono text-sm font-medium tabular-nums text-slate-800 placeholder-slate-400"
      />
      <button
        type="button"
        [disabled]="disabled()"
        [attr.aria-label]="'picker.chooseDate' | t"
        [attr.aria-expanded]="state.open()"
        aria-haspopup="dialog"
        [attr.aria-controls]="state.open() ? popoverId : null"
        (click)="togglePopover()"
        class="grid w-7 shrink-0 place-items-center rounded-r-lg text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600 active:scale-95"
        [class.text-indigo-600]="state.open()"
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

    @if (state.open()) {
      <div
        popover="manual"
        [appFloating]="shell"
        (shown)="calendar.focusActive()"
        animate.leave="tt-leave"
        role="dialog"
        [id]="popoverId"
        [attr.aria-label]="'picker.chooseDate' | t"
        (keydown.escape)="onPopoverEscape($event)"
        class="tt-popover rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-md shadow-slate-200/50"
      >
        <app-month-calendar
          #calendar
          [days]="state.days()"
          [active]="state.active()"
          [firstDay]="firstDay()"
          [showingCurrentMonth]="state.showingCurrentMonth()"
          (pick)="state.pick($event); focusInput()"
          (shiftMonth)="state.showMonth($event)"
          (backToToday)="state.showCurrentMonth()"
          (gridKey)="onGridKey($event)"
        />
        <div class="mt-2 border-t border-slate-100 pt-2">
          <button type="button" (click)="state.pickToday(); focusInput()"
            class="rounded px-1.5 py-0.5 text-xs font-semibold text-indigo-600 transition-colors hover:bg-indigo-50 hover:text-indigo-700"
          >{{ 'picker.today' | t }}</button>
        </div>
      </div>
    }
  `,
})
export class DateFieldComponent implements ControlValueAccessor {
  private readonly settings = inject(SettingsService);
  private readonly translation = inject(TranslationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** "yyyy-MM-dd" (storage form). */
  readonly value = input<string | null>(null);
  readonly valueChange = output<string | null>();
  /** Latest pickable day, "yyyy-MM-dd". */
  readonly max = input<string | null>(null);
  /** A required field cannot be cleared: emptying it puts the value back. */
  readonly required = input(false);
  readonly size = input<'sm' | 'md'>('md');
  readonly label = input('');
  /** Id for the text box, so a `<label for>` outside can point at it. */
  readonly inputId = input('');

  protected readonly disabled = signal(false);
  protected readonly firstDay = computed(() => this.settings.firstDayOfWeek() as Weekday);
  private readonly maxDate = computed(() => fromIsoDate(this.max()));

  private readonly id = nextId++;
  protected readonly ownId = `tt-date-${this.id}`;
  protected readonly errorId = `tt-date-${this.id}-error`;
  protected readonly popoverId = `tt-date-${this.id}-popover`;

  private readonly inputEl = viewChild.required<ElementRef<HTMLInputElement>>('input');

  protected onTouched: () => void = () => {};
  private onFormChange: (value: string | null) => void = () => {};
  private usingForms = false;

  protected readonly state = new DateFieldState({
    firstDay: () => this.firstDay(),
    required: () => this.required(),
    max: () => this.maxDate(),
    closeOnPick: () => true,
    onChange: v => {
      const iso = v ? toIsoDate(v) : null;
      this.valueChange.emit(iso);
      this.onFormChange(iso);
    },
  });

  protected readonly errorText = computed(() => {
    const error = this.state.error();
    if (error === 'format') return this.translation.t('picker.dateInvalid');
    if (error === 'late') {
      const max = this.maxDate();
      return this.translation.t('picker.dateTooLate', { date: max ? formatDate(max) : '' });
    }
    return null;
  });

  constructor() {
    // [value] binding. With Angular forms the form owns the value (writeValue),
    // so the unbound input's null must not overwrite it.
    effect(() => {
      const v = this.value();
      if (this.usingForms) return;
      untracked(() => this.state.setValue(fromIsoDate(v)));
    });
  }

  // ── ControlValueAccessor ────────────────────────────────────────────
  writeValue(value: string | null): void {
    this.state.setValue(fromIsoDate(value));
  }
  registerOnChange(fn: (value: string | null) => void): void {
    this.usingForms = true;
    this.onFormChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
    if (disabled) this.state.closePopover();
  }

  protected onInputKey(e: KeyboardEvent): void {
    const outcome = this.state.handleInputKey(e);
    if (outcome === 'ignored') return;
    e.preventDefault();
    if (e.key === 'Escape') e.stopPropagation();
    if (outcome === 'open') this.state.openPopover();
  }

  protected togglePopover(): void {
    if (this.state.open()) this.state.closePopover();
    else this.state.openPopover();
  }

  protected onGridKey(e: KeyboardEvent): void {
    if (!this.state.handleGridKey(e)) return;
    e.preventDefault();
    if (!this.state.open()) this.focusInput();
  }

  protected onPopoverEscape(e: Event): void {
    e.preventDefault();
    e.stopPropagation();
    this.state.cancelPopover();
    this.focusInput();
  }

  protected onFocusOut(e: FocusEvent): void {
    const to = e.relatedTarget as Node | null;
    if (this.state.open() && to && !this.host.nativeElement.contains(to)) this.state.closePopover();
  }

  protected onDocumentPointerDown(e: PointerEvent): void {
    if (this.state.open() && !this.host.nativeElement.contains(e.target as Node)) this.state.closePopover();
  }

  protected focusInput(): void {
    this.inputEl().nativeElement.focus({ preventScroll: true });
  }
}
