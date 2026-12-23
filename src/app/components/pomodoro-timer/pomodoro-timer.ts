import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  NgZone,
  OnDestroy,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { NotificationService } from '../../services/notification.service';
import { FaviconService } from '../../services/favicon.service';
import { PomodoroSettingsService } from '../../services/pomodoro-settings.service';
import { playSound } from '../../shared/sounds';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { TranslationService } from '../../i18n';
import { PomodoroMotion } from './pomodoro-motion';

type PomodoroPhase = 'work' | 'break';

const POMODORO_STATE_KEY = 'timeTrackerPomodoroState';

/** How long the finished session stays on screen before the next one shows. */
const CELEBRATION_MS = 2400;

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
  imports: [NgTemplateOutlet, TranslatePipe],
  templateUrl: './pomodoro-timer.html',
  styleUrl: './pomodoro-timer.css',
})
export class PomodoroTimerComponent implements OnInit, OnDestroy {
  private notifications = inject(NotificationService);
  private favicon = inject(FaviconService);
  private settings = inject(PomodoroSettingsService);
  private translation = inject(TranslationService);
  private zone = inject(NgZone);

  phase            = signal<PomodoroPhase>('work');
  running          = signal(false);
  remainingSeconds = signal(this.settings.workMinutes() * 60);
  announcement     = signal('');

  private card = viewChild.required<ElementRef<HTMLElement>>('card');
  private motion?: PomodoroMotion;
  private celebration: ReturnType<typeof setTimeout> | null = null;

  private intervalId: ReturnType<typeof setInterval> | null = null;
  private endTime: number | null = null;

  displayTime = computed(() => {
    const total = this.remainingSeconds();
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  });

  constructor() {
    // If the durations change while stopped, reflect them in the countdown.
    let work = this.settings.workMinutes();
    let rest = this.settings.breakMinutes();
    effect(() => {
      const w = this.settings.workMinutes();
      const b = this.settings.breakMinutes();
      if (w === work && b === rest) return;
      [work, rest] = [w, b];
      untracked(() => {
        if (this.running()) return;
        this.remainingSeconds.set(this.totalSeconds());
        this.animate(motion => motion.reset(this.clockText()));
      });
    });

    afterNextRender(() => {
      this.zone.runOutsideAngular(() => {
        this.motion = new PomodoroMotion(this.card().nativeElement, this.clockText(), this.phase());
        const running = this.running();
        if (running || this.remainingSeconds() < this.totalSeconds()) {
          this.motion.resume(running, this.progress());
        }
      });
    });
  }

  ngOnInit(): void {
    const raw = localStorage.getItem(POMODORO_STATE_KEY);
    if (!raw) return;
    try {
      const state: PomodoroState = JSON.parse(raw);
      this.phase.set(state.phase);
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
          this.switchPhase();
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
    this.clearCelebration();
    this.motion?.destroy();
  }

  toggleRunning(event?: MouseEvent): void {
    // The button shows "play" while celebrating, but the next session already
    // runs: the click only skips to it, it must not pause it.
    if (this.celebration !== null) return this.endCelebration();
    if (this.running()) {
      this.clearTimer();
      this.endTime = null;
      this.running.set(false);
      this.saveState();
      this.animate(motion => motion.pause(), event);
    } else {
      this.notifications.requestPermission();
      this.announcement.set('');
      this.endTime = Date.now() + this.remainingSeconds() * 1000;
      this.startTimer();
      this.running.set(true);
      this.saveState();
      this.animate(motion => motion.start(this.progress()), event);
    }
  }

  reset(event?: MouseEvent): void {
    this.endCelebration();
    this.clearTimer();
    this.endTime = null;
    this.running.set(false);
    this.announcement.set('');
    this.remainingSeconds.set(this.totalSeconds());
    this.saveState();
    this.animate(motion => motion.reset(this.clockText()), event);
  }

  setPhase(p: PomodoroPhase, event?: MouseEvent): void {
    this.endCelebration();
    if (p === this.phase()) return;
    this.clearTimer();
    this.endTime = null;
    this.running.set(false);
    this.announcement.set('');
    this.phase.set(p);
    this.remainingSeconds.set(this.totalSeconds());
    p === 'work' ? this.favicon.setWork() : this.favicon.setBreak();
    this.saveState();
    this.animate(motion => motion.changeMode(p, this.clockText()), event);
  }

  private totalSeconds(): number {
    const min = this.phase() === 'work' ? this.settings.workMinutes() : this.settings.breakMinutes();
    return min * 60;
  }

  private progress(): number {
    const total = this.totalSeconds();
    return total ? Math.min(1, Math.max(0, 1 - this.remainingSeconds() / total)) : 0;
  }

  /** One character per slot of the clock; unused leading slots stay blank. */
  private clockText(): string {
    return this.displayTime().padStart(6, ' ');
  }

  /** A click with detail 0 comes from the keyboard. */
  private animate(run: (motion: PomodoroMotion) => void, event?: MouseEvent): void {
    this.zone.runOutsideAngular(() => {
      const motion = this.motion;
      if (!motion) return;
      if (event?.detail === 0) motion.instantly(() => run(motion));
      else run(motion);
    });
  }

  /** Fill the card for the finished session, then hand over to the next one. */
  private celebrate(): void {
    this.clearCelebration();
    this.animate(motion => {
      motion.tick('00:00'.padStart(6, ' '), 1, 0);
      motion.complete();
    });
    this.celebration = setTimeout(() => this.endCelebration(), CELEBRATION_MS);
  }

  private endCelebration(): void {
    if (this.celebration === null) return;
    this.clearCelebration();
    this.animate(motion => motion.advance(this.phase(), this.clockText(), this.progress()));
  }

  private clearCelebration(): void {
    if (this.celebration === null) return;
    clearTimeout(this.celebration);
    this.celebration = null;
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
      } else if (remaining !== this.remainingSeconds()) {
        this.remainingSeconds.set(remaining);
        if (this.celebration === null) {
          this.animate(motion =>
            motion.tick(this.clockText(), this.progress(), this.totalSeconds() - remaining),
          );
        }
      }
    }, 250);
  }

  private clearTimer(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  private switchPhase(): void {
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
    this.announcement.set(
      this.translation.t(this.phase() === 'break' ? 'pomodoro.workDone' : 'pomodoro.breakDone'),
    );
    this.celebrate();
  }
}
