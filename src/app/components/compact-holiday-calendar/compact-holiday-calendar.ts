// src/app/components/compact-holiday-calendar/compact-holiday-calendar.ts
import { AfterViewInit, afterNextRender, afterRenderEffect, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, Injector, OnInit, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HolidayDatesService, HolidayType, PresetOption } from '../../services/holiday-dates.service';
import { HolidayService, HolidayData } from '../../services/holiday.service';
import { vacationBalance, VacationYearBalance } from '../../utils/vacation-balance';
import { AbsenceService } from '../../services/absence.service';
import { SettingsService } from '../../services/settings.service';
import { Absence, AbsenceKind, ABSENCE_KINDS, ABSENCE_NOTE_MAX } from '../../models/absence.model';
import { findPresetHoliday } from '../../data/public-holidays';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { TranslationService } from '../../i18n';
import { WriteActionDirective } from '../../shared/write-action.directive';
import { RollDigitsDirective } from '../../shared/roll-digits.directive';
import { MagnetKind, MagnetMotion } from './magnet-motion';

interface DayCell {
  date: string | null; // 'YYYY-MM-DD' or null for padding
  day: number | null;
  isWeekend: boolean;
}

interface MonthData {
  key: number;
  name: string;
  weeks: DayCell[][];
}

/** What a click on a free day adds. */
type AddMode = HolidayType | 'absence';

