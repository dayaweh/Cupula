import rrule from 'rrule';
import type { Frequency, Options, RRule as RRuleInstance } from 'rrule';
import { LIMITS, parseRruleGrammar } from '@cupula/contracts';
import type { RruleParts, RruleWeekday } from '@cupula/contracts';
import {
  addDays,
  dayStartMs,
  daysBetween,
  formatDay,
  instantAtWallClock,
  resolveTimeZone,
  wallClockAt,
  wallClockDay,
} from './calendar-time.ts';
import { ValidationError } from './errors.ts';

/**
 * `rrule` é um bundle CJS/UMD sem exports nomeados detectáveis pelo Node (QA-2-01): o
 * `import { RRule, Weekday } from 'rrule'` derrubava `node apps/server/src/main.ts` com
 * `SyntaxError` e o Vitest escondia isso porque transforma o módulo. O import padrão recebe
 * o `module.exports` nos dois mundos; as classes saem dele uma vez só.
 */
const { RRule, Weekday } = rrule;

/**
 * Regra de repetição (contrato da fase 2, seções 2.1, 2.10, 4.1 e 6.1).
 *
 * O módulo é puro: não lê banco nem ambiente. A biblioteca `rrule` interpreta a
 * regra; aqui ficam a forma canônica e os tetos que impedem expansão explosiva.
 *
 * A **gramática** (lista fechada de partes, normalização e recusa de valor inválido) não
 * mora aqui: é a de `@cupula/contracts` (`rrule.ts`), a mesma que a rota usa. Com uma fonte
 * só, uma regra não pode ser aceita pela rota e recusada pelo serviço (REV-2-11); este
 * módulo só traduz as partes para o `rrule` e acrescenta a expansão.
 *
 * Toda recorrência é expandida em **hora de parede** do fuso do evento (o mesmo
 * caminho de `time.ts`): assim "todo dia às 9h" continua às 9h quando o
 * deslocamento muda. Cada ocorrência só vira instante UTC na saída.
 */

const DAY_MS = 24 * 60 * 60 * 1_000;

/** Maior instante representável por `Date` (o mesmo teto de `timestampSchema`). */
const MAX_DATE_MS = 8_640_000_000_000_000;

/** Horizonte máximo de busca de `nextAfter` quando a regra não tem `UNTIL`. */
const NEXT_HORIZON_MS = 50 * 365 * DAY_MS;

const RULE_PREFIX = 'RRULE:';

type WeekdayName = RruleWeekday;

const WEEKDAY_INDEX: Record<WeekdayName, number> = {
  MO: 0,
  TU: 1,
  WE: 2,
  TH: 3,
  FR: 4,
  SA: 5,
  SU: 6,
};

type RuleFrequency = RruleParts['freq'];

const FREQUENCY_VALUE: Record<RuleFrequency, Frequency> = {
  DAILY: RRule.DAILY,
  WEEKLY: RRule.WEEKLY,
  MONTHLY: RRule.MONTHLY,
  YEARLY: RRule.YEARLY,
};

/** Dias máximos de cada mês quando fevereiro pode ser bissexto. */
const MAX_DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const ALL_MONTHS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** Ocorrência concreta de uma série. */
export interface Occurrence {
  readonly startAt: number;
  /** UTC ms; para dia inteiro, meia-noite local do dia seguinte ao fim. */
  readonly endAt: number;
  /** Chave estável da ocorrência: início que a regra daria, antes de exceções. */
  readonly recurrenceAt: number;
  readonly allDay: boolean;
}

/** Janela de consulta em UTC ms. */
export interface RecurrenceRange {
  readonly from: number;
  readonly to: number;
}

/** Exceção já carregada pelo serviço (2.1). Campo nulo herda da série. */
export interface SeriesException {
  readonly recurrenceAt: number;
  readonly kind: 'cancelled' | 'override';
  readonly startAt?: number | null;
  readonly endAt?: number | null;
  readonly allDay?: boolean | null;
}

