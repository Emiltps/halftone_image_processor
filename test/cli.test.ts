import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import sharp from 'sharp';

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'halftone-'));
});
afterEach(() => rm(folder, { recursive: true }));

function run(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done) => {
    execFile(process.execPath, ['src/cli/main.ts', ...args], (error, stdout, stderr) => {
      done({ code: error ? Number(error.code) : 0, stdout, stderr });
    });
  });
}

async function writeImage(name: string, width = 60, height = 40, orientation?: number): Promise<string> {
  const path = join(folder, name);
  const image = sharp({ create: { width, height, channels: 3, background: '#7a3cc8' } });
  await (orientation ? image.withMetadata({ orientation }) : image).toFile(path);
  return path;
}

it('writes an SVG beside the image by default', async () => {
  const { code } = await run(await writeImage('photo.png'));
  expect(code).toBe(0);
  expect(await readFile(join(folder, 'photo-halftone.svg'), 'utf8')).toContain('viewBox="0 0 60 40"');
});

it('applies options', async () => {
  const target = join(folder, 'a.svg');
  const { code } = await run(await writeImage('a.png'), '-o', target, '--inks', 'cyan,black', '--paper', '#eeeeee');
  expect(code).toBe(0);
  const svg = await readFile(target, 'utf8');
  expect(svg).toContain('fill="#eeeeee"');
  expect(svg).toContain('id="cyan"');
  expect(svg).not.toContain('id="magenta"');
});

it('shrinks large images and applies camera rotation', async () => {
  const target = join(folder, 'a.svg');
  await run(await writeImage('a.jpg', 200, 100, 6), '-o', target, '--max-size', '50');
  expect(await readFile(target, 'utf8')).toContain('viewBox="0 0 25 50"');
});

it('crops the rotated image before shrinking it', async () => {
  const target = join(folder, 'a.svg');
  // Stored as 200 x 100, shown as 100 x 200.
  const image = await writeImage('a.jpg', 200, 100, 6);
  const { code } = await run(image, '-o', target, '--crop', '0,0.25,1,0.25', '--max-size', '80');
  expect(code).toBe(0);
  expect(await readFile(target, 'utf8')).toContain('viewBox="0 0 80 40"');
});

it('applies brightness and contrast', async () => {
  const image = await writeImage('a.png');
  const convert = async (name: string, ...args: string[]) => {
    const target = join(folder, name);
    expect((await run(image, '-o', target, ...args)).code).toBe(0);
    return readFile(target, 'utf8');
  };
  const plain = await convert('plain.svg');
  expect(await convert('dark.svg', '--brightness=-0.5')).not.toBe(plain);
  expect(await convert('strong.svg', '--contrast', '0.5')).not.toBe(plain);
});

it('misaligns inks the same way every time', async () => {
  const image = await writeImage('a.png');
  const convert = async (name: string, ...args: string[]) => {
    const target = join(folder, name);
    expect((await run(image, '-o', target, '--misalign', '5', ...args)).code).toBe(0);
    return readFile(target, 'utf8');
  };
  const first = await convert('1.svg');
  expect(await convert('2.svg')).toBe(first);
  expect(await convert('3.svg', '--shuffle', '1')).not.toBe(first);
});

it('converts a folder and writes separate inks', async () => {
  await writeImage('one.png');
  await writeImage('two.jpg');
  await writeFile(join(folder, 'notes.txt'), 'not an image');
  const { code } = await run(folder, '-o', join(folder, 'out'), '--separate', '--inks', 'cyan,black');
  expect(code).toBe(0);
  expect((await readdir(join(folder, 'out'))).sort()).toEqual([
    'one-black.svg',
    'one-cyan.svg',
    'one.svg',
    'two-black.svg',
    'two-cyan.svg',
    'two.svg',
  ]);
});

it('writes a PNG at the requested width', async () => {
  const target = join(folder, 'a.png');
  const { code } = await run(await writeImage('photo.png'), '-o', target, '--width', '900');
  expect(code).toBe(0);
  expect(await sharp(target).metadata()).toMatchObject({ format: 'png', width: 900, height: 600 });
});

