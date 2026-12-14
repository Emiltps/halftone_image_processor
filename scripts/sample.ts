// Writes a source image, its halftone and a side-by-side PNG to out/sample,
// then checks that the halftone has roughly the same tone as the source.
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { createHalftone, toSVG } from '../src/core/index.ts';
import { createSample } from '../src/sample.ts';

const folder = 'out/sample';
await mkdir(folder, { recursive: true });

const image = createSample();
const { width, height } = image;
const source = await sharp(image.data, { raw: { width, height, channels: 4 } }).png().toBuffer();
const svg = toSVG(createHalftone(image));
const rendered = await sharp(Buffer.from(svg)).png().toBuffer();

await writeFile(`${folder}/source.png`, source);
await writeFile(`${folder}/halftone.svg`, svg);
await sharp({ create: { width: width * 2, height, channels: 3, background: '#fff' } })
  .composite([
    { input: source, left: 0, top: 0 },
    { input: rendered, left: width, top: 0 },
  ])
  .png()
  .toFile(`${folder}/comparison.png`);

// Pure inks remove ink colour from the comparison, leaving only tone.
const pure = createHalftone(image, {
  inks: {
    cyan: { color: '#00ffff' },
    magenta: { color: '#ff00ff' },
    yellow: { color: '#ffff00' },
    black: { color: '#000000' },
  },
});
async function averageLight(input: Buffer): Promise<number[]> {
  const pixels = await sharp(input).removeAlpha().raw().toBuffer();
  const sums = [0, 0, 0];
  pixels.forEach((value, i) => {
    const v = value / 255;
    sums[i % 3]! += v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return sums.map((sum) => sum / (pixels.length / 3));
}
const expected = await averageLight(source);
const actual = await averageLight(await sharp(Buffer.from(toSVG(pure)), { density: 288 }).png().toBuffer());
const difference = Math.max(...expected.map((value, i) => Math.abs(value - actual[i]!)));

console.log(`Wrote source.png, halftone.svg and comparison.png to ${folder}`);
console.log(`Largest average light difference: ${(difference * 100).toFixed(1)}% (limit 4%)`);
if (difference > 0.04) process.exitCode = 1;
