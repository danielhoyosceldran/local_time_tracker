// src/app/pages/dashboard/dashboard.ts
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';

import { CompactTimerComponent } from '../../components/compact-timer/compact-timer';
import { QuickIntervalInputComponent } from '../../components/quick-interval-input/quick-interval-input';
import { DailySummaryComponent } from '../../components/daily-summary/daily-summary';
import { WeeklySummaryComponent } from '../../components/weekly-summary/weekly-summary';
import { CompactHolidayCalendarComponent } from '../../components/compact-holiday-calendar/compact-holiday-calendar';
import { MonthlyChartComponent } from '../../components/monthly-chart/monthly-chart';
import { DashboardNavComponent } from '../../components/dashboard-nav/dashboard-nav';
import { PomodoroTimerComponent } from '../../components/pomodoro-timer/pomodoro-timer';
import { ReminderNotificationComponent } from '../../components/reminder-notification/reminder-notification';
import { IntervalsViewComponent } from '../../components/intervals-view/intervals-view';
import { CompanyTenureComponent } from '../../components/company-tenure/company-tenure';
import { ViewStateService } from '../../services/view-state.service';
import { EnterMotionDirective } from '../../shared/enter-motion.directive';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { KeyboardShortcutsComponent } from '../../components/keyboard-shortcuts/keyboard-shortcuts';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CompactTimerComponent,
    QuickIntervalInputComponent,
    DailySummaryComponent,
    WeeklySummaryComponent,
    CompactHolidayCalendarComponent,
    MonthlyChartComponent,
    DashboardNavComponent,
    PomodoroTimerComponent,
    ReminderNotificationComponent,
    IntervalsViewComponent,
    CompanyTenureComponent,
    EnterMotionDirective,
    TranslatePipe,
    KeyboardShortcutsComponent,
  ],
  template: `
    <div class="min-h-screen xl:h-screen bg-slate-100 xl:overflow-hidden p-4">
      <div class="xl:h-full xl:overflow-hidden">
        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 xl:h-full xl:grid-rows-[2rem_1fr_1fr_1fr_1fr]">

          <!-- Nav: full width at every breakpoint -->
          <div class="col-span-1 sm:col-span-2 md:col-span-3 lg:col-span-4 xl:col-span-5 min-h-[2.5rem] xl:min-h-0 xl:h-full">
            <app-dashboard-nav />
          </div>

          <!-- Timer / Quick-interval (toggle) -->
          <div #timerTile class="tile tt-slide-clip min-h-[280px] xl:min-h-0 xl:h-full xl:row-span-2 xl:col-start-2 xl:row-start-2 relative"
               [class.tile--active]="viewState.mobileView() === 'timer'">
            <button
              (click)="toggleTimerPanel()"
              class="absolute top-2 right-2 z-10 p-2.5 sm:p-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 transition-colors"
              [title]="(showTimer() ? 'dashboard.switchToInterval' : 'dashboard.switchToTimer') | t"
              [attr.aria-label]="(showTimer() ? 'dashboard.switchToInterval' : 'dashboard.switchToTimer') | t"
            >
              @if (showTimer()) {
                <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                </svg>
              } @else {
                <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
                </svg>
              }
            </button>
            @if (showTimer()) {
              <app-compact-timer class="block h-full"
                [animate.enter]="slideDir() ? 'tt-slide-in-' + slideDir() : ''"
                [animate.leave]="slideDir() ? 'tt-slide-out-' + slideDir() : ''" />
            } @else {
              <app-quick-interval-input class="block h-full"
                [animate.enter]="slideDir() ? 'tt-slide-in-' + slideDir() : ''"
                [animate.leave]="slideDir() ? 'tt-slide-out-' + slideDir() : ''" />
            }
          </div>

          <!-- Daily Summary -->
          <div class="tile min-h-[280px] xl:min-h-0 xl:h-full xl:row-span-2 xl:col-start-4 xl:row-start-2"
               [class.tile--active]="viewState.mobileView() === 'daily'">
            <app-daily-summary />
          </div>

          <!-- Calendar / Intervals (tabs in nav). From sm up it shares a grid row
               with other tiles: a fixed height makes it scroll inside instead
               of stretching the whole row to the full year. -->
          <div class="tile min-h-[320px] sm:h-[28rem] xl:min-h-0 xl:h-full xl:row-span-4 xl:col-start-1 xl:row-start-2"
               [class.tile--active]="viewState.mobileView() === 'calendar' || viewState.mobileView() === 'intervals'"
               [class.tile--year]="viewState.activeTab() === 'calendar'">
            @if (viewState.activeTab() === 'calendar') {
              <app-compact-holiday-calendar appEnter class="block h-full" />
            } @else {
              <app-intervals-view appEnter class="block h-full" />
            }
          </div>

          <!-- Weekly Summary -->
          <div class="tile min-h-[280px] xl:min-h-0 xl:h-full xl:row-span-2 xl:col-start-5 xl:row-start-2"
               [class.tile--active]="viewState.mobileView() === 'weekly'">
            <app-weekly-summary />
          </div>

          <!-- Pomodoro -->
          <div class="tile min-h-[280px] xl:min-h-0 xl:h-full xl:row-span-2 xl:col-start-3 xl:row-start-2"
               [class.tile--active]="viewState.mobileView() === 'pomodoro'">
            <app-pomodoro-timer />
          </div>

          <!-- Monthly Chart: wide -->
          <div class="tile col-span-1 sm:col-span-2 md:col-span-3 lg:col-span-4 min-h-[300px] xl:min-h-0 xl:h-full xl:col-span-4 xl:col-start-2 xl:row-start-4"
               [class.tile--active]="viewState.mobileView() === 'chart'">
            @defer (on idle) {
              <app-monthly-chart />
            }
          </div>

          <!-- Reminder -->
          <div class="tile min-h-[200px] xl:min-h-0 xl:h-full xl:col-start-2 xl:row-start-5"
               [class.tile--active]="viewState.mobileView() === 'reminder'">
            <app-reminder-notification />
          </div>

          <!-- Company tenure -->
          <div class="tile min-h-[200px] xl:min-h-0 xl:h-full xl:col-start-3 xl:row-start-5"
               [class.tile--active]="viewState.mobileView() === 'tenure'">
            <app-company-tenure />
          </div>

        </div>
      </div>
    </div>
    <app-keyboard-shortcuts />
  `,
  styles: [`
    /* Móvil: solo el panel activo, a pantalla completa. Escritorio intacto. */
    @media (max-width: 639.98px) {
      .tile { display: none; }
      /* Switching view from the menu: the new panel fades in rather than
         replacing the old one in a single frame. */
      .tile.tile--active {
        display: block;
        min-height: calc(100dvh - 6rem);
        animation: tile-in 150ms var(--ease-out);
      }
      /* The year calendar scrolls inside its card, as on wider screens, so the
         balance and the day type stay in reach. */
      .tile.tile--active.tile--year {
        height: calc(100dvh - 6rem);
        min-height: 36rem;
      }
    }
    @keyframes tile-in { from { opacity: 0; } }
  `]
})
export class DashboardComponent {
  viewState = inject(ViewStateService);
  showTimer = computed(() => this.viewState.timerPanel() === 'timer');

