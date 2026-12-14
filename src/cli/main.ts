import { access, mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import {
  createHalftone,
  cropToPixels,
  DEFAULTS,
  INKS,
  resolveOptions,
  toSVG,
  type Crop,
  type HalftoneInput,
  type Ink,
  type Raster,
} from '../core/index.ts';

const IMAGE_TYPES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.gif', '.avif']);

const HELP = `Turn images into layered CMYK halftone dots, exported as SVG.

Usage
  npm run halftone -- <image> [-o <file.svg>] [options]
  npm run halftone -- <folder> -o <folder> [options]

Options
  -o, --output <path>   Where to write. Default for one image: <name>-halftone.svg beside it
      --brightness <n>  Lighten or darken midtones, -1 to 1 (default ${DEFAULTS.brightness})
      --contrast <n>    Strengthen or flatten tones, -1 to 1 (default ${DEFAULTS.contrast})
      --crop <list>     Part to keep: left,top,width,height as fractions from 0 to 1
      --cell <px>       Distance between dots (default ${DEFAULTS.cellSize})
      --scale <n>       Dot size multiplier (default ${DEFAULTS.dotScale})
      --min-dot <px>    Leave out dots with a smaller radius (default ${DEFAULTS.minDot})
      --black <0-1>     How much grey moves into black ink (default ${DEFAULTS.blackAmount})
      --angles <list>   Screen angles for C,M,Y,K (default ${INKS.map((i) => DEFAULTS.inks[i].angle)})
      --colors <list>   Hex colours for C,M,Y,K
      --inks <list>     Inks to use, such as cyan,black (default all)
      --paper <hex>     Paper colour (default ${DEFAULTS.paper})
      --max-size <px>   Shrink the long edge to this first (default 1600)
      --separate        Also write one SVG per ink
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

function toList(name: string, value: string, parts = 'C,M,Y,K'): string[] {
  const items = value.split(',').map((item) => item.trim());
  if (items.length !== INKS.length) {
    throw new Error(`--${name} needs 4 values for ${parts}, got ${items.length}`);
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
      angles: { type: 'string' },
      colors: { type: 'string' },
      inks: { type: 'string' },
      paper: { type: 'string' },
      'max-size': { type: 'string', default: '1600' },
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

  const angles = values.angles ? toList('angles', values.angles).map((v) => toNumber('angles', v)) : undefined;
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
  if (values.paper) settings.paper = values.paper;
  INKS.forEach((ink, i) => {
    settings.inks![ink] = {
      ...(angles && { angle: angles[i]! }),
      ...(colors && { color: colors[i]! }),
      ...(chosen && { enabled: chosen.includes(ink) }),
    };
  });
  const options = resolveOptions(settings);
  const inks = INKS.filter((ink) => options.inks[ink].enabled);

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

  // Work out every output path first, so problems show up before any writing.
  const isFolder = (await stat(input).catch(() => {
    throw new Error(`Cannot find "${input}"`);
  })).isDirectory();
  const jobs: { source: string; target: string }[] = [];
  if (isFolder) {
    if (!values.output) throw new Error('Give an output folder with -o when the input is a folder');
    for (const name of (await readdir(input)).sort()) {
      const extension = extname(name);
      if (name.startsWith('.') || !IMAGE_TYPES.has(extension.toLowerCase())) continue;
      jobs.push({ source: join(input, name), target: join(values.output, `${basename(name, extension)}.svg`) });
    }
    if (jobs.length === 0) throw new Error(`No images found in "${input}"`);
  } else {
    const fallback = join(dirname(input), `${basename(input, extname(input))}-halftone.svg`);
    const target = values.output ?? fallback;
    if (extname(target).toLowerCase() !== '.svg') throw new Error('The output file must end in .svg');
    jobs.push({ source: input, target });
  }

  const inkTarget = (target: string, ink: Ink) => `${target.slice(0, -4)}-${ink}.svg`;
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
    const halftone = createHalftone(image, options);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, toSVG(halftone), { flag });
    if (values.separate) {
      for (const ink of inks) {
        await writeFile(inkTarget(target, ink), toSVG(halftone, { inks: [ink], paper: false }), { flag });
      }
    }
    const dots = halftone.layers.reduce((sum, layer) => sum + layer.dots.length, 0);
    console.log(`${target} (${image.width} x ${image.height}, ${dots.toLocaleString('en')} dots)`);
  }
}

main().catch((error: Error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
