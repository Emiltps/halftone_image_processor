import type { Ink, Plane, Raster } from './types.ts';

export const SRGB_TO_LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

/**
 * Split an image into ink coverage planes.
 *
 * Coverage is calculated in linear light because the eye averages the light
 * reflected by dots and paper. Using sRGB values directly prints too dark.
 *
 * @param blackAmount How much of the shared grey moves into black ink, 0 to 1.
 */
export function separateCMYK(image: Raster, blackAmount: number): Record<Ink, Plane> {
  const { width, height, data } = image;
  const count = width * height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('Image width and height must be positive whole numbers');
  }
  if (data.length !== count * 4) {
    throw new Error(`Expected ${count * 4} bytes of RGBA data, got ${data.length}`);
  }

  const cyan = new Float32Array(count);
  const magenta = new Float32Array(count);
  const yellow = new Float32Array(count);
  const black = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const alpha = data[p + 3]! / 255;
    // Image viewers blend transparency in sRGB, so do the same over white.
    const overWhite = (v: number) => SRGB_TO_LINEAR[Math.round(v * alpha + 255 * (1 - alpha))]!;
    const c = 1 - overWhite(data[p]!);
    const m = 1 - overWhite(data[p + 1]!);
    const y = 1 - overWhite(data[p + 2]!);

    const k = Math.min(c, m, y) * blackAmount;
    black[i] = k;
    if (k < 1) {
      cyan[i] = (c - k) / (1 - k);
      magenta[i] = (m - k) / (1 - k);
      yellow[i] = (y - k) / (1 - k);
    }
  }

  const plane = (values: Float32Array): Plane => ({ width, height, data: values });
  return {
    cyan: plane(cyan),
    magenta: plane(magenta),
    yellow: plane(yellow),
    black: plane(black),
  };
}