/** Série como o serviço a monta antes de expandir. */
export interface SeriesInput {
  /** Início da primeira ocorrência, UTC ms. */
  readonly startAt: number;
  readonly endAt: number;
  readonly allDay: boolean;
  readonly timeZone: string;
  /** Regra canônica de 6.1; nulo = evento único. */
  readonly rrule: string | null;
  readonly exceptions?: readonly SeriesException[];
}

/**
 * Orçamento de trabalho **agregado** de uma consulta (SEG-2-01, item 2 da correção).
 *
 * Conta candidatos que o `rrule` percorre, não as ocorrências aceitas: é o custo real de uma
 * série antiga. O teto por série (`maxIterations`) protege uma linha; este orçamento protege a
 * requisição inteira. Quem cria e distribui é o serviço; o expansor só desconta e sinaliza
 * quando precisou de mais um candidato do que ainda havia.
 *
 * O objeto é mutável de propósito: o provedor o repassa a cada `expandSeries` e o serviço lê
 * o que sobrou. `exhausted` é a sonda de truncamento — mesmo desenho do item `limit + 1` do
 * orçamento de itens.
 */
export interface RecurrenceWork {
  /** Candidatos que ainda podem ser gerados nesta consulta. */
  remaining: number;
  /** `true` quando uma série pediu mais candidatos do que o orçamento tinha. */
  exhausted: boolean;
  /**
   * Observador de candidatos por série, só para teste (SEG-2-01). Produção nunca informa:
   * é por aqui que o teste do feed prova **trabalho** (quantos candidatos cada série percorreu)
   * em vez de cronometrar a consulta, que depende da máquina.
   */
  readonly onSeries?: ((candidates: number) => void) | undefined;
}

/** Cria um orçamento de trabalho com o teto informado (SEG-2-01). */
export function createRecurrenceWork(
  limit: number,
  onSeries?: (candidates: number) => void,
): RecurrenceWork {
  return {
    remaining: Math.max(0, Math.floor(limit)),
    exhausted: false,
    ...(onSeries === undefined ? {} : { onSeries }),
  };
}

/** Tetos da seção 6.4 que a expansão respeita. */
export interface RecurrenceLimits {
  readonly maxOccurrences: number;
  readonly maxIterations: number;
  readonly maxCount: number;
  readonly maxRuleLength: number;
  /** Instante de referência para a janela aceita de `UNTIL`. */
  readonly now: number;
}

/** Limites padrão da seção 6.4, ancorados no instante informado. */
export function defaultRecurrenceLimits(now: number): RecurrenceLimits {
  return {
    maxOccurrences: LIMITS.occurrencesPerSeries,
    maxIterations: LIMITS.recurrenceIterations,
    maxCount: LIMITS.rruleCount,
    maxRuleLength: LIMITS.rrule,
    now,
  };
}

type RuleParts = RruleParts;

interface SeriesGeometry {
  readonly timeZone: string;
  readonly allDay: boolean;
  readonly durationMs: number;
  /** Dias corridos de um evento de dia inteiro (`end_date` inclusivo → ≥ 1). */
  readonly allDayDays: number;
}

function invalidRule(): ValidationError {
  return new ValidationError('Regra de recorrência inválida.');
}

/**
 * Interpreta e valida a regra pela gramática compartilhada de `@cupula/contracts`.
 *
 * `enforceUntilWindow` separa **escrita** de **leitura** (SEG-2-02): na escrita a janela de
 * `UNTIL` (hoje − 5 anos a hoje + 50 anos) é regra de entrada; na leitura a forma continua
 * sendo conferida, mas `UNTIL` antigo não é erro — é série terminada, e o expansor devolve
 * vazio em vez de derrubar o feed inteiro.
 */
function parseRule(
  input: string,
  limits: RecurrenceLimits,
  enforceUntilWindow: boolean,
): RuleParts {
  const parsed = parseRruleGrammar(input, {
    maxLength: limits.maxRuleLength,
    maxCount: limits.maxCount,
    now: limits.now,
    enforceUntilWindow,
  });
  if (!parsed.ok) {
    throw invalidRule();
  }
  return parsed.parts;
}

