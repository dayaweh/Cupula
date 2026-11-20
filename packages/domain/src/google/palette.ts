import { CALENDAR_PALETTES } from '@cupula/contracts';
import type { CalendarPalette } from '@cupula/contracts';

const PALETTE_HUES: Readonly<Record<CalendarPalette, number>> = Object.freeze({
  red: 358,
  orange: 24,
  amber: 55,
  green: 130,
  teal: 182,
  blue: 212,
  violet: 262,
  magenta: 320,
});

export const PALETTE_SAMPLE_COLORS: Readonly<Record<CalendarPalette, string>> = Object.freeze({
  red: '#d50000',
  orange: '#ff6d00',
  amber: '#ffb300',
  green: '#2e7d32',
  teal: '#00897b',
  blue: '#1e88e5',
  violet: '#7e57c2',
  magenta: '#d81b60',
});

export const GOOGLE_CALENDAR_COLORS: readonly string[] = Object.freeze([
  '#ac725e',
  '#d06b64',
  '#f83a22',
  '#fa573c',
  '#ff7537',
  '#ffad46',
  '#42d692',
  '#16a765',
  '#7bd148',
  '#b3dc6c',
  '#fbe983',
  '#fad165',
  '#92e1c0',
  '#9fc6e7',
  '#4986e7',
  '#9a9cff',
  '#b99aff',
  '#cabdbf',
  '#cca6ac',
  '#f691b2',
  '#cd74e6',
  '#a47ae2',
  '#9fe1e7',
  '#76a5af',
]);

const HEX_COLOR = /^#?([0-9a-f]{6})$/iu;

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function parseHex(value: string): Rgb | null {
  const match = HEX_COLOR.exec(value.trim());
  if (match === null) {
    return null;
  }
  const digits = match[1];
  if (digits === undefined) {
    return null;
  }
  return {
    r: Number.parseInt(digits.slice(0, 2), 16),
    g: Number.parseInt(digits.slice(2, 4), 16),
    b: Number.parseInt(digits.slice(4, 6), 16),
  };
}

function hueOf(rgb: Rgb): number | null {
  const max = Math.max(rgb.r, rgb.g, rgb.b);
  const min = Math.min(rgb.r, rgb.g, rgb.b);
  const delta = max - min;
  if (delta === 0) {
    return null;
  }
  let hue: number;
  if (max === rgb.r) {
    hue = 60 * (((rgb.g - rgb.b) / delta) % 6);
  } else if (max === rgb.g) {
    hue = 60 * ((rgb.b - rgb.r) / delta + 2);
  } else {
    hue = 60 * ((rgb.r - rgb.g) / delta + 4);
  }
  return (hue + 360) % 360;
}

function circularDistance(left: number, right: number): number {
  const distance = Math.abs(left - right) % 360;
  return distance > 180 ? 360 - distance : distance;
}

export function paletteFromGoogleColor(hex: string): CalendarPalette {
  const rgb = parseHex(hex);
  if (rgb === null) {
    return 'blue';
  }
  const hue = hueOf(rgb);
  if (hue === null) {
    return 'blue';
  }
  let best: CalendarPalette = 'blue';
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const palette of CALENDAR_PALETTES) {
    const distance = circularDistance(hue, PALETTE_HUES[palette]);
    if (distance < bestDistance) {
      best = palette;
      bestDistance = distance;
    }
  }
  return best;
}
