import { describe, expect, it } from 'vitest';
import { createHalftone, findPalette, resolveOptions, separatePalette, toSVG, type Raster } from '../src/core/index.ts';
import { solid, type RGBA } from './helpers.ts';

const RISO = ['#0078bf', '#ff48b0', '#ffe800'];

const split = (color: RGBA, inks: string[]) => separatePalette(solid(1, 1, color), inks).map((p) => p.data[0]!);

function stripes(colors: RGBA[], size = 60): Raster {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data.set(colors[Math.floor(((i % size) * colors.length) / size)]!, i * 4);
  }
  return { width: size, height: size, data };
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const isClose = (hex: string, color: RGBA) => channels(hex).every((v, i) => Math.abs(v - color[i]!) < 30);

describe('separatePalette', () => {
  it('prints nothing on white or transparent areas', () => {
    expect(split([255, 255, 255, 255], RISO)).toEqual([0, 0, 0]);
    expect(split([0, 0, 0, 0], RISO)).toEqual([0, 0, 0]);
  });

  it.each([0, 1, 2])('prints ink %s mostly by itself for its own colour', (own) => {
    const [r, g, b] = channels(RISO[own]!);
    split([r!, g!, b!, 255], RISO).forEach((coverage, i) => {
      if (i === own) expect(coverage).toBeGreaterThan(0.85);
      else expect(coverage).toBeLessThan(0.15);
    });
  });

  it('overprints two inks to make a third colour', () => {
    const [blue, pink, yellow] = split([0, 130, 40, 255], RISO);
    expect(blue).toBeGreaterThan(0.5);
    expect(yellow).toBeGreaterThan(0.5);
    expect(pink).toBeLessThan(0.3);
  });

  it('uses more ink as a colour gets darker', () => {
    const total = (grey: number) => split([grey, grey, grey, 255], RISO).reduce((a, b) => a + b);
    const totals = [240, 200, 150, 100, 50].map(total);
    expect(totals).toEqual([...totals].sort((a, b) => a - b));
  });

  it('changes smoothly along a grey ramp', () => {
    const data = Uint8Array.from({ length: 256 * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.floor(i / 4)));
    for (const plane of separatePalette({ width: 256, height: 1, data }, RISO)) {
      for (let x = 1; x < 256; x++) expect(Math.abs(plane.data[x]! - plane.data[x - 1]!)).toBeLessThan(0.06);
    }
  });

  it('keeps every coverage between 0 and 1', () => {
    const colors: RGBA[] = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [0, 0, 0, 255], [90, 70, 20, 255]];
    for (const plane of separatePalette(stripes(colors), RISO)) {
      for (const value of plane.data) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('findPalette', () => {
  const black: RGBA = [20, 20, 25, 255];
  const red: RGBA = [210, 40, 40, 255];
  const blue: RGBA = [30, 90, 200, 255];
  const yellow: RGBA = [240, 200, 30, 255];

  it('finds the colours of an image, darkest first', () => {
    const palette = findPalette(stripes([yellow, black, [255, 255, 255, 255], red, blue]), 4);
    expect(isClose(palette[0]!, black)).toBe(true);
    for (const color of [red, blue, yellow]) expect(palette.some((hex) => isClose(hex, color))).toBe(true);
  });

  it('groups light and dark parts of the same hue', () => {
    const shaded = stripes([red, [130, 25, 25, 255], [70, 13, 13, 255], blue, [18, 55, 125, 255], black]);
    const palette = findPalette(shaded, 3);
    expect(palette.some((hex) => isClose(hex, red))).toBe(true);
    expect(palette.some((hex) => isClose(hex, blue))).toBe(true);
  });

  it.each([2, 3, 4, 5, 6])('always returns %s different colours', (count) => {
    for (const image of [solid(5, 5, [255, 255, 255, 255]), solid(5, 5, black), solid(1, 1, red), stripes([red, blue])]) {
      const palette = findPalette(image, count);
      expect(new Set(palette).size).toBe(count);
      expect(palette).toEqual(palette.filter((color) => /^#[0-9a-f]{6}$/.test(color)));
    }
  });
});

describe('palette option', () => {
  const palette = RISO.map((color) => ({ color }));

  it('replaces the CMYK layers', () => {
    const halftone = createHalftone(solid(30, 30, [90, 90, 90, 255]), { palette });
    expect(halftone.layers.map((l) => [l.ink, l.color])).toEqual([
      ['ink-1', RISO[0]],
      ['ink-2', RISO[1]],
      ['ink-3', RISO[2]],
    ]);
    expect(toSVG(halftone, { inks: ['ink-2'] })).toContain('<g id="ink-2" fill="#ff48b0"');
  });

  it('keeps ink names when one is turned off', () => {
    const inks = palette.map((ink, i) => ({ ...ink, enabled: i !== 0 }));
    const { layers } = createHalftone(solid(30, 30, [90, 90, 90, 255]), { palette: inks });
    expect(layers.map((l) => l.ink)).toEqual(['ink-2', 'ink-3']);
  });

  it('gives each ink its own angle', () => {
    const six = resolveOptions({ palette: [...palette, ...palette] }).palette!;
    expect(new Set(six.map((ink) => ink.angle)).size).toBe(6);
  });

  it.each([1, 7])('rejects %s inks', (count) => {
    expect(() => resolveOptions({ palette: Array(count).fill({ color: '#000000' }) })).toThrow(/2 to 6 ink colours/);
  });

  it('rejects colours that are not hex', () => {
    expect(() => resolveOptions({ palette: [{ color: 'red' }, { color: '#000' }] })).toThrow(/ink-1 color/);
  });
});
