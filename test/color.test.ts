import { describe, expect, it } from 'vitest';
import { INKS, separateCMYK } from '../src/core/index.ts';
import { solid, type RGBA } from './helpers.ts';

/** [cyan, magenta, yellow, black] for a single pixel. */
function split(color: RGBA, blackAmount = 1): number[] {
  const planes = separateCMYK(solid(1, 1, color), blackAmount);
  return INKS.map((ink) => planes[ink].data[0]!);
}

describe('separateCMYK', () => {
  it.each<[string, RGBA, number[]]>([
    ['white uses no ink', [255, 255, 255, 255], [0, 0, 0, 0]],
    ['black uses only black', [0, 0, 0, 255], [0, 0, 0, 1]],
    ['red uses magenta and yellow', [255, 0, 0, 255], [0, 1, 1, 0]],
    ['green uses cyan and yellow', [0, 255, 0, 255], [1, 0, 1, 0]],
    ['blue uses cyan and magenta', [0, 0, 255, 255], [1, 1, 0, 0]],
    ['transparent pixels are paper', [0, 0, 0, 0], [0, 0, 0, 0]],
  ])('%s', (_, color, expected) => {
    expect(split(color)).toEqual(expected);
  });

  it('measures grey in linear light', () => {
    // sRGB 188 reflects about half the light of white.
    expect(split([188, 188, 188, 255])[3]).toBeCloseTo(0.5, 1);
  });

  it('builds grey from colour inks when blackAmount is 0', () => {
    const [c, m, y, k] = split([128, 128, 128, 255], 0);
    expect(k).toBe(0);
    expect(c).toBeGreaterThan(0.5);
    expect(m).toBe(c);
    expect(y).toBe(c);
  });

  it.each([0, 0.4, 1])('keeps the same reflected light with blackAmount %s', (blackAmount) => {
    const [c, , , k] = split([60, 140, 200, 255], blackAmount);
    const [reference] = split([60, 140, 200, 255], 0);
    expect((1 - c!) * (1 - k!)).toBeCloseTo(1 - reference!, 5);
  });

  it('rejects pixel data of the wrong length', () => {
    expect(() => separateCMYK({ width: 2, height: 2, data: new Uint8Array(4) }, 1)).toThrow(/16 bytes/);
  });
});
