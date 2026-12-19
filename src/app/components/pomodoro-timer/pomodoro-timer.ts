import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule, NgTemplateOutlet } from '@angular/common';
import { animate, type AnimationPlaybackControls } from 'motion';
import { NotificationService } from '../../services/notification.service';
import { FaviconService } from '../../services/favicon.service';
import { PomodoroSettingsService } from '../../services/pomodoro-settings.service';
import { playSound } from '../../shared/sounds';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { RollDigitsDirective } from '../../shared/roll-digits.directive';
import { TranslationService } from '../../i18n';

type PomodoroPhase = 'work' | 'break';

const POMODORO_STATE_KEY = 'timeTrackerPomodoroState';

/** Mirrors --ease-out in styles.css: the reveal is an entrance. */
const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];
/** Growing to cover the whole tile; shrinking back (undo) is quicker. */
const REVEAL_MS = 400;
const UNREVEAL_MS = 250;
/** prefers-reduced-motion: the new face fades in instead of growing. */
const FADE_MS = 200;

interface Origin { x: number; y: number }

interface PomodoroState {
  phase: PomodoroPhase;
  remainingSeconds: number;
  running: boolean;
  timestamp: number;
  endTime?: number;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pomodoro-timer',
  standalone: true,
  imports: [CommonModule, NgTemplateOutlet, TranslatePipe, RollDigitsDirective],
  template: `
    <!-- Two layers of the same face: the base shows shownPhase(); when the
         mode changes, the target face is laid on top and uncovered by a
         circle growing from the button that changed it. -->
    <div #card class="relative h-full rounded-2xl overflow-hidden isolate">
      <div class="h-full p-3 flex flex-col overflow-y-auto" [ngClass]="bgFor(shownPhase())">
        <ng-container *ngTemplateOutlet="face; context: { $implicit: shownPhase(), live: true }" />
      </div>

      @if (overlayPhase(); as op) {
        <div
          #overlay
          class="absolute inset-0 z-10 p-3 flex flex-col overflow-hidden pointer-events-none"
          [ngClass]="bgFor(op)"
          [style.clip-path]="overlayStartClip"
          [style.opacity]="overlayStartOpacity"
          aria-hidden="true"
          inert
        >
          <ng-container *ngTemplateOutlet="face; context: { $implicit: op, live: false }" />
        </div>
      }
    </div>

    <ng-template #face let-p let-live="live">
      <div class="flex items-center gap-1.5 mb-1">
        <svg aria-hidden="true" class="w-4 h-4 text-white/70" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
        </svg>
        <h3 class="font-bold text-sm text-white">{{ 'pomodoro.title' | t }}</h3>
      </div>

      <!-- The mode control lives only in the live layer and sits above the
           overlay (z-20), so its selection slides while the colour floods out
           underneath. The overlay keeps an invisible copy for layout. -->
      <div class="flex justify-center mb-1" [class.invisible]="!live" [class.relative]="live" [class.z-20]="live">
        @if (running()) {
          <span class="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-sm text-white">
            {{ phase() === 'work' ? ('pomodoro.working' | t) : ('pomodoro.break' | t) }}
          </span>
        } @else {
          <!-- Segmented control: an "active" copy of the labels sits on top,
               clipped to the selected half, and the clip slides, so text and
               pill change together with no colour fades. The pill is white in
               both themes because the tile is always dark or green. -->
          <div
            role="group"
            [attr.aria-label]="'pomodoro.title' | t"
            class="relative p-0.5 rounded-full border border-white/20 text-xs font-bold uppercase tracking-wider"
          >
            <div class="grid grid-cols-2">
              <button
                type="button"
                [attr.tabindex]="live ? null : -1"
                [attr.aria-pressed]="phase() === 'work'"
                (click)="setPhase('work', $event)"
                class="px-3 py-0.5 rounded-full text-white/60 transition-colors hover:text-white"
              >{{ 'pomodoro.work' | t }}</button>
              <button
                type="button"
                [attr.tabindex]="live ? null : -1"
                [attr.aria-pressed]="phase() === 'break'"
                (click)="setPhase('break', $event)"
                class="px-3 py-0.5 rounded-full text-white/60 transition-colors hover:text-white"
              >{{ 'pomodoro.break' | t }}</button>
            </div>
            <div
              aria-hidden="true"
              class="absolute inset-0.5 grid grid-cols-2 rounded-full bg-[#fff] text-[#0f172a] shadow-sm pointer-events-none"
              [class.tt-seg-clip]="!instantSegment()"
              [style.clip-path]="phase() === 'work' ? 'inset(0 50% 0 0 round 9999px)' : 'inset(0 0 0 50% round 9999px)'"
            >
              <span class="px-3 py-0.5 text-center">{{ 'pomodoro.work' | t }}</span>
              <span class="px-3 py-0.5 text-center">{{ 'pomodoro.break' | t }}</span>
            </div>
          </div>
        }
      </div>

      <div class="flex-1 flex items-center justify-center">
        <div class="text-6xl font-extrabold font-mono text-white leading-none"
          [appRollDigits]="timeFor(p)" tick="down"
        ></div>
      </div>

      <div class="flex justify-center gap-3 mb-1">
        <button
          [attr.aria-label]="(running() ? 'pomodoro.pause' : 'pomodoro.start') | t"
          [attr.tabindex]="live ? null : -1"
          (click)="toggleRunning()"
          class="p-2 rounded-xl bg-white/20 backdrop-blur-sm hover:bg-white/30 active:scale-95 transition text-white"
        >
          @if (running()) {
            <svg aria-hidden="true" class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/>
            </svg>
          } @else {
            <svg aria-hidden="true" class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z"/>
            </svg>
          }
        </button>
        <button [attr.aria-label]="'common.reset' | t"
          [attr.tabindex]="live ? null : -1"
          (click)="reset()"
          class="p-2 rounded-xl bg-white/20 backdrop-blur-sm hover:bg-white/30 active:scale-95 transition text-white"
        >
          <svg aria-hidden="true" class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
          </svg>
        </button>
      </div>
    </ng-template>
  `,
})
export class PomodoroTimerComponent implements OnInit, OnDestroy {
  private notifications = inject(NotificationService);
  private favicon = inject(FaviconService);
  private settings = inject(PomodoroSettingsService);
  private translation = inject(TranslationService);
  private injector = inject(Injector);