function buildMonthData(year: number, month: number, name: string): MonthData {
  const firstDay = new Date(year, month, 1);
  // Monday=0 ... Sunday=6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: DayCell[] = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push({ date: null, day: null, isWeekend: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dow = new Date(year, month, d).getDay(); // 0=Sun
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ date: dateStr, day: d, isWeekend: dow === 0 || dow === 6 });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ date: null, day: null, isWeekend: false });
  }

  const weeks: DayCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return { key: month, name, weeks };
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-compact-holiday-calendar',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, WriteActionDirective, RollDigitsDirective],
  styleUrl: './compact-holiday-calendar.css',
  template: `
    <div #root class="bg-white/80 backdrop-blur-xl rounded-2xl shadow-sm shadow-slate-200/50 border border-white p-3 h-full flex flex-col overflow-hidden">
      <!-- Title and year -->
      <div class="flex items-center justify-between gap-2 mb-2 shrink-0">
        <div class="flex items-center gap-1.5 min-w-0">
          <svg aria-hidden="true" class="w-4 h-4 shrink-0 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
              d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>
          </svg>
          <h3 class="text-slate-800 font-bold text-sm truncate">{{ 'holiday.title' | t }}</h3>
        </div>
        <div class="flex items-center shrink-0">
          <button type="button" (click)="shiftYear(-1)"
            class="hit-area p-1 rounded text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 transition"
            [attr.aria-label]="'holiday.prevYear' | t" [attr.title]="'holiday.prevYear' | t">
            <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M15 19l-7-7 7-7"/></svg>
          </button>
          <!-- Back to this year, or to today's month when already on it. -->
          <button type="button" (click)="goToToday()"
            class="font-mono font-extrabold text-sm tabular-nums px-1 rounded transition-colors hover:bg-indigo-50 active:scale-95"
            [ngClass]="year() === currentYear ? 'text-slate-800' : 'text-indigo-600'"
            [attr.title]="(year() === currentYear ? 'holiday.goToToday' : 'holiday.backToCurrentYear') | t"
            aria-live="polite">{{ year() }}</button>
          <button type="button" (click)="shiftYear(1)"
            class="hit-area p-1 rounded text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 transition"
            [attr.aria-label]="'holiday.nextYear' | t" [attr.title]="'holiday.nextYear' | t">
            <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 5l7 7-7 7"/></svg>
          </button>
        </div>
      </div>

      <!-- Vacation balance -->
      @if (balance(); as b) {
        <div class="shrink-0 mb-2 text-xs">
          <div class="flex items-end justify-between gap-2">
            <div class="flex items-baseline gap-1" [attr.title]="availableTitle(b)">
              <span data-part="available" class="inline-block text-2xl font-extrabold font-mono leading-none tabular-nums"
                [ngClass]="b.available < 0 ? 'text-red-600' : 'text-indigo-600'"
                [appRollDigits]="fmtDays(b.available)" [tick]="balanceTick()"></span>
              <span class="text-slate-500">{{ 'holiday.left' | t }}</span>
            </div>
            <div class="flex items-center gap-1.5 h-6">
              <span class="text-slate-500" [attr.title]="totalTitle(b)">{{ 'holiday.total' | t }}</span>
              @if (editMode()) {
                <input
                  type="number" min="0" step="0.5" [attr.aria-label]="'holiday.totalForYear' | t: { year: year() }"
                  [(ngModel)]="editTotal"
                  (keyup.enter)="saveEdit()"
                  (keyup.escape)="cancelEdit()"
                  class="w-12 px-1 py-0.5 border border-indigo-300 rounded text-slate-900 font-semibold text-center focus:ring-1 focus:ring-indigo-500"
                  autofocus
                />
                <button type="button" [attr.aria-label]="'holiday.saveTitle' | t" (click)="saveEdit()" class="hit-area p-1 rounded text-emerald-600 hover:bg-slate-100 active:scale-95 transition" [attr.title]="'holiday.saveTitle' | t">
                  <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>
                  </svg>
                </button>
                <button type="button" [attr.aria-label]="'holiday.cancelTitle' | t" (click)="cancelEdit()" class="hit-area p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100 active:scale-95 transition" [attr.title]="'holiday.cancelTitle' | t">
                  <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                  </svg>
                </button>
              } @else {
                <span class="font-semibold text-slate-700 tabular-nums" [attr.title]="totalTitle(b)">{{ fmtDays(b.total) }}</span>
                <button type="button" appWriteAction [attr.aria-label]="'holiday.editTotalYear' | t: { year: year() }" (click)="startEdit(b.total)" class="hit-area p-1 rounded text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 transition" [attr.title]="'holiday.editTotalYear' | t: { year: year() }">
                  <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
                  </svg>
                </button>
              }
            </div>
          </div>
          <!-- Carried over from last year (until the end of February) -->
          @if (b.carryIn > 0) {
            <p class="mt-1 text-slate-500" [attr.title]="carryTitle(b)">
              {{ 'holiday.carryFrom' | t: { year: year() - 1 } }}
              <span class="font-semibold tabular-nums"
                [ngClass]="b.carryExpired ? 'line-through' : 'text-emerald-700'">+{{ fmtDays(b.carryIn) }}</span>
              · {{ (b.carryExpired ? 'holiday.carryExpired' : 'holiday.carryUntil') | t: { date: shortDate(b.carryDeadline) } }}
            </p>
          }
        </div>
      }

      <!-- What a click on a day adds. Doubles as colour key and yearly count. -->
      <div class="shrink-0 mb-2">
        <p id="holiday-add-label" class="text-[11px] text-slate-500 mb-1">{{ 'holiday.clickAdds' | t }}</p>
        <div data-part="modes" class="relative bg-slate-100 rounded-lg text-[11px]" role="group" aria-labelledby="holiday-add-label">
          <div class="grid grid-cols-3 gap-0.5 p-0.5">
            @for (m of modes; track m.id) {
              <button type="button"
                (click)="addMode.set(m.id)" [attr.aria-pressed]="addMode() === m.id" [attr.data-mode]="m.id"
                [attr.title]="modeTitle(m.id)"
                class="flex flex-col items-center gap-0.5 min-w-0 px-0.5 py-1 rounded-md transition active:scale-[0.97] text-slate-600 hover:bg-white"
              ><ng-container *ngTemplateOutlet="modeFace; context: { $implicit: m, on: false }" /></button>
            }
          </div>
          <!-- "Picked" copy of the three options: MagnetMotion clips it to the current one. -->
          <div data-part="pill" aria-hidden="true" inert class="absolute inset-0 grid grid-cols-3 gap-0.5 p-0.5 pointer-events-none">
            @for (m of modes; track m.id) {
              <div class="flex flex-col items-center gap-0.5 min-w-0 px-0.5 py-1" [ngClass]="m.on">
                <ng-container *ngTemplateOutlet="modeFace; context: { $implicit: m, on: true }" />
              </div>
            }
          </div>
        </div>
        <ng-template #modeFace let-m let-on="on">
          <span class="max-w-full truncate leading-tight">{{ m.label | t }}</span>
          <span [attr.data-count]="m.id" class="flex items-center gap-1 font-mono font-bold text-sm leading-none tabular-nums">
            <i aria-hidden="true" class="w-2 h-2 rounded-sm shrink-0" [ngClass]="on ? 'bg-current' : m.swatch"></i>
            @if (m.id === 'personal') {
              {{ personalCount() }}
            } @else if (m.id === 'public') {
              {{ publicCount() }}
            } @else {
              @if (absenceStats().days > 0 || absenceStats().hours === 0) {
                <span>{{ absenceStats().days }}</span>
              }
              @if (absenceStats().hours > 0) {
                <span class="flex items-center gap-0.5" [attr.title]="'absence.partial' | t">
                  <i aria-hidden="true" class="w-2 h-2 rounded-sm tt-swatch-partial" [class.ring-1]="on" [class.ring-white]="on" [class.bg-white]="on"></i>{{ fmtHours(absenceStats().hours) }}
                </span>
              }
            }
          </span>
        </ng-template>

        @if (presets.length > 0) {
          <select appWriteAction
            [ngModel]="''"
            (ngModelChange)="onPresetChange($event)"
            class="mt-1.5 w-full text-xs border border-slate-200 rounded-lg px-1.5 py-1 bg-white text-slate-600 hover:border-slate-300"
            [attr.title]="'holiday.presetTooltip' | t"
            [attr.aria-label]="'holiday.presetTooltip' | t"
          >
            <option value="" disabled>{{ 'holiday.loadPreset' | t }}</option>
            @for (p of presets; track p.city + p.year) {
              <option [value]="p.city + '|' + p.year">{{ p.city }} {{ p.year }} ({{ p.count }})</option>
            }
          </select>
        }
      </div>

      <!-- Absence editor -->
      @if (editingDate(); as date) {
        <div animate.leave="tt-leave" class="min-h-0 overflow-y-auto mb-2">
          <form
            class="tt-popover origin-top rounded-xl border border-slate-200 bg-white p-3 shadow-md shadow-slate-200/50 text-xs"
            (submit)="$event.preventDefault(); saveAbsence()"
            (keydown.escape)="closeEditor()"
            [attr.aria-label]="'absence.editorLabel' | t"
          >
            <div class="flex items-start justify-between gap-2 mb-2.5">
              <div>
                <p class="text-sm font-bold text-slate-800 first-letter:uppercase">{{ longDate(date) }}</p>
                <p class="text-slate-500 mt-0.5">{{ 'absence.subtitle' | t }}</p>
              </div>
              <button type="button" (click)="closeEditor()"
                class="hit-area p-1 -m-1 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100 active:scale-95 transition"
                [attr.aria-label]="'common.close' | t">
                <svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
              </button>
            </div>

            <!-- Reason -->
            <fieldset class="mb-2.5">
              <legend class="font-semibold text-slate-600 mb-1">{{ 'absence.reason' | t }}</legend>
              <div class="flex flex-wrap gap-1">
                @for (k of kinds; track k; let first = $first) {
                  <button type="button" #kindBtn
                    (click)="draftKind.set(k)" [attr.aria-pressed]="draftKind() === k"
                    class="px-2.5 py-1 rounded-full border transition-colors active:scale-95"
                    [ngClass]="draftKind() === k
                      ? 'bg-rose-500 border-rose-500 text-white font-semibold'
                      : 'bg-white border-slate-200 text-slate-600 hover:border-rose-200 hover:bg-rose-50'"
                  >{{ ('absence.kind.' + k) | t }}</button>
                }
              </div>
            </fieldset>

            <!-- Duration -->
            <fieldset class="mb-2.5">
              <legend class="font-semibold text-slate-600 mb-1">{{ 'absence.duration' | t }}</legend>
              <div class="flex flex-wrap items-center gap-2">
                <div class="flex items-center bg-slate-100 rounded-md p-0.5">
                  <button type="button" (click)="draftPartial.set(false)" [attr.aria-pressed]="!draftPartial()"
                    class="px-2 py-0.5 rounded transition-colors"
                    [ngClass]="!draftPartial() ? 'bg-white text-slate-800 font-semibold shadow-sm' : 'text-slate-500 hover:text-slate-700'"
                  >{{ 'absence.fullDay' | t }}</button>
                  <button type="button" (click)="draftPartial.set(true)" [attr.aria-pressed]="draftPartial()"
                    class="px-2 py-0.5 rounded transition-colors"
                    [ngClass]="draftPartial() ? 'bg-white text-slate-800 font-semibold shadow-sm' : 'text-slate-500 hover:text-slate-700'"
                  >{{ 'absence.partial' | t }}</button>
                </div>
                @if (draftPartial()) {
                  <label class="flex items-center gap-1.5 text-slate-600">
                    <input type="number" inputmode="decimal" step="0.25" min="0.25" [max]="workdayHours()"
                      [ngModel]="draftHours()" (ngModelChange)="draftHours.set(+$event)" name="hours"
                      class="w-16 px-1.5 py-0.5 border border-slate-300 rounded text-slate-900 font-mono font-bold text-right focus:ring-1 focus:ring-indigo-500" />
                    {{ 'absence.hoursOff' | t }}
                  </label>
                }
              </div>
              <p class="mt-1.5 text-slate-500">
                @if (hoursInvalid()) {
                  <span class="text-red-600">{{ 'absence.hoursRange' | t: { max: fmtHours(workdayHours()) } }}</span>
                } @else {
                  {{ 'absence.expectedThatDay' | t: { hours: fmtHours(expectedAfter()) } }}
                }
              </p>
            </fieldset>

            <!-- Note -->
            <label class="block mb-3">
              <span class="sr-only">{{ 'absence.note' | t }}</span>
              <input type="text" name="note" [maxlength]="noteMax"
                [ngModel]="draftNote()" (ngModelChange)="draftNote.set($event)"
                [placeholder]="'absence.notePlaceholder' | t"
                class="w-full px-2 py-1 border border-slate-200 rounded-md bg-white text-slate-800 placeholder:text-slate-500 focus:ring-1 focus:ring-indigo-500" />
            </label>

            <div class="flex items-center gap-2">
              @if (editingExisting()) {
                <button type="button" appWriteAction (click)="removeAbsence()"
                  class="px-2.5 py-1 rounded-md text-red-600 hover:bg-red-50 font-semibold transition-colors active:scale-95">
                  {{ 'common.delete' | t }}
                </button>
              }
              <span class="flex-1"></span>
              <button type="button" (click)="closeEditor()"
                class="px-2.5 py-1 rounded-md text-slate-600 hover:bg-slate-100 transition-colors active:scale-95">
                {{ 'common.cancel' | t }}
              </button>
              <button type="submit" appWriteAction [disabled]="hoursInvalid()"
                class="px-3 py-1 rounded-md bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors active:scale-95">
                {{ 'absence.save' | t }}
              </button>
            </div>
          </form>
        </div>
      }

      <!-- Year grid -->
      <div class="relative flex-1 min-h-0 overflow-hidden border-t border-slate-100">
      <div #scroller class="h-full overflow-y-auto overflow-x-hidden pt-2">
        <div appWriteAction data-part="board" class="relative flex flex-wrap gap-x-3 gap-y-3 justify-center">
          @for (month of months(); track month.key) {
            <div class="month-cell" [attr.data-month]="month.key">
              <!-- Month name -->
              <div class="text-xs font-bold text-slate-700 uppercase tracking-wide mb-1 text-center">
                {{ month.name }}
              </div>
              <!-- Day headers -->
              <div class="grid grid-cols-7 mb-0.5">
                @for (d of dayHeaders(); track $index) {
                  <div class="text-[11px] text-slate-500 text-center font-medium">{{ d }}</div>
                }
              </div>
              <!-- Weeks -->
              @for (week of month.weeks; track $index; let wi = $index) {
                <div class="grid grid-cols-7">
                  @for (cell of week; track $index) {
                    @if (cell.date) {
                      <button type="button"
                        [class]="cellClass(cell)"
                        [attr.title]="cellTitle(cell.date)"
                        [attr.aria-label]="cellLabel(cell.date)"
                        [attr.data-date]="cell.date"
                        [attr.aria-current]="cell.date === today ? 'date' : null"
                        (click)="onCellClick(cell.date, $event)"
                      ><span class="relative z-[1]">{{ cell.day }}</span>
                        @if (magnetClass(cell, month.weeks, wi, $index); as magnet) {
                          <span data-magnet aria-hidden="true" class="magnet" [ngClass]="magnet"
                            [style.--off]="partialShare(cell.date)">{{ cell.day }}</span>
                        }
                      </button>
                    } @else {
                      <div aria-hidden="true"></div>
                    }
                  }
                </div>
              }
            </div>
          }
          <div data-part="hand" data-kind="personal" aria-hidden="true" class="hand"></div>
        </div>
      </div>
      <!-- Copies of the years that are sliding out. -->
      <div data-part="pages" aria-hidden="true" inert class="absolute inset-0 pointer-events-none"></div>
      </div>
    </div>
  `,
})
export class CompactHolidayCalendarComponent implements OnInit, AfterViewInit {
  private holidayDatesService = inject(HolidayDatesService);
  private holidayService = inject(HolidayService);
  private absenceService = inject(AbsenceService);
  private settings = inject(SettingsService);
  private translation = inject(TranslationService);
  private destroyRef = inject(DestroyRef);
  private kindButtons = viewChild<ElementRef<HTMLButtonElement>>('kindBtn');
  private scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');
  private root = viewChild.required<ElementRef<HTMLElement>>('root');
  private injector = inject(Injector);
  private motion?: MagnetMotion;
  private shownYear?: number;
  /** Which way the balance rolls on its next change; null swaps it at once. */
  readonly balanceTick = signal<'up' | 'down' | null>(null);

