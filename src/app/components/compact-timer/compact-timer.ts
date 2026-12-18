// src/app/components/compact-timer/compact-timer.ts
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TimeEntryService } from '../../services/time-entry';
import { RunningTimeEntry } from '../../models/time-entry.model';
import { formatDuration, kendoTimeFormat } from '../../utils/format';
import { KENDO_TIMEPICKER } from '@progress/kendo-angular-dateinputs';
import { SettingsService } from '../../services/settings.service';
import { ClockTimePipe } from '../../pipes/clock-time.pipe';
import { toSignal } from '@angular/core/rxjs-interop';
import { IntervalConflictsComponent } from '../../shared/interval-conflicts';
import { NO_CONFLICTS, checkInterval } from '../../utils/interval-check';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Observable, combineLatest, map } from 'rxjs';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { CloudSyncIndicatorComponent } from '../cloud-sync-indicator/cloud-sync-indicator';
import { EnterMotionDirective } from '../../shared/enter-motion.directive';
import { WriteActionDirective } from '../../shared/write-action.directive';
import { RollDigitsDirective } from '../../shared/roll-digits.directive';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-compact-timer',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, KENDO_TIMEPICKER, ClockTimePipe, IntervalConflictsComponent, TranslatePipe, CloudSyncIndicatorComponent, EnterMotionDirective, WriteActionDirective, RollDigitsDirective],
  template: `
    <div
      class="backdrop-blur-xl rounded-2xl shadow-sm border p-4 h-full flex flex-col overflow-y-auto transition-colors duration-300"
      [class]="(lunchBreakActive$ | async)
        ? 'bg-orange-50/90 border-orange-200 shadow-orange-100'
        : 'bg-white/80 border-white shadow-slate-200/50'"
    >
      @if (lunchBreakActive$ | async) {
        <!-- Lunch Break State -->
        <div appEnter class="flex items-center justify-between mb-3">
          <h3 class="text-orange-700 font-bold">{{ 'timer.lunchBreakTitle' | t }}</h3>
          <span class="px-2 py-0.5 bg-orange-100 text-orange-600 text-xs font-bold rounded-full tracking-wider">
            {{ 'timer.lunchBreakBadge' | t }}
          </span>
        </div>

        <div appEnter class="flex-1 flex flex-col items-center justify-center rounded-xl p-6 mb-4">
          <!-- Fork & knife icon -->
          <div class="text-orange-400 mb-3">
            <svg aria-hidden="true" class="w-8 h-8 mx-auto" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">
              <rect x="6" y="4" width="4" height="16" rx="1"/>
              <rect x="14" y="4" width="4" height="16" rx="1"/>
            </svg>
          </div>

          <!-- Elapsed time -->
          <div class="text-5xl font-extrabold font-mono tracking-tighter text-orange-500 mb-1">
            {{ lunchElapsed$ | async }}
          </div>

          <!-- Countdown or "over" label -->
          @if ((lunchBreakOver$ | async) === false) {
            <div class="text-sm text-orange-400 font-medium">
              {{ 'timer.lunchBreakRemaining' | t }} <span class="font-mono font-bold">{{ lunchRemaining$ | async }}</span>
            </div>
          } @else {
            <div class="text-sm text-orange-600 font-bold">
              {{ 'timer.lunchBreakOver' | t }}
            </div>
          }
        </div>

        <!-- Resume Button -->
        <button appEnter appWriteAction
          (click)="resumeFromLunch()"
          class="w-full py-4 px-4 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.97] text-white font-bold rounded-2xl shadow-lg shadow-indigo-100 transition"
        >
          {{ 'timer.resumeFromLunch' | t }}
        </button>
      } @else if (runningView$ | async; as view) {
        <!-- Running State -->
        <div appEnter class="flex items-center justify-between mb-3">
          <h3 class="text-slate-800 font-bold flex items-center gap-1.5">{{ 'timer.compactTitle' | t }} <app-cloud-sync-indicator /></h3>
          <span class="px-2 py-0.5 bg-emerald-100 text-emerald-700 text-xs font-bold rounded-full tracking-wider">
            {{ 'timer.active' | t }}
          </span>
        </div>

        <!-- Time Display -->
        <div appEnter class="flex-1 flex flex-col items-center justify-center rounded-xl p-6 mb-4">
          <div class="text-5xl font-extrabold font-mono tracking-tighter text-indigo-600 mb-2"
            [appRollDigits]="runningTime$ | async"
            [roll]="rollStart()"
            (rolled)="rollStart.set(false)"
          ></div>
          <div class="text-center">
            <input appWriteAction
              #runTitle
              type="text"
              [value]="view.entry.title ?? ''"
              maxlength="1000"
              [placeholder]="'timer.noTitle' | t"
              [attr.aria-label]="'timer.renameRunning' | t"
              [title]="'timer.renameRunning' | t"
              (keydown.enter)="runTitle.blur()"
              (keydown.escape)="runTitle.value = view.entry.title ?? ''; runTitle.blur()"
              (blur)="renameRunning(runTitle.value)"
              class="text-slate-700 font-medium text-center bg-transparent w-full rounded-md border border-transparent hover:border-slate-200 focus:border-indigo-400 placeholder-slate-400 px-2 py-0.5 transition-colors"
            />
            @if (editingStart()) {
              <div appEnter class="mt-2 flex flex-col items-center gap-2">
                <kendo-timepicker
                  class="!w-32"
                  [value]="startDraft()"
                  (valueChange)="startDraft.set($event); snappedStart.set(null); startError.set(false)"
                  [format]="timeFormat()"
                  [fillMode]="'outline'"
                  [size]="'small'"
                  [attr.aria-label]="'timer.startedAtLabel' | t"
                ></kendo-timepicker>
                @if (startError()) {
                  <div appEnter="reveal" class="text-rose-600 text-xs">{{ 'timer.startInFuture' | t }}</div>
                }
                <app-interval-conflicts
                  class="w-full text-left"
                  [check]="startConflicts()"
                  (snapStart)="startDraft.set(newDate($event)); snappedStart.set($event)"
                />
                <div class="flex gap-1">
                  <button type="button" (click)="editingStart.set(false)"
                    class="px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 active:scale-95 rounded transition">
                    {{ 'intervals.cancelBtn' | t }}
                  </button>
                  <button type="button" appWriteAction (click)="saveStart()"
                    class="px-2 py-1 text-xs bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded transition">
                    {{ (startConflicts().overlaps.length ? 'conflicts.saveAnyway' : 'intervals.saveBtn') | t }}
                  </button>
                </div>
              </div>
            } @else {
              <button type="button" appWriteAction (click)="openStartEdit(view.entry.startTime)"
                [title]="'timer.editStart' | t"
                class="mt-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-indigo-600 rounded px-1.5 py-0.5 hover:bg-slate-100 transition-colors">
                {{ 'timer.startedAt' | t: { time: (view.entry.startTime | clockTime) } }}
                <svg aria-hidden="true" class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536M4 20h4l10.5-10.5a2.5 2.5 0 00-3.536-3.536L4.5 16.5 4 20z"/>
                </svg>
              </button>
            }
            @if (view.entry.startedBy; as origin) {
              <div class="mt-1 text-xs text-slate-500 flex items-center justify-center gap-1">
                <!-- Device icon -->
                <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <rect x="3" y="4" width="18" height="12" rx="2"/>
                  <path d="M8 20h8M12 16v4"/>
                </svg>
                {{ 'timer.startedOn' | t: { device: origin.deviceName, browser: origin.browser } }}
              </div>
            }
          </div>
        </div>

        <!-- Stop + Lunch buttons -->
        <div appEnter class="flex gap-2">
          <button appWriteAction
            (click)="stopTracking()"
            class="flex-1 py-4 px-4 bg-rose-500 hover:bg-rose-600 active:scale-[0.97] text-white font-bold rounded-2xl shadow-lg shadow-rose-200 transition"
          >
            {{ 'timer.stopBtn' | t }}
          </button>
          @if (lunchButtonEnabled$ | async) {
            <button appWriteAction [attr.aria-label]="'timer.lunchBtn' | t"
              (click)="startLunch()"
              class="py-4 px-4 bg-orange-100 hover:bg-orange-200 active:scale-[0.97] text-orange-600 font-bold rounded-2xl transition"
              [title]="'timer.lunchBtn' | t"
            >
              <!-- Pause icon -->
              <svg aria-hidden="true" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <rect x="6" y="4" width="4" height="16" rx="1"/>
                <rect x="14" y="4" width="4" height="16" rx="1"/>
              </svg>
            </button>
          }
        </div>
      } @else {
        <!-- Start Form -->
        <div appEnter class="flex items-center justify-between mb-3">
          <h3 class="text-slate-800 font-bold flex items-center gap-1.5">{{ 'timer.compactTitle' | t }} <app-cloud-sync-indicator /></h3>
        </div>

        <form appEnter [formGroup]="timerForm" (ngSubmit)="startTracking()" class="flex-1 justify-between flex flex-col space-y-3">
          <div>
            <input
              id="title"
              type="text"
              formControlName="title"
              maxlength="1000"
              [placeholder]="'timer.taskName' | t"
              class="w-full px-0 py-2 border-0 border-b border-slate-200 text-sm text-slate-800 placeholder-slate-400 bg-transparent focus:border-indigo-500 transition-colors"
            />
          </div>

          <div class="mt-auto space-y-3">
            @if (lastRecorded(); as recorded) {
              <!-- The total that was just saved, dropping into place -->
              <div animate.leave="tt-leave" role="status"
                class="flex items-center justify-center gap-1.5 text-sm font-medium text-emerald-700">
                <svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/>
                </svg>
                <span class="font-mono font-bold tracking-tight" [appRollDigits]="recorded" [roll]="true" rollFrom="above"></span>
                <span>{{ 'timer.recorded' | t }}</span>
              </div>
            }
            <button appWriteAction
              type="submit"
              class="w-full py-4 px-4 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.97] text-white font-bold rounded-2xl shadow-lg shadow-indigo-100 transition"
            >
              {{ 'timer.startBtn' | t }}
            </button>
          </div>
        </form>
      }
    </div>
  `,
})
export class CompactTimerComponent {
  private timeEntryService = inject(TimeEntryService);
  private fb = inject(FormBuilder);
  private settings = inject(SettingsService);
  private destroyRef = inject(DestroyRef);

