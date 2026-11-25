import type { DreamHorizon, DreamHorizonInput, DreamHorizonKind } from '@cupula/contracts';
import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

const HORIZON_YEAR_MIN = 2_000;
const HORIZON_YEAR_MAX = 2_200;

const MONTHS = {
  pt: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
} as const;

export interface DreamHorizonSource {
  readonly horizon: {
    readonly kind: DreamHorizonKind;
    readonly year: number | null;
    readonly day: string | null;
  };
}

function languageOf(locale: string): keyof typeof MONTHS {
  return locale.toLowerCase().startsWith('en') ? 'en' : 'pt';
}

export function assertHorizon(input: DreamHorizonInput): DreamHorizon {
  const year = input.year ?? null;
  const day = input.day ?? null;
  if (input.kind === 'year') {
    if (year === null) {
      throw new ValidationError('Horizonte de ano exige o ano.');
    }
    if (day !== null) {
      throw new ValidationError('Só horizonte de ano tem ano.');
    }
    if (year < HORIZON_YEAR_MIN || year > HORIZON_YEAR_MAX) {
      throw new ValidationError('Ano fora da faixa.');
    }
    return { kind: 'year', year, day: null };
  }
  if (input.kind === 'date') {
    if (day === null) {
      throw new ValidationError('Horizonte com data exige o dia.');
    }
    if (year !== null) {
      throw new ValidationError('Só horizonte com data tem dia.');
    }
    parseDay(day);
    return { kind: 'date', year: null, day };
  }
  if (year !== null || day !== null) {
    throw new ValidationError('“Algum dia” não tem ano nem data.');
  }
  return { kind: 'someday', year: null, day: null };
}

export function horizonLabel(dream: DreamHorizonSource, locale: string): string {
  const horizon = assertHorizon(dream.horizon);
  const language = languageOf(locale);
  if (horizon.kind === 'someday') {
    return language === 'en' ? 'Someday' : 'Algum dia';
  }
  if (horizon.kind === 'year') {
    return String(horizon.year ?? '');
  }
  const value = horizon.day;
  if (value === null) {
    return '';
  }
  const parts = parseDay(value);
  return `${parts.date} ${MONTHS[language][parts.month - 1] ?? ''} ${parts.year}`;
}

export function horizonSortKey(horizon: DreamHorizon): string {
  const value = assertHorizon(horizon);
  if (value.kind === 'someday') {
    return '9999-12-31';
  }
  if (value.kind === 'year') {
    return `${value.year ?? HORIZON_YEAR_MIN}-01-01`;
  }
  return value.day ?? '9999-12-31';
}
