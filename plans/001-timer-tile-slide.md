# 001 — Slide the timer tile between "timer" and "add interval"

- **Status**: DONE (ada4bb8 + fix 85df9ac)
- **Commit**: ea1b3d2
- **Severity**: MEDIUM
- **Category**: Physicality & origin (spatial consistency)
- **Estimated scope**: 3 files (`src/styles.css`, `src/app/pages/dashboard/dashboard.ts`, `CLAUDE.md`), ~60 lines

## Problem

The timer tile on the dashboard has two faces: `app-compact-timer` (timer) and
`app-quick-interval-input` (add interval). A toggle button in the tile's top-right
corner switches between them. Today the new face just replaces the old one with the
generic `appEnter` "swap" preset (fade + 4px rise + blur, 180 ms). Nothing tells the
user that the two modes sit side by side, and the swap reads as "content changed"
rather than "I moved to the other mode".

The product owner wants **a movement transition between the two modes**: the faces
slide horizontally like two pages next to each other. Timer is on the left, add
interval on the right. No circles, no colour overlays.

Current code:

```html
<!-- src/app/pages/dashboard/dashboard.ts:50-74 (template) — current -->
          <!-- Timer / Quick-interval (toggle) -->
          <div class="tile min-h-[280px] xl:min-h-0 xl:h-full xl:row-span-2 xl:col-start-2 xl:row-start-2 relative"
               [class.tile--active]="viewState.mobileView() === 'timer'">
            <button
              (click)="toggleTimerPanel()"
              class="absolute top-2 right-2 z-10 p-2.5 sm:p-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 transition-colors"
              [title]="(showTimer() ? 'dashboard.switchToInterval' : 'dashboard.switchToTimer') | t"
              [attr.aria-label]="(showTimer() ? 'dashboard.switchToInterval' : 'dashboard.switchToTimer') | t"
            >
              … two <svg> icons in an @if, unchanged by this plan …
            </button>
            @if (showTimer()) {
              <app-compact-timer appEnter class="block h-full" />
            } @else {
              <app-quick-interval-input appEnter class="block h-full" />
            }
          </div>
```

```ts
// src/app/pages/dashboard/dashboard.ts:146-153 — current
export class DashboardComponent {
  viewState = inject(ViewStateService);
  showTimer = computed(() => this.viewState.timerPanel() === 'timer');

  toggleTimerPanel(): void {
    this.viewState.timerPanel.update(p => (p === 'timer' ? 'interval' : 'timer'));
  }
}
```

`src/app/components/keyboard-shortcuts/keyboard-shortcuts.ts` also switches the panel
(`this.view.timerPanel.set('timer' | 'interval')`) for the keyboard shortcuts. Repo
rule (CLAUDE.md, "Animaciones"): never animate keyboard actions. Those switches must
stay instant, so they must not trigger the slide. Today they get the `appEnter`
fade; after this plan they switch with no animation, which is intended.

**Why the faces stay mounted and unmounted by `@if`** (do not change this): the
add-interval form sets its start/end times to `new Date()` when it is created. If
both faces stayed mounted all the time, the form would show the time the app loaded.

## Target

Only a **click** on the toggle animates. Both faces move together:

| Click | Leaving face | Entering face |
| --- | --- | --- |
| timer → add interval ("next") | slides out to the **left**: `translateX(0)` → `translateX(-100%)` | slides in from the **right**: `translateX(100%)` → `translateX(0)` |
| add interval → timer ("prev") | slides out to the **right**: `translateX(0)` → `translateX(100%)` | slides in from the **left**: `translateX(-100%)` → `translateX(0)` |

- Duration **280 ms**, easing `var(--ease-in-out)` =
  `cubic-bezier(0.77, 0, 0.175, 1)`. This is the repo's curve for movement across
  the screen, and 280 ms stays under its 300 ms UI limit.
- Opacity also goes between 1 and **0.4** at the off-screen end, so the face leaving
  dims and the one arriving brightens. Only `transform` and `opacity` animate.
- The leaving face is `position: absolute; inset: 0` while it leaves, so both faces
  share the tile's box and the tile never changes size.
- While a face is leaving, the tile has `overflow: clip`, so neither face is drawn
  outside the tile. It is only set during the slide, so at rest the cards' shadows
  are not cut.
- **A click during a slide waits for it** instead of reversing mid-flight: keyframes
  restart from their `from`, so a reversal would make the half-moved face jump. The
  click runs when the slide ends (at most 280 ms later). Two clicks during one slide
  cancel out.
- Keyboard shortcuts: instant swap, no animation (remove `appEnter` from these two
  faces).
- Reduced motion (`prefers-reduced-motion: reduce`): no movement. The entering face
  fades in (`tt-fade-in 150ms ease-out`) and the leaving face fades out
  (`tt-fade-out 150ms ease-out forwards`). Both keyframes already exist in
  `src/styles.css`.
