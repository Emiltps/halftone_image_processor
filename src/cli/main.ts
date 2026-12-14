import { access, mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import {
  createHalftone,
  cropToPixels,
  DEFAULTS,
  exportSize,
  findPalette,
  INKS,
  listInks,
  PALETTE_ANGLES,
  PALETTE_SIZE,
  resolveOptions,
  toSVG,
  type Crop,
  type Halftone,
  type HalftoneInput,
  type Ink,
  type Raster,
} from '../core/index.ts';

const IMAGE_TYPES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.gif', '.avif']);

const FORMATS = ['svg', 'png', 'jpg'] as const;
type Format = (typeof FORMATS)[number];

const HELP = `Turn images into layered halftone dots, exported as SVG, PNG or JPG.

Usage
  npm run halftone -- <image> [-o <file>] [options]
  npm run halftone -- <folder> -o <folder> [options]

Options
  -o, --output <path>   Where to write. Default for one image: <name>-halftone.svg beside it
      --format <type>   svg, png or jpg. Default: from the output file name, or svg
      --width <px>      PNG or JPG width (default: twice the image, up to 2400 on the long edge)
      --transparent     Leave out the paper in SVG and PNG
      --brightness <n>  Lighten or darken midtones, -1 to 1 (default ${DEFAULTS.brightness})
      --contrast <n>    Strengthen or flatten tones, -1 to 1 (default ${DEFAULTS.contrast})
      --crop <list>     Part to keep: left,top,width,height as fractions from 0 to 1
      --cell <px>       Distance between dots (default ${DEFAULTS.cellSize})
      --scale <n>       Dot size multiplier (default ${DEFAULTS.dotScale})
      --min-dot <px>    Leave out dots with a smaller radius (default ${DEFAULTS.minDot})
      --black <0-1>     How much grey moves into black ink (default ${DEFAULTS.blackAmount})
      --misalign <px>   Print inks up to this far out of place (default ${DEFAULTS.misalignment})
      --shuffle <n>     Whole number that picks the directions for --misalign (default ${DEFAULTS.shuffle})
      --angles <list>   Screen angles for C,M,Y,K, or for each palette ink (CMYK default ${INKS.map((i) => DEFAULTS.inks[i].angle)})
      --colors <list>   Hex colours for C,M,Y,K
      --inks <list>     Inks to use, such as cyan,black (default all)
      --palette <list>  Print with 2 to 6 hex colours instead of CMYK, or give a
                        number to find that many colours in each image
      --paper <hex>     Paper colour (default ${DEFAULTS.paper})
      --max-size <px>   Shrink the long edge to this first (default 1600)
      --separate        Also write one file per ink
      --force           Overwrite existing files
  -h, --help            Show this help

Join negative values with =, such as --brightness=-0.2
`;

function toNumber(name: string, value: string): number {
  const number = Number(value);
  if (value.trim() === '' || !Number.isFinite(number)) {
    throw new Error(`--${name} must be a number, got "${value}"`);
  }
  return number;
}

function toList(name: string, value: string, parts = 'C,M,Y,K', count = 4): string[] {
  const items = value.split(',').map((item) => item.trim());
  if (items.length !== count) {
    throw new Error(`--${name} needs ${count} values for ${parts}, got ${items.length}`);
  }
  return items;
}

async function loadImage(path: string, maxSize: number, crop?: Crop): Promise<Raster> {
  const source = sharp(path).autoOrient();
  if (crop) {
    const { width, height } = (await source.metadata()).autoOrient;
    source.extract(cropToPixels(width, height, crop));
  }
  const { data, info } = await source
    .resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .ensureAlpha()
    .raw({ depth: 'uchar' })
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

/** Render at the final size, so dots stay sharp however large it is. */
async function renderFile(halftone: Halftone, format: Format, width: number | undefined, paper: boolean, ink?: string) {
  // Only JPG needs paper behind a single ink, because it cannot be transparent.
  const svg = toSVG(halftone, { paper: format === 'jpg' || (paper && !ink), ...(ink && { inks: [ink] }) });
  if (format === 'svg') return svg;
  const size = exportSize(halftone, width);
  const picture = sharp(Buffer.from(svg), {
    density: Math.max(1, (72 * size.width) / halftone.width),
    unlimited: true,
  }).resize(size.width, size.height, { fit: 'fill' });
  return format === 'png' ? picture.png().toBuffer() : picture.jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: 'string', short: 'o' },
      brightness: { type: 'string' },
      contrast: { type: 'string' },
      crop: { type: 'string' },
      cell: { type: 'string' },
      scale: { type: 'string' },
      'min-dot': { type: 'string' },
      black: { type: 'string' },
      misalign: { type: 'string' },
      shuffle: { type: 'string' },
      angles: { type: 'string' },
      colors: { type: 'string' },
      inks: { type: 'string' },
      palette: { type: 'string' },
      paper: { type: 'string' },
      'max-size': { type: 'string', default: '1600' },
      format: { type: 'string' },
      width: { type: 'string' },
      transparent: { type: 'boolean', default: false },
      separate: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help) {
    console.log(HELP);
    return;
  }
  const [input] = positionals;
  if (!input || positionals.length > 1) {
    throw new Error('Give one image or folder. Run with --help to see the options.');
  }

  // Either the colours themselves, or how many to find in each image.
  const paletteColors = values.palette?.split(',').map((item) => item.trim());
  const findCount = values.palette && /^\d+$/.test(values.palette) ? Number(values.palette) : undefined;
  const paletteCount = findCount ?? paletteColors?.length;
  if (paletteCount !== undefined) {
    const { min, max } = PALETTE_SIZE;
    if (paletteCount < min || paletteCount > max) {
      throw new Error(`--palette needs ${min} to ${max} colours, got ${paletteCount}`);
    }
    for (const name of ['colors', 'inks', 'black'] as const) {
      if (values[name]) throw new Error(`--${name} is for CMYK and cannot be used with --palette`);
    }
  }

  const angleList = values.angles
    ? paletteCount === undefined
      ? toList('angles', values.angles)
      : toList('angles', values.angles, 'the palette inks', paletteCount)
    : undefined;
  const angles = angleList?.map((v) => toNumber('angles', v));
  const colors = values.colors ? toList('colors', values.colors) : undefined;
  const chosen = values.inks?.split(',').map((item) => item.trim());
  const unknown = chosen?.find((ink) => !INKS.includes(ink as Ink));
  if (unknown !== undefined) {
    throw new Error(`Unknown ink "${unknown}". Use ${INKS.join(', ')}.`);
  }

  const settings: HalftoneInput = { inks: {} };
  if (values.brightness) settings.brightness = toNumber('brightness', values.brightness);
  if (values.contrast) settings.contrast = toNumber('contrast', values.contrast);
  if (values.cell) settings.cellSize = toNumber('cell', values.cell);
  if (values.scale) settings.dotScale = toNumber('scale', values.scale);
  if (values['min-dot']) settings.minDot = toNumber('min-dot', values['min-dot']);
  if (values.black) settings.blackAmount = toNumber('black', values.black);
  if (values.misalign) settings.misalignment = toNumber('misalign', values.misalign);
  if (values.shuffle) {
    if (!values.misalign) throw new Error('--shuffle only works with --misalign');
    settings.shuffle = toNumber('shuffle', values.shuffle);
  }
  if (values.paper) settings.paper = values.paper;
  INKS.forEach((ink, i) => {
    settings.inks![ink] = {
      ...(angles && paletteCount === undefined && { angle: angles[i]! }),
      ...(colors && { color: colors[i]! }),
      ...(chosen && { enabled: chosen.includes(ink) }),
    };
  });
  const toPalette = (list: string[]) =>
    list.map((color, i) => ({ color, angle: angles?.[i] ?? PALETTE_ANGLES[i] ?? 0 }));
  if (paletteCount !== undefined) {
    // Found colours differ for each image, so check the rest with stand-ins for now.
    settings.palette = toPalette(findCount ? Array<string>(findCount).fill('#000000') : paletteColors!);
  }
  const options = resolveOptions(settings);
  const inks = listInks(options)
    .filter((ink) => ink.enabled)
    .map((ink) => ink.id);

  let crop: Crop | undefined;
  if (values.crop) {
    const [x, y, width, height] = toList('crop', values.crop, 'left,top,width,height').map((v) => toNumber('crop', v));
    crop = { x: x!, y: y!, width: width!, height: height! };
    cropToPixels(1, 1, crop); // Reports an invalid crop before any image is read.
  }

  const maxSize = toNumber('max-size', values['max-size']);
  if (!Number.isInteger(maxSize) || maxSize < 1) {
    throw new Error('--max-size must be a whole number above 0');
  }

  const named = values.output && extname(values.output).slice(1).toLowerCase().replace('jpeg', 'jpg');
  const isFormat = (value: string | undefined): value is Format => FORMATS.includes(value as Format);
  const requested = values.format?.toLowerCase().replace('jpeg', 'jpg');
  if (requested !== undefined && !isFormat(requested)) {
    throw new Error(`Unknown format "${values.format}". Use ${FORMATS.join(', ')}.`);
  }

  // Work out every output path first, so problems show up before any writing.
  const isFolder = (await stat(input).catch(() => {
    throw new Error(`Cannot find "${input}"`);
  })).isDirectory();
  const format = requested ?? (!isFolder && isFormat(named) ? named : 'svg');
  const jobs: { source: string; target: string }[] = [];
  if (isFolder) {
    if (!values.output) throw new Error('Give an output folder with -o when the input is a folder');
    for (const name of (await readdir(input)).sort()) {
      const extension = extname(name);
      if (name.startsWith('.') || !IMAGE_TYPES.has(extension.toLowerCase())) continue;
      jobs.push({ source: join(input, name), target: join(values.output, `${basename(name, extension)}.${format}`) });
    }
    if (jobs.length === 0) throw new Error(`No images found in "${input}"`);
  } else {
    const fallback = join(dirname(input), `${basename(input, extname(input))}-halftone.${format}`);
    const target = values.output ?? fallback;
    if (values.output && named !== format) {
      throw new Error(
        requested
          ? `The output file must end in .${format} to match --format`
          : 'The output file must end in .svg, .png or .jpg',
      );
    }
    jobs.push({ source: input, target });
  }
  const outputWidth = values.width ? toNumber('width', values.width) : undefined;
  if (outputWidth !== undefined && format === 'svg') {
    throw new Error('--width is only for PNG and JPG. SVG can be scaled to any size.');
  }
  if (values.transparent && format === 'jpg') throw new Error('JPG cannot be transparent. Use PNG or SVG.');

  const inkTarget = (target: string, ink: string) => {
    const extension = extname(target);
    return `${target.slice(0, -extension.length)}-${ink}${extension}`;
  };
  const planned = new Set<string>();
  for (const { target } of jobs) {
    for (const path of [target, ...(values.separate ? inks.map((ink) => inkTarget(target, ink)) : [])]) {
      // Compare without case because macOS and Windows treat A.svg and a.svg as one file.
      const key = resolve(path).toLowerCase();
      if (planned.has(key)) throw new Error(`Two images would both be written to "${path}". Rename one of them.`);
      planned.add(key);
      if (!values.force && (await exists(path))) {
        throw new Error(`"${path}" already exists. Use --force to overwrite it.`);
      }
    }
  }

  const flag = values.force ? 'w' : 'wx';
  for (const { source, target } of jobs) {
    const image = await loadImage(source, maxSize, crop).catch((error: Error) => {
      throw new Error(`Cannot read "${source}": ${error.message}`);
    });
    const halftone = createHalftone(image, {
      ...settings,
      ...(findCount && { palette: toPalette(findPalette(image, findCount)) }),
    });
    const render = (ink?: string) => renderFile(halftone, format, outputWidth, !values.transparent, ink);
    const main = await render();
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, main, { flag });
    if (values.separate) {
      for (const ink of inks) {
        await writeFile(inkTarget(target, ink), await render(ink), { flag });
      }
    }
    const dots = halftone.layers.reduce((sum, layer) => sum + layer.dots.length, 0);
    const size = format === 'svg' ? image : exportSize(halftone, outputWidth);
    console.log(`${target} (${size.width} x ${size.height}, ${dots.toLocaleString('en')} dots)`);
    if (findCount) console.log(`  Inks: ${halftone.layers.map((layer) => layer.color).join(',')}`);
  }
}

main().catch((error: Error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
