import {
  ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, effect, forwardRef,
  inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { SettingsService } from '../../../services/settings.service';
import { TranslatePipe } from '../../../i18n';
import { EnterMotionDirective } from '../../enter-motion.directive';
import { SettingRowComponent } from '../../../components/settings-modal/shared/setting-row';
import { ClockFormat, Meridiem } from '../core/clock-time';
import { TimeFieldState } from '../state/time-field.state';
import { placeFloating } from './floating';

let nextId = 0;

/**
 * Time of day input. Type freely (rules in core/parse.ts, shown in the
 * placeholder and in the error), or pick from the popover. Value is the
 * storage form "HH:mm"; the 12h/24h display follows the user's setting.
 *
 * Works with `[value]` / `(valueChange)` and with Angular forms.
 */
@Component({
  selector: 'app-time-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, EnterMotionDirective],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => TimeFieldComponent), multi: true }],
  host: {
    class: 'inline-flex flex-col align-middle',
    // Setting rows right-align their controls; elsewhere the field starts left.
    '[class.items-end]': 'inRow',
    '[class.items-start]': '!inRow',
    '(focusout)': 'onFocusOut($event)',
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
  },
  template: `
    <div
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
        [id]="inputId"
        [value]="state.text()"
        [disabled]="disabled()"
        [placeholder]="(fmt() === '12h' ? 'picker.timeHint12' : 'picker.timeHint24') | t"
        [attr.inputmode]="fmt() === '12h' ? 'text' : 'decimal'"
        [attr.aria-label]="label() || null"
        [attr.aria-labelledby]="labelledBy()"
        [attr.aria-describedby]="describedBy()"
        [attr.aria-invalid]="state.invalid() || null"
        [style.width]="inputWidth()"
        (input)="state.type(input.value)"
        (keydown)="onInputKey($event)"
        (blur)="onInputBlur()"
        class="min-w-0 flex-1 rounded-l-lg bg-transparent px-2 font-mono text-sm font-medium tabular-nums text-slate-800 placeholder-slate-400"
      />
      <button
        #trigger
        type="button"
        [disabled]="disabled()"
        [attr.aria-label]="'picker.chooseTime' | t"
        [attr.aria-expanded]="state.open()"
        aria-haspopup="dialog"
        [attr.aria-controls]="state.open() ? popoverId : null"
        (click)="togglePopover()"
        class="grid w-7 shrink-0 place-items-center rounded-r-lg text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600 active:scale-95"
        [class.text-indigo-600]="state.open()"
      >
        <svg aria-hidden="true" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9" />
          <path stroke-linecap="round" stroke-linejoin="round" d="M12 7v5l3 2" />
        </svg>
      </button>
    </div>

    @if (state.invalid()) {
      <p appEnter="reveal" [id]="errorId" class="mt-1 max-w-48 text-xs leading-tight text-rose-600" [class.text-right]="inRow">
        {{ (fmt() === '12h' ? 'picker.timeInvalid12' : 'picker.timeInvalid24') | t }}
      </p>
    }

    @if (state.open()) {
      <div
        #popover
        popover="manual"
        animate.leave="tt-leave"
        role="dialog"
        [id]="popoverId"
        [attr.aria-label]="'picker.chooseTime' | t"
        (keydown)="onPopoverKey($event)"
        class="tt-popover tt-floating rounded-xl border border-slate-200 bg-white p-2 text-sm shadow-md shadow-slate-200/50"
      >
        <div class="flex gap-1 font-mono tabular-nums">
          <div role="group" [attr.aria-label]="'picker.hours' | t" data-col="hour" class="tt-time-col">
            @for (h of state.hours(); track h) {
              <button type="button"
                [attr.aria-pressed]="h === state.shownHour()"
                [tabindex]="h === state.shownHour() ? 0 : -1"
                [class]="cellClass(h === state.shownHour())"
                (click)="state.pickHour(h)"
              >{{ pad(h) }}</button>
            }
          </div>
          <div role="group" [attr.aria-label]="'picker.minutes' | t" data-col="minute" class="tt-time-col">
            @for (m of state.minutes(); track m) {
              <button type="button"
                [attr.aria-pressed]="m === state.value()?.m"
                [tabindex]="m === state.value()?.m ? 0 : -1"
                [class]="cellClass(m === state.value()?.m)"
                (click)="pickMinute(m)"
              >{{ pad(m) }}</button>
            }
          </div>
          @if (fmt() === '12h') {
            <div role="group" [attr.aria-label]="'picker.period' | t" data-col="period" class="tt-time-col">
              @for (p of periods; track p) {
                <button type="button"
                  [attr.aria-pressed]="p === state.meridiem()"
                  [tabindex]="p === state.meridiem() ? 0 : -1"
                  [class]="cellClass(p === state.meridiem())"
                  (click)="state.pickMeridiem(p)"
                >{{ p === 'am' ? 'AM' : 'PM' }}</button>
              }
            </div>
          }
        </div>
        <div class="mt-2 border-t border-slate-100 pt-2">
          <button type="button" (click)="pickNow()"
            class="rounded px-1.5 py-0.5 text-xs font-semibold text-indigo-600 transition-colors hover:bg-indigo-50 hover:text-indigo-700"
          >{{ 'picker.now' | t }}</button>
        </div>
      </div>
    }
  `,
})
export class TimeFieldComponent implements ControlValueAccessor {
  private readonly settings = inject(SettingsService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly row = inject(SettingRowComponent, { optional: true });
  protected readonly inRow = this.row !== null;

  /** "HH:mm" (24h, storage form). */
  readonly value = input<string | null>(null);
  readonly valueChange = output<string>();
  /** Overrides the user's 12h/24h setting (the settings modal passes its draft). */
  readonly format = input<ClockFormat | null>(null);
  /** Minutes per arrow-key step and between minute options. */
  readonly step = input(1);
  readonly size = input<'sm' | 'md'>('sm');
  /** Accessible name; falls back to the enclosing setting row's label. */
  readonly label = input('');

  protected readonly disabled = signal(false);
  protected readonly fmt = computed(() => this.format() ?? this.settings.timeFormat());
  protected readonly periods: Meridiem[] = ['am', 'pm'];

  private readonly id = nextId++;
  protected readonly inputId = `tt-time-${this.id}`;
  protected readonly errorId = `tt-time-${this.id}-error`;
  protected readonly popoverId = `tt-time-${this.id}-popover`;

  private readonly inputEl = viewChild.required<ElementRef<HTMLInputElement>>('input');
  private readonly triggerEl = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly popoverEl = viewChild<ElementRef<HTMLElement>>('popover');

  private onTouched: () => void = () => {};
  private onFormChange: (value: string) => void = () => {};

  protected readonly state = new TimeFieldState({
    format: () => this.fmt(),
    step: () => this.step(),
    onChange: v => {
      this.valueChange.emit(v);
      this.onFormChange(v);
    },
  });

  protected readonly labelledBy = computed(() => (this.label() ? null : (this.row?.labelId ?? null)));
  protected readonly describedBy = computed(() => {
    const ids = [this.state.invalid() ? this.errorId : null, this.row?.hint() ? this.row.hintId : null];
    return ids.filter(Boolean).join(' ') || null;
  });
  /** Monospace: the width of the longest value, plus the padding. */
  protected readonly inputWidth = computed(() => `calc(${this.fmt() === '12h' ? 8 : 5}ch + 1rem + 2px)`);

  constructor() {
    effect(() => {
      const v = this.value();
      untracked(() => this.state.setValue(v));
    });

    // Popover: into the top layer (escapes cards and the settings modal),
    // placed against the field, the selection scrolled into view and focused.
    afterRenderEffect(onCleanup => {
      const el = this.popoverEl()?.nativeElement;
      if (!el) return;
      untracked(() => {
        if (!el.matches(':popover-open')) {
          el.showPopover();
          this.place(el);
          this.revealSelection(el);
        }
      });
      const replace = () => this.place(el);
      window.addEventListener('resize', replace);
      window.addEventListener('scroll', replace, true);
      onCleanup(() => {
        window.removeEventListener('resize', replace);
        window.removeEventListener('scroll', replace, true);
      });
    });
  }

  // ── ControlValueAccessor ────────────────────────────────────────────
  writeValue(value: string | null): void {
    this.state.setValue(value);
  }
  registerOnChange(fn: (value: string) => void): void {
    this.onFormChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
    if (disabled) this.state.closePopover();
  }

  // ── Input ───────────────────────────────────────────────────────────
  protected onInputKey(e: KeyboardEvent): void {
    const outcome = this.state.handleInputKey(e);
    if (outcome === 'ignored') return;
    e.preventDefault();
    // Escape that did something must not also close the settings modal.
    if (e.key === 'Escape') e.stopPropagation();
    if (outcome === 'open') this.state.openPopover();
  }

  protected onInputBlur(): void {
    this.state.commit();
    this.onTouched();
  }

  // ── Popover ─────────────────────────────────────────────────────────
  protected togglePopover(): void {
    if (this.state.open()) {
      this.state.closePopover();
    } else {
      this.state.openPopover();
    }
  }

  protected pickMinute(m: number): void {
    this.state.pickMinute(m);
    this.focusInput();
  }

  protected pickNow(): void {
    this.state.pickNow();
    this.focusInput();
  }

  protected onPopoverKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.state.cancelPopover();
      this.focusInput();
      return;
    }
    const target = e.target as HTMLElement;
    const column = target.closest<HTMLElement>('[data-col]');
    if (!column) return;
    const buttons = Array.from(column.querySelectorAll<HTMLButtonElement>('button'));
    const index = buttons.indexOf(target as HTMLButtonElement);
    let next: HTMLElement | undefined;
    switch (e.key) {
      case 'ArrowDown': next = buttons[Math.min(buttons.length - 1, index + 1)]; break;
      case 'ArrowUp': next = buttons[Math.max(0, index - 1)]; break;
      case 'Home': next = buttons[0]; break;
      case 'End': next = buttons[buttons.length - 1]; break;
      case 'ArrowRight':
      case 'ArrowLeft': {
        const sibling = (e.key === 'ArrowRight' ? column.nextElementSibling : column.previousElementSibling) as HTMLElement | null;
        next = sibling?.querySelector<HTMLElement>('[tabindex="0"]') ?? sibling?.querySelector<HTMLElement>('button') ?? undefined;
        break;
      }
      default: return;
    }
    e.preventDefault();
    next?.focus();
  }

  protected onFocusOut(e: FocusEvent): void {
    const to = e.relatedTarget as Node | null;
    if (this.state.open() && to && !this.host.nativeElement.contains(to)) this.state.closePopover();
  }

  protected onDocumentPointerDown(e: PointerEvent): void {
    if (this.state.open() && !this.host.nativeElement.contains(e.target as Node)) this.state.closePopover();
  }

  protected cellClass(selected: boolean): string {
    const base = 'h-7 w-11 shrink-0 rounded-md text-center transition-colors';
    return selected
      ? `${base} bg-indigo-600 font-semibold text-white`
      : `${base} text-slate-600 hover:bg-indigo-50 hover:text-indigo-700`;
  }

  protected pad(n: number): string {
    return String(n).padStart(2, '0');
  }

  private focusInput(): void {
    this.inputEl().nativeElement.focus({ preventScroll: true });
  }

  private place(el: HTMLElement): void {
    placeFloating(el, this.triggerEl().nativeElement.parentElement as HTMLElement);
  }

  /** Centres each column on its selection and focuses the first one. */
  private revealSelection(el: HTMLElement): void {
    const selected = Array.from(el.querySelectorAll<HTMLElement>('[data-col] [tabindex="0"]'));
    for (const button of selected) {
      const column = button.parentElement as HTMLElement;
      column.scrollTop = button.offsetTop - column.offsetTop - (column.clientHeight - button.offsetHeight) / 2;
    }
    (selected[0] ?? el.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
  }
}