  phase            = signal<PomodoroPhase>('work');
  running          = signal(false);
  remainingSeconds = signal(this.settings.workMinutes() * 60);

  /** Face painted by the base layer; lags phase() while a reveal runs. */
  shownPhase   = signal<PomodoroPhase>('work');
  /** Face being uncovered on top of the base, or null when idle. */
  overlayPhase = signal<PomodoroPhase | null>(null);
  /** Keyboard changes are instant, the mode control included. */
  instantSegment = signal(false);

  /** First-frame style of a freshly mounted overlay, so it never flashes. */
  overlayStartClip: string | null = null;
  overlayStartOpacity: number | null = null;

  private card = viewChild.required<ElementRef<HTMLElement>>('card');
  private overlay = viewChild<ElementRef<HTMLElement>>('overlay');
  private revealOrigin: Origin = { x: 0, y: 0 };
  private revealRadius = 0;
  private revealAnim: AnimationPlaybackControls | null = null;
  /** Bumped on every new reveal step so a stale completion does nothing. */
  private revealToken = 0;

  private intervalId: ReturnType<typeof setInterval> | null = null;
  private endTime: number | null = null;

  bgFor(p: PomodoroPhase): string {
    return p === 'work' ? 'bg-slate-900' : 'bg-emerald-500';
  }

  /** The live countdown for the current phase, the full length for the other. */
  timeFor(p: PomodoroPhase): string {
    if (p === this.phase()) return this.displayTime();
    const min = p === 'work' ? this.settings.workMinutes() : this.settings.breakMinutes();
    return `${min.toString().padStart(2, '0')}:00`;
  }

  displayTime = computed(() => {
    const total = this.remainingSeconds();
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  });