- The toggle button keeps `z-10` and stays on top. Its icon keeps swapping instantly.

### Target CSS (add to `src/styles.css` right after the line `.tt-leave.tt-banner-bottom { animation: tt-rise-out 150ms var(--ease-out) forwards; }`, before the `/* Reduced motion: opacity only, no scaling. */` comment)

```css
/* Two-mode tile (timer ⇄ add interval): the faces sit side by side, timer on
   the left, and slide together. "next" = to the right-hand face, "prev" = back.
     tile: class="tt-slide-clip"
     faces: [animate.enter]="'tt-slide-in-' + dir"  [animate.leave]="'tt-slide-out-' + dir"
   280ms = SLIDE_MS in dashboard.ts. */
@keyframes tt-slide-in-next { from { transform: translateX(100%); opacity: 0.4; } }
@keyframes tt-slide-in-prev { from { transform: translateX(-100%); opacity: 0.4; } }
@keyframes tt-slide-out-next { to { transform: translateX(-100%); opacity: 0.4; } }
@keyframes tt-slide-out-prev { to { transform: translateX(100%); opacity: 0.4; } }
.tt-slide-in-next { animation: tt-slide-in-next 280ms var(--ease-in-out); }
.tt-slide-in-prev { animation: tt-slide-in-prev 280ms var(--ease-in-out); }
.tt-slide-out-next, .tt-slide-out-prev { position: absolute; inset: 0; pointer-events: none; }
.tt-slide-out-next { animation: tt-slide-out-next 280ms var(--ease-in-out) forwards; }
.tt-slide-out-prev { animation: tt-slide-out-prev 280ms var(--ease-in-out) forwards; }
.tt-slide-clip:has(> .tt-slide-out-next, > .tt-slide-out-prev) { overflow: clip; }
```

### Target reduced-motion rules (add inside the existing `@media (prefers-reduced-motion: reduce) { … }` block that follows the comment `/* Reduced motion: opacity only, no scaling. */`, as its last two lines)

```css
  .tt-slide-in-next, .tt-slide-in-prev { animation: tt-fade-in 150ms ease-out !important; }
  .tt-slide-out-next, .tt-slide-out-prev { animation: tt-fade-out 150ms ease-out forwards !important; }
```

### Target template (the tile only; the button and its icons are unchanged)

```html
          <!-- Timer / Quick-interval (toggle) -->
          <div class="tile tt-slide-clip min-h-[280px] xl:min-h-0 xl:h-full xl:row-span-2 xl:col-start-2 xl:row-start-2 relative"
               [class.tile--active]="viewState.mobileView() === 'timer'">
            <button … unchanged … >
              … unchanged …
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
```

### Target class code

```ts
/** Slide time of the timer tile. Must match the 280ms of .tt-slide-* in styles.css. */
const SLIDE_MS = 280;

export class DashboardComponent {
  viewState = inject(ViewStateService);
  showTimer = computed(() => this.viewState.timerPanel() === 'timer');

  private injector = inject(Injector);
  /**
   * Direction of the slide, set only for the render a click on the toggle
   * causes. Keyboard shortcuts also switch the panel, and those stay instant.
   */
  protected slideDir = signal<'next' | 'prev' | null>(null);
  /** performance.now() at which the running slide ends. */
  private slideUntil = 0;
  private queuedToggle?: ReturnType<typeof setTimeout>;

  toggleTimerPanel(): void {
    const now = performance.now();
    if (now < this.slideUntil) {
      // A click during a slide waits for it: reversing mid-flight would make
      // the half-moved face jump. A second waiting click cancels the first.
      if (this.queuedToggle) {
        clearTimeout(this.queuedToggle);
        this.queuedToggle = undefined;
      } else {
        this.queuedToggle = setTimeout(() => {
          this.queuedToggle = undefined;
          this.toggleTimerPanel();
        }, this.slideUntil - now);
      }
      return;
    }
    const toInterval = this.viewState.timerPanel() === 'timer';
    this.slideDir.set(toInterval ? 'next' : 'prev');
    this.slideUntil = now + SLIDE_MS;
    this.viewState.timerPanel.set(toInterval ? 'interval' : 'timer');
    afterNextRender(() => this.slideDir.set(null), { injector: this.injector });
  }
}
```

Notes:
- `slideDir` is read by `[animate.enter]` / `[animate.leave]` in the same change
  detection pass as the `@if` swap, so the new face gets `tt-slide-in-*` and the old
  one `tt-slide-out-*`. After that render it goes back to `null`, so a later keyboard
  switch gets no classes, which means an instant swap.
- `afterNextRender` needs an injector because it is called outside the constructor.

