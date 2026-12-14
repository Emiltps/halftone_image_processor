import type { Raster } from './core/index.ts';

const BALLS = [
  { x: 0.27, y: 0.4, r: 0.19, color: [235, 64, 52] },
  { x: 0.66, y: 0.3, r: 0.15, color: [250, 205, 40] },
  { x: 0.52, y: 0.63, r: 0.2, color: [40, 120, 215] },
  { x: 0.83, y: 0.62, r: 0.12, color: [60, 170, 90] },
] as const;

/** A copyright-free test picture: shaded balls, a soft backdrop and a grey ramp. */
export function createSample(width = 960, height = 720): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = y / height;
      let color: number[] = [250 - 45 * v, 225 - 60 * v, 215 + 10 * v];
      if (v > 0.9) {
        color = Array(3).fill((x / (width - 1)) * 255);
      } else {
        for (const ball of BALLS) {
          const radius = ball.r * width;
          const dx = (x - ball.x * width) / radius;
          const dy = (y - ball.y * height) / radius;
          const d = dx * dx + dy * dy;
          if (d >= 1) continue;
          const light = Math.max(0, -0.5 * dx - 0.6 * dy + 0.62 * Math.sqrt(1 - d));
          const shine = light ** 24 * 200;
          color = ball.color.map((c) => c * (0.2 + 0.85 * light) + shine);
        }
      }
      data.set([color[0]!, color[1]!, color[2]!, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}
