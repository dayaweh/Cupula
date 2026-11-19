/**
 * Paletas do design system (fase 2, 2.3). Ficam num módulo próprio porque `agenda`,
 * `projects` e as cúpulas as usam e os módulos de tabela não podem se importar em
 * ciclo (o `projects` referencia `tasks` e o `tasks` referencia `projects`).
 */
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
