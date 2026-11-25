import { FONT_DISPLAY, FONT_SANS } from './canvas-card.ts';

export { meanLuminanceOf, veilAlpha } from '../veil.tsx';

export interface CanvasPalette {
  readonly paper: string;
  readonly surface: string;
  readonly surface2: string;
  readonly line: string;
  readonly ink: string;
  readonly ink2: string;
  readonly ink3: string;
  readonly areaSoft: string;
  readonly areaMid: string;
  readonly areaDeep: string;
  readonly wash: string;
  readonly fontDisplay: string;
  readonly fontSans: string;
}

export interface StyleReader {
  getPropertyValue(name: string): string;
}

export function readCanvasPalette(style: StyleReader): CanvasPalette {
  const token = (name: string): string => style.getPropertyValue(name).trim();
  return {
    paper: token('--paper'),
    surface: token('--surface'),
    surface2: token('--surface-2'),
    line: token('--line'),
    ink: token('--ink'),
    ink2: token('--ink-2'),
    ink3: token('--ink-3'),
    areaSoft: token('--area-dreams-soft'),
    areaMid: token('--area-dreams-mid'),
    areaDeep: token('--area-dreams-deep'),
    wash: token('--area-dreams-wash'),
    fontDisplay: token('--font-display') || FONT_DISPLAY,
    fontSans: token('--font-sans') || FONT_SANS,
  };
}

export function paletteForTheme(resolved: string): CanvasPalette {
  const palette = readCanvasPalette(window.getComputedStyle(document.documentElement));
  return resolved === 'dark' ? { ...palette } : palette;
}
