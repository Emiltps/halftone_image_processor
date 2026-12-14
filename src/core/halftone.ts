import { adjustTone } from './adjust.ts';
import { separateCMYK } from './color.ts';
import { placeInks } from './misalign.ts';
import { listInks, resolveOptions } from './options.ts';
import { separatePalette } from './palette.ts';
import { INKS, type Dot, type Halftone, type HalftoneInput, type Layer, type Offset, type Plane, type Raster } from './types.ts';

/** At this radius, in cells, dots reach the cell corners and leave no paper. */
const FULL_RADIUS = Math.SQRT1_2;
const TABLE_SIZE = 1024;

/** Share of a 1x1 cell covered by a centred dot and its overlapping neighbours. */
function coveredArea(r: number): number {
  const circle = Math.PI * r * r;
  if (r <= 0.5) return circle;
  // Past 0.5 the dot leaves its cell on four sides. Neighbours do the same, so
  // the area covered inside a cell is the circle minus those four segments.
  const segment = r * r * Math.acos(0.5 / r) - 0.5 * Math.sqrt(r * r - 0.25);
  return circle - 4 * segment;
}

/** Radius in cells for evenly spaced coverage values from 0 to 1. */
const RADIUS_TABLE = Float64Array.from({ length: TABLE_SIZE + 1 }, (_, i) => {
  if (i === TABLE_SIZE) return FULL_RADIUS;
  const target = i / TABLE_SIZE;
  let low = 0;
  let high = FULL_RADIUS;
  for (let step = 0; step < 40; step++) {
    const mid = (low + high) / 2;
    if (coveredArea(mid) < target) low = mid;
    else high = mid;
  }
  return high;
});

/** Dot radius, as a fraction of the cell size, that covers the given area. */
export function radiusForCoverage(coverage: number): number {
  const clamped = Math.min(1, Math.max(0, coverage));
  // The square root curve near zero is too steep for the table.
  if (clamped <= Math.PI / 4) return Math.sqrt(clamped / Math.PI);
  const position = clamped * TABLE_SIZE;
  const index = Math.min(TABLE_SIZE - 1, Math.floor(position));
  const a = RADIUS_TABLE[index]!;
  const b = RADIUS_TABLE[index + 1]!;
  return a + (b - a) * (position - index);
}

export interface ScreenOptions {
  cellSize: number;
  angle: number;
  dotScale?: number;
  minDot?: number;
  /** Moves the dots and the picture in them. */
  offset?: Offset;
}

/** Turn one ink plane into dots on a grid rotated about the image centre. */
export function generateDots(plane: Plane, options: ScreenOptions): Dot[] {
  const { width, height, data } = plane;
  const { cellSize, angle, dotScale = 1, minDot = 0, offset = { x: 0, y: 0 } } = options;
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const centerX = width / 2;
  const centerY = height / 2;

  // Moving the ink uncovers a strip on one side. Extend the edge pixels to fill it.
  const left = Math.min(0, -Math.ceil(offset.x));
  const right = width + Math.max(0, Math.ceil(-offset.x));
  const top = Math.min(0, -Math.ceil(offset.y));
  const bottom = height + Math.max(0, Math.ceil(-offset.y));

  // Enough cells to reach the corners at any angle.
  const extraX = right - left - width;
  const extraY = bottom - top - height;
  const reach = Math.ceil(Math.hypot(centerX + extraX, centerY + extraY) / cellSize) + 1;
  const columns = reach * 2 + 1;
  const sums = new Float64Array(columns * columns);
  const counts = new Uint32Array(columns * columns);

  // Add every pixel to the rotated cell it falls in, so no detail is skipped.
  for (let y = top; y < bottom; y++) {
    const dy = y + 0.5 - centerY;
    const line = Math.min(height - 1, Math.max(0, y)) * width;
    for (let x = left; x < right; x++) {
      const dx = x + 0.5 - centerX;
      const column = Math.round((dx * cos + dy * sin) / cellSize) + reach;
      const row = Math.round((dy * cos - dx * sin) / cellSize) + reach;
      const cell = row * columns + column;
      sums[cell]! += data[line + Math.min(width - 1, Math.max(0, x))]!;
      counts[cell]!++;
    }
  }

  const dots: Dot[] = [];
  for (let row = 0; row < columns; row++) {
    for (let column = 0; column < columns; column++) {
      const cell = row * columns + column;
      if (counts[cell] === 0) continue;
      const r = radiusForCoverage(sums[cell]! / counts[cell]!) * cellSize * dotScale;
      if (r <= 0 || r < minDot) continue;
      const u = (column - reach) * cellSize;
      const v = (row - reach) * cellSize;
      dots.push({ x: centerX + u * cos - v * sin + offset.x, y: centerY + u * sin + v * cos + offset.y, r });
    }
  }
  return dots;
}

/** Adjust an image, split it into inks and screen each enabled one. */
export function createHalftone(image: Raster, input?: HalftoneInput): Halftone {
  const options = resolveOptions(input);
  const adjusted = adjustTone(image, options.brightness, options.contrast);
  const inks = listInks(placeInks(options));
  const cmyk = options.palette ? null : separateCMYK(adjusted, options.blackAmount);
  const planes = options.palette
    ? separatePalette(adjusted, options.palette.map((ink) => ink.color))
    : INKS.map((ink) => cmyk![ink]);

  const layers: Layer[] = [];
  inks.forEach(({ id, enabled, angle, color, amount = 1, offset }, i) => {
    if (!enabled) return;
    // Coverage follows the area of a dot, so its radius follows the square root.
    const dotScale = options.dotScale * Math.sqrt(amount);
    layers.push({ ink: id, color, dots: generateDots(planes[i]!, { ...options, angle, dotScale, offset }) });
  });
  return { width: image.width, height: image.height, paper: options.paper, layers };
}
