export const INKS = ['cyan', 'magenta', 'yellow', 'black'] as const;
export type Ink = (typeof INKS)[number];

/** RGBA pixels, 8 bits per channel, as supplied by canvas or sharp. */
export interface Raster {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/** Ink coverage per pixel, from 0 (bare paper) to 1 (solid ink). */
export interface Plane {
  width: number;
  height: number;
  data: Float32Array;
}