### Target CLAUDE.md bullet

Add this bullet to `CLAUDE.md`, section `## Animaciones`, right **before** the bullet
that starts with `- **Cambios de estado** (contenido que sustituye a otro)`:

```md
- **Tarjeta de dos modos** (timer ⇄ añadir intervalo): las caras se deslizan en
  horizontal como dos páginas contiguas (timer a la izquierda), 280 ms con
  `--ease-in-out`, clases `tt-slide-in-next|prev` / `tt-slide-out-next|prev` y
  `tt-slide-clip` en la tarjeta (ver `toggleTimerPanel()` en `dashboard.ts`). Un
  clic durante el deslizamiento espera a que acabe. Solo al hacer clic: el atajo de
  teclado cambia de cara al instante.
```

## Repo conventions to follow

- Easing tokens: `src/styles.css:71-74`, with `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);`.
  Use `var(--ease-in-out)` and do not write the cubic-bezier by hand.
- Motion primitives are global CSS classes in `src/styles.css`, in the
  "Motion primitives" block, attached with Angular's `animate.enter` /
  `animate.leave`. Exemplar: `.tt-leave { animation: tt-fade-out 150ms var(--ease-out) forwards; pointer-events: none; }`.
  Angular keeps a node removed by `@if` in the page until its leave class's
  animation ends. It only animates the removed root node, which here is the
  component host.
- Reduced motion: the existing block after `/* Reduced motion: opacity only, no scaling. */`
  overrides with `!important` and swaps movement for `tt-fade-in` / `tt-fade-out`.
- Signals + `afterNextRender` are already used in the codebase. Import them from
  `@angular/core`.

## Steps

1. `src/styles.css`: add the **Target CSS** block at the place given in its heading.
2. `src/styles.css`: add the two **Target reduced-motion rules** at the end of the
   existing reduced-motion block given in their heading.
3. `src/app/pages/dashboard/dashboard.ts`, import line 2: change
   `import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';`
   to
   `import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, inject, signal } from '@angular/core';`.
4. Same file, template: add `tt-slide-clip` to the timer tile's class list, right
   after `tile`, exactly as in **Target template**.
5. Same file, template: replace the two face lines
   (`<app-compact-timer appEnter class="block h-full" />` and
   `<app-quick-interval-input appEnter class="block h-full" />`) with the versions in
   **Target template**. `appEnter` is removed from these two only.
6. Same file: add the `SLIDE_MS` constant above `@Component({`, and replace the class
   body with **Target class code**.
7. Same file: `EnterMotionDirective` is still used by the calendar/intervals tile
   (`appEnter` on `app-compact-holiday-calendar` / `app-intervals-view`). Keep its
   import and its entry in `imports`.
8. `CLAUDE.md`: add the **Target CLAUDE.md bullet** where its heading says.

## Boundaries

- Do NOT touch `app-compact-timer`, `app-quick-interval-input`,
  `keyboard-shortcuts.ts`, `view-state.service.ts` or any other component.
- Do NOT change the toggle button or its icons.
- Do NOT keep both faces mounted: the `@if` stays (see Problem).
- Do NOT add dependencies (no GSAP, no Motion).
- Do NOT animate anything other than `transform` and `opacity`.
- Do NOT touch `appEnter` on the calendar/intervals tile.
- If the code does not match the "current" excerpts above, STOP and report instead of
  improvising.

## Verification

- **Mechanical**: `npx tsc --noEmit -p tsconfig.app.json` exits 0.
  `grep -n "appEnter" src/app/pages/dashboard/dashboard.ts` matches only the two
  calendar/intervals lines.
- **Feel check**: run the app, close any "What's new" dialog, and click the toggle
  in the Timer tile's top-right corner:
  - Timer → add interval: the timer slides out to the left while the form slides in
    from the right, side by side, with no gap between them and no overlap.
  - Add interval → timer: the opposite direction.
  - No face is drawn outside the tile during the slide. At rest, the card's shadow
    and rounded corners look the same as before.
  - The tile does not change height or jump, at the start or at the end.
  - DevTools → Animations at 10 %: both faces move in lockstep, with a soft start and
    end (ease-in-out). The off-screen end is dimmed (0.4), not invisible.
  - Click twice quickly: the tile ends on the face it started on, no face jumps, and
    no slide is cut short. Click three times quickly: it ends on the other face.
  - Press `N` (shortcut, focus outside inputs): the form appears instantly with focus
    in its title field, with no slide. (Do not use `Space`/`S` for this check: it also
    starts or stops the timer.)
  - DevTools → Rendering → `prefers-reduced-motion: reduce`: a click crossfades
    (~150 ms) with no movement.
  - Try a narrow window (mobile layout, < 640 px): the slide still stays inside the
    tile.
- **Done when**: every check above holds.
