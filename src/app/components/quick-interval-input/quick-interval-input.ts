// src/app/components/quick-interval-input/quick-interval-input.ts
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { EnterMotionDirective } from '../../shared/enter-motion.directive';

import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, AbstractControl, ValidationErrors } from '@angular/forms';
import { KENDO_DATETIMEPICKER } from '@progress/kendo-angular-dateinputs';
import { TimeEntryService } from '../../services/time-entry';
import { SettingsService } from '../../services/settings.service';
import { kendoDateTimeFormat } from '../../utils/format';
import { v4 as uuidv4 } from 'uuid';
import { TimeEntry } from '../../models/time-entry.model';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { WriteActionDirective } from '../../shared/write-action.directive';
import { IntervalConflictsComponent } from '../../shared/interval-conflicts';
import { NO_CONFLICTS, checkInterval, recordedIntervals } from '../../utils/interval-check';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-quick-interval-input',
  standalone: true,
  imports: [ReactiveFormsModule, KENDO_DATETIMEPICKER, TranslatePipe, WriteActionDirective, IntervalConflictsComponent, EnterMotionDirective],
  template: `
    <div class="bg-white/80 backdrop-blur-xl rounded-2xl shadow-sm shadow-slate-200/50 border border-white p-4 h-full flex flex-col overflow-y-auto">
      <div class="flex items-center justify-between mb-3">
        <h3 class="text-slate-800 font-bold">{{ 'quickInterval.title' | t }}</h3>
      </div>

      <form [formGroup]="manualForm" (ngSubmit)="addEntry()" class="flex-1 flex justify-between flex-col space-y-3">
        <div class="flex-1 flex flex-col space-y-3">
          <div>
            <input
              type="text"
              formControlName="title"
              maxlength="1000"
              [placeholder]="'quickInterval.taskName' | t"
              class="w-full px-0 py-2 border-0 border-b border-slate-200 text-sm text-slate-800 placeholder-slate-400 bg-transparent focus:border-indigo-500 transition-colors"
            />
          </div>

          <div class="flex gap-4">
            <div class="flex-1">
              <label class="block text-xs font-medium text-slate-600 mb-1">
                {{ 'quickInterval.startReq' | t }} <span class="text-rose-500">*</span>
              </label>
              <kendo-datetimepicker
                formControlName="startTime"
                [format]="dateTimeFormat()"
                [fillMode]="'outline'"
                [size]="'small'"
              ></kendo-datetimepicker>
            </div>

            <div class="flex-1">
              <label class="block text-xs font-medium text-slate-600 mb-1">
                {{ 'quickInterval.endReq' | t }} <span class="text-rose-500">*</span>
              </label>
              <kendo-datetimepicker
                formControlName="endTime"
                [format]="dateTimeFormat()"
                [fillMode]="'outline'"
                [size]="'small'"
              ></kendo-datetimepicker>
            </div>
          </div>

          @if (manualForm.errors?.['invalidTimeRange'] && (manualForm.touched || manualForm.dirty)) {
            <div appEnter="reveal" class="text-rose-600 text-xs p-2 bg-rose-50 rounded-xl border border-rose-200">
              {{ 'quickInterval.endAfterStart' | t }}
            </div>
          }

          <app-interval-conflicts
            [check]="conflicts()"
            (snapStart)="setTime('startTime', $event)"
            (snapEnd)="setTime('endTime', $event)"
          />
        </div>

        <!-- After a save the form resets to an empty range (so the button is
             disabled): for a moment it says "Added" instead, at full colour. -->
        <button appWriteAction
          type="submit"
          [disabled]="manualForm.invalid"
          [class]="justAdded()
            ? 'w-full py-4 px-4 bg-emerald-500 text-white font-bold rounded-2xl shadow-lg transition-colors mt-auto cursor-default'
            : 'w-full py-4 px-4 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.97] text-white font-bold rounded-2xl shadow-lg shadow-indigo-100 transition disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 mt-auto'"
        >
          @if (justAdded()) {
            <span appEnter="pop" role="status" class="inline-flex items-center justify-center gap-1.5">
              <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
              {{ 'quickInterval.added' | t }}
            </span>
          } @else {
            <span appEnter="fade">{{ (conflicts().overlaps.length ? 'conflicts.saveAnyway' : 'quickInterval.addBtn') | t }}</span>
          }
        </button>
      </form>
    </div>
  `,
})
export class QuickIntervalInputComponent {
  private fb = inject(FormBuilder);
  private timeEntryService = inject(TimeEntryService);
  private settings = inject(SettingsService);

  readonly dateTimeFormat = computed(() => kendoDateTimeFormat(this.settings.timeFormat()));

  /** True for a moment after a save, so the button can confirm it. */
  readonly justAdded = signal(false);
  private justAddedTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    // Picking new times means the next interval is on its way: drop the confirmation.
    this.manualForm.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.justAdded.set(false));
    inject(DestroyRef).onDestroy(() => clearTimeout(this.justAddedTimer));
  }

  manualForm: FormGroup = this.fb.group({
    title: [''],
    startTime: [new Date(), Validators.required],
    endTime: [new Date(), Validators.required],
  }, { validators: this.timeRangeValidator });

  private readonly formValue = toSignal(this.manualForm.valueChanges, { initialValue: this.manualForm.value });
  private readonly entries = toSignal(this.timeEntryService.entries$, { initialValue: [] });
  private readonly running = toSignal(this.timeEntryService.runningEntry$, { initialValue: null });

  /** Overlaps and short gaps with what is already recorded, as the user picks times. */
  readonly conflicts = computed(() => {
    const { startTime, endTime } = this.formValue();
    if (!(startTime instanceof Date) || !(endTime instanceof Date)) return NO_CONFLICTS;
    return checkInterval(
      startTime.getTime(),
      endTime.getTime(),
      recordedIntervals(this.entries(), this.running()),
    );
  });

  setTime(control: 'startTime' | 'endTime', ts: number): void {
    this.manualForm.get(control)?.setValue(new Date(ts));
    this.manualForm.markAsDirty();
  }

  private timeRangeValidator(group: AbstractControl): ValidationErrors | null {
    const startControl = group.get('startTime');
    const endControl = group.get('endTime');

    if (!startControl?.value || !endControl?.value) {
      return null;
    }

    const start = (startControl.value as Date).getTime();
    const end = (endControl.value as Date).getTime();

    return end > start ? null : { invalidTimeRange: true };
  }

  addEntry(): void {
    if (this.manualForm.invalid) {
      this.manualForm.markAllAsTouched();
      return;
    }

    const { title, startTime, endTime } = this.manualForm.value;

    const startTimestamp = (startTime as Date).getTime();
    const endTimestamp = (endTime as Date).getTime();
    const duration = endTimestamp - startTimestamp;

    const newEntry: TimeEntry = {
      id: uuidv4(),
      title: title ? title.trim() : null,
      description: null,
      startTime: startTimestamp,
      endTime: endTimestamp,
      duration: duration,
    };

    // Storage full: keep the form filled so nothing typed is lost.
    if (!this.timeEntryService.addEntry(newEntry)) return;

    const now = new Date();
    this.manualForm.reset({
      startTime: now,
      endTime: now,
    });

    clearTimeout(this.justAddedTimer);
    this.justAdded.set(true);
    this.justAddedTimer = setTimeout(() => this.justAdded.set(false), 1200);
  }
}
