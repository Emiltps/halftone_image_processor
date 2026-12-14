export interface Size {
  width: number;
  height: number;
}

/** Larger pictures run out of memory in many browsers. */
export const EXPORT_LIMITS = { edge: 12_000, pixels: 80_000_000 } as const;

const DEFAULT_SCALE = 2;
const DEFAULT_EDGE = 2400;

/** The widest PNG or JPG allowed for an image of this shape. */
export function maxExportWidth({ width, height }: Size): number {
  const ratio = width / height;
  const byEdge = EXPORT_LIMITS.edge * Math.min(1, ratio);
  const byPixels = Math.sqrt(EXPORT_LIMITS.pixels * ratio);
  return Math.max(1, Math.floor(Math.min(byEdge, byPixels)));
}

/**
 * Size of an exported PNG or JPG that keeps the shape of the image. Without a
 * width, it is twice the size of the image, up to 2400 pixels on the long edge.
 */
export function exportSize(image: Size, width?: number): Size {
  const max = maxExportWidth(image);
  if (width === undefined) {
    const scale = Math.min(DEFAULT_SCALE, DEFAULT_EDGE / Math.max(image.width, image.height));
    width = Math.min(max, Math.max(1, Math.round(image.width * scale)));
  }
  if (!Number.isInteger(width) || width < 1 || width > max) {
    throw new Error(`Width must be a whole number from 1 to ${max} for this image, got ${width}`);
  }
  return { width, height: Math.max(1, Math.round((width * image.height) / image.width)) };
}
