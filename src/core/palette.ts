import { SRGB_TO_LINEAR } from './color.ts';
import type { Plane, Raster } from './types.ts';

type RGB = [number, number, number];

/** Read #rgb or #rrggbb as 0 to 255 values. */
function parseHex(color: string): RGB {
  const hex = color.length === 4 ? [...color.slice(1)].map((c) => c + c).join('') : color.slice(1);
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
}

const toHex = (rgb: RGB): string =>
  `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

/** A colour part of the way between two others. */
export function mixColors(a: string, b: string, t: number): string {
  const to = parseHex(b);
  return toHex(parseHex(a).map((v, c) => v + (to[c]! - v) * t) as RGB);
}

// Matching image colours to inks

/** Colours along each side of the lookup cube. */
const CUBE = 17;
const CUBE_STEP = 255 / (CUBE - 1);
const SWEEPS = 80;
/** Share of each colour channel in perceived lightness. */
const LIGHTNESS = [0.2126, 0.7152, 0.0722] as const;
/** Light reflected by a colour, 0 to 1. */
export const lightness = (color: string): number =>
  parseHex(color).reduce((sum, v, c) => sum + SRGB_TO_LINEAR[v]! * LIGHTNESS[c]!, 0);

/** How much matching lightness matters compared with matching hue. */
const LIGHTNESS_WEIGHT = 2;
/** A slight preference for less ink, so similar colours get similar dots. */
const INK_COST = 0.002;

/**
 * Find the ink coverages that come closest to a colour in linear light.
 *
 * Dots at different angles overlap at random, so each ink multiplies the light
 * by (1 - a) + a * ink. That is linear in any one coverage, which gives an
 * exact best value for each ink in turn while the others stay fixed.
 */
function solveCoverage(target: RGB, inks: RGB[], result: Float32Array, offset: number): void {
  // Errors in dark colours are more visible than equal errors in light ones.
  // Half of each weight comes from overall lightness. Otherwise the nearly empty
  // blue channel of a bright yellow would count more than the yellow itself.
  const weigh = (light: number) => (light + 0.02) ** -1.1;
  const targetLight = target.reduce((sum, v, c) => sum + v * LIGHTNESS[c]!, 0);
  const weights = target.map((v) => weigh((v + targetLight) / 2));
  const lightWeight = LIGHTNESS_WEIGHT * weigh(targetLight);
  const coverage = new Float64Array(inks.length);

  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    let moved = 0;
    for (let i = 0; i < inks.length; i++) {
      let top = 0;
      let bottom = INK_COST;
      let light = 0;
      let lightDrop = 0;
      for (let c = 0; c < 3; c++) {
        let others = 1;
        for (let j = 0; j < inks.length; j++) {
          if (j !== i) others *= 1 - coverage[j]! * (1 - inks[j]![c]!);
        }
        // Light lost in this channel if the ink were solid.
        const drop = others * (1 - inks[i]![c]!);
        top += weights[c]! * drop * (others - target[c]!);
        bottom += weights[c]! * drop * drop;
        light += others * LIGHTNESS[c]!;
        lightDrop += drop * LIGHTNESS[c]!;
      }
      top += lightWeight * lightDrop * (light - targetLight);
      bottom += lightWeight * lightDrop * lightDrop;
      const next = Math.min(1, Math.max(0, top / bottom));
      moved = Math.max(moved, Math.abs(next - coverage[i]!));
      coverage[i] = next;
    }
    if (moved < 1e-4) break;
  }
  result.set(coverage, offset);
}

/** Coverages for a cube of evenly spaced sRGB colours. */
function buildCube(colors: readonly string[]): Float32Array {
  const inks = colors.map((color) => parseHex(color).map((v) => SRGB_TO_LINEAR[v]!) as RGB);
  const cube = new Float32Array(CUBE ** 3 * inks.length);
  const levels = Array.from({ length: CUBE }, (_, i) => SRGB_TO_LINEAR[Math.round(i * CUBE_STEP)]!);
  let offset = 0;
  for (const r of levels) {
    for (const g of levels) {
      for (const b of levels) {
        solveCoverage([r, g, b], inks, cube, offset);
        offset += inks.length;
      }
    }
  }
  return smoothCube(cube, inks.length);
}

/**
 * Average each colour with its neighbours along the three axes. When the inks
 * cannot make a colour, the best mix can change suddenly, which shows as bands.
 */
function smoothCube(cube: Float32Array, inks: number): Float32Array {
  let current = cube;
  for (const stride of [inks, CUBE * inks, CUBE * CUBE * inks]) {
    const next = current.slice();
    for (let i = 0; i < current.length; i++) {
      const position = Math.floor(i / stride) % CUBE;
      // Outer faces stay exact, so white stays clean and solid colours solid.
      if (position === 0 || position === CUBE - 1) continue;
      next[i] = (current[i - stride]! + 2 * current[i]! + current[i + stride]!) / 4;
    }
    current = next;
  }
  return current;
}

/**
 * Most changes leave the inks alone, so keep the last cubes. Two are needed
 * while an animation moves from one palette to another.
 */
const cubes = new Map<string, Float32Array>();

function cubeFor(colors: readonly string[]): Float32Array {
  const key = colors.join();
  const cube = cubes.get(key) ?? buildCube(colors);
  // Adding it again marks it as the newest.
  cubes.delete(key);
  cubes.set(key, cube);
  if (cubes.size > 2) cubes.delete(cubes.keys().next().value!);
  return cube;
}

/** Split an image into one coverage plane for each ink colour. */
export function separatePalette(image: Raster, colors: readonly string[]): Plane[] {
  const { width, height, data } = image;
  const cube = cubeFor(colors);

  const inks = colors.length;
  const planes = colors.map(() => new Float32Array(width * height));
  const strides = [CUBE * CUBE * inks, CUBE * inks, inks] as const;
  const low = [0, 0, 0];
  const part = [0, 0, 0];

  for (let i = 0; i < width * height; i++) {
    const alpha = data[i * 4 + 3]! / 255;
    for (let c = 0; c < 3; c++) {
      const value = (data[i * 4 + c]! * alpha + 255 * (1 - alpha)) / CUBE_STEP;
      low[c] = Math.min(CUBE - 2, Math.floor(value));
      part[c] = value - low[c]!;
    }
    const base = low[0]! * strides[0] + low[1]! * strides[1] + low[2]! * strides[2];
    // Blend the eight surrounding cube colours.
    for (let corner = 0; corner < 8; corner++) {
      let weight = 1;
      let index = base;
      for (let c = 0; c < 3; c++) {
        if (corner & (1 << c)) {
          weight *= part[c]!;
          index += strides[c]!;
        } else {
          weight *= 1 - part[c]!;
        }
      }
      if (weight === 0) continue;
      for (let ink = 0; ink < inks; ink++) planes[ink]![i]! += weight * cube[index + ink]!;
    }
  }
  return planes.map((values) => ({ width, height, data: values }));
}

// Finding ink colours in an image

/** OKLab: distances in this space are close to how different colours look. */
function toOklab([r, g, b]: RGB): RGB {
  const [lr, lg, lb] = [r, g, b].map((v) => SRGB_TO_LINEAR[Math.round(v)]!) as RGB;
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

interface Sample {
  rgb: RGB;
  lightness: number;
  chroma: number;
  /** Position used for grouping, see groupPosition. */
  position: RGB;
}

const MAX_SAMPLES = 12_000;
/**
 * Dividing by lightness cancels shading: the lit and shaded sides of one object
 * land in the same place. A little lightness is kept to tell greys apart.
 */
const groupPosition = ([l, a, b]: RGB): RGB => [l * 0.12, a / Math.max(l, 0.1), b / Math.max(l, 0.1)];
const distance = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Common riso inks, for starting a palette or filling one up. */
export const RISO_COLORS = ['#0078bf', '#ff48b0', '#ffe800', '#00a95c', '#ff6c2f', '#765ba7'];

/**
 * Pick ink colours that suit an image, darkest first.
 *
 * The darkest ink holds the shadows. The rest are the strongest versions of the
 * main hues, because paper showing between dots already provides paler tints.
 */
export function findPalette(image: Raster, count: number): string[] {
  const { width, height, data } = image;
  const samples: Sample[] = [];
  const step = Math.max(1, Math.sqrt((width * height) / MAX_SAMPLES));
  for (let y = step / 2; y < height; y += step) {
    for (let x = step / 2; x < width; x += step) {
      const p = (Math.floor(y) * width + Math.floor(x)) * 4;
      const alpha = data[p + 3]! / 255;
      const rgb = [0, 1, 2].map((c) => data[p + c]! * alpha + 255 * (1 - alpha)) as RGB;
      const lab = toOklab(rgb);
      const chroma = Math.hypot(lab[1], lab[2]);
      // Bare paper needs no ink.
      if (lab[0] < 0.96 || chroma > 0.04) {
        samples.push({ rgb, lightness: lab[0], chroma, position: groupPosition(lab) });
      }
    }
  }

  const palette: string[] = [];
  const isNew = (color: string) => {
    const lab = toOklab(parseHex(color));
    return palette.every((other) => {
      const [l, a, b] = toOklab(parseHex(other));
      return Math.hypot(lab[0] - l, lab[1] - a, lab[2] - b) > 0.06;
    });
  };
  const average = (group: Sample[], weigh: (sample: Sample) => number): RGB => {
    const sum: RGB = [0, 0, 0];
    let total = 0;
    for (const sample of group) {
      const weight = weigh(sample);
      total += weight;
      for (let c = 0; c < 3; c++) sum[c]! += sample.rgb[c]! * weight;
    }
    return sum.map((v) => v / total) as RGB;
  };

  if (samples.length > 0) {
    samples.sort((a, b) => a.lightness - b.lightness);
    palette.push(toHex(average(samples.slice(0, Math.ceil(samples.length * 0.02)), () => 1)));

    const centers = chooseCenters(samples, count - 1);
    const groups = centers.map((): Sample[] => []);
    for (let round = 0; round < 12; round++) {
      groups.forEach((group) => (group.length = 0));
      for (const sample of samples) {
        let nearest = 0;
        for (let i = 1; i < centers.length; i++) {
          if (distance(sample.position, centers[i]!) < distance(sample.position, centers[nearest]!)) nearest = i;
        }
        groups[nearest]!.push(sample);
      }
      groups.forEach((group, i) => {
        if (group.length === 0) return;
        let total = 0;
        const sum: RGB = [0, 0, 0];
        for (const { position, chroma } of group) {
          const weight = 0.02 + chroma;
          total += weight;
          for (let c = 0; c < 3; c++) sum[c]! += position[c]! * weight;
        }
        centers[i] = sum.map((v) => v / total) as RGB;
      });
    }
    for (const group of groups) {
      if (group.length === 0) continue;
      // A group can hold two hues, such as yellow and green. Their average is
      // muddy, so use the hue that fills the most of the group.
      const hue = mainHue(group);
      const color = toHex(average(group, (sample) => (0.01 + sample.chroma) ** 3 * likeness(sample.position, hue)));
      if (isNew(color)) palette.push(color);
    }
  }
  // The image may have fewer colours than asked for.
  for (const color of RISO_COLORS) {
    if (palette.length < count && isNew(color)) palette.push(color);
  }
  return palette.sort((a, b) => toOklab(parseHex(a))[0] - toOklab(parseHex(b))[0]);
}

/** How alike two hues are, from 0 to 1. */
const likeness = (a: RGB, b: RGB) => Math.exp(-distance(a, b) / 0.004);

/** The position with the most similar colour around it, counting vivid colour more, since paper gives pale tints. */
function mainHue(group: Sample[]): RGB {
  const candidates = 40;
  let best = group[0]!.position;
  let bestScore = -1;
  for (let i = 0; i < candidates; i++) {
    const { position } = group[Math.floor(((i + 0.5) * group.length) / candidates)]!;
    const score = group.reduce((sum, s) => sum + (0.01 + s.chroma) ** 2 * likeness(s.position, position), 0);
    if (score > bestScore) {
      bestScore = score;
      best = position;
    }
  }
  return best;
}

/** Start from colours that are common or vivid, and far from each other. */
function chooseCenters(samples: Sample[], count: number): RGB[] {
  const weight = (sample: Sample) => 0.02 + sample.chroma;
  let first = samples[0]!;
  for (const sample of samples) if (weight(sample) > weight(first)) first = sample;
  const centers: RGB[] = [first.position];
  const nearest = samples.map((sample) => distance(sample.position, first.position));
  while (centers.length < count) {
    let best = 0;
    for (let i = 1; i < samples.length; i++) {
      if (nearest[i]! * weight(samples[i]!) > nearest[best]! * weight(samples[best]!)) best = i;
    }
    if (nearest[best] === 0) break;
    const center = samples[best]!.position;
    centers.push(center);
    samples.forEach((sample, i) => (nearest[i] = Math.min(nearest[i]!, distance(sample.position, center))));
  }
  return centers;
}
