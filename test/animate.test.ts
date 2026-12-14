import { describe, expect, it } from 'vitest';
import {
  closeLoop,
  createHalftone,
  createTween,
  DEFAULTS,
  frameAt,
  mixCrop,
  resolveOptions,
  timelineLength,
  type HalftoneInput,
  type Keyframe,
  type Layer,
} from '../src/core/index.ts';
import { createSample } from '../src/sample.ts';

const image = createSample();
const keyframe = (seconds: number, input?: HalftoneInput): Keyframe => ({
  options: resolveOptions(input),
  crop: null,
  seconds,
});
const tween = (a: HalftoneInput, b: HalftoneInput, t: number) =>
  createTween(image, resolveOptions(a), resolveOptions(b), t);
/** Total dot area, which follows the amount of ink. */
const area = (layer: Layer) => layer.dots.reduce((sum, { r }) => sum + r * r, 0);
const palette = (...colors: string[]) => colors.map((color) => ({ color }));

describe('timeline', () => {
  const frames = [keyframe(2), keyframe(1), keyframe(9)];

  it('is as long as the gaps between frames', () => {
    expect(timelineLength(frames)).toBe(3);
    expect(timelineLength([keyframe(5)])).toBe(0);
    expect(timelineLength([])).toBe(0);
  });

  it.each([
    [-1, 0, 1, 0],
    [0, 0, 1, 0],
    [0.5, 0, 1, 0.15625],
    [1, 0, 1, 0.5],
    [1.5, 0, 1, 0.84375],
    [2, 1, 2, 0],
    [2.5, 1, 2, 0.5],
    [3, 2, 2, 0],
    [99, 2, 2, 0],
  ])('at %s seconds it is between frames %i and %i', (time, from, to, progress) => {
    const moment = frameAt(frames, time);
    expect(frames.indexOf(moment.from)).toBe(from);
    expect(frames.indexOf(moment.to)).toBe(to);
    expect(moment.progress).toBe(progress);
  });

  it('returns to the first frame in a loop', () => {
    const loop = closeLoop(frames);
    expect(timelineLength(loop)).toBe(12);
    expect(frameAt(loop, 7.5)).toEqual({ from: frames[2], to: frames[0], progress: 0.5 });
    expect(closeLoop([])).toEqual([]);
  });

  it('needs a frame', () => {
    expect(() => frameAt([], 0)).toThrow('no frames');
  });
});

describe('crop', () => {
  it('moves between areas, with null as the whole image', () => {
    expect(mixCrop(null, null, 0.5)).toBeNull();
    expect(mixCrop(null, { x: 0.5, y: 0, width: 0.5, height: 0.5 }, 0.5)).toEqual({
      x: 0.25,
      y: 0,
      width: 0.75,
      height: 0.75,
    });
  });
});

describe('tween', () => {
  const a: HalftoneInput = { cellSize: 10, brightness: -0.2 };
  const b: HalftoneInput = { cellSize: 20, brightness: 0.4, palette: palette('#0078bf', '#ff48b0') };

  it('ends match the still frames', () => {
    expect(tween(a, b, 0)).toEqual(createHalftone(image, a));
    expect(tween(a, b, 1)).toEqual(createHalftone(image, b));
  });

  it('blends settings and colours', () => {
    const middle = tween(
      { cellSize: 10, contrast: 0, paper: '#000000' },
      { cellSize: 40, contrast: 0.5, paper: '#ffffff', inks: { black: { color: '#1a1a3a' } } },
      0.5,
    );
    expect(middle).toEqual(
      createHalftone(image, { cellSize: 20, contrast: 0.25, paper: '#808080', inks: { black: { color: '#1a1a2a' } } }),
    );
  });

  it.each([
    [10, 30, 20],
    [85, 5, 90],
    [5, 85, 0],
  ])('turns from %i to %i degrees the short way', (from, to, middle) => {
    const at = (angle: number): HalftoneInput => ({ cellSize: 20, inks: { cyan: { angle } } });
    expect(tween(at(from), at(to), 0.5)).toEqual(createHalftone(image, at(middle)));
  });

  it('fades an ink that is turned off', () => {
    const off: HalftoneInput = { minDot: 0, inks: { cyan: { enabled: false } } };
    const full = area(tween({ minDot: 0 }, off, 0).layers[0]!);
    const faded = tween({ minDot: 0 }, off, 0.75);
    expect(faded.layers[0]!.ink).toBe('cyan');
    expect(area(faded.layers[0]!) / full).toBeCloseTo(0.25);
    expect(tween(off, off, 0.5).layers.map((layer) => layer.ink)).not.toContain('cyan');
  });

  it('slides inks between their places', () => {
    const inks = (x: number) => ({ cellSize: 20, inks: { cyan: { offset: { x, y: -x } } } });
    expect(tween(inks(0), inks(12), 0.5)).toEqual(createHalftone(image, inks(6)));
    // Halfway from lined up to misaligned is half as far, in the same directions.
    const apart = (misalignment: number) => ({ cellSize: 20, misalignment, shuffle: 3 });
    const [middle, half] = [tween(apart(0), apart(16), 0.5), createHalftone(image, apart(8))];
    middle.layers.forEach((layer, i) => {
      expect(layer.dots.length).toBe(half.layers[i]!.dots.length);
      layer.dots.forEach((dot, j) => expect(dot.x).toBeCloseTo(half.layers[i]!.dots[j]!.x));
    });
  });

  it('swaps CMYK for a palette by shrinking one and growing the other', () => {
    const inks = { cellSize: 10, minDot: 0 };
    const swap = { ...inks, palette: palette('#0078bf', '#ff48b0') };
    const { layers } = tween(inks, swap, 0.25);
    expect(layers.map((layer) => layer.ink)).toEqual(['cyan', 'magenta', 'yellow', 'black', 'ink-1', 'ink-2']);
    expect(area(layers[0]!) / area(createHalftone(image, inks).layers[0]!)).toBeCloseTo(0.75);
    expect(area(layers[4]!) / area(createHalftone(image, swap).layers[0]!)).toBeCloseTo(0.25);
  });

  it('gives every layer its own name between palettes of different sizes', () => {
    const two = { palette: palette('#0078bf', '#ff48b0') };
    const three = { palette: palette('#0078bf', '#ff48b0', '#ffe800') };
    expect(tween(two, three, 0.5).layers.map((layer) => layer.ink)).toEqual([
      'ink-1',
      'ink-2',
      'ink-3',
      'ink-4',
      'ink-5',
    ]);
  });
});

it('ink amount must be from 0 to 1', () => {
  expect(() => resolveOptions({ inks: { cyan: { amount: 1.5 } } })).toThrow('cyan amount');
  expect(() => resolveOptions({ palette: [{ color: '#000' }, { color: '#fff', amount: NaN }] })).toThrow('ink-2 amount');
  expect(createHalftone(image, { inks: { cyan: { amount: 1 } } })).toEqual(createHalftone(image, DEFAULTS));
});