it('leaves out the paper when asked', async () => {
  const image = await writeImage('photo.png');
  const isOpaque = async (...args: string[]) => {
    const target = join(folder, 'a.png');
    await run(image, '-o', target, '--force', ...args);
    return (await sharp(target).stats()).isOpaque;
  };
  expect(await isOpaque()).toBe(true);
  expect(await isOpaque('--transparent')).toBe(false);
});

it('converts a folder to JPG, with paper behind separate inks', async () => {
  await writeImage('one.png');
  const out = join(folder, 'out');
  const { code } = await run(folder, '-o', out, '--format', 'jpg', '--separate', '--inks', 'cyan');
  expect(code).toBe(0);
  expect((await readdir(out)).sort()).toEqual(['one-cyan.jpg', 'one.jpg']);
  expect(await sharp(join(out, 'one.jpg')).metadata()).toMatchObject({ format: 'jpeg', width: 120, height: 80 });
  // JPG would turn missing paper black.
  expect((await sharp(join(out, 'one-cyan.jpg')).stats()).channels[0]!.max).toBe(255);
});

it('prints with a palette and writes its inks separately', async () => {
  const out = join(folder, 'out', 'a.svg');
  const { code } = await run(await writeImage('a.png'), '-o', out, '--palette', '#0078bf,#ff48b0', '--separate');
  expect(code).toBe(0);
  expect(await readdir(join(folder, 'out'))).toEqual(['a-ink-1.svg', 'a-ink-2.svg', 'a.svg']);
  expect(await readFile(out, 'utf8')).toContain('<g id="ink-2" fill="#ff48b0"');
});

it('finds a palette and reports its colours', async () => {
  const target = join(folder, 'a.svg');
  const { code, stdout } = await run(await writeImage('a.png'), '-o', target, '--palette', '3', '--angles', '0,30,60');
  expect(code).toBe(0);
  expect(stdout).toMatch(/Inks: #[0-9a-f]{6},#[0-9a-f]{6},#[0-9a-f]{6}/);
});

it('overwrites only with --force', async () => {
  const image = await writeImage('a.png');
  const target = join(folder, 'a.svg');
  await writeFile(target, 'keep me');
  const refused = await run(image, '-o', target);
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain('--force');
  expect(await readFile(target, 'utf8')).toBe('keep me');
  expect((await run(image, '-o', target, '--force')).code).toBe(0);
  expect(await readFile(target, 'utf8')).toContain('<svg');
});

it('refuses two images with the same output name', async () => {
  await writeImage('same.png');
  await writeImage('same.jpg');
  const { code, stderr } = await run(folder, '-o', join(folder, 'out'));
  expect(code).toBe(1);
  expect(stderr).toContain('Two images');
});

it.each([
  [['--cell', 'big'], '--cell must be a number'],
  [['--cell', '0'], 'cellSize must be between'],
  [['--angles', '1,2'], '--angles needs 4 values'],
  [['--contrast', '3'], 'contrast must be between'],
  [['--crop', '0,0,1'], '--crop needs 4 values for left,top,width,height'],
  [['--crop', '0.5,0,1,1'], 'Crop must stay inside the image'],
  [['--format', 'bmp'], 'Unknown format "bmp"'],
  [['-o', 'a.gif'], 'must end in .svg, .png or .jpg'],
  [['-o', 'a.png', '--format', 'jpg'], 'must end in .jpg'],
  [['--width', '500'], '--width is only for PNG and JPG'],
  [['--format', 'png', '--width', '50000'], 'Width must be a whole number'],
  [['--format', 'jpg', '--transparent'], 'JPG cannot be transparent'],
  [['--palette', '9'], '--palette needs 2 to 6 colours, got 9'],
  [['--palette', '#fff,blue'], 'ink-2 color must be a hex colour'],
  [['--palette', '3', '--angles', '0,45'], '--angles needs 3 values'],
  [['--palette', '3', '--black', '1'], '--black is for CMYK'],
  [['--misalign', '500'], 'misalignment must be between'],
  [['--shuffle', '2'], '--shuffle only works with --misalign'],
  [['--misalign', '4', '--shuffle', '1.5'], 'shuffle must be a whole number'],
  [['--inks', 'teal'], 'Unknown ink "teal"'],
])('explains invalid options: %j', async (args, message) => {
  const { code, stderr } = await run(await writeImage('a.png'), ...args);
  expect(code).toBe(1);
  expect(stderr).toContain(message);
});
