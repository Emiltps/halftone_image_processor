import { describe, expect, it } from 'vitest';
import { createHalftone, toSVG, type Halftone } from '../src/core/index.ts';
import { solid } from './helpers.ts';

const groups = (svg: string) => [...svg.matchAll(/<g id="(\w+)"/g)].map((m) => m[1]);

const oneDot: Halftone = {
  width: 20,
  height: 10,
  paper: '#fafafa',
  layers: [{ ink: 'cyan', color: '#00aeef', dots: [{ x: 10.12345, y: 5, r: 2.5 }] }],
};

describe('toSVG', () => {
  it('writes a dot as a circle made of two arcs', () => {
    expect(toSVG(oneDot)).toContain('d="M7.62 5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0z"');
  });

  it('writes the image size, paper and blend mode', () => {
    const svg = toSVG(oneDot);
    expect(svg).toContain('viewBox="0 0 20 10"');
    expect(svg).toContain('<rect id="paper" width="20" height="10" fill="#fafafa"/>');
    expect(svg).toContain('<g id="cyan" fill="#00aeef" style="mix-blend-mode:multiply">');
  });

  it('closes every tag', () => {
    const svg = toSVG(createHalftone(solid(30, 30, [120, 60, 200, 255])));
    const open: string[] = [];
    for (const [, slash, name, selfClosing] of svg.matchAll(/<(\/?)(\w+)[^>]*?(\/?)>/g)) {
      if (slash) expect(open.pop()).toBe(name);
      else if (!selfClosing) open.push(name!);
    }
    expect(open).toEqual([]);
  });

  it('writes one group per enabled ink', () => {
    const image = solid(30, 30, [120, 60, 200, 255]);
    expect(groups(toSVG(createHalftone(image)))).toEqual(['cyan', 'magenta', 'yellow', 'black']);
    const noYellow = createHalftone(image, { inks: { yellow: { enabled: false } } });
    expect(groups(toSVG(noYellow))).toEqual(['cyan', 'magenta', 'black']);
  });

  it('can write a single ink without paper', () => {
    const svg = toSVG(createHalftone(solid(30, 30, [120, 60, 200, 255])), { inks: ['black'], paper: false });
    expect(groups(svg)).toEqual(['black']);
    expect(svg).not.toContain('id="paper"');
  });
});
