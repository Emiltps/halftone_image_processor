import { exportSize, generateDots, type Dot, type Halftone, type Size } from '../core/index.ts';

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const result = canvas.getContext('2d');
  if (!result) throw new Error('This browser cannot draw the preview');
  return result;
}

function fillDots(ctx: CanvasRenderingContext2D, dots: Dot[], color: string): void {
  ctx.fillStyle = color;
  for (const { x, y, r } of dots) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export interface DrawOptions {
  size?: Size;
  /** Draw the paper colour behind the dots. Defaults to true. */
  paper?: boolean;
  /** Draw a single ink instead of all of them. */
  ink?: string;
}

/** Draw a halftone. Dots are drawn at the final size, so they stay sharp. */
export function drawHalftone(canvas: HTMLCanvasElement, halftone: Halftone, options: DrawOptions = {}): void {
  const { width, height } = halftone;
  const { size = exportSize(halftone), paper = true, ink } = options;
  const layers = ink ? halftone.layers.filter((layer) => layer.ink === ink) : halftone.layers;
  const plate = document.createElement('canvas');
  canvas.width = plate.width = size.width;
  canvas.height = plate.height = size.height;

  const ctx = context(canvas);
  const plateCtx = context(plate);
  if (paper) {
    ctx.fillStyle = halftone.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.globalCompositeOperation = 'multiply';
  for (const { dots, color } of layers) {
    // Each ink gets its own plate, so overlapping dots of one ink stay flat.
    plateCtx.setTransform(1, 0, 0, 1, 0, 0);
    plateCtx.clearRect(0, 0, plate.width, plate.height);
    plateCtx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    fillDots(plateCtx, dots, color);
    ctx.drawImage(plate, 0, 0);
  }
  // Free the memory now. It is large, and browsers can be slow to reclaim it.
  plate.width = plate.height = 0;
}

/**
 * Draw a halftone at a fixed size. One with another shape is centred on paper,
 * as happens when an animation moves between different crops.
 */
export function drawFitted(canvas: HTMLCanvasElement, halftone: Halftone, size: Size): void {
  const scaleX = size.width / halftone.width;
  const scaleY = size.height / halftone.height;
  const scale = Math.min(scaleX, scaleY);
  // Images are whole pixels, so ignore differences in shape of about a pixel.
  const fit = (full: number, length: number, pixel: number) =>
    full - length * scale <= Math.max(2, pixel) ? full : Math.max(1, Math.round(length * scale));
  const width = fit(size.width, halftone.width, scaleX);
  const height = fit(size.height, halftone.height, scaleY);
  if (width === size.width && height === size.height) {
    drawHalftone(canvas, halftone, { size });
    return;
  }
  const picture = document.createElement('canvas');
  drawHalftone(picture, halftone, { size: { width, height } });
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = context(canvas);
  ctx.fillStyle = halftone.paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(picture, Math.round((size.width - width) / 2), Math.round((size.height - height) / 2));
  picture.width = picture.height = 0;
}

const DIAL_SIZE = 104;
// Light in the middle, solid at the rim, so the dial shows every dot size.
const DIAL_PLANE = {
  width: DIAL_SIZE,
  height: DIAL_SIZE,
  data: Float32Array.from({ length: DIAL_SIZE ** 2 }, (_, i) => {
    const x = (i % DIAL_SIZE) + 0.5 - DIAL_SIZE / 2;
    const y = Math.floor(i / DIAL_SIZE) + 0.5 - DIAL_SIZE / 2;
    return Math.min(1, 0.08 + (Math.hypot(x, y) / (DIAL_SIZE / 2)) ** 2 * 0.92);
  }),
};

/** Draw an ink's dot screen at its current angle. */
export function drawDial(canvas: HTMLCanvasElement, color: string, angle: number, paper: string): void {
  const scale = Math.max(2, window.devicePixelRatio);
  canvas.width = canvas.height = DIAL_SIZE * scale;
  const ctx = context(canvas);
  ctx.scale(scale, scale);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, DIAL_SIZE, DIAL_SIZE);
  fillDots(ctx, generateDots(DIAL_PLANE, { cellSize: 9, angle }), color);
}
