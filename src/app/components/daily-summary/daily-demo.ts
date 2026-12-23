import { signal } from '@angular/core';
import { DayState } from './daily-motion';

/**
 * `?daily` plays a whole workday in about 45 s to look at the card's motion:
 * idle, start, a pause at 45 %, resume, goal, and an entry deleted afterwards.
 * Only this card is affected and nothing is saved.
 */
export function dailyDemo(targetMs: number): { state: () => DayState; stop: () => void } {
  const began = Date.now();
  const at = (t: number): DayState => {
    const day = (share: number, running: boolean) => ({ ms: share * targetMs, targetMs, running });
    if (t < 3) return day(0, false);
    if (t < 17) return day(((t - 3) / 14) * 0.45, true);
    if (t < 20) return day(0.4533, false);
    if (t < 36) return day(0.4533 + ((t - 20) / 16) * 0.5467, true);
    if (t < 44) return day(1, false);
    return day(0.62, false);
  };
  const state = signal(at(0));
  const id = setInterval(() => state.set(at((Date.now() - began) / 1000)), 100);
  return { state, stop: () => clearInterval(id) };
}
