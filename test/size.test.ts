import { describe, expect, it } from 'vitest';
import { EXPORT_LIMITS, exportSize, maxExportWidth } from '../src/core/index.ts';

describe('exportSize', () => {
  it('keeps the shape of the image', () => {
    expect(exportSize({ width: 960, height: 720 }, 4000)).toEqual({ width: 4000, height: 3000 });
  });

  it('defaults to twice the image, up to 2400 pixels', () => {
    expect(exportSize({ width: 400, height: 300 })).toEqual({ width: 800, height: 600 });
    expect(exportSize({ width: 1200, height: 1600 })).toEqual({ width: 1800, height: 2400 });
  });

  it('never rounds a side down to nothing', () => {
    expect(exportSize({ width: 1600, height: 1 }, 100)).toEqual({ width: 100, height: 1 });
  });

  it.each([
    [1600, 1600],
    [1600, 200],
    [200, 1600],
    [1600, 1067],
  ])('allows the widest size within the limits for %s x %s', (width, height) => {
    const size = exportSize({ width, height }, maxExportWidth({ width, height }));
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(EXPORT_LIMITS.edge);
    // Rounding the height can add up to half a row.
    expect(size.width * (size.height - 0.5)).toBeLessThanOrEqual(EXPORT_LIMITS.pixels);
  });

  it.each([0, -5, 10.5, NaN, 99_999])('rejects a width of %s', (width) => {
    expect(() => exportSize({ width: 100, height: 100 }, width)).toThrow(/Width must be/);
  });
});
