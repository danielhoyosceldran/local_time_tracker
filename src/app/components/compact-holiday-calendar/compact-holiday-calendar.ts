// src/app/components/compact-holiday-calendar/compact-holiday-calendar.ts
import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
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
type CellType = 'personal' | 'public' | 'absence' | 'partial';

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
  imports: [CommonModule, FormsModule, TranslatePipe, WriteActionDirective],
  styles: [`
    .month-cell {
      flex: 1 1 250px;
      min-width: 130px;
      max-width: 250px;
    }
    /* Partial absence: the day fills from the bottom by the share not worked. */
    .tt-absence-partial {
      background: linear-gradient(to top, rgb(244 63 94 / 0.85) var(--off), rgb(244 63 94 / 0.14) var(--off));
      color: #9f1239;
    }
    .tt-absence-partial:hover {
      background: linear-gradient(to top, rgb(225 29 72 / 0.9) var(--off), rgb(244 63 94 / 0.22) var(--off));
    }
    :host-context(html.dark) .tt-absence-partial { color: #ffe4e6; }
    .tt-swatch-partial {
      background: linear-gradient(to top, rgb(244 63 94 / 0.85) 50%, rgb(244 63 94 / 0.2) 50%);
    }
    .tt-editing { box-shadow: 0 0 0 2px var(--tt-focus, #6366f1); position: relative; z-index: 1; }
  `],
  template: `
    <div class="bg-white/80 backdrop-blur-xl rounded-2xl shadow-sm shadow-slate-200/50 border border-white p-3 h-full flex flex-col overflow-hidden">
      <!-- Header row -->
      <div class="flex items-center justify-between mb-2 shrink-0 gap-2 flex-wrap">
        <div class="flex items-center gap-1.5">
          <svg aria-hidden="true" class="w-4 h-4 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
              d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>
          </svg>
          <h3 class="text-slate-800 font-bold text-sm">{{ 'holiday.title' | t }}</h3>
          <!-- Year stepper -->
          <div class="flex items-center ml-1">
            <button type="button" (click)="shiftYear(-1)"
              class="hit-area p-1 rounded text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 transition"
              [attr.aria-label]="'holiday.prevYear' | t" [attr.title]="'holiday.prevYear' | t">
              <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M15 19l-7-7 7-7"/></svg>
            </button>
            <button type="button" (click)="goToCurrentYear()"
              class="font-mono font-extrabold text-sm tabular-nums px-1 rounded transition-colors"
              [ngClass]="year() === currentYear ? 'text-slate-800 cursor-default' : 'text-indigo-600 hover:bg-indigo-50'"
              [attr.title]="year() === currentYear ? null : ('holiday.backToCurrentYear' | t)"
              aria-live="polite">{{ year() }}</button>
            <button type="button" (click)="shiftYear(1)"
              class="hit-area p-1 rounded text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 transition"
              [attr.aria-label]="'holiday.nextYear' | t" [attr.title]="'holiday.nextYear' | t">
              <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 5l7 7-7 7"/></svg>
            </button>
          </div>
        </div>
        <div class="flex items-center gap-2 text-xs flex-wrap">
          <!-- Type toggle -->
          <div class="flex items-center bg-slate-100 rounded-md p-0.5" role="group" [attr.title]="'holiday.typeTooltip' | t">
            <button
              type="button"
              (click)="addMode.set('personal')" [attr.aria-pressed]="addMode() === 'personal'"
              class="hit-area px-2 py-0.5 rounded whitespace-nowrap transition-colors"
              [ngClass]="addMode() === 'personal' ? 'bg-indigo-600 text-white shadow' : 'text-slate-500 hover:text-slate-700'"
            >{{ 'holiday.personal' | t }}</button>
            <button
              type="button"
              (click)="addMode.set('public')" [attr.aria-pressed]="addMode() === 'public'"
              class="hit-area px-2 py-0.5 rounded whitespace-nowrap transition-colors"
              [ngClass]="addMode() === 'public' ? 'bg-amber-500 text-amber-950 shadow' : 'text-slate-500 hover:text-slate-700'"
            >{{ 'holiday.public' | t }}</button>
            <button
              type="button"
              (click)="addMode.set('absence')" [attr.aria-pressed]="addMode() === 'absence'"
              [attr.title]="'holiday.absenceTooltip' | t"
              class="hit-area px-2 py-0.5 rounded whitespace-nowrap transition-colors"
              [ngClass]="addMode() === 'absence' ? 'bg-rose-500 text-white shadow' : 'text-slate-500 hover:text-slate-700'"
            >{{ 'holiday.absence' | t }}</button>
          </div>

          <!-- Preset loader -->
          @if (presets.length > 0) {
            <select appWriteAction
              [ngModel]="''"
              (ngModelChange)="onPresetChange($event)"
              class="text-xs border border-slate-200 rounded-md px-1.5 py-0.5 bg-white text-slate-600 hover:border-slate-300"
              [attr.title]="'holiday.presetTooltip' | t"
            >
              <option value="" disabled>{{ 'holiday.loadPreset' | t }}</option>
              @for (p of presets; track p.city + p.year) {
                <option [value]="p.city + '|' + p.year">{{ p.city }} {{ p.year }} ({{ p.count }})</option>
              }
            </select>
          }
        </div>
      </div>

      <!-- Year summary -->
      @if (balance(); as b) {
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 mb-2 px-2 py-1.5 bg-indigo-50 rounded-lg border border-indigo-100 shrink-0 text-xs">
          <!-- Remaining badge -->
          <div class="flex items-center gap-1 mr-1" [attr.title]="availableTitle(b)">
            <span class="text-xl font-extrabold font-mono leading-none tabular-nums"
              [ngClass]="b.available < 0 ? 'text-red-600' : 'text-indigo-600'">{{ fmtDays(b.available) }}</span>
            <span class="text-indigo-400 leading-none">{{ 'holiday.left' | t }}</span>
          </div>
          <div class="w-px h-5 bg-indigo-200"></div>
          <!-- Total -->
          <span class="text-slate-500" [attr.title]="totalTitle(b)">{{ 'holiday.total' | t }}</span>
          @if (editMode()) {
            <input
              type="number" min="0" step="0.5" [attr.aria-label]="'holiday.totalForYear' | t: { year: year() }"
              [(ngModel)]="editTotal"
              (keyup.enter)="saveEdit()"
              (keyup.escape)="cancelEdit()"
              class="w-10 px-1 py-0.5 border border-indigo-300 rounded text-slate-900 font-semibold text-center focus:ring-1 focus:ring-indigo-500"
              autofocus
            />
            <button [attr.aria-label]="'holiday.saveTitle' | t" (click)="saveEdit()" class="text-green-600 hover:text-green-700" [attr.title]="'holiday.saveTitle' | t">
              <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>
              </svg>
            </button>
            <button [attr.aria-label]="'holiday.cancelTitle' | t" (click)="cancelEdit()" class="text-red-500 hover:text-red-600" [attr.title]="'holiday.cancelTitle' | t">
              <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>
          } @else {
            <span class="font-semibold text-slate-700 tabular-nums" [attr.title]="totalTitle(b)">{{ fmtDays(b.total) }}</span>
            <button appWriteAction [attr.aria-label]="'holiday.editTotalYear' | t: { year: year() }" (click)="startEdit(b.total)" class="hit-area p-1 -m-1 text-slate-500 hover:text-indigo-500" [attr.title]="'holiday.editTotalYear' | t: { year: year() }">
              <svg aria-hidden="true" class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
              </svg>
            </button>
          }
          <div class="w-px h-5 bg-indigo-200"></div>
          <!-- Carried over from last year (until the end of February) -->
          @if (b.carryIn > 0) {
            <span class="flex items-center gap-1" [attr.title]="carryTitle(b)">
              <span class="text-slate-500">{{ 'holiday.carryFrom' | t: { year: year() - 1 } }}</span>
              <span class="font-semibold tabular-nums"
                [ngClass]="b.carryExpired ? 'text-slate-500 line-through' : 'text-emerald-700'">+{{ fmtDays(b.carryIn) }}</span>
              <span class="text-slate-500">
                {{ (b.carryExpired ? 'holiday.carryExpired' : 'holiday.carryUntil') | t: { date: shortDate(b.carryDeadline) } }}
              </span>
            </span>
            <div class="w-px h-5 bg-indigo-200"></div>
          }
          <!-- Personal used (counts toward quota) -->
          <span class="text-slate-500">{{ 'holiday.used' | t }}</span>
          <span class="font-semibold text-orange-700 min-w-[1.25rem] text-center">{{ personalCount() }}</span>
          <div class="w-px h-5 bg-indigo-200"></div>
          <!-- Public count (informational) -->
          <span class="text-slate-500">{{ 'holiday.publicLabel' | t }}</span>
          <span class="font-semibold text-amber-700 min-w-[1.25rem] text-center">{{ publicCount() }}</span>
          <div class="w-px h-5 bg-indigo-200"></div>
          <!-- Absences (do not consume the quota) -->
          <span class="text-slate-500" [attr.title]="'holiday.absencesHint' | t">{{ 'holiday.absencesLabel' | t }}</span>
          <span class="font-semibold text-rose-700 text-center tabular-nums">
            @if (absenceStats().days === 0 && absenceStats().hours === 0) {
              0
            } @else {
              @if (absenceStats().days > 0) { {{ 'holiday.daysShort' | t: { n: absenceStats().days } }} }
              @if (absenceStats().days > 0 && absenceStats().hours > 0) { · }
              @if (absenceStats().hours > 0) { {{ fmtHours(absenceStats().hours) }} }
            }
          </span>
        </div>
      }

      <!-- Absence editor -->
      @if (editingDate(); as date) {
        <div animate.leave="tt-leave" class="shrink-0 mb-2">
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
      <div class="flex-1 overflow-y-auto">
        <div appWriteAction class="flex flex-wrap gap-2 justify-center">
          @for (month of months(); track month.key) {
            <div class="month-cell">
              <!-- Month name -->
              <div class="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1 text-center">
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
                        [class]="cellClass(cell, month.weeks, wi, $index)"
                        [style.--off]="partialShare(cell.date)"
                        [attr.title]="cellTitle(cell.date)"
                        [attr.aria-label]="cellTitle(cell.date) ?? cell.date"
                        (click)="onCellClick(cell.date)"
                      >{{ cell.day }}</button>
                    } @else {
                      <div aria-hidden="true"></div>
                    }
                  }
                </div>
              }
            </div>
          }
        </div>
      </div>

      <!-- Legend -->
      <div class="shrink-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-2 mt-1 border-t border-slate-100 text-[11px] text-slate-500">
        <span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-sm bg-indigo-600"></i>{{ 'holiday.personal' | t }}</span>
        <span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-sm bg-amber-500"></i>{{ 'holiday.public' | t }}</span>
        <span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-sm bg-rose-500"></i>{{ 'holiday.absence' | t }}</span>
        <span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-sm tt-swatch-partial"></i>{{ 'absence.partial' | t }}</span>
      </div>
    </div>
  `,
})
export class CompactHolidayCalendarComponent implements OnInit {
  private holidayDatesService = inject(HolidayDatesService);
  private holidayService = inject(HolidayService);
  private absenceService = inject(AbsenceService);
  private settings = inject(SettingsService);
  private translation = inject(TranslationService);
  private destroyRef = inject(DestroyRef);
  private kindButtons = viewChild<ElementRef<HTMLButtonElement>>('kindBtn');

