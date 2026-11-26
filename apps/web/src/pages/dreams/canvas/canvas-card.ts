import type { Dream, DreamTextStyle } from '@cupula/contracts';
import type { Translate } from '@cupula/i18n';

export const FONT_DISPLAY = "'Fraunces', 'Iowan Old Style', 'Palatino Linotype', Georgia, serif";
export const FONT_SANS = "'Figtree', 'Segoe UI', system-ui, sans-serif";

export interface DreamCardContent {
  readonly title: string;
  readonly status: string | null;
  readonly progress: string | null;
  readonly progressRatio: number | null;
  readonly suggestion: string | null;
}

export function dreamCardContent(dream: Dream, t: Translate): DreamCardContent {
  const first = dream.progress[0];
  const percent = first?.percent ?? null;
  return {
    title: dream.title,
    status: dream.status === 'on_the_way' ? t('dreamCanvas.statusOnTheWay') : null,
    progress: percent === null ? null : (first?.label ?? null),
    progressRatio: percent === null ? null : Math.round(percent) / 100,
    suggestion: dream.realizedSuggestion === null ? null : t('dreams.suggestion.ask'),
  };
}

export function textItemFontSize(style: DreamTextStyle, width: number): number {
  if (style === 'title') {
    return whole(Math.min(38, Math.max(18, width / 9)));
  }
  return whole(Math.min(21, Math.max(14, width / 12)));
}

export function textItemFontStyle(style: DreamTextStyle): 'normal' | 'italic' {
  return style === 'phrase' ? 'italic' : 'normal';
}

function whole(value: number): number {
  return Math.round(value);
}
