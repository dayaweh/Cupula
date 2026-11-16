import { LIMITS } from './common.ts';

/**
 * Gramática da regra de repetição (contrato da fase 2, seção 6.1), em **um lugar só**.
 *
 * O contrato e o domínio precisam recusar exatamente as mesmas regras: o schema da rota
 * recusa cedo (antes do serviço) e o serviço valida de novo antes de gravar. Duas
 * implementações da mesma gramática já divergiram (`BYDAY=1MO,01MO` passava na rota e era
 * recusado pelo serviço, e o `UNTIL` era medido contra dois relógios diferentes — REV-2-11).
 *
 * Por isso a gramática vive aqui, num módulo **puro**: sem `zod`, sem a biblioteca `rrule`
 * e sem importar o domínio. `packages/domain/src/recurrence.ts` usa este interpretador para
 * obter as partes já validadas e normalizadas e só acrescenta a forma canônica e a expansão.
 */

/** Frequências aceitas (6.1). */
export const RRULE_FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
export type RruleFrequency = (typeof RRULE_FREQUENCIES)[number];

/** Dias da semana do RFC 5545, na ordem em que o calendário os numera. */
export const RRULE_WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type RruleWeekday = (typeof RRULE_WEEKDAYS)[number];

/** Parte de `BYDAY`: o dia e, quando houver, o ordinal (`1MO`, `-1FR`). */
export interface RruleByDay {
  readonly weekday: RruleWeekday;
  readonly ordinal: number | null;
}

/** Regra interpretada, normalizada e ordenada: a mesma forma para rota e serviço. */
export interface RruleParts {
  readonly freq: RruleFrequency;
  readonly interval: number;
  readonly count: number | null;
  readonly until: number | null;
  readonly byDay: readonly RruleByDay[];
  readonly byMonthDay: readonly number[];
  readonly byMonth: readonly number[];
  readonly bySetPos: readonly number[];
  readonly weekStart: RruleWeekday | null;
}

/**
 * Tetos da leitura. `now` é o instante de referência da janela de `UNTIL`; quem chama passa
 * o próprio relógio, e é por isso que a rota e o serviço não divergem mais.
 *
 * `enforceUntilWindow` separa escrita de leitura (SEG-2-02): na escrita a janela é regra de
 * entrada; na leitura, `UNTIL` antigo é série terminada, não regra inválida. Padrão:
 * verdadeiro (escrita).
 */
export interface RruleGrammarLimits {
  readonly maxLength: number;
  readonly maxCount: number;
  readonly now: number;
  readonly enforceUntilWindow?: boolean;
}

/** Veredito único da gramática: ou a regra vale e vem interpretada, ou não vale. */
export type RruleParseResult =
  { readonly ok: true; readonly parts: RruleParts } | { readonly ok: false };

const PARTS: ReadonlySet<string> = new Set([
  'FREQ',
  'INTERVAL',
  'COUNT',
  'UNTIL',
  'BYDAY',
  'BYMONTHDAY',
  'BYMONTH',
  'BYSETPOS',
  'WKST',
]);

const WEEKDAYS: ReadonlySet<string> = new Set(RRULE_WEEKDAYS);
const WEEKDAY_INDEX: Readonly<Record<RruleWeekday, number>> = {
  MO: 0,
  TU: 1,
  WE: 2,
  TH: 3,
  FR: 4,
  SA: 5,
  SU: 6,
};