  readonly currentYear = new Date().getFullYear();
  readonly year = signal(this.currentYear);
  readonly today = (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; })();
  readonly kinds = ABSENCE_KINDS;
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

  ngOnInit(): void {
    this.presets = this.holidayDatesService.listPresets();
    this.holidayDatesService.store$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(store => {
      this.personalSet.set(new Set(store.personal));
      this.publicSet.set(new Set(store.public));
    });
    this.absenceService.byDate$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(m => this.absenceMap.set(m));
    this.holidayService.holidays$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(c => this.vacationConfig.set(c));
  }

  shiftYear(delta: number): void {
    this.year.update(y => y + delta);
    this.closeEditor();
  }

  goToCurrentYear(): void {
    if (this.year() !== this.currentYear) this.shiftYear(this.currentYear - this.year());
  }

  private cellType(cell: DayCell): CellType | null {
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

  cellClass(cell: DayCell, weeks: DayCell[][], wi: number, di: number): string {
    const baseCore = 'w-full aspect-square flex items-center justify-center text-[11px] select-none transition-colors';
    const editing = cell.date && cell.date === this.editingDate() ? ' tt-editing rounded-sm' : '';
    const type = this.cellType(cell);
    if (type) {
      // Solid blocks merge with solid neighbours; a partial day stays a tile.
      const solid = (c: DayCell | undefined) => {
        const t = c ? this.cellType(c) : null;
        return t !== null && t !== 'partial';
      };
      let corners = 'rounded-sm';
      if (type !== 'partial') {
        const week = weeks[wi];
        const left = di > 0 && solid(week[di - 1]);
        const right = di < week.length - 1 && solid(week[di + 1]);
        const up = wi > 0 && solid(weeks[wi - 1][di]);
        const down = wi < weeks.length - 1 && solid(weeks[wi + 1][di]);
        corners = [
          left || up ? '' : 'rounded-tl-sm',
          right || up ? '' : 'rounded-tr-sm',
          left || down ? '' : 'rounded-bl-sm',
          right || down ? '' : 'rounded-br-sm',
        ].join(' ');
      }
      const colors = {
        personal: 'bg-indigo-600 text-white font-semibold cursor-pointer hover:bg-indigo-700',
        public: 'bg-amber-500 text-amber-950 font-semibold cursor-pointer hover:bg-amber-600',
        absence: 'bg-rose-500 text-white font-semibold cursor-pointer hover:bg-rose-600',
        partial: 'tt-absence-partial font-semibold cursor-pointer',
      }[type];
      return `${baseCore} ${corners} ${colors}${editing}`.replace(/\s+/g, ' ').trim();
    }
    if (cell.date === this.today) {
      return `${baseCore} rounded-sm text-slate-600 cursor-pointer ring-2 ring-indigo-500 bg-indigo-50${editing}`;
    }
    const hover = this.addMode() === 'absence' ? 'hover:bg-rose-50' : 'hover:bg-indigo-50';
    if (cell.isWeekend) {
      return `${baseCore} rounded-sm text-slate-500 bg-slate-50/50 cursor-pointer ${hover}${editing}`;
    }
    return `${baseCore} rounded-sm text-slate-600 cursor-pointer ${hover}${editing}`;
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

  onCellClick(date: string): void {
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
    setTimeout(() => this.kindButtons()?.nativeElement.focus());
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
    this.holidayDatesService.loadPreset(city, year);
    // Show the year that was just loaded.
    const y = Number(year);
    if (Number.isFinite(y) && y !== this.year()) this.year.set(y);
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
