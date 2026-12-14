export const INKS = ['cyan', 'magenta', 'yellow', 'black'] as const;
export type Ink = (typeof INKS)[number];

/** RGBA pixels, 8 bits per channel, as supplied by canvas or sharp. */
export interface Raster {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/** Part of an image to keep, as fractions of its width and height. */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ink coverage per pixel, from 0 (bare paper) to 1 (solid ink). */
export interface Plane {
  width: number;
  height: number;
  data: Float32Array;
}

/** A round dot, in image pixels. */
export interface Dot {
  x: number;
  y: number;
  r: number;
}

/** A distance to the right and down, in image pixels. */
export interface Offset {
  x: number;
  y: number;
}

export interface InkOptions {
  enabled: boolean;
  /** Screen angle in degrees. */
  angle: number;
  /** Hex colour, such as #00aeef. */
  color: string;
  /** Share of the normal ink coverage, 0 to 1. Used to fade inks in and out. Defaults to 1. */
  amount?: number;
  /** Where this ink is printed. Defaults to a place chosen by misalignment and shuffle. */
  offset?: Offset;
}

export interface HalftoneOptions {
  /** Lighter or darker midtones, -1 to 1. */
  brightness: number;
  /** Stronger or flatter tones, -1 to 1. */
  contrast: number;
  /** Distance between dot centres, in image pixels. */
  cellSize: number;
  /** Multiplies every dot radius. 1 reproduces the original tone. */
  dotScale: number;
  /** Dots with a smaller radius than this are left out, in image pixels. */
  minDot: number;
  /** How much of the shared grey moves into black ink, 0 to 1. */
  blackAmount: number;
  /** The furthest an ink can be printed from its place, in image pixels. The darkest ink never moves. */
  misalignment: number;
  /** Whole number that picks the directions inks move in. */
  shuffle: number;
  /** Hex colour behind the dots. */
  paper: string;
  inks: Record<Ink, InkOptions>;
  /** Print with these 2 to 6 inks instead of CMYK. */
  palette: InkOptions[] | null;
}

/** Options as callers supply them. Anything left out uses the default. */
export type HalftoneInput = Partial<Omit<HalftoneOptions, 'inks' | 'palette'>> & {
  inks?: Partial<Record<Ink, Partial<InkOptions>>>;
  palette?: (Pick<InkOptions, 'color'> & Partial<InkOptions>)[] | null;
};

export interface Layer {
  /** A CMYK ink name, or ink-1, ink-2 and so on for a palette. */
  ink: string;
  color: string;
  dots: Dot[];
}

export interface Halftone {
  width: number;
  height: number;
  paper: string;
  /** Enabled inks only, in printing order. */
  layers: Layer[];
}
