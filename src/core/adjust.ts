import type { Crop, Raster } from './types.ts';

/**
 * Change brightness and contrast before dots are made. Both run from -1 to 1,
 * and 0 leaves the image as it is.
 *
 * Brightness bends the midtones and keeps black and white fixed, so white areas
 * stay free of dots. Contrast pushes tones away from middle grey, or towards it.
 */
export function adjustTone(image: Raster, brightness: number, contrast: number): Raster {
  if (brightness === 0 && contrast === 0) return image;

  const exponent = 4 ** -brightness;
  const slope = Math.tan(((contrast + 1) * Math.PI) / 4);
  const table = Uint8ClampedArray.from({ length: 256 }, (_, i) => {
    const bright = (i / 255) ** exponent;
    return ((bright - 0.5) * slope + 0.5) * 255;
  });

  const data = new Uint8ClampedArray(image.data.length);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = table[image.data[i]!]!;
    data[i + 1] = table[image.data[i + 1]!]!;
    data[i + 2] = table[image.data[i + 2]!]!;
    data[i + 3] = image.data[i + 3]!;
  }
  return { width: image.width, height: image.height, data };
}

/**
 * Turn a crop in fractions into whole pixels, always at least 1 x 1.
 *
 * Callers crop while decoding, before shrinking, to keep the most detail.
 */
export function cropToPixels(
  width: number,
  height: number,
  crop: Crop,
): { left: number; top: number; width: number; height: number } {
  const { x, y, width: w, height: h } = crop;
  // Allow for rounding errors in values such as 0.7 + 0.3.
  const limit = 1 + 1e-9;
  if (!(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= limit && y + h <= limit)) {
    throw new Error('Crop must stay inside the image, with left, top, width and height as fractions from 0 to 1');
  }
  const left = Math.min(width - 1, Math.round(x * width));
  const top = Math.min(height - 1, Math.round(y * height));
  const right = Math.min(width, Math.round((x + w) * width));
  const bottom = Math.min(height, Math.round((y + h) * height));
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}
