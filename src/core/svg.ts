import type { Dot, Halftone, Ink } from './types.ts';

export interface SVGOptions {
  /** Inks to write. Defaults to every layer in the halftone. */
  inks?: readonly Ink[];
  /** Draw the paper colour behind the dots. Defaults to true. */
  paper?: boolean;
}

/** Two decimals is far below what is visible and keeps files small. */
const round = (value: number): number => Math.round(value * 100) / 100;

function dotPath({ x, y, r }: Dot): string {
  const radius = round(r);
  if (radius === 0) return '';
  const diameter = round(radius * 2);
  const arc = `a${radius} ${radius} 0 1 0 `;
  return `M${round(x - radius)} ${round(y)}${arc}${diameter} 0${arc}${-diameter} 0z`;
}

/** Write a halftone as SVG, with one named group per ink. */
export function toSVG(halftone: Halftone, options: SVGOptions = {}): string {
  const { width, height } = halftone;
  const { inks, paper = true } = options;
  const layers = inks ? halftone.layers.filter((l) => inks.includes(l.ink)) : halftone.layers;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs><clipPath id="image-area"><rect width="${width}" height="${height}"/></clipPath></defs>`,
    // Isolation keeps the inks from blending with whatever is behind the SVG.
    '<g clip-path="url(#image-area)" style="isolation:isolate">',
    ...(paper ? [`<rect id="paper" width="${width}" height="${height}" fill="${halftone.paper}"/>`] : []),
    ...layers.map(
      ({ ink, color, dots }) =>
        `<g id="${ink}" fill="${color}" style="mix-blend-mode:multiply"><path d="${dots.map(dotPath).join('')}"/></g>`,
    ),
    '</g>',
    '</svg>',
    '',
  ].join('\n');
}
