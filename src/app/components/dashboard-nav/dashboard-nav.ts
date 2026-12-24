import { ChangeDetectionStrategy, Component, effect, inject, OnInit, signal } from '@angular/core';
import { ReleaseNote, ReleaseNotesService } from '../../services/release-notes';
import { ReleaseNotesPanelComponent } from '../release-notes-panel/release-notes-panel';
import { ReleaseNotesModalComponent } from '../release-notes-modal/release-notes-modal';
import { SettingsModalComponent } from '../settings-modal/settings-modal';
import { ViewStateService, LeftPanelTab } from '../../services/view-state.service';
import { MobileNavMenuComponent } from '../mobile-nav-menu/mobile-nav-menu';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { WrappedService } from '../../services/wrapped.service';
import { WrappedModalComponent } from '../wrapped-modal/wrapped-modal';
import { modalEnter, modalLeave } from '../../shared/modal-motion';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-dashboard-nav',
  standalone: true,
  imports: [ReleaseNotesPanelComponent, ReleaseNotesModalComponent, SettingsModalComponent, MobileNavMenuComponent, WrappedModalComponent, TranslatePipe],
  template: `
    <div class="nav-grid h-full grid grid-cols-5 gap-4">
      <!-- Left section: col-1, aligned with holiday calendar -->
      <div class="nav-tabs col-span-1 bg-white/80 backdrop-blur-xl rounded-2xl shadow-sm shadow-slate-200/50 border border-white flex items-center px-2 gap-1">
        <button
          (click)="setTab('calendar')"
          [class]="tabClass('calendar')"
        >
          {{ 'nav.calendar' | t }}
        </button>
        <button
          (click)="setTab('intervals')"
          [class]="tabClass('intervals')"
        >
          {{ 'nav.intervals' | t }}
        </button>
      </div>

      <!-- Right section: cols 2-5 -->
      <div class="col-span-4 bg-white/80 backdrop-blur-xl rounded-2xl shadow-sm shadow-slate-200/50 border border-white flex items-center px-4 gap-3">

        <!-- Menu button (mobile only) -->
        <button
          (click)="toggleMobileMenu()"
          class="nav-burger"
          [attr.title]="'nav.menu' | t"
          [attr.aria-label]="'nav.menu' | t"
        >
          <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>
          </svg>
        </button>

        <!-- Settings button -->
        <button [attr.aria-label]="'nav.settings' | t"
          (click)="toggleSettings()"
          class="flex items-center p-2 -m-2 text-slate-500 hover:text-slate-800 transition-colors"
          [attr.title]="'nav.settings' | t"
        >
          <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="3"/>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
          </svg>
        </button>

        <!-- Keyboard shortcuts (desktop: there is no keyboard on a phone) -->
        <button [attr.aria-label]="'shortcuts.title' | t"
          (click)="viewState.shortcutsOpen.set(true)"
          class="nav-label flex items-center p-2 -m-2 text-slate-500 hover:text-slate-800 transition-colors"
          [attr.title]="('shortcuts.title' | t) + ' (?)'"
        >
          <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="6" width="20" height="12" rx="2"/>
            <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>
          </svg>
        </button>

        <div class="ml-auto flex items-center gap-3">

        <a
          href="https://github.com/danielhoyosceldran/local_time_tracker"
          target="_blank"
          rel="noopener noreferrer"
          class="nav-github flex items-center gap-2 text-slate-500 hover:text-slate-800 transition-colors text-sm"
        >
          <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/>
          </svg>
          danielhoyosceldran/local_time_tracker
        </a>

        <!-- Year summary (WRAPPED_START_DAY Dec – 10 Jan) -->
        @if (wrapped.data(); as w) {
          <button
            type="button"
            (click)="wrapped.show()"
            class="flex items-center gap-1.5 text-orange-600 hover:text-orange-700 transition-colors text-sm font-medium"
            [attr.title]="'wrapped.navTitle' | t: { year: w.year }"
            [attr.aria-label]="'wrapped.navTitle' | t: { year: w.year }"
          >
            <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="8" width="18" height="4" rx="1"/>
              <path d="M12 8v13"/>
              <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/>
              <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/>
            </svg>
            <span class="nav-label">{{ 'wrapped.navButton' | t: { year: w.year } }}</span>
          </button>
        }

        <!-- What's new button -->
        <button
          (click)="togglePanel()"
          class="relative flex items-center gap-1.5 text-slate-500 hover:text-slate-800 transition-colors text-sm"
        >
          <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
            <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
          </svg>
          <span class="nav-label">{{ 'nav.whatsNew' | t }}</span>
          @if (svc.hasUnread()) {
            <span class="absolute -top-1 -right-1 w-2 h-2 bg-indigo-500 rounded-full"></span>
          }
        </button>

        </div>
      </div>
    </div>

    @if (panelOpen()) {
      @defer (on immediate) {
        <app-release-notes-panel animate.leave="tt-leave" [releases]="svc.releases()" (close)="closePanel()" />
      }
    }
    @if (modalOpen()) {
      @defer (on immediate) {
        <app-release-notes-modal (animate.enter)="modalEnter($event)" (animate.leave)="modalLeave($event)" [releases]="modalReleases()" (close)="closeModal()" />
      }
    }
    @if (wrapped.open() && wrapped.data(); as w) {
      @defer (on immediate) {
        <app-wrapped-modal (animate.enter)="modalEnter($event)" (animate.leave)="modalLeave($event)" [data]="w" (close)="wrapped.close()" />
      }
    }
    @if (settingsOpen()) {
      @defer (on immediate) {
        <app-settings-modal (animate.enter)="modalEnter($event)" (animate.leave)="modalLeave($event)" (close)="closeSettings()" />
      }
    }
    @if (mobileMenuOpen()) {
      <app-mobile-nav-menu animate.leave="leaving" (close)="closeMobileMenu()" />
    }
  `,
  styles: [`
    /* Hamburguesa solo en móvil; resto de la navbar intacto en escritorio. */
    .nav-burger { display: none; }
    .nav-burger svg { width: 1.375rem; height: 1.375rem; }
    @media (max-width: 639.98px) {
      .nav-grid { grid-template-columns: 1fr; }
      .nav-tabs,
      .nav-github,
      .nav-label { display: none; }
      .nav-burger {
        display: inline-flex;
        align-items: center;
        color: var(--tt-text-muted);
        transition: color 0.15s;
      }
      .nav-burger:hover { color: var(--tt-text); }
    }
  `],
})
export class DashboardNavComponent implements OnInit {
  protected readonly modalEnter = modalEnter;
  protected readonly modalLeave = modalLeave;
  svc = inject(ReleaseNotesService);
  viewState = inject(ViewStateService);
  wrapped = inject(WrappedService);
  panelOpen = signal(false);
  settingsOpen = this.viewState.settingsOpen;
  mobileMenuOpen = signal(false);
  modalOpen = signal(false);
  modalReleases = signal<ReleaseNote[]>([]);
  private modalShown = false;

