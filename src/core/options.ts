import { INKS, type HalftoneInput, type HalftoneOptions } from './types.ts';

export const DEFAULTS: HalftoneOptions = {
  brightness: 0,
  contrast: 0,
  cellSize: 8,
  dotScale: 1,
  minDot: 0.2,
  blackAmount: 1,
  paper: '#ffffff',
  inks: {
    cyan: { enabled: true, angle: 15, color: '#00aeef' },
    magenta: { enabled: true, angle: 75, color: '#ec008c' },
    yellow: { enabled: true, angle: 0, color: '#fff200' },
    black: { enabled: true, angle: 45, color: '#1a1a1a' },
  },
};

/** Allowed ranges, shared by validation and the interface controls. */
export const LIMITS = {
  brightness: { min: -1, max: 1 },
  contrast: { min: -1, max: 1 },
  cellSize: { min: 2, max: 200 },
  dotScale: { min: 0.1, max: 2 },
  minDot: { min: 0, max: 100 },
  blackAmount: { min: 0, max: 1 },
} as const;

function checkColor(name: string, value: string): void {
  // Colours go straight into SVG attributes, so accept nothing but hex.
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) {
    throw new Error(`${name} must be a hex colour such as #00aeef, got "${value}"`);
  }
}

/** Fill in defaults and reject values outside the allowed ranges. */
export function resolveOptions(input: HalftoneInput = {}): HalftoneOptions {
  const { inks, ...rest } = input;
  const options: HalftoneOptions = {
    ...DEFAULTS,
    ...rest,
    inks: {
      cyan: { ...DEFAULTS.inks.cyan, ...inks?.cyan },
      magenta: { ...DEFAULTS.inks.magenta, ...inks?.magenta },
      yellow: { ...DEFAULTS.inks.yellow, ...inks?.yellow },
      black: { ...DEFAULTS.inks.black, ...inks?.black },
    },
  };

  for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const { min, max } = LIMITS[key];
    const value = options[key];
    if (!(value >= min && value <= max)) {
      throw new Error(`${key} must be between ${min} and ${max}, got ${value}`);
    }
  }
  checkColor('paper', options.paper);
  for (const ink of INKS) {
    checkColor(`${ink} color`, options.inks[ink].color);
    if (!Number.isFinite(options.inks[ink].angle)) {
      throw new Error(`${ink} angle must be a number`);
    }
  }
  return options;
}
