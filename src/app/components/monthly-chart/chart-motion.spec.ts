import { ChartMotion, Plot, Scene } from './chart-motion';

const plot: Plot = { canvasWidth: 300, canvasHeight: 120, left: 20, top: 5, width: 270, height: 100, pxPerHour: 10 };
const piled: Scene = {
  piled: true,
  running: -1,
  blocks: [{ key: 'a:0', bucket: 0, base: 0, size: 4 }, { key: 'b:0', bucket: 0, base: 4, size: 3 }],
  goals: [{ y: 6, reached: true, faint: false }, { y: 6, reached: false, faint: false }, { y: null, reached: false, faint: true }],
};
const floating: Scene = {
  piled: false,
  running: -1,
  blocks: [{ key: 'a:0', bucket: 0, base: 3, size: 4 }, { key: 'b:0', bucket: 0, base: 8, size: 2 }],
  goals: piled.goals.map((g) => ({ ...g, y: null })),
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('ChartMotion', () => {
  let host: HTMLElement;
  let canvas: HTMLCanvasElement;
  let motion: ChartMotion;
  const picture = () => canvas.toDataURL();
  const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'));
    canvas = host.appendChild(document.createElement('canvas'));
    motion = new ChartMotion(host, canvas);
  });
  afterEach(() => {
    motion.destroy();
    host.remove();
  });

  it('goes to sleep on the final picture, the same a keyboard change gives at once', async () => {
    motion.sync(piled, plot, { kind: 'enter' });
    const first = picture();
    await wait(1800);
    const rest = picture();
    expect(rest).not.toBe(first);

    press();
    motion.sync(floating, plot, { kind: 'reshape', originX: 250 });
    const other = picture();
    await wait(100);
    expect(picture()).toBe(other);

    press();
    motion.sync(piled, plot, { kind: 'turn', direction: -1 });
    expect(picture()).toBe(rest);
  });

  it('keeps boiling the bar being counted, but not with reduced motion', async () => {
    const running = { ...piled, running: 0 };
    motion.sync(running, plot, { kind: 'enter' });
    await wait(1800);
    const one = picture();
    await wait(200);
    expect(picture()).not.toBe(one);
    motion.destroy();

    spyOnProperty(MediaQueryList.prototype, 'matches').and.returnValue(true);
    motion = new ChartMotion(host, canvas);
    motion.sync(running, plot, { kind: 'enter' });
    await wait(400);
    const still = picture();
    await wait(200);
    expect(picture()).toBe(still);
  });

  it('stops painting when destroyed halfway', async () => {
    motion.sync(piled, plot, { kind: 'enter' });
    await wait(60);
    motion.destroy();
    const last = picture();
    await wait(120);
    expect(picture()).toBe(last);
  });

  it('jumps to the result with reduced motion', async () => {
    spyOnProperty(MediaQueryList.prototype, 'matches').and.returnValue(true);
    motion.sync(piled, plot, { kind: 'enter' });
    const first = picture();
    await wait(300);
    expect(picture()).toBe(first);
    expect(getComputedStyle(canvas).opacity).toBe('1');
  });
});