  constructor() {
    effect(() => {
      const unread = this.svc.unreadReleases();
      // The year summary goes first: wait while it may open, and while it is open.
      if (this.wrapped.deciding() || this.wrapped.open()) return;
      if (!this.modalShown && unread.length > 0) {
        this.modalShown = true;
        this.modalReleases.set(unread);
        this.modalOpen.set(true);
      }
    });
  }

  closeModal(): void {
    this.modalOpen.set(false);
    this.svc.markAllRead();
  }

  setTab(tab: LeftPanelTab): void {
    this.viewState.setTab(tab);
  }

  tabClass(tab: LeftPanelTab): string {
    const base = 'flex-1 px-2 py-1 text-xs font-medium rounded-lg transition-colors';
    return this.viewState.activeTab() === tab
      ? `${base} bg-indigo-100 text-indigo-700`
      : `${base} text-slate-500 hover:text-slate-800 hover:bg-slate-100`;
  }

  toggleSettings(): void {
    this.settingsOpen.update(v => !v);
  }

  closeSettings(): void {
    this.settingsOpen.set(false);
  }

  toggleMobileMenu(): void {
    this.mobileMenuOpen.update(v => !v);
  }

  closeMobileMenu(): void {
    this.mobileMenuOpen.set(false);
  }

  ngOnInit(): void {
    this.svc.load();
  }

  togglePanel(): void {
    this.panelOpen.update(v => !v);
    if (this.panelOpen()) this.svc.markAllRead();
  }

  closePanel(): void {
    this.panelOpen.set(false);
  }
}