  readonly currentYear = new Date().getFullYear();
  readonly year = signal(this.currentYear);
  readonly today = (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; })();
  readonly kinds = ABSENCE_KINDS;
  readonly modes = [
    { id: 'personal', label: 'holiday.personal', on: 'bg-indigo-600 text-white', swatch: 'bg-indigo-600' },
    { id: 'public', label: 'holiday.public', on: 'bg-amber-500 text-amber-950', swatch: 'bg-amber-500' },
    { id: 'absence', label: 'holiday.absence', on: 'bg-rose-500 text-white', swatch: 'bg-rose-500' },
  ] as const;
  readonly noteMax = ABSENCE_NOTE_MAX;

  readonly months = computed(() => {
    const lang = this.translation.language();
    const fmt = new Intl.DateTimeFormat(lang, { month: 'long' });
    const y = this.year();
    return Array.from({ length: 12 }, (_, i) => buildMonthData(y, i, fmt.format(new Date(y, i, 1))));
  });

  /** Monday-first narrow weekday initials in the UI language. */
  readonly dayHeaders = computed(() => {
    const fmt = new Intl.DateTimeFormat(this.translation.language(), { weekday: 'narrow' });
    // 2024-01-01 was a Monday.
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 1 + i)));
  });

  private personalSet = signal<Set<string>>(new Set());
  private publicSet = signal<Set<string>>(new Set());
  private absenceMap = signal<Map<string, Absence>>(new Map());

  private inYear = (date: string) => date.startsWith(`${this.year()}-`);
  readonly personalCount = computed(() => [...this.personalSet()].filter(this.inYear).length);
  readonly publicCount = computed(() => [...this.publicSet()].filter(this.inYear).length);
  readonly absenceStats = computed(() => {
    let days = 0;
    let hours = 0;
    for (const a of this.absenceMap().values()) {
      if (!this.inYear(a.date)) continue;
      if (a.hours === null) days++;
      else hours += a.hours;
    }
    return { days, hours };
  });

  readonly addMode = signal<AddMode>('personal');
  presets: PresetOption[] = [];

  private vacationConfig = signal<HolidayData>({ total: 22 });
  readonly balance = computed(() =>
    vacationBalance(this.vacationConfig(), [...this.personalSet()], this.year(), this.today));
  editMode = signal(false);
  editTotal = signal(22);

  // ---- Absence editor ----
  readonly editingDate = signal<string | null>(null);
  readonly editingExisting = computed(() => {
    const d = this.editingDate();
    return !!d && this.absenceMap().has(d);
  });
  readonly draftKind = signal<AbsenceKind>('sick');
  readonly draftPartial = signal(false);
  readonly draftHours = signal(2);
  readonly draftNote = signal('');
  readonly workdayHours = this.settings.workdayHours;
  readonly hoursInvalid = computed(() => {
    if (!this.draftPartial()) return false;
    const h = this.draftHours();
    return !Number.isFinite(h) || h <= 0 || h > this.workdayHours();
  });
  readonly expectedAfter = computed(() => {
    if (!this.draftPartial()) return 0;
    return Math.max(0, this.workdayHours() - this.draftHours());
  });

  /** Every marked day of any year, for the motion to see what changed. */
  private readonly marked = computed(() => {
    const days = new Map<string, MagnetKind>();
    for (const a of this.absenceMap().values()) days.set(a.date, a.hours === null ? 'absence' : 'partial');
    for (const d of this.publicSet()) days.set(d, 'public');
    for (const d of this.personalSet()) days.set(d, 'personal');
    return days;
  });

  constructor() {
    afterRenderEffect(() => {
      const state = { year: this.year(), days: this.marked(), available: this.balance().available };
      const editing = this.editingDate();
      const mode = this.addMode();
      untracked(() => {
        if (!this.motion) {
          this.motion = new MagnetMotion(this.root().nativeElement, this.scroller().nativeElement);
          this.destroyRef.onDestroy(() => this.motion?.destroy());
        }
        // A new year starts at its own month, before the motion asks which days are in view.
        if (this.shownYear !== state.year) this.scrollToStart();
        this.shownYear = state.year;
        this.motion.sync(state);
        this.motion.setMode(mode);
        this.motion.park(editing);
      });
    });
  }

  ngOnInit(): void {
    this.presets = this.holidayDatesService.listPresets();
    this.holidayDatesService.store$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(store => {
      this.personalSet.set(new Set(store.personal));
      this.publicSet.set(new Set(store.public));
    });
    this.absenceService.byDate$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(m => this.absenceMap.set(m));
    this.holidayService.holidays$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(c => this.vacationConfig.set(c));
  }

  ngAfterViewInit(): void {
    const box = this.scroller().nativeElement;
    const observer = new ResizeObserver(() => {
      // Wait until the year overflows its box: before that there is nowhere to scroll.
      if (!box.clientHeight || box.scrollHeight <= box.clientHeight) return;
      observer.disconnect();
      this.scrollToStart();
      this.motion?.enter();
    });
    observer.observe(box);
    this.destroyRef.onDestroy(() => observer.disconnect());
  }

  shiftYear(delta: number): void {
    this.motion?.leaveYear(delta);
    this.balanceTick.set(null);
    this.year.update(y => y + delta);
    this.closeEditor();
  }

  goToToday(): void {
    if (this.year() === this.currentYear) this.scrollToStart();
    else this.shiftYear(this.currentYear - this.year());
  }

  /** Today's month in the current year, January in any other. */
  private scrollToStart(): void {
    const box = this.scroller().nativeElement;
    const month = this.year() === this.currentYear
      ? box.querySelector(`[data-month="${Number(this.today.slice(5, 7)) - 1}"]`)
      : null;
    box.scrollTop = month
      ? box.scrollTop + month.getBoundingClientRect().top - box.getBoundingClientRect().top
      : 0;
  }

  modeTitle(mode: AddMode): string {
    if (mode === 'absence') return this.tr('holiday.absenceTooltip');
    return this.tr('holiday.typeTooltip');
  }

  /** Spoken name of a day: the full date plus what it is. */
  cellLabel(date: string): string {
    const what = this.cellTitle(date);
    return what ? `${this.longDate(date)} · ${what}` : this.longDate(date);
  }

  private cellType(cell: DayCell): MagnetKind | null {
    if (!cell.date) return null;
    if (this.personalSet().has(cell.date)) return 'personal';
    if (this.publicSet().has(cell.date)) return 'public';
    const a = this.absenceMap().get(cell.date);
    if (a) return a.hours === null ? 'absence' : 'partial';
    return null;
  }

  /** Share of the day not worked, as a CSS length for the partial fill. */
  partialShare(date: string): string | null {
    const a = this.absenceMap().get(date);
    if (!a || a.hours === null || this.isHoliday(date)) return null;
    const share = Math.min(1, a.hours / Math.max(0.5, this.workdayHours()));
    return `${Math.round(share * 100)}%`;
  }

  private isHoliday(date: string): boolean {
    return this.personalSet().has(date) || this.publicSet().has(date);
  }

  /** The day printed on the board, whether or not a magnet covers it. */
  cellClass(cell: DayCell): string {
    const base = 'relative w-full aspect-square flex items-center justify-center rounded-sm text-[11px] tabular-nums select-none transition-colors cursor-pointer focus-visible:z-10';
    const editing = cell.date === this.editingDate() ? ' tt-editing' : '';
    const marked = this.cellType(cell) !== null;
    if (cell.date === this.today) {
      return marked
        ? `${base} group text-slate-600 tt-today${editing}`
        : `${base} text-indigo-700 font-bold ring-2 ring-inset ring-indigo-500 bg-indigo-50${editing}`;
    }
    const tone = cell.isWeekend ? 'text-slate-500 bg-slate-50/50' : 'text-slate-600';
    if (marked) return `${base} group ${tone}${editing}`;
    const hover = this.addMode() === 'absence' ? 'hover:bg-rose-50' : 'hover:bg-indigo-50';
    return `${base} ${tone} ${hover}${editing}`;
  }

  /** The magnet lying on a marked day, or null when the day is free. */
  magnetClass(cell: DayCell, weeks: DayCell[][], wi: number, di: number): string | null {
    const type = this.cellType(cell);
    if (!type) return null;
    const colors = {
      personal: 'bg-indigo-600 text-white font-semibold',
      public: 'bg-amber-500 text-amber-950 font-semibold',
      absence: 'bg-rose-500 text-white font-semibold',
      partial: 'tt-absence-partial font-semibold',
    }[type];
    if (type === 'partial') return `rounded-sm ${colors}`;
    // Solid blocks merge with solid neighbours; a partial day stays a tile.
    const solid = (c: DayCell | undefined) => {
      const t = c ? this.cellType(c) : null;
      return t !== null && t !== 'partial';
    };
    const week = weeks[wi];
    const left = di > 0 && solid(week[di - 1]);
    const right = di < week.length - 1 && solid(week[di + 1]);
    const up = wi > 0 && solid(weeks[wi - 1][di]);
    const down = wi < weeks.length - 1 && solid(weeks[wi + 1][di]);
    const corners = [
      left || up ? '' : 'rounded-tl-sm',
      right || up ? '' : 'rounded-tr-sm',
      left || down ? '' : 'rounded-bl-sm',
      right || down ? '' : 'rounded-br-sm',
    ].join(' ');
    return `${corners} ${colors}`.replace(/\s+/g, ' ').trim();
  }

  /** Tooltip: what the day is (holiday name, vacation, absence and its hours). */
  cellTitle(date: string): string | null {
    const t = (k: string, p?: Record<string, string | number>) => this.translation.t(k as never, p);
    if (this.publicSet().has(date)) {
      const preset = findPresetHoliday(date);
      if (!preset) return t('holiday.public');
      return preset.scope ? `${preset.name} · ${t('holiday.scope.' + preset.scope)}` : preset.name;
    }
    if (this.personalSet().has(date)) return t('holiday.personalDay');
    const a = this.absenceMap().get(date);
    if (!a) return null;
    const parts = [t('absence.kind.' + a.kind), a.hours === null ? t('absence.fullDay') : this.fmtHours(a.hours)];
    if (a.note) parts.push(a.note);
    return parts.join(' · ');
  }

  onCellClick(date: string, event?: MouseEvent): void {
    // A click with detail 0 comes from the keyboard, which never animates.
    const tick = event?.detail === 0 ? null : this.isHoliday(date) ? 'up' : 'down';
    this.balanceTick.set(tick);
    if (this.isHoliday(date)) {
      this.holidayDatesService.removeHolidayDate(date);
      return;
    }
    if (this.absenceMap().has(date) || this.addMode() === 'absence') {
      this.openEditor(date);
      return;
    }
    this.holidayDatesService.addHolidayDate(date, this.addMode() as HolidayType);
  }

  private openEditor(date: string): void {
    const existing = this.absenceMap().get(date);
    const workday = this.workdayHours();
    this.draftKind.set(existing?.kind ?? 'sick');
    this.draftPartial.set(!!existing && existing.hours !== null);
    this.draftHours.set(existing?.hours ?? Math.min(2, workday));
    this.draftNote.set(existing?.note ?? '');
    this.editingDate.set(date);
    // Focus the first reason once the panel is in the DOM.
    setTimeout(() => this.kindButtons()?.nativeElement.focus({ preventScroll: true }));
    // The panel takes height from the grid: keep the day being edited in sight.
    afterNextRender(() => {
      this.scroller().nativeElement
        .querySelector(`[data-date="${date}"]`)?.scrollIntoView({ block: 'nearest' });
    }, { injector: this.injector });
  }

  closeEditor(): void {
    this.editingDate.set(null);
  }

  saveAbsence(): void {
    const date = this.editingDate();
    if (!date || this.hoursInvalid()) return;
    const hours = this.draftPartial() && this.draftHours() < this.workdayHours() ? this.draftHours() : null;
    if (this.absenceService.set({ date, kind: this.draftKind(), hours, note: this.draftNote() })) {
      this.closeEditor();
    }
  }

  removeAbsence(): void {
    const date = this.editingDate();
    if (date && this.absenceService.remove(date)) this.closeEditor();
  }

  longDate(date: string): string {
    return new Intl.DateTimeFormat(this.translation.language(), {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    }).format(new Date(date + 'T12:00:00'));
  }

  fmtDays(days: number): string {
    return new Intl.NumberFormat(this.translation.language(), { maximumFractionDigits: 1 }).format(days);
  }

  shortDate(date: string): string {
    return new Intl.DateTimeFormat(this.translation.language(), { day: 'numeric', month: 'short' })
      .format(new Date(date + 'T12:00:00'));
  }

  private tr(key: string, params?: Record<string, string | number>): string {
    return this.translation.t(key as never, params);
  }

  /** Breakdown of the big number: own days left + carried days left. */
  availableTitle(b: VacationYearBalance): string {
    const own = this.tr('holiday.availableOwn', { n: this.fmtDays(b.ownLeft), year: b.year });
    if (b.carryLeft <= 0) return own;
    return `${own} + ${this.tr('holiday.availableCarry', { n: this.fmtDays(b.carryLeft), date: this.shortDate(b.carryDeadline) })}`;
  }

  totalTitle(b: VacationYearBalance): string {
    return b.explicit
      ? this.tr('holiday.totalExplicit', { year: b.year })
      : this.tr('holiday.totalInherited', { year: b.year });
  }

  carryTitle(b: VacationYearBalance): string {
    const params = { n: this.fmtDays(b.carryIn), prev: b.year - 1, date: this.shortDate(b.carryDeadline),
      used: this.fmtDays(b.carryUsed), left: this.fmtDays(b.carryLeft), lost: this.fmtDays(b.carryLost) };
    return this.tr(b.carryExpired ? 'holiday.carryTitleExpired' : 'holiday.carryTitle', params);
  }

  fmtHours(hours: number): string {
    const n = new Intl.NumberFormat(this.translation.language(), { maximumFractionDigits: 2 }).format(hours);
    return `${n} h`;
  }

  onPresetChange(value: string): void {
    if (!value) return;
    const [city, year] = value.split('|');
    if (!city || !year) return;
    const y = Number(year);
    if (Number.isFinite(y) && y !== this.year()) this.motion?.leaveYear(y - this.year());
    this.holidayDatesService.loadPreset(city, year);
    // Show the year that was just loaded.
    if (Number.isFinite(y) && y !== this.year()) {
      this.year.set(y);
    }
  }

  startEdit(current: number): void {
    this.editTotal.set(current);
    this.editMode.set(true);
  }

  saveEdit(): void {
    this.holidayService.setTotalForYear(this.year(), Number(this.editTotal()));
    this.editMode.set(false);
  }

  cancelEdit(): void {
    this.editMode.set(false);
  }
}
