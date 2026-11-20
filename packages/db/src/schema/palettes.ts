export const PALETTES = [
  'blue',
  'amber',
  'orange',
  'green',
  'violet',
  'red',
  'teal',
  'magenta',
] as const;
export type Palette = (typeof PALETTES)[number];