  /**
   * Set by a click on START so the new running view rolls its digits in.
   * Keyboard shortcuts and remote starts don't set it: those stay instant.
   */
  readonly rollStart = signal(false);
  /** Duration just recorded by a click on STOP, shown for a few seconds. */
  readonly lastRecorded = signal<string | null>(null);
  private recordedTimer: ReturnType<typeof setTimeout> | undefined;

  readonly timeFormat = computed(() => kendoTimeFormat(this.settings.timeFormat()));

  // Editing the running timer's start ("I started at 8:40 and forgot to press play").
  readonly editingStart = signal(false);
  readonly startDraft = signal<Date | null>(null);
  readonly startError = signal(false);
  /** The time picker edits hours and minutes on the day the timer started. */
  private readonly startBase = signal(0);
  /** Exact start picked by closing a gap (keeps the seconds the picker drops). */
  readonly snappedStart = signal<number | null>(null);

  private readonly entries = toSignal(this.timeEntryService.entries$, { initialValue: [] });

  /** Moving the start earlier may run into intervals already recorded. */
  readonly startConflicts = computed(() => {
    const start = this.draftStartMs();
    if (!this.editingStart() || start === null) return NO_CONFLICTS;
    return checkInterval(start, Date.now(), this.entries());
  });

  newDate(ts: number): Date {
    return new Date(ts);
  }

