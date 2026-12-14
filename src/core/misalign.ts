import { listInks } from './options.ts';
import { lightness } from './palette.ts';
import { INKS, type HalftoneOptions, type InkOptions, type Offset } from './types.ts';

/** Repeatable random numbers from 0 to 1 (mulberry32), so a picture looks the same every time it is made. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * Give every ink its offset, as on a press that is not lined up.
 *
 * The darkest ink stays in place to keep the picture readable. Inks that are
 * turned off count too, so turning one on or off never moves the others.
 */
export function placeInks(options: HalftoneOptions): HalftoneOptions {
  const { misalignment, shuffle } = options;
  const inks = listInks(options);
  const light = inks.map((ink) => lightness(ink.color));
  const darkest = light.indexOf(Math.min(...light));
  const random = createRandom(shuffle);
  const start = random();
  let moved = 0;
  const offsets = inks.map(({ offset }, i): Offset => {
    if (offset) return offset;
    if (i === darkest || misalignment === 0) return { x: 0, y: 0 };
    // Directions are spread out, because inks that move together look lined up.
    const turn = (start + (moved++ + random() * 0.5) / (inks.length - 1)) * Math.PI * 2;
    const distance = misalignment * (0.6 + 0.4 * random());
    return { x: Math.cos(turn) * distance, y: Math.sin(turn) * distance };
  });

  if (options.palette) {
    return { ...options, palette: options.palette.map((ink, i): InkOptions => ({ ...ink, offset: offsets[i]! })) };
  }
  const placed = { ...options.inks };
  INKS.forEach((ink, i) => (placed[ink] = { ...placed[ink], offset: offsets[i]! }));
  return { ...options, inks: placed };
}