const PRINTABLE_ASCII = /^[\x20-\x7e]+$/;
const ALLOWED_CHARACTERS = /^[A-Z0-9=;:,\-]+$/;
const PART_NAME = /^([A-Z]+)=(.+)$/;
const UNTIL_VALUE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;
const BYDAY_ITEM = /^(-?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/;

const DAILY_LIMIT = 366;
const BYDAY_MAX_ITEMS = 7;
const BYMONTHDAY_MAX_ITEMS = 31;
const BYMONTH_MAX_ITEMS = 12;
const BYSETPOS_MAX_ITEMS = 5;
const ORDINAL_LIMIT = 53;
const BYSETPOS_LIMIT = 366;

const FAILED: RruleParseResult = { ok: false };

function isWeekday(value: string): value is RruleWeekday {
  return WEEKDAYS.has(value);
}

function parseInteger(value: string): number | null {
  if (!/^-?\d{1,6}$/.test(value)) {
    return null;
  }
  return Number(value);
}

function shiftYears(instant: number, years: number): number {
  const date = new Date(instant);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.getTime();
}

/** `UNTIL` no formato `AAAAMMDDTHHMMSSZ`; nulo quando o texto não é uma data real. */
function parseUntil(value: string): number | null {
  const match = UNTIL_VALUE.exec(value);
  if (match === null) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (year < 1000 || month < 1 || month > 12 || date < 1 || date > 31) {
    return null;
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  const instant = Date.UTC(year, month - 1, date, hour, minute, second);
  const check = new Date(instant);
  const real =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === date &&
    check.getUTCHours() === hour &&
    check.getUTCMinutes() === minute &&
    check.getUTCSeconds() === second;
  return real ? instant : null;
}

/**
 * Lista de números inteiros separados por vírgula. Repetição é recusada **depois** de
 * normalizar o texto (`1` e `01` são o mesmo número), como faz o domínio desde a 6.1.
 */
function parseNumberList(
  value: string,
  maxItems: number,
  min: number,
  max: number,
  allowZero: boolean,
): readonly number[] | null {
  const items = value.split(',');
  if (items.length === 0 || items.length > maxItems) {
    return null;
  }
  const numbers: number[] = [];
  for (const item of items) {
    const number = parseInteger(item);
    if (number === null || number < min || number > max || (!allowZero && number === 0)) {
      return null;
    }
    if (numbers.includes(number)) {
      return null;
    }
    numbers.push(number);
  }
  return numbers.sort((left, right) => left - right);
}

/** `BYDAY` normalizado: ordinal e dia sem o zero à esquerda, ordenado por dia e ordinal. */
function parseByDay(value: string): readonly RruleByDay[] | null {
  const items = value.split(',');
  if (items.length === 0 || items.length > BYDAY_MAX_ITEMS) {
    return null;
  }
  const seen = new Set<string>();
  const parsed: RruleByDay[] = [];
  for (const item of items) {
    const match = BYDAY_ITEM.exec(item);
    if (match === null) {
      return null;
    }
    const day = match[2];
    if (day === undefined || !isWeekday(day)) {
      return null;
    }
    const ordinalText = match[1];
    let ordinal: number | null = null;
    if (ordinalText !== undefined) {
      ordinal = Number(ordinalText);
      if (ordinal === 0 || Math.abs(ordinal) > ORDINAL_LIMIT) {
        return null;
      }
    }
    // A chave é o par normalizado: `1MO` e `01MO` são a mesma parte repetida.
    const key = `${String(ordinal ?? '')}${day}`;
    if (seen.has(key)) {
      return null;
    }
    seen.add(key);
    parsed.push({ weekday: day, ordinal });
  }
  const order = (part: RruleByDay): number =>
    WEEKDAY_INDEX[part.weekday] * 100 + (part.ordinal ?? 0);
  return parsed.sort((left, right) => order(left) - order(right));
}

/**
 * Interpreta e valida a regra pela lista fechada de 6.1. Nunca aceita texto fora do
 * alfabeto e nunca repassa o texto recebido na mensagem de erro.
 */
export function parseRruleGrammar(input: string, limits: RruleGrammarLimits): RruleParseResult {
  if (input.length === 0 || input.length > limits.maxLength) {
    return FAILED;
  }
  if (!PRINTABLE_ASCII.test(input) || !ALLOWED_CHARACTERS.test(input)) {
    return FAILED;
  }

  let freq: RruleFrequency | null = null;
  let interval = 1;
  let count: number | null = null;
  let until: number | null = null;
  let byDay: readonly RruleByDay[] = [];
  let byMonthDay: readonly number[] = [];
  let byMonth: readonly number[] = [];
  let bySetPos: readonly number[] = [];
  let weekStart: RruleWeekday | null = null;
  const seen = new Set<string>();

  for (const segment of input.split(';')) {
    const match = PART_NAME.exec(segment);
    if (match === null) {
      return FAILED;
    }
    const key = match[1];
    const value = match[2];
    if (key === undefined || value === undefined || !PARTS.has(key) || seen.has(key)) {
      return FAILED;
    }
    seen.add(key);

    switch (key) {
      case 'FREQ': {
        if (value !== 'DAILY' && value !== 'WEEKLY' && value !== 'MONTHLY' && value !== 'YEARLY') {
          return FAILED;
        }
        freq = value;
        break;
      }
      case 'INTERVAL': {
        const parsed = parseInteger(value);
        if (parsed === null || parsed < 1 || parsed > DAILY_LIMIT) {
          return FAILED;
        }
        interval = parsed;
        break;
      }
      case 'COUNT': {
        const parsed = parseInteger(value);
        if (parsed === null || parsed < 1 || parsed > limits.maxCount) {
          return FAILED;
        }
        count = parsed;
        break;
      }
      case 'UNTIL': {
        const parsed = parseUntil(value);
        if (parsed === null) {
          return FAILED;
        }
        // Janela de `UNTIL`: hoje − 5 anos a hoje + 50 anos, medida no relógio de quem chama.
        // Na leitura a janela é ignorada: regra que terminou há mais de 5 anos é série
        // terminada, não regra inválida (SEG-2-02).
        const enforce = limits.enforceUntilWindow !== false;
        if (
          enforce &&
          (parsed < shiftYears(limits.now, -5) || parsed > shiftYears(limits.now, 50))
        ) {
          return FAILED;
        }
        until = parsed;
        break;
      }
      case 'BYDAY': {
        const parsed = parseByDay(value);
        if (parsed === null) {
          return FAILED;
        }
        byDay = parsed;
        break;
      }
      case 'BYMONTHDAY': {
        const parsed = parseNumberList(value, BYMONTHDAY_MAX_ITEMS, -31, 31, false);
        if (parsed === null) {
          return FAILED;
        }
        byMonthDay = parsed;
        break;
      }
      case 'BYMONTH': {
        const parsed = parseNumberList(value, BYMONTH_MAX_ITEMS, 1, 12, false);
        if (parsed === null) {
          return FAILED;
        }
        byMonth = parsed;
        break;
      }
      case 'BYSETPOS': {
        const parsed = parseNumberList(
          value,
          BYSETPOS_MAX_ITEMS,
          -BYSETPOS_LIMIT,
          BYSETPOS_LIMIT,
          false,
        );
        if (parsed === null) {
          return FAILED;
        }
        bySetPos = parsed;
        break;
      }
      case 'WKST': {
        if (!isWeekday(value)) {
          return FAILED;
        }
        weekStart = value;
        break;
      }
      default: {
        return FAILED;
      }
    }
  }

  // `COUNT` e `UNTIL` juntos são ambíguos e recusados (6.1); a frequência é obrigatória.
  if (freq === null || (count !== null && until !== null)) {
    return FAILED;
  }
  return {
    ok: true,
    parts: { freq, interval, count, until, byDay, byMonthDay, byMonth, bySetPos, weekStart },
  };
}

/** Tetos padrão da 6.4, para quem só quer saber se a regra vale. */
export function defaultRruleGrammarLimits(now: number): RruleGrammarLimits {
  return { maxLength: LIMITS.rrule, maxCount: LIMITS.rruleCount, now };
}
