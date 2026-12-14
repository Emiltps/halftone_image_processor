import { generateDots, type Dot, type Halftone } from '../core/index.ts';

/** Longest canvas edge. Small images are drawn larger so dots stay crisp. */
const MAX_EDGE = 2400;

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

const plate = document.createElement('canvas');

export function drawHalftone(canvas: HTMLCanvasElement, halftone: Halftone): void {
  const { width, height, paper, layers } = halftone;
  const scale = Math.min(2, MAX_EDGE / Math.max(width, height));
  canvas.width = plate.width = Math.max(1, Math.round(width * scale));
  canvas.height = plate.height = Math.max(1, Math.round(height * scale));

  const ctx = context(canvas);
  const plateCtx = context(plate);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'multiply';
  for (const { dots, color } of layers) {
    // Each ink gets its own plate, so overlapping dots of one ink stay flat.
    plateCtx.setTransform(1, 0, 0, 1, 0, 0);
    plateCtx.clearRect(0, 0, plate.width, plate.height);
    plateCtx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    fillDots(plateCtx, dots, color);
    ctx.drawImage(plate, 0, 0);
  }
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
