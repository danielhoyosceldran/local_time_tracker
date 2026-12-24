import { gsap } from 'gsap';
import { CONSTELLATIONS, constellationOfYear } from '../../shared/sky/constellations';
import { fit, scatter } from '../../shared/sky/sky-layout';
import { Sky } from '../../shared/sky/sky';
import { Dust, makeDust, paintSky, sizeCanvas } from '../../shared/sky/sky-paint';

const STEP = 1 / 120;

/**
 * The congratulations: the whole sky of the past years lights up behind the
 * card, this year's constellation is drawn star by star inside it, and the
 * moment it closes a meteor shower leaves from it.
 */
export class CelebrationMotion {
  /** Behind the card, over the whole window. */
  private readonly far = new Sky();
  /** This year's constellation, inside the card. */
  private readonly own = new Sky();
  private farDust: Dust[] = [];
  private ownDust: Dust[] = [];
  private timeline?: gsap.core.Timeline;
  private accumulator = 0;
  private year = 1;
  private lit = 1;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly listeners = new AbortController();

  constructor(
    private readonly root: HTMLElement,
    private readonly backdrop: HTMLCanvasElement,
    private readonly stage: HTMLCanvasElement,
  ) {
    window.addEventListener(
      'resize',
      () => {
        this.layout();
        this.paint();
      },
      { signal: this.listeners.signal },
    );
  }

  /** @param lit share of the year's constellation that is complete, 0..1. */
  play(year: number, lit: number): void {
    this.timeline?.kill();
    this.year = year;
    this.lit = lit;
    this.own.figures = [];
    this.layout();
    this.far.open();
    this.own.open();

    const parts = this.root.querySelectorAll('[data-reveal]');
    const figure = this.root.querySelector('[data-figure]');
    if (this.reduced) {
      this.far.settle();
      this.own.settle();
      this.paint();
      return;
    }
    gsap.ticker.remove(this.tick);
    gsap.ticker.add(this.tick);

    const drawing = this.own.figures[0];
    const draw = { progress: 0 };
    const seconds = 1.1 + Math.min(1, drawing.figure.stars.length * 0.05);
    this.timeline = gsap
      .timeline()
      .set(parts, { opacity: 0, y: 8 }, 0)
      .set(figure, { scale: 1 }, 0)
      // Steady, like months going by; the last star lands on its own beat.
      .to(draw, {
        progress: lit,
        duration: seconds * lit,
        ease: 'none',
        onUpdate: () => (drawing.lit = draw.progress),
      }, 0.45)
      .call(() => this.close(), undefined, '>')
      .to(figure, { scale: 1.16, duration: 0.14, ease: 'power2.out' }, '<')
      .to(figure, { scale: 1, duration: 0.6, ease: 'back.out(2.5)' }, '>')
      .to(parts, { opacity: 1, y: 0, duration: 0.4, ease: 'power4.out' }, '<');
  }

  destroy(): void {
    this.listeners.abort();
    this.timeline?.kill();
    gsap.ticker.remove(this.tick);
    gsap.killTweensOf(this.root.querySelectorAll('[data-reveal], [data-figure]'));
  }

  /** The constellation is complete: light crosses the sky and it rains stars. */
  private close(): void {
    const box = this.stage.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const reach = Math.hypot(innerWidth, innerHeight);
    this.own.pulse(box.width / 2, box.height / 2, box.width);
    this.far.pulse(x, y, reach);
    // Half a year is a stop on the way: the light, without the shower.
    if (this.lit === 1) this.far.shower(x, y, Math.min(52, 26 + this.year * 2), box.width * 0.3);
  }

  private layout(): void {
    const width = this.stage.clientWidth;
    const height = this.stage.clientHeight;
    const own = constellationOfYear(this.year);
    const old = this.own.figures[0];
    this.own.sync([
      {
        figure: own,
        place: fit(own, { x: 24, y: 24, width: width - 48, height: height - 48 }),
        lit: this.reduced ? this.lit : (old?.lit ?? 0),
        depth: 1,
        delay: 0,
      },
    ]);
    this.ownDust = makeDust({ x: 0, y: 0, width, height }, 90);

    const w = this.backdrop.clientWidth;
    const h = this.backdrop.clientHeight;
    const past = CONSTELLATIONS.slice(0, Math.min(CONSTELLATIONS.length, this.year) - 1);
    // offset*: where the card rests, not where its entrance has it now.
    const card = this.root.querySelector<HTMLElement>('.tt-modal')!;
    const margin = 18;
    const cardBox = {
      x: (w - card.offsetWidth) / 2 - margin,
      y: (h - card.offsetHeight) / 2 - margin,
      width: card.offsetWidth + margin * 2,
      height: card.offsetHeight + margin * 2,
    };
    const free = Math.max(w * h * 0.25, w * h - cardBox.width * cardBox.height);
    const size = Math.max(44, Math.min(210, Math.sqrt(free / (Math.max(1, past.length) * 2.6))));
    const places = scatter(past, { x: 20, y: 20, width: w - 40, height: h - 40 }, [cardBox], size);
    this.far.sync(
      past.map((figure, i) => ({
        figure,
        place: places[i],
        lit: 1,
        depth: 0.8,
        delay: 0.1 + i * Math.min(0.09, 0.9 / past.length),
      })),
    );
    this.farDust = makeDust({ x: 0, y: 0, width: w, height: h }, Math.min(420, Math.round((w * h) / 3600)));
  }

  private readonly tick = (_time: number, delta: number): void => {
    this.accumulator = Math.min(this.accumulator + delta / 1000, 0.05);
    while (this.accumulator >= STEP) {
      this.far.step(STEP);
      this.own.step(STEP);
      this.accumulator -= STEP;
    }
    this.paint();
  };

  private paint(): void {
    const twinkle = !this.reduced;
    const back = sizeCanvas(this.backdrop, 1.5);
    if (back) {
      back.clearRect(0, 0, this.backdrop.clientWidth, this.backdrop.clientHeight);
      paintSky(back, this.far, { dust: this.farDust, dustAlpha: 1.5, starSize: 2, twinkle });
    }
    const front = sizeCanvas(this.stage);
    if (front) {
      front.clearRect(0, 0, this.stage.clientWidth, this.stage.clientHeight);
      paintSky(front, this.own, { dust: this.ownDust, dustAlpha: 1.3, starSize: 2.6, twinkle });
    }
  }
}
