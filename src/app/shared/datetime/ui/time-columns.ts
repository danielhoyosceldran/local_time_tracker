import { ChangeDetectionStrategy, Component, ElementRef, inject, input, output } from '@angular/core';
import { TranslatePipe } from '../../../i18n';
import { ClockFormat, Meridiem } from '../core/clock-time';

/**
 * Hour | minute | AM-PM columns. Presentational: it shows what it is given
 * and reports picks; the field's controller decides what a pick means.
 * Arrow keys move inside a column (up/down) and between columns (left/right).
 */
@Component({
  selector: 'app-time-columns',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  host: { class: 'flex gap-1 font-mono tabular-nums', '(keydown)': 'onKey($event)' },
  template: `
    <div role="group" [attr.aria-label]="'picker.hours' | t" data-col class="tt-time-col">
      @for (h of hours(); track h) {
        <button type="button"
          [attr.aria-pressed]="h === hour()"
          [tabindex]="h === hour() ? 0 : -1"
          [class]="cellClass(h === hour())"
          (click)="hourPick.emit(h)"
        >{{ pad(h) }}</button>
      }
    </div>
    <div role="group" [attr.aria-label]="'picker.minutes' | t" data-col class="tt-time-col">
      @for (m of minutes(); track m) {
        <button type="button"
          [attr.aria-pressed]="m === minute()"
          [tabindex]="m === minute() ? 0 : -1"
          [class]="cellClass(m === minute())"
          (click)="minutePick.emit(m)"
        >{{ pad(m) }}</button>
      }
    </div>
    @if (format() === '12h') {
      <div role="group" [attr.aria-label]="'picker.period' | t" data-col class="tt-time-col">
        @for (p of periods; track p) {
          <button type="button"
            [attr.aria-pressed]="p === meridiem()"
            [tabindex]="p === meridiem() ? 0 : -1"
            [class]="cellClass(p === meridiem())"
            (click)="meridiemPick.emit(p)"
          >{{ p === 'am' ? 'AM' : 'PM' }}</button>
        }
      </div>
    }
  `,
})
export class TimeColumnsComponent {
  readonly format = input.required<ClockFormat>();
  readonly hours = input.required<number[]>();
  readonly minutes = input.required<number[]>();
  /** Selected hour as shown in the column (1–12 on a 12-hour clock). */
  readonly hour = input<number | null>(null);
  readonly minute = input<number | null>(null);
  readonly meridiem = input<Meridiem | null>(null);

  readonly hourPick = output<number>();
  readonly minutePick = output<number>();
  readonly meridiemPick = output<Meridiem>();

  protected readonly periods: Meridiem[] = ['am', 'pm'];
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Centres every column on its selection; optionally focuses the first one. */
  reveal(focus: boolean): void {
    const selected = Array.from(this.host.querySelectorAll<HTMLElement>('[data-col] [tabindex="0"]'));
    for (const button of selected) {
      const column = button.parentElement as HTMLElement;
      column.scrollTop = button.offsetTop - column.offsetTop - (column.clientHeight - button.offsetHeight) / 2;
    }
    if (focus) (selected[0] ?? this.host.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
  }

  protected onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    const column = target.closest<HTMLElement>('[data-col]');
    if (!column) return;
    const buttons = Array.from(column.querySelectorAll<HTMLButtonElement>('button'));
    const index = buttons.indexOf(target as HTMLButtonElement);
    let next: HTMLElement | null | undefined;
    switch (e.key) {
      case 'ArrowDown': next = buttons[Math.min(buttons.length - 1, index + 1)]; break;
      case 'ArrowUp': next = buttons[Math.max(0, index - 1)]; break;
      case 'Home': next = buttons[0]; break;
      case 'End': next = buttons[buttons.length - 1]; break;
      case 'ArrowRight':
      case 'ArrowLeft': {
        const sibling = (e.key === 'ArrowRight' ? column.nextElementSibling : column.previousElementSibling) as HTMLElement | null;
        if (!sibling?.matches('[data-col]')) return;
        next = sibling.querySelector<HTMLElement>('[tabindex="0"]') ?? sibling.querySelector<HTMLElement>('button');
        break;
      }
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
    next?.focus();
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
}
