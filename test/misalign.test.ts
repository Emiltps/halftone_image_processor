import { describe, expect, it } from 'vitest';
import { createHalftone, generateDots, listInks, placeInks, resolveOptions, type HalftoneInput } from '../src/core/index.ts';
import { createSample } from '../src/sample.ts';
import { flatPlane } from './helpers.ts';

const offsets = (input: HalftoneInput) =>
  listInks(placeInks(resolveOptions(input))).map(({ offset }) => offset!);
const distance = ({ x, y }: { x: number; y: number }) => Math.hypot(x, y);

describe('placeInks', () => {
  it('keeps inks in place by default', () => {
    expect(offsets({}).map(distance)).toEqual([0, 0, 0, 0]);
  });

  it.each([0, 1, 2, 50])('moves every ink but the darkest, within the limit, for shuffle %i', (shuffle) => {
    const [cyan, magenta, yellow, black] = offsets({ misalignment: 10, shuffle });
    expect(distance(black!)).toBe(0);
    for (const offset of [cyan!, magenta!, yellow!]) {
      expect(distance(offset)).toBeGreaterThanOrEqual(6);
      expect(distance(offset)).toBeLessThanOrEqual(10);
    }
    // Far enough apart that no two inks look lined up.
    for (const [a, b] of [[cyan!, magenta!], [magenta!, yellow!], [yellow!, cyan!]] as const) {
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(4);
    }
  });

  it('finds the darkest ink in a palette', () => {
    const palette = ['#ffe800', '#00205b', '#ff48b0'].map((color) => ({ color }));
    expect(offsets({ misalignment: 10, palette }).map((offset) => distance(offset) === 0)).toEqual([false, true, false]);
  });

  it('repeats for the same number, changes for another, and ignores inks that are off', () => {
    const first = offsets({ misalignment: 10, shuffle: 4 });
    expect(offsets({ misalignment: 10, shuffle: 4, inks: { cyan: { enabled: false } } })).toEqual(first);
    expect(offsets({ misalignment: 10, shuffle: 5 })).not.toEqual(first);
  });

  it('uses an offset that is given', () => {
    expect(offsets({ misalignment: 10, inks: { black: { offset: { x: 1, y: 2 } } } })[3]).toEqual({ x: 1, y: 2 });
    expect(() => resolveOptions({ inks: { cyan: { offset: { x: NaN, y: 0 } } } })).toThrow('cyan offset');
  });
});

it('moves the picture with the dots', () => {
  const plane = flatPlane(100, 100, 0);
  for (let y = 40; y < 60; y++) plane.data.fill(1, y * 100 + 40, y * 100 + 60);
  const still = generateDots(plane, { cellSize: 5, angle: 30 });
  const moved = generateDots(plane, { cellSize: 5, angle: 30, offset: { x: 7.5, y: -3 } });
  expect(moved.length).toBe(still.length);
  moved.forEach((dot, i) => {
    expect(dot.x).toBeCloseTo(still[i]!.x + 7.5);
    expect(dot.y).toBeCloseTo(still[i]!.y - 3);
    expect(dot.r).toBeCloseTo(still[i]!.r);
  });
});

it.each([[20, 20], [-20, 13.5], [0, -20]])('leaves no bare edges when moved by %s, %s', (x, y) => {
  const dots = generateDots(flatPlane(90, 50, 1), { cellSize: 8, angle: 15, offset: { x, y } });
  for (let py = 0.5; py < 50; py++) {
    for (let px = 0.5; px < 90; px++) {
      expect(dots.some((d) => Math.hypot(d.x - px, d.y - py) <= d.r + 1e-6)).toBe(true);
    }
  }
});

it('leaves the darkest ink unchanged in the picture', () => {
  const image = createSample();
  const [plain, misaligned] = [0, 12].map((misalignment) => createHalftone(image, { cellSize: 20, misalignment }));
  expect(misaligned!.layers[3]).toEqual(plain!.layers[3]);
  expect(misaligned!.layers[0]).not.toEqual(plain!.layers[0]);
});