  constructor() {
    // If settings change while idle, reflect them in the countdown.
    effect(() => {
      const w = this.settings.workMinutes();
      const b = this.settings.breakMinutes();
      if (!this.running()) {
        this.remainingSeconds.set((this.phase() === 'work' ? w : b) * 60);
      }
    });
  }

  ngOnInit(): void {
    const raw = localStorage.getItem(POMODORO_STATE_KEY);
    if (!raw) return;
    try {
      const state: PomodoroState = JSON.parse(raw);
      this.phase.set(state.phase);
      this.shownPhase.set(state.phase);
      state.phase === 'work' ? this.favicon.setWork() : this.favicon.setBreak();
      if (state.running) {
        const endTime = state.endTime ?? (state.timestamp + state.remainingSeconds * 1000);
        const remaining = Math.ceil((endTime - Date.now()) / 1000);
        if (remaining > 0) {
          this.remainingSeconds.set(remaining);
          this.endTime = endTime;
          this.startTimer();
          this.running.set(true);
        } else {
          this.switchPhase(false);
          this.shownPhase.set(this.phase());
        }
      } else {
        this.remainingSeconds.set(state.remainingSeconds);
      }
    } catch {
      localStorage.removeItem(POMODORO_STATE_KEY);
    }
  }

  ngOnDestroy(): void {
    this.clearTimer();
    this.revealAnim?.stop();
  }

  toggleRunning(): void {
    if (this.running()) {
      this.clearTimer();
      this.endTime = null;
      this.running.set(false);
      this.saveState();
    } else {
      this.notifications.requestPermission();
      this.endTime = Date.now() + this.remainingSeconds() * 1000;
      this.startTimer();
      this.running.set(true);
      this.saveState();
    }
  }

  reset(): void {
    this.clearTimer();
    this.endTime = null;
    this.running.set(false);
    this.remainingSeconds.set(
      this.phase() === 'work' ? this.settings.workMinutes() * 60 : this.settings.breakMinutes() * 60
    );
    this.saveState();
  }

  setPhase(p: PomodoroPhase, event?: MouseEvent): void {
    if (p === this.phase()) return;
    this.phase.set(p);
    this.remainingSeconds.set(
      p === 'work' ? this.settings.workMinutes() * 60 : this.settings.breakMinutes() * 60
    );
    this.endTime = null;
    p === 'work' ? this.favicon.setWork() : this.favicon.setBreak();
    this.saveState();

    // detail === 0: activated from the keyboard, which never animates.
    const button = event?.currentTarget as HTMLElement | undefined;
    if (!event || event.detail === 0 || !button) {
      this.instantSegment.set(true);
      this.showInstantly();
      return;
    }
    this.instantSegment.set(false);
    const b = button.getBoundingClientRect();
    this.transitionTo(p, { x: b.left + b.width / 2, y: b.top + b.height / 2 });
  }

  // ── Circular reveal ────────────────────────────────────────────────────
  //
  // The target face is mounted on top of the base and clipped to a circle
  // centred on the trigger, which grows until it covers the farthest corner.
  // Changing mode again mid-reveal retargets from the current radius: back to
  // the base face shrinks the circle, forward again regrows it.

  private transitionTo(target: PomodoroPhase, origin: Origin | null): void {
    const overlay = this.overlayPhase();
    if (overlay !== null) {
      if (target === this.shownPhase()) this.runReveal(false);
      else if (target === overlay) this.runReveal(true);
      return;
    }
    if (target === this.shownPhase()) return;
    if (typeof document !== 'undefined' && document.hidden) {
      this.showInstantly();
      return;
    }

    const card = this.card().nativeElement.getBoundingClientRect();
    const o = origin
      ? { x: origin.x - card.left, y: origin.y - card.top }
      : { x: card.width / 2, y: card.height / 2 };
    this.revealOrigin = o;
    this.revealRadius = Math.ceil(Math.max(
      Math.hypot(o.x, o.y),
      Math.hypot(card.width - o.x, o.y),
      Math.hypot(o.x, card.height - o.y),
      Math.hypot(card.width - o.x, card.height - o.y),
    ));

    const reduce = this.prefersReducedMotion();
    this.overlayStartClip = reduce ? null : this.clip(0);
    this.overlayStartOpacity = reduce ? 0 : null;
    this.overlayPhase.set(target);
    afterNextRender(() => this.runReveal(true), { injector: this.injector });
  }

