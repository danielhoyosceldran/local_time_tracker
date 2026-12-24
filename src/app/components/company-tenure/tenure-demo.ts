import { ChangeDetectionStrategy, Component, isDevMode, output, signal } from '@angular/core';

/** Years at the company to try out, or null for the real start date. */
export type TenureDemoYears = number | null;

/** The test button is only there in development, or with `?tenure`. */
export const TENURE_DEMO = isDevMode() || new URLSearchParams(location.search).has('tenure');

/**
 * Floating button to trigger the congratulations of each year without waiting
 * for it. A development tool: nothing it does is saved, and it is not translated.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-tenure-demo',
  standalone: true,
  template: `
    <div class="fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-2">
      @if (open()) {
        <div class="tt-popover origin-bottom-right w-56 p-3 rounded-2xl bg-white border border-slate-200 shadow-xl">
          <p class="text-xs font-medium text-slate-500 mb-2">Test: felicitación del año…</p>
          <div class="grid grid-cols-5 gap-1.5">
            @for (year of years; track year) {
              <button type="button" (click)="choose(year)"
                class="h-9 rounded-lg text-sm font-semibold transition-colors"
                [class]="picked() === year ? 'bg-tenure' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'"
              >{{ year }}</button>
            }
          </div>
          <button type="button" (click)="choose(null)"
            class="mt-2 w-full h-9 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200 transition-colors"
          >Volver a mi fecha real</button>
        </div>
      }
      <button type="button" (click)="open.set(!open())"
        [attr.aria-expanded]="open()" aria-label="Probar felicitaciones"
        class="w-12 h-12 rounded-full bg-tenure shadow-lg flex items-center justify-center transition active:scale-95"
      >
        <svg aria-hidden="true" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.3l6.1-.7z" />
        </svg>
      </button>
    </div>
  `,
})
export class TenureDemoComponent {
  readonly pick = output<TenureDemoYears>();
  protected readonly open = signal(false);
  protected readonly picked = signal<TenureDemoYears>(null);
  protected readonly years = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50];

  protected choose(years: TenureDemoYears): void {
    this.picked.set(years);
    // On a phone the panel would cover the congratulations.
    if (innerWidth < 640) this.open.set(false);
    this.pick.emit(years);
  }
}
