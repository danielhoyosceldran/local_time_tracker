import {
  ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject, input, output, untracked,
} from '@angular/core';
import { TranslatePipe, TranslationService } from '../../../i18n';
import { LocalDate, Weekday, toDate } from '../core/local-date';
import { weekdayOrder } from '../core/month-grid';
import { PickerDay } from '../state/date-field.state';

/**
 * One month as a 6×7 grid, in the same visual language as the holiday
 * calendar (today ringed, selection filled, weekends muted). Presentational:
 * it reports picks, month changes and grid keys; the controller decides.
 */
@Component({
  selector: 'app-month-calendar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  host: { class: 'block w-[15.25rem]' },
  template: `
    <div class="mb-1 flex items-center justify-between">
      <button type="button" (click)="shiftMonth.emit(-1)"
        class="rounded p-1 text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-600 active:scale-95"
        [attr.aria-label]="'picker.prevMonth' | t">
        <svg aria-hidden="true" class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M15 19l-7-7 7-7"/></svg>
      </button>
      <button type="button" (click)="backToToday.emit()"
        class="rounded px-1.5 py-0.5 text-sm font-semibold transition-colors first-letter:uppercase"
        [class]="showingCurrentMonth() ? 'cursor-default text-slate-800' : 'text-indigo-600 hover:bg-indigo-50'"
        [attr.title]="showingCurrentMonth() ? null : ('picker.backToToday' | t)"
        aria-live="polite"
      >{{ monthName() }} <span class="font-mono font-extrabold tabular-nums">{{ active().y }}</span></button>
      <button type="button" (click)="shiftMonth.emit(1)"
        class="rounded p-1 text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-600 active:scale-95"
        [attr.aria-label]="'picker.nextMonth' | t">
        <svg aria-hidden="true" class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 5l7 7-7 7"/></svg>
      </button>
    </div>

    <div class="grid grid-cols-7 gap-0.5" role="group" [attr.aria-label]="monthName() + ' ' + active().y" (keydown)="onKey($event)">
      @for (w of weekdays(); track $index) {
        <div aria-hidden="true" class="flex h-6 items-center justify-center text-[11px] font-medium text-slate-500" [title]="w.long">{{ w.short }}</div>
      }
      @for (day of days(); track $index) {
        @if (day.date; as date) {
          <button type="button" data-day
            [attr.data-active]="day.isActive || null"
            [tabindex]="day.isActive ? 0 : -1"
            [disabled]="day.isDisabled"
            [attr.aria-pressed]="day.isSelected"
            [attr.aria-current]="day.isToday ? 'date' : null"
            [attr.aria-label]="dayLabel(date)"
            [class]="dayClass(day)"
            (click)="pick.emit(date)"
          >{{ date.d }}</button>
        } @else {
          <div aria-hidden="true" class="h-8"></div>
        }
      }
    </div>
  `,
})
export class MonthCalendarComponent {
  readonly days = input.required<PickerDay[]>();
  readonly active = input.required<LocalDate>();
  readonly firstDay = input.required<Weekday>();
  readonly showingCurrentMonth = input(true);

  readonly pick = output<LocalDate>();
  readonly shiftMonth = output<number>();
  readonly backToToday = output<void>();
  readonly gridKey = output<KeyboardEvent>();

  private readonly translation = inject(TranslationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly monthName = computed(() =>
    new Intl.DateTimeFormat(this.translation.language(), { month: 'long' }).format(toDate({ ...this.active(), d: 1 })),
  );

  protected readonly weekdays = computed(() => {
    const lang = this.translation.language();
    const short = new Intl.DateTimeFormat(lang, { weekday: 'narrow' });
    const long = new Intl.DateTimeFormat(lang, { weekday: 'long' });
    // 2024-01-07 was a Sunday, so day n of that week has getDay() === n.
    return weekdayOrder(this.firstDay()).map(d => {
      const date = new Date(2024, 0, 7 + d);
      return { short: short.format(date), long: long.format(date) };
    });
  });

  private readonly dayFormat = computed(() =>
    new Intl.DateTimeFormat(this.translation.language(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  );

  constructor() {
    // The keyboard cursor moved: follow it with focus, but only if focus is
    // already in the grid (opening the popover with the mouse must not steal it).
    afterRenderEffect(() => {
      this.active();
      untracked(() => {
        if (this.host.contains(document.activeElement) && document.activeElement?.hasAttribute('data-day')) {
          this.focusActive();
        }
      });
    });
  }

  focusActive(): void {
    this.host.querySelector<HTMLElement>('[data-active]')?.focus({ preventScroll: true });
  }

  protected onKey(e: KeyboardEvent): void {
    if (!(e.target as HTMLElement).hasAttribute('data-day')) return;
    this.gridKey.emit(e);
  }

  protected dayLabel(date: LocalDate): string {
    return this.dayFormat().format(toDate(date));
  }

  protected dayClass(day: PickerDay): string {
    const base = 'h-8 w-full rounded-md text-sm tabular-nums transition-colors';
    if (day.isSelected) return `${base} bg-indigo-600 font-semibold text-white`;
    if (day.isDisabled) return `${base} cursor-not-allowed text-slate-300`;
    if (day.isToday) return `${base} bg-indigo-50 font-semibold text-slate-700 ring-2 ring-inset ring-indigo-500`;
    if (day.isWeekend) return `${base} bg-slate-50/50 text-slate-500 hover:bg-indigo-50 hover:text-indigo-700`;
    return `${base} text-slate-600 hover:bg-indigo-50 hover:text-indigo-700`;
  }
}
