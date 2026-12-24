import { ChangeDetectionStrategy, Component, HostListener, inject } from '@angular/core';
import { TimeEntryService } from '../../services/time-entry';
import { ViewStateService } from '../../services/view-state.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n';
import { ModalA11yDirective } from '../../shared/modal-a11y.directive';
import { modalEnter, modalLeave } from '../../shared/modal-motion';

/** Keys shown in the cheat sheet, in order. Labels are translation keys. */
const SHORTCUTS: { keys: string[]; labelKey: TranslationKey }[] = [
  { keys: ['Space', 'S'], labelKey: 'shortcuts.toggleTimer' },
  { keys: ['N'], labelKey: 'shortcuts.newInterval' },
  { keys: [','], labelKey: 'shortcuts.settings' },
  { keys: ['?'], labelKey: 'shortcuts.help' },
  { keys: ['Esc'], labelKey: 'shortcuts.close' },
];

/** Elements that take typing: keys pressed there are text, never shortcuts. */
function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return !!target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
}

/** Space already "clicks" a focused button or link: leave it alone there. */
function isActivatable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && !!target.closest('button, a[href], [role="button"], summary');
}

/**
 * Global keyboard shortcuts for the dashboard, and the "?" cheat sheet.
 *
 *   Space / S  start or stop the timer (resumes after a lunch break)
 *   N          add an interval by hand
 *   ,          settings
 *   ?          this list
 *
 * Shortcuts never fire while typing, with a modifier held, on key repeat or
 * while another dialog is open. Writes still go through the services, so a
 * read-only instance shows its usual banner instead of changing anything.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-keyboard-shortcuts',
  standalone: true,
  imports: [TranslatePipe, ModalA11yDirective],
  template: `
    @if (view.shortcutsOpen()) {
      <div
        (animate.enter)="modalEnter($event)"
        (animate.leave)="modalLeave($event)"
        class="tt-backdrop fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        (click)="close()"
      >
        <div
          appModal
          labelledBy="shortcuts-title"
          class="tt-modal bg-white/95 backdrop-blur-xl rounded-2xl shadow-xl border border-slate-200/60 w-[min(94vw,380px)] flex flex-col overflow-hidden outline-none"
          (click)="$event.stopPropagation()"
        >
          <div class="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
            <span id="shortcuts-title" class="text-sm font-semibold text-slate-700">{{ 'shortcuts.title' | t }}</span>
            <button
              type="button"
              (click)="close()"
              class="hit-area text-slate-500 hover:text-slate-600 transition-colors"
              [attr.aria-label]="'common.close' | t"
              [attr.title]="'common.close' | t"
            >
              <svg aria-hidden="true" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
          <dl class="px-5 py-3 space-y-2">
            @for (s of shortcuts; track s.labelKey) {
              <div class="flex items-center justify-between gap-4 text-sm">
                <dt class="text-slate-600">{{ s.labelKey | t }}</dt>
                <dd class="flex gap-1 shrink-0">
                  @for (k of s.keys; track k) {
                    <kbd class="min-w-[1.75rem] text-center px-1.5 py-0.5 rounded-md border border-slate-200 bg-slate-100 text-slate-700 text-xs font-mono">{{ k === 'Space' ? ('shortcuts.space' | t) : k }}</kbd>
                  }
                </dd>
              </div>
            }
          </dl>
        </div>
      </div>
    }
  `,
})
export class KeyboardShortcutsComponent {
  protected readonly modalEnter = modalEnter;
  protected readonly modalLeave = modalLeave;
  protected readonly view = inject(ViewStateService);
  private readonly entries = inject(TimeEntryService);
  protected readonly shortcuts = SHORTCUTS;

  close(): void {
    this.view.shortcutsOpen.set(false);
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (this.view.shortcutsOpen()) {
      if (event.key === 'Escape' || event.key === '?') {
        event.preventDefault();
        this.close();
      }
      return;
    }
    if (isEditable(event.target)) return;
    // Another dialog (settings, release notes…) owns the keyboard.
    if (document.querySelector('[aria-modal="true"]')) return;

    switch (event.key) {
      case ' ':
        if (isActivatable(event.target)) return;
        event.preventDefault();
        this.toggleTimer();
        return;
      case 's':
      case 'S':
        event.preventDefault();
        this.toggleTimer();
        return;
      case 'n':
      case 'N':
        event.preventDefault();
        this.newInterval();
        return;
      case ',':
        event.preventDefault();
        this.view.settingsOpen.set(true);
        return;
      case '?':
        event.preventDefault();
        this.view.shortcutsOpen.set(true);
        return;
    }
  }

  private toggleTimer(): void {
    if (this.entries.isLunchBreakActive()) {
      this.entries.resumeFromLunchBreak();
    } else if (this.entries.snapshot().running) {
      this.entries.stopTracking();
    } else {
      this.entries.startTracking(null, null);
    }
    this.view.timerPanel.set('timer');
    this.view.setMobileView('timer');
  }

  private newInterval(): void {
    this.view.timerPanel.set('interval');
    this.view.setMobileView('timer');
    // The form renders on the next change detection pass.
    setTimeout(() =>
      document.querySelector<HTMLInputElement>('app-quick-interval-input input[type="text"]')?.focus(),
    );
  }
}
