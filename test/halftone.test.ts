import { describe, expect, it } from 'vitest';
import { createHalftone, generateDots, resolveOptions, type Dot } from '../src/core/index.ts';
import { flatPlane, solid } from './helpers.ts';

/** Share of sample points in the rectangle that fall under at least one dot. */
function measureCoverage(dots: Dot[], x0: number, y0: number, x1: number, y1: number): number {
  const step = 0.5;
  let inside = 0;
  let total = 0;
  for (let y = y0 + step / 2; y < y1; y += step) {
    for (let x = x0 + step / 2; x < x1; x += step) {
      total++;
      if (dots.some((d) => (d.x - x) ** 2 + (d.y - y) ** 2 <= d.r ** 2 + 1e-6)) inside++;
    }
  }
  return inside / total;
}

describe('generateDots', () => {
  it.each([0.1, 0.5, 0.75, 0.9])('covers the requested share of the area: %s', (coverage) => {
    const dots = generateDots(flatPlane(100, 80, coverage), { cellSize: 10, angle: 15 });
    expect(Math.abs(measureCoverage(dots, 0, 0, 100, 80) - coverage)).toBeLessThan(0.02);
  });

  it.each([0, 15, 45, 75])('leaves no gaps at full coverage, up to the corners, at %s degrees', (angle) => {
    const dots = generateDots(flatPlane(90, 50, 1), { cellSize: 8, angle });
    // Pixel centres are the finest detail the source holds.
    for (let y = 0.5; y < 50; y++) {
      for (let x = 0.5; x < 90; x++) {
        expect(dots.some((d) => Math.hypot(d.x - x, d.y - y) <= d.r + 1e-6)).toBe(true);
      }
    }
  });

  it('makes no dots without ink', () => {
    expect(generateDots(flatPlane(50, 50, 0), { cellSize: 8, angle: 0 })).toEqual([]);
  });

  it('drops dots below minDot', () => {
    const plane = flatPlane(50, 50, 0.01);
    expect(generateDots(plane, { cellSize: 8, angle: 0 }).length).toBeGreaterThan(0);
    expect(generateDots(plane, { cellSize: 8, angle: 0, minDot: 1 })).toEqual([]);
  });

  it('puts bigger dots where the image is darker', () => {
    const plane = flatPlane(100, 20, 0);
    plane.data.forEach((_, i) => (plane.data[i] = (i % 100) / 100));
    const row = generateDots(plane, { cellSize: 10, angle: 0 }).filter((d) => d.y === 10);
    const radii = row.sort((a, b) => a.x - b.x).map((d) => d.r);
    expect(radii.length).toBeGreaterThan(5);
    expect(radii).toEqual([...radii].sort((a, b) => a - b));
  });
});

describe('createHalftone', () => {
  it('returns enabled inks only', () => {
    const result = createHalftone(solid(20, 20, [90, 90, 90, 255]), {
      inks: { cyan: { enabled: false }, yellow: { enabled: false } },
    });
    expect(result.layers.map((l) => l.ink)).toEqual(['magenta', 'black']);
  });

  it('prints red with magenta and yellow dots only', () => {
    const { layers } = createHalftone(solid(20, 20, [255, 0, 0, 255]));
    expect(layers.filter((l) => l.dots.length > 0).map((l) => l.ink)).toEqual(['magenta', 'yellow']);
  });
});

describe('resolveOptions', () => {
  it('keeps the other defaults when one ink setting changes', () => {
    const { inks, cellSize } = resolveOptions({ inks: { cyan: { angle: 30 } } });
    expect(inks.cyan).toEqual({ enabled: true, angle: 30, color: '#00aeef' });
    expect(cellSize).toBe(8);
  });

  it.each([
    [{ cellSize: 0 }, /cellSize/],
    [{ cellSize: NaN }, /cellSize/],
    [{ blackAmount: 2 }, /blackAmount/],
    [{ paper: 'red"/><script>' }, /paper/],
    [{ inks: { black: { angle: Infinity } } }, /black angle/],
  ])('rejects %j', (input, message) => {
    expect(() => resolveOptions(input)).toThrow(message);
  });
});
