import { describe, expect, it } from 'vitest';
import { adjustTone, createHalftone, cropToPixels } from '../src/core/index.ts';
import { solid } from './helpers.ts';

/** Grey level after adjustment. */
const tone = (grey: number, brightness: number, contrast: number) =>
  adjustTone(solid(1, 1, [grey, grey, grey, 255]), brightness, contrast).data[0]!;

describe('adjustTone', () => {
  it('returns the same image when nothing changes', () => {
    const image = solid(2, 2, [10, 20, 30, 255]);
    expect(adjustTone(image, 0, 0)).toBe(image);
  });

  it('brightness moves midtones but keeps black and white', () => {
    expect(tone(128, 0.5, 0)).toBeGreaterThan(160);
    expect(tone(128, -0.5, 0)).toBeLessThan(90);
    for (const brightness of [-1, -0.5, 0.5, 1]) {
      expect(tone(0, brightness, 0)).toBe(0);
      expect(tone(255, brightness, 0)).toBe(255);
    }
  });

  it('contrast spreads tones around middle grey', () => {
    expect(tone(100, 0, 0.3)).toBeLessThan(100);
    expect(tone(155, 0, 0.3)).toBeGreaterThan(155);
    expect(tone(100, 0, -0.3)).toBeGreaterThan(100);
    expect(tone(155, 0, -0.3)).toBeLessThan(155);
  });

  it('contrast ends at pure black and white, or flat grey', () => {
    expect([tone(127, 0, 1), tone(128, 0, 1)]).toEqual([0, 255]);
    expect([tone(0, 0, -1), tone(255, 0, -1)]).toEqual([128, 128]);
  });

  it('keeps transparency and leaves the source unchanged', () => {
    const image = solid(1, 1, [100, 100, 100, 77]);
    expect(adjustTone(image, 0.5, 0.5).data[3]).toBe(77);
    expect([...image.data]).toEqual([100, 100, 100, 77]);
  });

  it('changes the dots', () => {
    const image = solid(40, 40, [128, 128, 128, 255]);
    const radius = (brightness: number) => createHalftone(image, { brightness }).layers.at(-1)!.dots[0]!.r;
    expect(radius(0.5)).toBeLessThan(radius(0));
    expect(radius(-0.5)).toBeGreaterThan(radius(0));
  });

  it('rejects values outside the range', () => {
    expect(() => createHalftone(solid(1, 1, [0, 0, 0, 255]), { contrast: 1.5 })).toThrow(/contrast must be between -1 and 1/);
  });
});

describe('cropToPixels', () => {
  it('converts fractions to pixels', () => {
    expect(cropToPixels(200, 100, { x: 0.25, y: 0.1, width: 0.5, height: 0.9 })).toEqual({
      left: 50,
      top: 10,
      width: 100,
      height: 90,
    });
  });

  it('keeps at least one pixel, inside the image', () => {
    expect(cropToPixels(10, 10, { x: 0.999, y: 0.999, width: 0.001, height: 0.001 })).toEqual({
      left: 9,
      top: 9,
      width: 1,
      height: 1,
    });
  });

  it('accepts fractions with rounding errors', () => {
    const crop = { x: 0.7, y: 0.1 + 0.2, width: 0.3, height: 0.7 };
    expect(cropToPixels(100, 100, crop)).toEqual({ left: 70, top: 30, width: 30, height: 70 });
  });

  it.each([
    { x: -0.1, y: 0, width: 1, height: 1 },
    { x: 0.5, y: 0, width: 0.6, height: 1 },
    { x: 0, y: 0, width: 0, height: 1 },
    { x: NaN, y: 0, width: 1, height: 1 },
  ])('rejects %j', (crop) => {
    expect(() => cropToPixels(100, 100, crop)).toThrow(/inside the image/);
  });
});