  private injector = inject(Injector);
  /**
   * Direction of the slide, set only for the render a click on the toggle
   * causes. Keyboard shortcuts also switch the panel, and those stay instant.
   */
  protected slideDir = signal<'next' | 'prev' | null>(null);
  private timerTile = viewChild.required<ElementRef<HTMLElement>>('timerTile');
  /** A click arrived during a slide and runs when it ends. */
  private toggleQueued = false;

  toggleTimerPanel(): void {
    const sliding = this.slideAnimations();
    if (sliding.length) {
      // A click during a slide waits for it: reversing mid-flight would make
      // the half-moved face jump. It waits for the animations themselves, not
      // a timer, so a slow frame never lets it cut in early (Angular would
      // drop the faces still moving). A second waiting click cancels the first.
      this.toggleQueued = !this.toggleQueued;
      if (this.toggleQueued) {
        Promise.allSettled(sliding.map(a => a.finished)).then(() =>
          // One frame more: Angular removes the leaving face on animationend.
          requestAnimationFrame(() => {
            if (!this.toggleQueued) return;
            this.toggleQueued = false;
            this.toggleTimerPanel();
          }),
        );
      }
      return;
    }
    const toInterval = this.viewState.timerPanel() === 'timer';
    this.slideDir.set(toInterval ? 'next' : 'prev');
    this.viewState.timerPanel.set(toInterval ? 'interval' : 'timer');
    afterNextRender(() => this.slideDir.set(null), { injector: this.injector });
  }

  /** The slide animations still running on the timer tile's faces. */
  private slideAnimations(): Animation[] {
    return this.timerTile().nativeElement.getAnimations({ subtree: true }).filter(a =>
      a instanceof CSSAnimation && a.animationName.startsWith('tt-slide-') && a.playState === 'running');
  }
}