function ruleFromParts(
  parts: RuleParts,
  startWall: number | null,
  untilWall: number | null,
): RRuleInstance {
  const options: Partial<Options> = { freq: FREQUENCY_VALUE[parts.freq] };
  if (parts.interval !== 1) {
    options.interval = parts.interval;
  }
  if (parts.count !== null) {
    options.count = parts.count;
  }
  if (untilWall !== null) {
    options.until = new Date(untilWall);
  }
  if (parts.byDay.length > 0) {
    options.byweekday = parts.byDay.map((part) =>
      part.ordinal === null
        ? new Weekday(WEEKDAY_INDEX[part.weekday])
        : new Weekday(WEEKDAY_INDEX[part.weekday], part.ordinal),
    );
  }
  if (parts.byMonthDay.length > 0) {
    options.bymonthday = [...parts.byMonthDay];
  }
  if (parts.byMonth.length > 0) {
    options.bymonth = [...parts.byMonth];
  }
  if (parts.bySetPos.length > 0) {
    options.bysetpos = [...parts.bySetPos];
  }
  if (parts.weekStart !== null) {
    options.wkst = new Weekday(WEEKDAY_INDEX[parts.weekStart]);
  }
  if (startWall !== null) {
    options.dtstart = new Date(startWall);
  }
  return new RRule(options);
}

function canonicalText(parts: RuleParts): string {
  const text = ruleFromParts(parts, null, parts.until).toString();
  const withoutPrefix = text.startsWith(RULE_PREFIX) ? text.slice(RULE_PREFIX.length) : text;
  // `rrule` escreve ordinal positivo como `+1FR`; o alfabeto de 6.1 não tem `+`.
  return withoutPrefix.replaceAll('+', '');
}

/**
 * Valida e devolve a forma canônica da regra (6.1). Usada só na escrita. A ordem
 * das partes é fixa (FREQ, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH,
 * BYSETPOS, WKST) e valores equivalentes geram o mesmo texto.
 */
export function parseAndCanonicalize(input: string, limits: RecurrenceLimits): string {
  return canonicalText(parseRule(input, limits, true));
}

/**
 * Avança o início de parede da regra por **períodos inteiros** até a janela de leitura,
 * preservando a fase (SEG-2-01). Sem isso o `rrule` varre desde `dtstart`: uma diária de
 * 1970 gasta ~20 000 dias de iteração para entregar 62 ocorrências (~100 ms por série).
 *
 * Só vale para regra **sem `COUNT`**: com `COUNT`, o teto de 500 ocorrências já limita a
 * varredura, e deslocar `dtstart` mudaria a contagem. `UNTIL` é absoluto e não muda.
 */
