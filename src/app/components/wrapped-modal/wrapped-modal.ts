import {
  ChangeDetectionStrategy, Component, ElementRef, HostListener, Injector, afterNextRender,
  computed, inject, input, output, signal,
} from '@angular/core';
import { TranslatePipe, TranslationService, TranslationKey } from '../../i18n';
import { SettingsService } from '../../services/settings.service';
import { ModalA11yDirective } from '../../shared/modal-a11y.directive';
import { formatClockTime } from '../../utils/format';
import { ArchetypeId, YearWrapped } from '../../utils/wrapped';

type CardId = 'cover' | 'total' | 'months' | 'rhythm' | 'heat' | 'records' | 'balance' | 'off' | 'tasks' | 'archetype';

/**
 * Year summary as stories: one card at a time, tap right/left (or the arrow
 * keys) to move. Pointer navigation slides the cards (tt-slide-*) and lets
 * the content of the new card animate in; keyboard navigation is instant.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-wrapped-modal',
  standalone: true,
  imports: [TranslatePipe, ModalA11yDirective],
  template: `
    <div class="tt-backdrop fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center" (click)="close.emit()">
      <div appModal labelledBy="wrapped-title" class="tt-modal wr-shell outline-none"
           [class.wr-shell-dark]="card() === 'archetype'" (click)="$event.stopPropagation()">
        <h2 id="wrapped-title" class="sr-only">{{ 'wrapped.dialogTitle' | t: { year: data().year } }}</h2>
        <span class="sr-only" aria-live="polite">{{ 'wrapped.cardOf' | t: { n: index() + 1, total: cards().length } }}</span>

        <div class="wr-top">
          <div class="wr-progress" aria-hidden="true">
            @for (c of cards(); track c) {
              <span [class.on]="$index <= index()"></span>
            }
          </div>
          <button type="button" class="wr-close" (click)="close.emit()"
                  [attr.aria-label]="'common.close' | t" [attr.title]="'common.close' | t">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div class="wr-stage tt-slide-clip">
          @for (i of [index()]; track i) {
            <section class="wr-card" [class.wr-motion]="motion()"
                     [class.wr-cover]="cards()[i] === 'cover'" [class.wr-dark]="cards()[i] === 'archetype'"
                     [animate.enter]="slideDir() ? 'tt-slide-in-' + slideDir() : ''"
                     [animate.leave]="slideDir() ? 'tt-slide-out-' + slideDir() : ''">
              @switch (cards()[i]) {

                @case ('cover') {
                  <div class="wr-kicker">{{ 'wrapped.cover.kicker' | t }}</div>
                  <div class="wr-spacer"></div>
                  <div class="wr-year wr-big">{{ data().year }}</div>
                  <h3 class="wr-title wr-title-xl">{{ 'wrapped.cover.title' | t }}</h3>
                  <p class="wr-sub">{{ 'wrapped.cover.text' | t }}</p>
                  @if (data().anniversary; as a) {
                    <p class="wr-sub wr-mt">{{ (a.years === 1 ? 'wrapped.cover.anniversaryOne' : 'wrapped.cover.anniversary') | t: { years: a.years } }}</p>
                  }
                  <div class="wr-spacer"></div>
                  <p class="wr-muted">{{ 'wrapped.cover.until' | t: { date: date(data().until) } }}</p>
                  <p class="wr-muted">{{ 'wrapped.cover.hint' | t }}</p>
                }

                @case ('total') {
                  <div class="wr-kicker">{{ 'wrapped.total.kicker' | t }}</div>
                  <h3 class="wr-title">{{ 'wrapped.total.title' | t }}</h3>
                  <div class="wr-big">{{ num(data().hours) }} <small>{{ 'common.hoursShort' | t }}</small></div>
                  @if (equiv(); as e) {
                    <p class="wr-sub wr-mt">{{ 'wrapped.total.equiv' | t: e }}</p>
                  }
                  <div class="wr-spacer"></div>
                  <div class="wr-stats">
                    <div class="wr-stat"><b>{{ num(data().daysWorked) }}</b><span>{{ 'wrapped.total.daysWorked' | t }}</span></div>
                    <div class="wr-stat"><b>{{ dur(avgWorkday()) }}</b><span>{{ 'wrapped.total.avg' | t }}</span></div>
                    @if (data().firstEntry; as f) {
                      <div class="wr-stat"><b>{{ date(f.date) }}</b><span>{{ 'wrapped.total.first' | t: { time: clock(f.minutes) } }}</span></div>
                    }
                    <div class="wr-stat"><b>{{ num(data().entries) }}</b><span>{{ 'wrapped.total.entries' | t }}</span></div>
                  </div>
                  <p class="wr-muted wr-mt">
                    {{ 'wrapped.total.avgNote' | t: { days: data().workdaysWorked } }}
                    @if (data().offDaysWorked > 0) {
                      {{ 'wrapped.total.avgNoteOff' | t: { days: days(data().offDaysWorked) } }}
                    }
                  </p>
                }

                @case ('months') {
                  <div class="wr-kicker">{{ 'wrapped.months.kicker' | t }}</div>
                  <h3 class="wr-title">{{ 'wrapped.months.title' | t: { month: month(bestMonth(), 'long') } }}</h3>
                  <div class="wr-months">
                    @for (h of data().months; track $index) {
                      <div>
                        <i class="wr-bar" [class.max]="$index === bestMonth()" [class.min]="$index === quietMonth()"
                           [style.height.%]="h / maxMonth() * 100" [style.animation-delay.ms]="120 + $index * 30"
                           [attr.title]="month($index, 'long') + ': ' + dur(h)"></i>
                        <em>{{ month($index, 'narrow') }}</em>
                      </div>
                    }
                  </div>
                  <div class="wr-spacer"></div>
                  <div class="wr-row"><span>{{ 'wrapped.months.best' | t }}</span><b>{{ month(bestMonth(), 'long') }} · {{ num(data().months[bestMonth()]) }} {{ 'common.hoursShort' | t }}</b></div>
                  @if (quietMonth() !== null) {
                    <div class="wr-row"><span>{{ 'wrapped.months.quiet' | t }}</span><b>{{ month(quietMonth()!, 'long') }} · {{ num(data().months[quietMonth()!]) }} {{ 'common.hoursShort' | t }}</b></div>
                  }
                }

                @case ('rhythm') {
                  <div class="wr-kicker">{{ 'wrapped.rhythm.kicker' | t }}</div>
                  <h3 class="wr-title">{{ 'wrapped.rhythm.title' | t }}</h3>
                  <div class="wr-stats">
                    <div class="wr-stat"><b class="wr-big-stat">{{ clock(data().medianStart!) }}</b><span>{{ 'wrapped.rhythm.start' | t }}</span></div>
                    <div class="wr-stat"><b class="wr-big-stat">{{ clock(data().medianEnd!) }}</b><span>{{ 'wrapped.rhythm.end' | t }}</span></div>
                  </div>
                  @if (data().favoriteWeekday; as f) {
                    <p class="wr-sub wr-mt-lg">{{ 'wrapped.rhythm.favorite' | t: { day: weekday(f.day, 'long'), hours: dur(f.avgHours) } }}</p>
                  }
                  <div class="wr-spacer"></div>
                  @if (data().earliestStart; as m) {
                    <div class="wr-row"><span>{{ 'wrapped.rhythm.earliest' | t }}</span><b>{{ clock(m.minutes) }} · {{ date(m.date) }}</b></div>
                  }
                  @if (data().latestEnd; as m) {
                    <div class="wr-row"><span>{{ 'wrapped.rhythm.latest' | t }}</span><b>{{ clock(m.minutes) }} · {{ date(m.date) }}</b></div>
                  }
                  <div class="wr-row"><span>{{ 'wrapped.rhythm.intervals' | t }}</span><b>{{ 'wrapped.rhythm.intervalsValue' | t: { n: num(data().intervalsPerDay, 1) } }}</b></div>
                }

                @case ('heat') {
                  <div class="wr-kicker">{{ 'wrapped.heat.kicker' | t }}</div>
                  <h3 class="wr-title">{{ 'wrapped.heat.title' | t }}</h3>
                  <div class="wr-heat" [style.grid-template-columns]="'2.2em repeat(' + heat().hours.length + ', 1fr)'">
                    <div></div>
                    @for (h of heat().hours; track h) {
                      <div class="wr-heat-hr">{{ h % 3 === 0 ? h : '' }}</div>
                    }
                    @for (row of heat().rows; track row.day) {
                      <div class="wr-heat-lbl">{{ weekday(row.day, 'short') }}</div>
                      @for (lvl of row.levels; track $index) {
                        <div class="wr-heat-c" [attr.data-l]="lvl"></div>
                      }
                    }
                  </div>
                  <div class="wr-legend">
                    {{ 'wrapped.heat.less' | t }}
                    <span class="wr-heat-c" data-l="0"></span><span class="wr-heat-c" data-l="1"></span>
                    <span class="wr-heat-c" data-l="2"></span><span class="wr-heat-c" data-l="3"></span>
                    <span class="wr-heat-c" data-l="4"></span>
                    {{ 'wrapped.heat.more' | t }}
                  </div>
                  <div class="wr-spacer"></div>
                  @if (data().peak; as p) {
                    <p class="wr-sub">{{ 'wrapped.heat.peak' | t: { day: weekday(p.day, 'long'), from: clock(p.hour * 60), to: clock(p.hour * 60 + 60) } }}</p>
                  }
                  <p class="wr-muted">{{ 'wrapped.heat.note' | t }}</p>
                }

                @case ('records') {
                  <div class="wr-kicker">{{ 'wrapped.records.kicker' | t }}</div>
                  <h3 class="wr-title">{{ 'wrapped.records.title' | t }}</h3>
                  @if (data().streak; as s) {
                    <div class="wr-big wr-big-md">{{ s.days }} <small>{{ s.days === 1 ? ('wrapped.day' | t) : ('wrapped.days' | t) }}</small></div>
                    <p class="wr-sub wr-mt">{{ 'wrapped.records.streak' | t: { start: date(s.start), end: date(s.end) } }}</p>
                    <p class="wr-muted">{{ 'wrapped.records.streakNote' | t }}</p>
                  }
                  <div class="wr-spacer"></div>
                  @if (data().bestDay; as d) {
                    <div class="wr-row"><span>{{ 'wrapped.records.bestDay' | t }}</span><b>{{ dur(d.hours) }} · {{ date(d.date) }}</b></div>
                  }
                  @if (data().bestWeek; as w) {
                    <div class="wr-row"><span>{{ 'wrapped.records.bestWeek' | t }}</span><b>{{ dur(w.hours) }} · {{ range(w.start, w.end) }}</b></div>
                  }
                  @if (data().longestSession; as l) {
                    <div class="wr-row"><span>{{ 'wrapped.records.session' | t }}</span><b>{{ dur(l.hours) }}</b></div>
                  }
                }

                @case ('balance') {
                  <div class="wr-kicker">{{ 'wrapped.balance.kicker' | t }}</div>
                  <h3 class="wr-title">{{ 'wrapped.balance.title' | t }}</h3>
                  <div class="wr-bar2">
                    <div class="wr-bar2-lab"><span>{{ 'wrapped.balance.expected' | t }}</span><b>{{ num(data().balance.expected) }} {{ 'common.hoursShort' | t }}</b></div>
                    <div class="wr-track"><div class="wr-fill wr-fill-muted" [style.width.%]="data().balance.expected / balanceMax() * 100"></div></div>
                  </div>
                  <div class="wr-bar2">
                    <div class="wr-bar2-lab"><span>{{ 'wrapped.balance.worked' | t }}</span><b>{{ num(data().balance.worked) }} {{ 'common.hoursShort' | t }}</b></div>
                    <div class="wr-track"><div class="wr-fill" [style.width.%]="data().balance.worked / balanceMax() * 100"></div></div>
                  </div>
                  <div class="wr-big wr-big-sm">{{ balanceLabel() }} <small>{{ 'common.hoursShort' | t }}</small></div>
                  <p class="wr-sub">{{ 'wrapped.balance.label' | t }}</p>
                  <div class="wr-spacer"></div>
                  @if (data().balance.weeks > 0) {
                    <div class="wr-row"><span>{{ 'wrapped.balance.weeks' | t }}</span><b>{{ 'wrapped.balance.weeksValue' | t: { n: data().balance.weeksOnTarget, total: data().balance.weeks, pct: weeksPct() } }}</b></div>
                  }
                  <div class="wr-row"><span>{{ 'wrapped.balance.offDays' | t }}</span><b>{{ data().offDaysWorked }} · {{ dur(data().offDaysHours) }}</b></div>
                  <p class="wr-muted wr-mt">
                    {{ (balanceFromFirstEntry() ? 'wrapped.balance.howFirst' : 'wrapped.balance.howYear') | t: { hours: dur(data().workdayHours), since: date(data().balance.since), until: date(data().until) } }}
                    {{ 'wrapped.balance.note' | t }}
                  </p>
                }

                @case ('off') {
                  <div class="wr-kicker">{{ 'wrapped.off.kicker' | t }}</div>
                  <h3 class="wr-title">{{ 'wrapped.off.title' | t }}</h3>
                  <div class="wr-big wr-big-md">{{ num(data().vacation.used, 1) }} <small>{{ 'wrapped.off.of' | t: { n: num(data().vacation.allowance, 1) } }}</small></div>
                  <p class="wr-sub wr-mt">{{ 'wrapped.off.text' | t }}</p>
                  <div class="wr-spacer"></div>
                  @if (data().vacation.topMonth; as m) {
                    <div class="wr-row"><span>{{ 'wrapped.off.topMonth' | t }}</span><b>{{ month(m.month, 'long') }} · {{ days(m.days) }}</b></div>
                  }
                  @if (data().vacation.longestBreak; as b) {
                    <div class="wr-row"><span>{{ 'wrapped.off.longest' | t }}</span><b>{{ days(b.days) }} · {{ range(b.start, b.end) }}</b></div>
                  }
                  <div class="wr-row"><span>{{ 'wrapped.off.public' | t }}</span><b>{{ data().vacation.publicOnWorkdays }}</b></div>
                  @if (data().vacation.left > 0) {
                    <div class="wr-row"><span>{{ 'wrapped.off.left' | t: { year: data().year + 1 } }}</span><b>{{ 'wrapped.off.leftValue' | t: { days: days(data().vacation.left), date: date(data().vacation.carryDeadline) } }}</b></div>
                  }
                  @if (data().absences.days > 0) {
                    <div class="wr-note">{{ 'wrapped.off.absences' | t: { days: days(data().absences.days) } }}</div>
                  }
                }

                @case ('tasks') {
                  <div class="wr-kicker">{{ 'wrapped.tasks.kicker' | t }}</div>
                  <h3 class="wr-title">{{ 'wrapped.tasks.title' | t }}</h3>
                  @for (task of data().tasks.top; track $index) {
                    <div class="wr-task">
                      <div class="wr-task-lab">
                        <span class="wr-task-name">{{ task.title }}@if (task.isNew) {<span class="wr-tag">{{ 'wrapped.tasks.new' | t }}</span>}</span>
                        <b>{{ num(task.hours) }} {{ 'common.hoursShort' | t }}</b>
                      </div>
                      <div class="wr-track wr-track-thin"><div class="wr-fill" [style.width.%]="task.hours / data().tasks.top[0].hours * 100"></div></div>
                    </div>
                  }
                  <div class="wr-spacer"></div>
                  <div class="wr-row"><span>{{ 'wrapped.tasks.titled' | t }}</span><b>{{ num(data().tasks.titledShare * 100) }} %</b></div>
                  @if (data().devices; as d) {
                    <div class="wr-row"><span>{{ 'wrapped.tasks.devices' | t }}</span><b class="wr-wrap">{{ 'wrapped.tasks.devicesValue' | t: { n: d.count, name: d.top } }}</b></div>
                  }
                }

                @case ('archetype') {
                  <div class="wr-kicker">{{ 'wrapped.arch.kicker' | t }}</div>
                  <svg class="wr-icon wr-big" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    @switch (data().archetype) {
                      @case ('earlyBird') { <path d="M12 34a12 12 0 0 1 24 0"/><path d="M4 34h40"/><path d="M24 10v6M11 17l4 4M37 17l-4 4M4 27h4M40 27h4"/> }
                      @case ('nightOwl') { <path d="M28 7a17 17 0 1 0 13 27A14 14 0 0 1 28 7z"/><path d="M38 8v6M35 11h6"/> }
                      @case ('metronome') { <path d="M16 42l5-34h6l5 34z"/><path d="M24 31l10-17"/><path d="M13 42h22"/> }
                      @case ('marathoner') { <path d="M12 43V6"/><path d="M12 8h24l-6 8 6 8H12"/> }
                      @case ('juggler') { <circle cx="13" cy="28" r="5"/><circle cx="35" cy="28" r="5"/><circle cx="24" cy="12" r="5"/><path d="M8 41c5-3 27-3 32 0"/> }
                      @case ('balanced') { <path d="M24 8v32M14 40h20M8 14h32"/><path d="M8 14 3 26h10zM40 14l-5 12h10z"/> }
                      @case ('explorer') { <circle cx="24" cy="24" r="18"/><path d="m31 17-4 10-10 4 4-10z"/> }
                      @default { <path d="M5 41h10v-9h10v-9h10v-9h8"/> }
                    }
                  </svg>
                  <h3 class="wr-title wr-title-xl">{{ archetypeKey('name') | t }}</h3>
                  <p class="wr-sub">{{ archetypeKey('text') | t: archetypeParams() }}</p>
                  <div class="wr-traits">
                    @for (trait of traits(); track trait) {
                      <span>{{ trait }}</span>
                    }
                  </div>
                  <div class="wr-spacer"></div>
                  <div class="wr-actions">
                    <button type="button" class="wr-btn wr-btn-ghost" (click)="restart()">{{ 'wrapped.again' | t }}</button>
                    <button type="button" class="wr-btn wr-btn-primary" (click)="close.emit()">{{ 'common.close' | t }}</button>
                  </div>
                }
              }
            </section>
          }

          <button type="button" class="wr-tap wr-tap-prev" (click)="prev()" [disabled]="index() === 0"
                  [attr.aria-label]="'wrapped.prev' | t">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <button type="button" class="wr-tap wr-tap-next" (click)="next()" [disabled]="isLast()"
                  [attr.aria-label]="'wrapped.next' | t">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
          </button>
        </div>
      </div>
    </div>
  `,
})
export class WrappedModalComponent {
  readonly data = input.required<YearWrapped>();
  readonly close = output<void>();

  private i18n = inject(TranslationService);
  private settings = inject(SettingsService);
  private injector = inject(Injector);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly index = signal(0);
  /** Set only for the render a pointer navigation causes (see dashboard.ts). */
  protected slideDir = signal<'next' | 'prev' | null>(null);
  /** Whether the content of the shown card animates in (off after keyboard navigation). */
  protected motion = signal(true);

  readonly cards = computed<CardId[]>(() => {
    const d = this.data();
    const cards: CardId[] = ['cover', 'total', 'months'];
    if (d.medianStart !== null && d.medianEnd !== null) cards.push('rhythm');
    if (d.peak) cards.push('heat');
    if (d.bestDay) cards.push('records');
    cards.push('balance', 'off');
    if (d.tasks.titledShare >= 0.2 && d.tasks.top.length) cards.push('tasks');
    cards.push('archetype');
    return cards;
  });
  readonly card = computed(() => this.cards()[this.index()]);
  readonly isLast = computed(() => this.index() === this.cards().length - 1);

  readonly maxMonth = computed(() => Math.max(...this.data().months, 0.01));
  readonly bestMonth = computed(() => this.data().months.indexOf(Math.max(...this.data().months)));
  /** Quietest month among those fully covered by the data. */
  readonly quietMonth = computed<number | null>(() => {
    const d = this.data();
    const [y, m, day] = d.until.split('-').map(Number);
    const lastFull = day === new Date(y, m, 0).getDate() ? m - 1 : m - 2;
    let best: number | null = null;
    for (let i = 0; i <= lastFull; i++) {
      if (i !== this.bestMonth() && (best === null || d.months[i] < d.months[best])) best = i;
    }
    return best;
  });

  readonly equiv = computed(() => {
    const d = this.data();
    if (d.workdayHours <= 0 || d.weeklyTargetHours <= 0) return null;
    return {
      days: this.num(d.hours / d.workdayHours),
      hours: this.num(d.workdayHours, 1),
      weeks: this.num(d.hours / d.weeklyTargetHours),
      weekly: this.num(d.weeklyTargetHours, 1),
    };
  });

  readonly heat = computed(() => {
    const d = this.data();
    let first = 6, last = 21;
    d.heatmap.forEach(row => row.forEach((v, h) => {
      if (v > 0.5) { first = Math.min(first, h); last = Math.max(last, h); }
    }));
    const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    const max = Math.max(...d.heatmap.flat(), 0.01);
    const level = (v: number) => {
      const r = v / max;
      return r < 0.04 ? 0 : r < 0.3 ? 1 : r < 0.55 ? 2 : r < 0.85 ? 3 : 4;
    };
    const firstDay = this.settings.firstDayOfWeek();
    const rows = Array.from({ length: 7 }, (_, i) => {
      const day = (firstDay + i) % 7;
      return { day, levels: hours.map(h => level(d.heatmap[day][h])) };
    });
    return { hours, rows };
  });

  /** Average over the workdays worked: weekend and holiday sessions add to the balance, not to this. */
  readonly avgWorkday = computed(() => {
    const d = this.data();
    return d.workdaysWorked ? d.workdaysHours / d.workdaysWorked : 0;
  });
  readonly balanceFromFirstEntry = computed(() => this.data().balance.since > `${this.data().year}-01-01`);

  readonly balanceMax = computed(() => Math.max(this.data().balance.expected, this.data().balance.worked, 0.01));
  readonly balanceLabel = computed(() => {
    const diff = this.data().balance.worked - this.data().balance.expected;
    const abs = Math.abs(diff);
    const sign = diff > 0.05 ? '+' : diff < -0.05 ? '−' : '';
    return sign + this.num(abs, abs < 10 ? 1 : 0);
  });
  readonly weeksPct = computed(() => {
    const b = this.data().balance;
    return b.weeks ? Math.round((b.weeksOnTarget / b.weeks) * 100) : 0;
  });

  readonly archetypeParams = computed((): Record<string, string | number> => {
    const d = this.data();
    switch (d.archetype) {
      case 'earlyBird': return { start: this.clock(d.medianStart ?? 0) };
      case 'nightOwl': return { end: this.clock(d.medianEnd ?? 0) };
      case 'marathoner': return { hours: this.dur(d.entries ? d.hours / d.entries : 0) };
      case 'juggler': return { n: this.num(d.intervalsPerDay, 1) };
      case 'balanced': return { pct: this.weeksPct() };
      case 'explorer': return { n: d.tasks.over5h };
      default: return { days: this.num(d.daysWorked) };
    }
  });

  readonly traits = computed(() => {
    const d = this.data();
    const out: string[] = [];
    if (d.streak && d.streak.days >= 5) out.push(this.i18n.t('wrapped.trait.streak', { n: d.streak.days }));
    if (d.favoriteWeekday) out.push(this.i18n.t('wrapped.trait.weekday', { day: this.capitalize(this.weekday(d.favoriteWeekday.day, 'long')) }));
    out.push(this.i18n.t('wrapped.trait.month', { month: this.month(this.bestMonth(), 'long') }));
    return out;
  });

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') { e.preventDefault(); this.close.emit(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); this.go(this.index() + 1, null); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); this.go(this.index() - 1, null); }
  }

  next(): void { this.go(this.index() + 1, 'next'); }
  prev(): void { this.go(this.index() - 1, 'prev'); }
  restart(): void { this.go(0, 'prev'); }

  private go(i: number, dir: 'next' | 'prev' | null): void {
    if (i < 0 || i >= this.cards().length || i === this.index()) return;
    // A tap during a slide is dropped: Angular removes the leaving card on
    // animationend, and a second slide on top would make it jump.
    if (this.sliding()) return;
    this.motion.set(dir !== null);
    this.slideDir.set(dir);
    this.index.set(i);
    afterNextRender(() => this.slideDir.set(null), { injector: this.injector });
  }

  private sliding(): boolean {
    return this.host.nativeElement.getAnimations({ subtree: true }).some(a =>
      a instanceof CSSAnimation && a.animationName.startsWith('tt-slide-') && a.playState === 'running');
  }

  // --- Formatting (language and 12h/24h are read live) ----------------------

  archetypeKey(part: 'name' | 'text'): TranslationKey {
    return `wrapped.arch.${this.data().archetype as ArchetypeId}.${part}` as TranslationKey;
  }

  num(n: number, digits = 0): string {
    return new Intl.NumberFormat(this.i18n.language(), { maximumFractionDigits: digits, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions).format(n);
  }

  dur(hours: number): string {
    const total = Math.round(hours * 60);
    const h = Math.floor(total / 60);
    const m = total % 60;
    const hs = this.i18n.t('common.hoursShort');
    const ms = this.i18n.t('common.minutesShort');
    if (h === 0) return `${m} ${ms}`;
    return m === 0 ? `${this.num(h)} ${hs}` : `${this.num(h)} ${hs} ${m} ${ms}`;
  }

  days(n: number): string {
    return n === 1 ? `1 ${this.i18n.t('wrapped.day')}` : `${this.num(n, 1)} ${this.i18n.t('wrapped.days')}`;
  }

  clock(minutes: number): string {
    const d = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
    return formatClockTime(d, this.settings.timeFormat());
  }

  date(key: string): string {
    return new Intl.DateTimeFormat(this.i18n.language(), { day: 'numeric', month: 'short' })
      .format(new Date(key + 'T00:00:00'));
  }

  range(start: string, end: string): string {
    return `${this.date(start)} – ${this.date(end)}`;
  }

  month(i: number, style: 'long' | 'narrow'): string {
    return new Intl.DateTimeFormat(this.i18n.language(), { month: style }).format(new Date(2000, i, 1));
  }

  /** 0 = Sunday. 7 Jan 2024 was a Sunday. */
  weekday(day: number, style: 'long' | 'short'): string {
    return new Intl.DateTimeFormat(this.i18n.language(), { weekday: style }).format(new Date(2024, 0, 7 + day));
  }

  private capitalize(s: string): string {
    return s.charAt(0).toLocaleUpperCase(this.i18n.language()) + s.slice(1);
  }
}