  private runReveal(grow: boolean): void {
    const el = this.overlay()?.nativeElement;
    if (!el) return;
    const token = ++this.revealToken;
    const reduce = this.prefersReducedMotion();

    // Read where the circle is now before stopping, so a retarget is seamless.
    const style = getComputedStyle(el);
    this.revealAnim?.stop();

    if (reduce) {
      const from = parseFloat(style.opacity) || 0;
      this.revealAnim = animate(el, { opacity: [from, grow ? 1 : 0] }, { duration: FADE_MS / 1000, ease: EASE_OUT });
    } else {
      const current = /circle\(\s*([\d.]+)px/.exec(style.clipPath);
      const from = current ? parseFloat(current[1]) : 0;
      const to = grow ? this.revealRadius : 0;
      const full = grow ? REVEAL_MS : UNREVEAL_MS;
      // Keep the speed: a retarget from halfway takes about half the time.
      const share = this.revealRadius ? Math.abs(to - from) / this.revealRadius : 1;
      const ms = Math.max(120, full * share);
      this.revealAnim = animate(
        el,
        { clipPath: [this.clip(from), this.clip(to)] },
        { duration: ms / 1000, ease: EASE_OUT },
      );
    }

    this.revealAnim.finished.then(() => {
      if (token !== this.revealToken) return;
      this.revealAnim = null;
      const overlay = this.overlayPhase();
      if (grow && overlay) this.shownPhase.set(overlay);
      this.overlayPhase.set(null);
    });
  }

  /** Jump straight to phase(), cancelling any reveal in flight. */
  private showInstantly(): void {
    this.revealToken++;
    this.revealAnim?.stop();
    this.revealAnim = null;
    this.overlayPhase.set(null);
    this.shownPhase.set(this.phase());
  }

  private clip(r: number): string {
    return `circle(${r}px at ${this.revealOrigin.x}px ${this.revealOrigin.y}px)`;
  }

  private prefersReducedMotion(): boolean {
    return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private saveState(): void {
    const state: PomodoroState = {
      phase: this.phase(),
      remainingSeconds: this.remainingSeconds(),
      running: this.running(),
      timestamp: Date.now(),
      endTime: this.endTime ?? undefined,
    };
    localStorage.setItem(POMODORO_STATE_KEY, JSON.stringify(state));
  }

  private startTimer(): void {
    this.clearTimer();
    if (!this.endTime) {
      this.endTime = Date.now() + this.remainingSeconds() * 1000;
    }
    this.intervalId = setInterval(() => {
      const remaining = Math.ceil((this.endTime! - Date.now()) / 1000);
      if (remaining <= 0) {
        this.remainingSeconds.set(0);
        this.endTime = null;
        this.switchPhase();
      } else {
        this.remainingSeconds.set(remaining);
      }
    }, 250);
  }

  private clearTimer(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  private switchPhase(reveal = true): void {
    const workMin = this.settings.workMinutes();
    const breakMin = this.settings.breakMinutes();
    if (this.phase() === 'work') {
      this.phase.set('break');
      this.remainingSeconds.set(breakMin * 60);
      this.endTime = Date.now() + breakMin * 60 * 1000;
      this.favicon.setBreak();
      this.notifications.notify(this.translation.t('pomodoro.breakTitle'), this.translation.t('pomodoro.breakBody', { min: breakMin }));
      playSound(this.settings.breakSound());
    } else {
      this.phase.set('work');
      this.remainingSeconds.set(workMin * 60);
      this.endTime = Date.now() + workMin * 60 * 1000;
      this.favicon.setWork();
      this.notifications.notify(this.translation.t('pomodoro.focusTitle'), this.translation.t('pomodoro.focusBody', { min: workMin }));
      playSound(this.settings.workSound());
    }
    this.saveState();
    if (reveal) this.transitionTo(this.phase(), null);
  }
}