function fastForwardWallStart(parts: RuleParts, startWall: number, targetWall: number): number {
  if (targetWall <= startWall || parts.count !== null) {
    return startWall;
  }
  const interval = Math.max(1, parts.interval);
  if (parts.freq === 'DAILY' || parts.freq === 'WEEKLY') {
    const stepMs = (parts.freq === 'DAILY' ? 1 : 7) * interval * DAY_MS;
    // Um período de folga: o `dtstart` novo fica antes da janela e nenhuma ocorrência se perde.
    const steps = Math.floor((targetWall - startWall) / stepMs) - 1;
    return steps > 0 ? startWall + steps * stepMs : startWall;
  }
  const stepMonths = (parts.freq === 'MONTHLY' ? 1 : 12) * interval;
  const start = new Date(startWall);
  const target = new Date(targetWall);
  const monthsBetween =
    (target.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (target.getUTCMonth() - start.getUTCMonth());
  let steps = Math.floor(monthsBetween / stepMonths) - 1;
  while (steps > 0) {
    const shifted = shiftWallMonths(startWall, steps * stepMonths);
    if (shifted !== null) {
      return shifted;
    }
    // Mês que não tem o dia do início (31 em fevereiro) não existe para a regra: recua um passo.
    steps -= 1;
  }
  return startWall;
}

/** Soma meses de parede preservando o dia; nulo quando o mês de destino não tem esse dia. */
function shiftWallMonths(wall: number, months: number): number | null {
  const base = new Date(wall);
  const day = base.getUTCDate();
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  if (lastDay < day) {
    return null;
  }
  const shifted = new Date(
    Date.UTC(year, month, day, base.getUTCHours(), base.getUTCMinutes(), base.getUTCSeconds()),
  );
  return shifted.getTime();
}

/**
 * Teto de candidatos que um período da regra pode produzir. É o que prova que um
 * `BYSETPOS` maior que o período nunca casa: sem essa prova, o `rrule` percorre
 * períodos até o ano 9999 (contrato 6.1 e R1).
 */
function maxCandidatesPerPeriod(parts: RuleParts): number {
  const weekdayCount = parts.byDay.length;
  const monthCount = parts.byMonth.length > 0 ? parts.byMonth.length : 12;
  switch (parts.freq) {
    case 'DAILY':
      return 1;
    case 'WEEKLY':
      return weekdayCount > 0 ? weekdayCount : 1;
    case 'MONTHLY':
      return weekdayCount > 0
        ? 5 * weekdayCount
        : parts.byMonthDay.length > 0
          ? parts.byMonthDay.length
          : 1;
    case 'YEARLY':
      if (weekdayCount > 0) {
        return 5 * weekdayCount * monthCount;
      }
      if (parts.byMonthDay.length > 0) {
        return parts.byMonthDay.length * monthCount;
      }
      return parts.byMonth.length > 0 ? parts.byMonth.length : 1;
  }
}

/**
 * Regra válida que nunca casa. A checagem vem antes do expansor porque o `rrule`
 * percorre períodos até o ano 9999 procurando um candidato — num `FREQ=DAILY`
 * isso são milhões de iterações e segundos de CPU (6.1 e R1). As famílias
 * reconhecidas são:
 *
 * - `BYMONTH` com `BYMONTHDAY` que não existe em nenhum ano (30 de fevereiro);
 * - `BYDAY` com ordinal de mês impossível (`5MO` é o máximo de um mês);
 * - `BYSETPOS` maior que o número de candidatos que o período comporta.
 *
 * Uma regra que passe por aqui pode ainda não casar em casos raros (combinação de
 * ordinal com `BYMONTHDAY`); aí o teto de iterações do serviço é a rede de baixo.
 */
function ruleCannotMatch(parts: RuleParts): boolean {
  if (parts.byMonthDay.length > 0) {
    const months = parts.byMonth.length > 0 ? parts.byMonth : ALL_MONTHS;
    let feasible = false;
    for (const month of months) {
      const maxDay = MAX_DAYS_IN_MONTH[month - 1] ?? 0;
      if (parts.byMonthDay.some((day) => Math.abs(day) <= maxDay)) {
        feasible = true;
        break;
      }
    }
    if (!feasible) {
      return true;
    }
  }
  // Em MONTHLY o ordinal de `BYDAY` é do mês; em YEARLY é do ano, onde `53MO` existe.
  if (parts.freq === 'MONTHLY' && parts.byDay.length > 0) {
    const feasibleWeekday = parts.byDay.some(
      (part) => part.ordinal === null || Math.abs(part.ordinal) <= 5,
    );
    if (!feasibleWeekday) {
      return true;
    }
  }
  if (parts.bySetPos.length > 0) {
    const bound = maxCandidatesPerPeriod(parts);
    if (!parts.bySetPos.some((position) => Math.abs(position) <= bound)) {
      return true;
    }
  }
  return false;
}

function geometryOf(series: SeriesInput, timeZone: string): SeriesGeometry {
  const startDay = formatDay(series.startAt, timeZone);
  const endDay = formatDay(series.endAt, timeZone);
  const span = daysBetween(startDay, endDay);
  return {
    timeZone,
    allDay: series.allDay,
    durationMs: series.endAt - series.startAt,
    allDayDays: span > 0 ? span : 1,
  };
}

function occurrenceFromWall(wall: number, geometry: SeriesGeometry): Occurrence {
  const startAt = instantAtWallClock(wall, geometry.timeZone);
  if (geometry.allDay) {
    const day = wallClockDay(wall);
    return {
      startAt,
      endAt: dayStartMs(addDays(day, geometry.allDayDays), geometry.timeZone),
      recurrenceAt: startAt,
      allDay: true,
    };
  }
  return {
    startAt,
    endAt: instantAtWallClock(wall + geometry.durationMs, geometry.timeZone),
    recurrenceAt: startAt,
    allDay: false,
  };
}

function defaultEndFromStart(startAt: number, allDay: boolean, geometry: SeriesGeometry): number {
  if (allDay) {
    const day = formatDay(startAt, geometry.timeZone);
    return dayStartMs(addDays(day, geometry.allDayDays), geometry.timeZone);
  }
  return startAt + geometry.durationMs;
}

function applyException(
  base: Occurrence,
  exception: SeriesException,
  geometry: SeriesGeometry,
): Occurrence | null {
  if (exception.kind === 'cancelled') {
    return null;
  }
  const allDay = exception.allDay ?? base.allDay;
  const startAt = exception.startAt ?? base.startAt;
  const endAt = exception.endAt ?? defaultEndFromStart(startAt, allDay, geometry);
  return { startAt, endAt, recurrenceAt: base.recurrenceAt, allDay };
}

function intersects(occurrence: Occurrence, range: RecurrenceRange): boolean {
  return occurrence.startAt < range.to && occurrence.endAt > range.from;
}

function validateSeries(series: SeriesInput): void {
  if (!Number.isFinite(series.startAt) || !Number.isFinite(series.endAt)) {
    throw new ValidationError('Intervalo do evento inválido.');
  }
  if (series.endAt <= series.startAt) {
    throw new ValidationError('Intervalo do evento inválido.');
  }
}

function toWall(date: Date): number {
  return date.getTime();
}

/**
 * Expande a série dentro da janela, aplicando as exceções já carregadas pelo
 * serviço. Devolve no máximo `limits.maxOccurrences` ocorrências e nunca itera
 * mais que `limits.maxIterations` vezes. Estourar o teto não é erro (4.1).
 *
 * `work` é o orçamento agregado da consulta (SEG-2-01): quando informado, o número de
 * candidatos desta série também fica limitado pelo que ainda resta no total, e um candidato
 * a mais é gerado só para provar que havia corte (`exhausted`). O candidato extra é ocorrência
 * real e volta na lista; quem interrompe a varredura é o provedor.
 */
export function expandSeries(
  series: SeriesInput,
  range: RecurrenceRange,
  limits: RecurrenceLimits,
  work?: RecurrenceWork,
): Occurrence[] {
  validateSeries(series);
  if (!Number.isFinite(range.from) || !Number.isFinite(range.to) || range.from > range.to) {
    throw new ValidationError('Intervalo da consulta inválido.');
  }
  const timeZone = resolveTimeZone(series.timeZone);
  const geometry = geometryOf(series, timeZone);
  const exceptions = new Map<number, SeriesException>(
    (series.exceptions ?? []).map((exception) => [exception.recurrenceAt, exception]),
  );

  if (series.rrule === null) {
    const base: Occurrence = series.allDay
      ? occurrenceFromWall(wallClockAt(series.startAt, timeZone), geometry)
      : {
          startAt: series.startAt,
          endAt: series.endAt,
          recurrenceAt: series.startAt,
          allDay: false,
        };
    const exception = exceptions.get(base.recurrenceAt);
    const applied = exception === undefined ? base : applyException(base, exception, geometry);
    return applied !== null && intersects(applied, range) ? [applied] : [];
  }

  const parts = parseRule(series.rrule, limits, false);
  if (ruleCannotMatch(parts)) {
    return [];
  }
  const startWall = wallClockAt(series.startAt, timeZone);
  const untilWall = parts.until === null ? null : wallClockAt(parts.until, timeZone);
  if (untilWall !== null && untilWall < startWall) {
    return [];
  }
  const searchTo = wallClockAt(range.to, timeZone);
  if (searchTo < startWall) {
    return [];
  }
  const searchFrom = Math.max(
    startWall,
    wallClockAt(range.from, timeZone) - geometry.durationMs - DAY_MS,
  );
  // Avança o `dtstart` por períodos inteiros até a janela: reduz a varredura de anos de
  // histórico a poucos períodos (SEG-2-01).
  const rule = ruleFromParts(parts, fastForwardWallStart(parts, startWall, searchFrom), untilWall);

  const result: Occurrence[] = [];
  let generated = 0;
  // Teto de candidatos desta série: o da 6.4 e, quando há orçamento agregado, o que resta
  // da consulta mais o candidato de sonda (SEG-2-01).
  const iterationCap =
    work === undefined
      ? limits.maxIterations
      : Math.max(0, Math.min(limits.maxIterations, work.remaining) + 1);

  rule.between(new Date(searchFrom), new Date(searchTo), true, (date) => {
    if (generated >= limits.maxOccurrences || generated >= iterationCap) {
      return false;
    }
    generated += 1;
    const base = occurrenceFromWall(toWall(date), geometry);
    const exception = exceptions.get(base.recurrenceAt);
    if (exception !== undefined) {
      exceptions.delete(base.recurrenceAt);
    }
    const applied = exception === undefined ? base : applyException(base, exception, geometry);
    if (applied !== null && intersects(applied, range)) {
      result.push(applied);
    }
    return generated < limits.maxOccurrences && generated < iterationCap;
  });

  if (work !== undefined) {
    // Observador de teste antes de descontar: `generated` inclui o candidato de sonda que
    // provou o corte, então o total observado é o trabalho real da consulta (SEG-2-01).
    work.onSeries?.(generated);
    if (generated > work.remaining) {
      work.exhausted = true;
      work.remaining = 0;
    } else {
      work.remaining -= generated;
    }
  }

  // Exceção que move para dentro da janela uma ocorrência original de fora: o
  // expansor não a gerou, mas o serviço a carregou (2.1).
  for (const exception of exceptions.values()) {
    if (
      exception.kind !== 'override' ||
      exception.startAt === null ||
      exception.startAt === undefined
    ) {
      continue;
    }
    const allDay = exception.allDay ?? series.allDay;
    const occurrence: Occurrence = {
      startAt: exception.startAt,
      endAt: exception.endAt ?? defaultEndFromStart(exception.startAt, allDay, geometry),
      recurrenceAt: exception.recurrenceAt,
      allDay,
    };
    if (intersects(occurrence, range) && result.length < limits.maxOccurrences) {
      result.push(occurrence);
    }
  }

  result.sort(
    (left, right) => left.startAt - right.startAt || left.recurrenceAt - right.recurrenceAt,
  );
  return result.slice(0, limits.maxOccurrences);
}

/**
 * Próxima ocorrência estritamente depois de `instant`, já com exceções. Devolve
 * `null` quando a regra terminou (`COUNT`/`UNTIL`) ou quando não há próxima dentro
 * do horizonte aceito. Usado pela tarefa recorrente rolante (2.4 e S15).
 */
export function nextAfter(
  series: SeriesInput,
  instant: number,
  limits: RecurrenceLimits,
): Occurrence | null {
  validateSeries(series);
  if (!Number.isFinite(instant)) {
    throw new ValidationError('Instante inválido.');
  }
  const timeZone = resolveTimeZone(series.timeZone);
  const geometry = geometryOf(series, timeZone);

  if (series.rrule === null) {
    const occurrence: Occurrence = series.allDay
      ? occurrenceFromWall(wallClockAt(series.startAt, timeZone), geometry)
      : {
          startAt: series.startAt,
          endAt: series.endAt,
          recurrenceAt: series.startAt,
          allDay: false,
        };
    return occurrence.startAt > instant ? occurrence : null;
  }

  const parts = parseRule(series.rrule, limits, false);
  if (ruleCannotMatch(parts)) {
    return null;
  }
  const startWall = wallClockAt(series.startAt, timeZone);
  const untilWall = parts.until === null ? null : wallClockAt(parts.until, timeZone);
  if (untilWall !== null && untilWall < startWall) {
    return null;
  }
  // Não prendemos o cursor ao início: `between` já começa em `dtstart` e assim a
  // primeira ocorrência continua valendo quando `instant` é anterior à série.
  const cursorWall = wallClockAt(instant, timeZone);
  const rule = ruleFromParts(parts, fastForwardWallStart(parts, startWall, cursorWall), untilWall);
  const horizon = untilWall ?? Math.min(cursorWall + NEXT_HORIZON_MS, MAX_DATE_MS);
  if (horizon < cursorWall) {
    return null;
  }
  const exceptions = new Map<number, SeriesException>(
    (series.exceptions ?? []).map((exception) => [exception.recurrenceAt, exception]),
  );

  let found: Occurrence | null = null;
  let generated = 0;
  try {
    rule.between(new Date(cursorWall), new Date(horizon), false, (date) => {
      if (generated >= limits.maxIterations) {
        return false;
      }
      generated += 1;
      const base = occurrenceFromWall(toWall(date), geometry);
      const exception = exceptions.get(base.recurrenceAt);
      const applied = exception === undefined ? base : applyException(base, exception, geometry);
      if (applied === null || applied.startAt <= instant) {
        return true;
      }
      found = applied;
      return false;
    });
  } catch {
    // `occurrence` fora do alcance de `Date` (ou do `rrule`) é 400, nunca 500 (SEG-2-03).
    throw new ValidationError('Ocorrência inválida.');
  }
  return found;
}

/** Contexto necessário para recalcular `COUNT` numa divisão de série. */
export interface SplitAnchor {
  /** Início da série original, UTC ms. */
  readonly startAt: number;
  readonly timeZone: string;
}

export interface SplitRuleResult {
  readonly before: string;
  readonly after: string;
}

/**
 * Divide a regra em "antes do corte" e "a partir do corte" (2.10).
 *
 * A série velha recebe `UNTIL = corte − 1 ms` e perde `COUNT`. A série nova
 * mantém as demais partes; com `COUNT`, o valor é recalculado como
 * `COUNT − ocorrências anteriores ao corte` (o corte continua incluído), e o
 * `UNTIL` original é herdado quando não há `COUNT`.
 *
 * O contrato assinatura `splitRule(rule, cutoff, limits)` não carrega o início da
 * série nem o fuso, mas os dois são indispensáveis para contar as ocorrências.
 * Por isso o quarto parâmetro, opcional só quando a regra não tem `COUNT`.
 */
export function splitRule(
  rule: string,
  cutoff: number,
  limits: RecurrenceLimits,
  anchor?: SplitAnchor,
): SplitRuleResult {
  if (!Number.isFinite(cutoff)) {
    throw new ValidationError('Corte da série inválido.');
  }
  const parts = parseRule(rule, limits, false);
  if (ruleCannotMatch(parts)) {
    throw new ValidationError('O corte não é uma ocorrência da regra.');
  }
  if (parts.until !== null && cutoff - 1 > parts.until) {
    throw new ValidationError('Corte depois do fim da série.');
  }

  const beforeParts: RuleParts = {
    ...parts,
    count: null,
    until: cutoff - 1,
  };

  if (parts.count === null) {
    return { before: canonicalText(beforeParts), after: canonicalText(parts) };
  }

  if (anchor === undefined) {
    throw new ValidationError('Divisão com COUNT exige o início da série.');
  }
  const timeZone = resolveTimeZone(anchor.timeZone);
  const startWall = wallClockAt(anchor.startAt, timeZone);
  const cutoffWall = wallClockAt(cutoff, timeZone);
  const baseRule = ruleFromParts(parts, startWall, null);

  let inclusiveCount = 0;
  let matchedCutoff = 0;
  baseRule.between(new Date(startWall), new Date(cutoffWall), true, (date) => {
    inclusiveCount += 1;
    if (instantAtWallClock(toWall(date), timeZone) === cutoff) {
      matchedCutoff += 1;
    }
    return inclusiveCount < limits.maxCount;
  });

  if (matchedCutoff === 0) {
    throw new ValidationError('O corte não é uma ocorrência da regra.');
  }
  const beforeCount = inclusiveCount - 1;
  const remaining = parts.count - beforeCount;
  if (remaining < 1) {
    throw new ValidationError('Corte depois do fim da série.');
  }

  return {
    before: canonicalText(beforeParts),
    after: canonicalText({ ...parts, count: remaining, until: null }),
  };
}
