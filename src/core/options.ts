import { INKS, type HalftoneInput, type HalftoneOptions, type InkOptions } from './types.ts';

export const DEFAULTS: HalftoneOptions = {
  brightness: 0,
  contrast: 0,
  cellSize: 8,
  dotScale: 1,
  minDot: 0.2,
  blackAmount: 1,
  misalignment: 0,
  shuffle: 0,
  paper: '#ffffff',
  inks: {
    cyan: { enabled: true, angle: 15, color: '#00aeef' },
    magenta: { enabled: true, angle: 75, color: '#ec008c' },
    yellow: { enabled: true, angle: 0, color: '#fff200' },
    black: { enabled: true, angle: 45, color: '#1a1a1a' },
  },
  palette: null,
};

export const PALETTE_SIZE = { min: 2, max: 6 } as const;

/** Screen angles for palette inks, spread out to avoid visible patterns. */
export const PALETTE_ANGLES = [45, 75, 15, 0, 60, 30] as const;

/** Allowed ranges, shared by validation and the interface controls. */
export const LIMITS = {
  brightness: { min: -1, max: 1 },
  contrast: { min: -1, max: 1 },
  cellSize: { min: 2, max: 200 },
  dotScale: { min: 0.1, max: 2 },
  minDot: { min: 0, max: 100 },
  blackAmount: { min: 0, max: 1 },
  misalignment: { min: 0, max: 200 },
} as const;

/** Time between two animation frames. */
export const FRAME_SECONDS = { min: 0.1, max: 60, default: 2 } as const;

function checkColor(name: string, value: string): void {
  // Colours go straight into SVG attributes, so accept nothing but hex.
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) {
    throw new Error(`${name} must be a hex colour such as #00aeef, got "${value}"`);
  }
}

/** Fill in defaults and reject values outside the allowed ranges. */
export function resolveOptions(input: HalftoneInput = {}): HalftoneOptions {
  const { inks, palette, ...rest } = input;
  const options: HalftoneOptions = {
    ...DEFAULTS,
    ...rest,
    inks: {
      cyan: { ...DEFAULTS.inks.cyan, ...inks?.cyan },
      magenta: { ...DEFAULTS.inks.magenta, ...inks?.magenta },
      yellow: { ...DEFAULTS.inks.yellow, ...inks?.yellow },
      black: { ...DEFAULTS.inks.black, ...inks?.black },
    },
    palette: palette ? palette.map((ink, i) => ({ enabled: true, angle: PALETTE_ANGLES[i] ?? 0, ...ink })) : null,
  };

  for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const { min, max } = LIMITS[key];
    const value = options[key];
    if (!(value >= min && value <= max)) {
      throw new Error(`${key} must be between ${min} and ${max}, got ${value}`);
    }
  }
  if (!Number.isSafeInteger(options.shuffle) || options.shuffle < 0) {
    throw new Error(`shuffle must be a whole number from 0, got ${options.shuffle}`);
  }
  checkColor('paper', options.paper);
  if (options.palette) {
    const { min, max } = PALETTE_SIZE;
    const count = options.palette.length;
    if (count < min || count > max) throw new Error(`Use ${min} to ${max} ink colours, got ${count}`);
  }
  for (const { id, color, angle, amount = 1, offset } of [...INKS.map((ink) => ({ id: ink, ...options.inks[ink] })), ...listInks(options)]) {
    checkColor(`${id} color`, color);
    if (!Number.isFinite(angle)) throw new Error(`${id} angle must be a number`);
    if (!(amount >= 0 && amount <= 1)) throw new Error(`${id} amount must be between 0 and 1, got ${amount}`);
    if (offset && !(Number.isFinite(offset.x) && Number.isFinite(offset.y))) {
      throw new Error(`${id} offset must be two numbers`);
    }
  }
  return options;
}

/** The inks in use, either CMYK or the palette, with the names used in files. */
export function listInks({ inks, palette }: HalftoneOptions): (InkOptions & { id: string })[] {
  return palette
    ? palette.map((ink, i) => ({ id: `ink-${i + 1}`, ...ink }))
    : INKS.map((ink) => ({ id: ink, ...inks[ink] }));
}
