import { createHalftone } from './halftone.ts';
import { placeInks } from './misalign.ts';
import { mixColors } from './palette.ts';
import { INKS, type Crop, type Halftone, type HalftoneOptions, type InkOptions, type Raster } from './types.ts';

/** One point on an animation timeline. */
export interface Keyframe {
  options: HalftoneOptions;
  /** Part of the image to show, or null for all of it. */
  crop: Crop | null;
  /** Time to the next keyframe. On the last one, only used when the animation loops. */
  seconds: number;
}

export interface Moment {
  from: Keyframe;
  to: Keyframe;
  /** How far it is from one to the other, 0 to 1. Eased, so it is not in step with time. */
  progress: number;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Change by equal ratios. Going from 40 to 20 then looks as fast as going from 20 to 10. */
const mixRatio = (a: number, b: number, t: number) => a * (b / a) ** t;

/** Start and stop gently. */
const ease = (t: number) => t * t * (3 - 2 * t);

/** Length of an animation in seconds. */
export function timelineLength(frames: readonly Keyframe[]): number {
  return frames.slice(0, -1).reduce((sum, frame) => sum + frame.seconds, 0);
}

/** Return to the first keyframe after the last one, so the animation can repeat without a jump. */
export function closeLoop(frames: readonly Keyframe[]): Keyframe[] {
  return [...frames, ...frames.slice(0, 1)];
}

/** Find the keyframes on either side of a time. Times outside the timeline use the nearest end. */
export function frameAt(frames: readonly Keyframe[], time: number): Moment {
  if (frames.length === 0) throw new Error('The timeline has no frames');
  let start = 0;
  for (let i = 0; i < frames.length - 1; i++) {
    const from = frames[i]!;
    if (time < start + from.seconds) {
      return { from, to: frames[i + 1]!, progress: ease(Math.max(0, (time - start) / from.seconds)) };
    }
    start += from.seconds;
  }
  const last = frames.at(-1)!;
  return { from: last, to: last, progress: 0 };
}

export function mixCrop(a: Crop | null, b: Crop | null, t: number): Crop | null {
  if (!a && !b) return null;
  const full: Crop = { x: 0, y: 0, width: 1, height: 1 };
  const from = a ?? full;
  const to = b ?? full;
  return {
    x: mix(from.x, to.x, t),
    y: mix(from.y, to.y, t),
    width: mix(from.width, to.width, t),
    height: mix(from.height, to.height, t),
  };
}

/** A square grid looks the same every 90 degrees, so turn whichever way is shorter. */
function mixAngles(a: number, b: number, t: number): number {
  const turn = ((((b - a) % 90) + 135) % 90) - 45;
  return a + turn * t;
}

const amountOf = (ink: InkOptions) => (ink.enabled ? (ink.amount ?? 1) : 0);

function mixInk(a: InkOptions, b: InkOptions, t: number): InkOptions {
  return {
    enabled: a.enabled || b.enabled,
    angle: mixAngles(a.angle, b.angle, t),
    color: mixColors(a.color, b.color, t),
    amount: mix(amountOf(a), amountOf(b), t),
    offset: { x: mix(a.offset?.x ?? 0, b.offset?.x ?? 0, t), y: mix(a.offset?.y ?? 0, b.offset?.y ?? 0, t) },
  };
}

/** Scale the amount of every ink in use. */
function fade(options: HalftoneOptions, share: number): HalftoneOptions {
  const fadeInk = (ink: InkOptions): InkOptions => ({ ...ink, amount: (ink.amount ?? 1) * share });
  const { cyan, magenta, yellow, black } = options.inks;
  return {
    ...options,
    inks: { cyan: fadeInk(cyan), magenta: fadeInk(magenta), yellow: fadeInk(yellow), black: fadeInk(black) },
    palette: options.palette?.map(fadeInk) ?? null,
  };
}

/**
 * Make the halftone part of the way between two sets of options.
 *
 * Matching inks change into each other. Different sets, such as CMYK and a
 * palette, are both drawn while one shrinks and the other grows.
 */
export function createTween(image: Raster, start: HalftoneOptions, end: HalftoneOptions, t: number): Halftone {
  if (t <= 0) return createHalftone(image, start);
  if (t >= 1) return createHalftone(image, end);
  // Work out where each ink is at both ends, so it can slide from one place to the other.
  const a = placeInks(start);
  const b = placeInks(end);

  const shared = {
    brightness: mix(a.brightness, b.brightness, t),
    contrast: mix(a.contrast, b.contrast, t),
    cellSize: mixRatio(a.cellSize, b.cellSize, t),
    dotScale: mix(a.dotScale, b.dotScale, t),
    minDot: mix(a.minDot, b.minDot, t),
    blackAmount: mix(a.blackAmount, b.blackAmount, t),
    paper: mixColors(a.paper, b.paper, t),
  };

  if (a.palette?.length === b.palette?.length) {
    const inks = { ...a.inks };
    for (const ink of INKS) inks[ink] = mixInk(a.inks[ink], b.inks[ink], t);
    const palette = a.palette?.map((ink, i) => mixInk(ink, b.palette![i]!, t)) ?? null;
    return createHalftone(image, { ...shared, inks, palette });
  }

  const leaving = createHalftone(image, { ...fade(a, 1 - t), ...shared });
  const arriving = createHalftone(image, { ...fade(b, t), ...shared });
  // Two palettes would both start at ink-1, so number the second after the first.
  const offset = a.palette && b.palette ? a.palette.length : 0;
  const renamed = arriving.layers.map((layer) =>
    offset ? { ...layer, ink: `ink-${Number(layer.ink.slice(4)) + offset}` } : layer,
  );
  return { ...leaving, layers: [...leaving.layers, ...renamed] };
}