  /** The picked time on the day the timer started, in whole minutes. */
  private draftStartMs(): number | null {
    const snapped = this.snappedStart();
    if (snapped !== null) return snapped;
    const draft = this.startDraft();
    if (!draft) return null;
    const start = new Date(this.startBase());
    start.setHours(draft.getHours(), draft.getMinutes(), 0, 0);
    return start.getTime();
  }

  timerForm: FormGroup = this.fb.group({ title: [''] });

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.recordedTimer));
  }

  runningEntry$: Observable<RunningTimeEntry | null> = this.timeEntryService.runningEntry$;
  // Any device signed in to the account may stop a shared timer; the origin is
  // still shown so it's clear where it was started.
  runningView$: Observable<{ entry: RunningTimeEntry } | null> = this.timeEntryService.runningEntry$.pipe(
    map(entry => (entry ? { entry } : null)),
  );
  runningTime$: Observable<string> = this.timeEntryService.runningDuration$.pipe(map(formatDuration));
  lunchBreakActive$: Observable<boolean> = this.timeEntryService.lunchBreakActive$;
  lunchButtonEnabled$: Observable<boolean> = this.timeEntryService.lunchBreakButtonEnabled$;

  private lunchDurationMs$: Observable<number> = this.timeEntryService.lunchDurationMin$.pipe(
    map(min => min * 60 * 1000)
  );

  lunchElapsed$: Observable<string> = this.timeEntryService.lunchBreakElapsedMs$.pipe(
    map(ms => formatDuration(ms))
  );

  lunchRemaining$: Observable<string> = combineLatest([
    this.timeEntryService.lunchBreakElapsedMs$,
    this.lunchDurationMs$,
  ]).pipe(
    map(([elapsed, total]) => formatDuration(Math.max(0, total - elapsed)))
  );

  lunchBreakOver$: Observable<boolean> = combineLatest([
    this.timeEntryService.lunchBreakElapsedMs$,
    this.lunchDurationMs$,
  ]).pipe(
    map(([elapsed, total]) => elapsed >= total)
  );

  startTracking(): void {
    const { title } = this.timerForm.value;
    this.clearRecorded();
    this.rollStart.set(this.timeEntryService.startTracking(title ? title.trim() : null, null));
    this.timerForm.reset();
  }

  renameRunning(value: string): void {
    this.timeEntryService.updateRunningEntry({ title: value });
  }

  openStartEdit(startTime: number): void {
    this.startBase.set(startTime);
    this.snappedStart.set(null);
    this.startDraft.set(new Date(startTime));
    this.startError.set(false);
    this.editingStart.set(true);
  }

  saveStart(): void {
    const start = this.draftStartMs();
    if (start === null) return;
    if (start > Date.now()) {
      this.startError.set(true);
      return;
    }
    if (this.timeEntryService.updateRunningEntry({ startTime: start })) {
      this.editingStart.set(false);
    }
  }

  stopTracking(): void {
    this.editingStart.set(false);
    this.rollStart.set(false);
    const entry = this.timeEntryService.stopTracking();
    if (!entry) return;
    this.clearRecorded();
    this.lastRecorded.set(formatDuration(entry.duration));
    this.recordedTimer = setTimeout(() => this.lastRecorded.set(null), 3000);
  }

  private clearRecorded(): void {
    clearTimeout(this.recordedTimer);
    this.lastRecorded.set(null);
  }

  startLunch(): void {
    this.timeEntryService.startLunchBreak();
  }

  resumeFromLunch(): void {
    this.timeEntryService.resumeFromLunchBreak();
  }
}
