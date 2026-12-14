import type { Plane, Raster } from '../src/core/index.ts';

export type RGBA = [number, number, number, number];

export function solid(width: number, height: number, color: RGBA): Raster {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(color, i);
  return { width, height, data };
}

export function flatPlane(width: number, height: number, coverage: number): Plane {
  return { width, height, data: new Float32Array(width * height).fill(coverage) };
}
