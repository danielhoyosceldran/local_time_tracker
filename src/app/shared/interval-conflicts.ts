import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '../i18n/translate.pipe';
import { ClockTimePipe } from '../pipes/clock-time.pipe';
import { IntervalCheck } from '../utils/interval-check';
import { EnterMotionDirective } from './enter-motion.directive';

/** Overlaps listed by name; the rest are counted. */
const MAX_LISTED = 3;

/**
 * Warnings for an interval about to be saved (see checkInterval): overlaps
 * with recorded time, and short gaps next to it with a button that closes
 * them. Purely presentational; the form decides what "save anyway" means.
 * Each warning unfolds as it appears (appEnter "reveal") so the form below
 * doesn't jump; it goes at once when the times are fixed.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-interval-conflicts',
  standalone: true,
  imports: [TranslatePipe, ClockTimePipe, EnterMotionDirective],
  template: `
    @let c = check();
    @if (c.overlaps.length) {
      <div appEnter="reveal" role="alert" class="text-xs p-2 rounded-xl border bg-rose-50 border-rose-200 text-rose-700 space-y-0.5">
        <p class="font-semibold">{{ 'conflicts.overlapTitle' | t }}</p>
        <ul>
          @for (e of c.overlaps.slice(0, maxListed); track e.id) {
            <li class="truncate">
              «{{ e.title || ('intervals.noTitle' | t) }}» · {{ e.startTime | clockTime }}–{{ e.endTime | clockTime }}
            </li>
          }
        </ul>
        @if (c.overlaps.length > maxListed) {
          <p>{{ 'conflicts.overlapMore' | t: { count: c.overlaps.length - maxListed } }}</p>
        }
        <p>{{ 'conflicts.overlapHint' | t }}</p>
      </div>
    }
    @if (c.gapBefore; as g) {
      <div appEnter="reveal" class="text-xs p-2 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 flex items-center justify-between gap-2">
        <span class="min-w-0">
          {{ 'conflicts.gapBefore' | t: { minutes: minutes(g.gapMs), title: g.entry.title || ('intervals.noTitle' | t) } }}
        </span>
        <button type="button" (click)="snapStart.emit(g.entry.endTime)"
          class="shrink-0 px-2 py-1 rounded-md bg-amber-100 hover:bg-amber-200 active:scale-95 font-semibold transition">
          {{ 'conflicts.startAt' | t: { time: (g.entry.endTime | clockTime) } }}
        </button>
      </div>
    }
    @if (c.gapAfter; as g) {
      <div appEnter="reveal" class="text-xs p-2 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 flex items-center justify-between gap-2">
        <span class="min-w-0">
          {{ 'conflicts.gapAfter' | t: { minutes: minutes(g.gapMs), title: g.entry.title || ('intervals.noTitle' | t) } }}
        </span>
        <button type="button" (click)="snapEnd.emit(g.entry.startTime)"
          class="shrink-0 px-2 py-1 rounded-md bg-amber-100 hover:bg-amber-200 active:scale-95 font-semibold transition">
          {{ 'conflicts.endAt' | t: { time: (g.entry.startTime | clockTime) } }}
        </button>
      </div>
    }
  `,
  host: { class: 'flex flex-col gap-2 empty:hidden' },
})
export class IntervalConflictsComponent {
  readonly check = input.required<IntervalCheck>();
  /** Move the start to this timestamp (closes the gap before). */
  readonly snapStart = output<number>();
  /** Move the end to this timestamp (closes the gap after). */
  readonly snapEnd = output<number>();

  protected readonly maxListed = MAX_LISTED;

  protected minutes(ms: number): number {
    return Math.round(ms / 60_000);
  }
}
