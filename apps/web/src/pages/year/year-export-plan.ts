import type { YearSummary } from '@cupula/contracts';

export type YearExportKind = 'story' | 'square';

export const YEAR_EXPORT_HIGHLIGHTS = 6;

export const YEAR_EXPORT_SIZES = {
  story: { width: 1080, height: 1920 },
  square: { width: 2160, height: 2160 },
} as const;

export type YearExportNumberKey =
  'tasks' | 'journalDays' | 'reviews' | 'notes' | 'dreams' | 'trips' | 'goals' | 'habits';

export interface YearExportNumber {
  readonly key: YearExportNumberKey;
  readonly value: number;
}

export interface YearExportHighlight {
  readonly day: string;
  readonly text: string;
}

export interface YearExportPlan {
  readonly kind: YearExportKind;
  readonly width: number;
  readonly height: number;
  readonly year: number;
  readonly opening: string;
  readonly numbers: readonly YearExportNumber[];
  readonly highlights: readonly YearExportHighlight[];
  readonly monthly: readonly (number | null)[];
  readonly journalDays: number;
  readonly reviews: number;
  readonly notes: number;
}

export function yearExportFileName(year: number, kind: YearExportKind): string {
  return `meu-ano-${String(year)}-${kind === 'story' ? 'historia' : 'quadrada'}.png`;
}

export function yearExportPlan(
  summary: YearSummary,
  opening: string,
  kind: YearExportKind,
): YearExportPlan {
  const size = YEAR_EXPORT_SIZES[kind];
  const tasks = summary.areas.reduce((total, area) => total + area.tasksDone, 0);
  const habits = summary.areas.reduce((total, area) => total + area.habitDays, 0);
  return {
    kind,
    width: size.width,
    height: size.height,
    year: summary.year,
    opening: opening.trim(),
    numbers: [
      { key: 'tasks', value: tasks },
      { key: 'journalDays', value: summary.notes.journalDays },
      { key: 'reviews', value: summary.notes.reviews },
      { key: 'notes', value: summary.notes.written },
      { key: 'dreams', value: summary.dreams.length },
      { key: 'trips', value: summary.trips.length },
      { key: 'goals', value: summary.goals.length },
      { key: 'habits', value: habits },
    ],
    highlights: summary.highlights.slice(0, YEAR_EXPORT_HIGHLIGHTS),
    monthly: summary.mood.monthly,
    journalDays: summary.notes.journalDays,
    reviews: summary.notes.reviews,
    notes: summary.notes.written,
  };
}
