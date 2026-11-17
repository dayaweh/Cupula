import type {
  Habit,
  HabitComparison,
  HabitHeatDay,
  HabitPeriod,
  HabitStatsBucket,
  HabitStreak,
  HabitStreakUnit,
} from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { addDays, daysBetween, parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { archivedDay, isScheduledOn, weekOf } from './schedule.ts';

/**
 * Estatísticas do hábito (contrato da fase 4, seções 2.3, 2.5, 4.1 e R5).
 *
 * Módulo **puro**: nada de banco nem relógio global. `today`, `weekStartsOn` e o fuso
 * do usuário entram por parâmetro; o fuso só resolve o dia do arquivamento (2.2), já
 * que todos os dias circulam como texto local `AAAA-MM-DD`. As fórmulas são as da seção
 * 2.5, a regra única: servidor e telas não recalculam por conta própria.
 *
 * - `daily`/`weekdays`: a sequência conta dias agendados cumpridos seguidos; dia fora
 *   da agenda não conta nem quebra; hoje não quebra enquanto não terminar.
 * - `weekly`: a sequência conta semanas com pelo menos `times_per_week` dias cumpridos;
 *   a semana corrente não quebra enquanto não terminar.
 * - "Cumprido" é sempre avaliado com a meta **atual** (R5): mudar a meta recalcula o
 *   passado, de propósito.
 *
 * A janela de qualquer cálculo é limitada a `LIMITS.habitStatsWindowDays` (três anos,
 * 6.3); estourar lança `ValidationError`.
 *
 * Custo (6.4, REV-4-08 e SEG-4-08): todas as funções aceitam os registros **ou** o mapa
 * `dia → valor` já montado por `dayValues`. Quem chama uma função por balde — a série
 * diária de três anos, por exemplo — monta o mapa **uma vez** e passa o mesmo: o custo vira
 * O(dias + registros), não O(baldes × registros). O recorde olha o mapa inteiro, ou seja,
 * todo o histórico que quem chama entregou (2.5).
 */

/** Linha de `habit_logs` como o módulo precisa vê-la: o dia local e o valor somado. */
export interface HabitLogLike {
  readonly day: string;
  readonly value: number;
}

/** Valores por dia já somados: a forma reutilizável entre as contas de uma chamada. */
export type HabitDayValues = ReadonlyMap<string, number>;

/** O que as funções puras aceitam: as linhas cruas ou o mapa montado uma vez. */
export type HabitValueSource = readonly HabitLogLike[] | HabitDayValues;

/** Um balde da série de quantidade (4.1), com a chave estável da tela. */
export interface HabitSeriesBucket {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly value: number;
}

const DAY_MS = 24 * 60 * 60 * 1_000;

function assertWindow(from: string, to: string): void {
  const span = daysBetween(from, to);
  if (span < 0) {
    throw new ValidationError('O fim da janela precisa ser no mesmo dia do início ou depois.');
  }
  if (span > LIMITS.habitStatsWindowDays) {
    throw new ValidationError(
      `A janela de estatística passa de ${String(LIMITS.habitStatsWindowDays)} dias.`,
    );
  }
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

/** Soma de valores do dia com até três casas: evita `0.30000000000000004` na saída. */
function roundValue(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

function valuesByDay(logs: readonly HabitLogLike[]): HabitDayValues {
  // O banco garante uma linha por hábito por dia; se vier repetido, vale a última.
  const values = new Map<string, number>();
  for (const log of logs) {
    values.set(log.day, log.value);
  }
  return values;
}

/**
 * Mapa `dia → valor` montado uma vez (4.1 e 6.4). A série, a taxa, o calor e a sequência
 * da mesma chamada compartilham este mapa; cada balde só percorre os próprios dias.
 */
export function dayValues(logs: readonly HabitLogLike[]): HabitDayValues {
  return valuesByDay(logs);
}

function isDayValues(source: HabitValueSource): source is HabitDayValues {
  return !Array.isArray(source);
}

function asDayValues(source: HabitValueSource): HabitDayValues {
  return isDayValues(source) ? source : valuesByDay(source);
}

function valueOf(values: ReadonlyMap<string, number>, day: string): number {
  return values.get(day) ?? 0;
}

function sumRange(values: ReadonlyMap<string, number>, from: string, to: string): number {
  let total = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    total += valueOf(values, day);
  }
  return roundValue(total);
}

/** Um dia conta como cumprido? Caixa = valor ≥ 1; quantidade = valor ≥ meta (2.3). */
export function isDone(habit: Habit, value: number): boolean {
  if (!Number.isFinite(value) || value <= 0) {
    return false;
  }
  if (habit.kind === 'check') {
    return value >= 1;
  }
  return habit.target !== null && value >= habit.target;
}

/**
 * Nível do calendário de calor (4.1): 0 sem registro, 4 cumprido e 1–3 frações da
 * meta. A fração é dividida em três faixas iguais: `ceil(fração × 3)` limitado a 3,
 * então qualquer valor positivo abaixo da meta já acende o nível 1. Caixa é 0 ou 4.
 */
function heatLevel(habit: Habit, value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (isDone(habit, value)) {
    return 4;
  }
  if (habit.kind === 'check') {
    return 0;
  }
  if (habit.target === null || habit.target <= 0) {
    return 0;
  }
  const level = Math.ceil((value / habit.target) * 3);
  return Math.min(3, Math.max(1, level));
}

/** Um registro de calor por dia da janela, do mais antigo ao mais recente (4.1). */
export function heatmap(
  habit: Habit,
  logs: HabitValueSource,
  from: string,
  to: string,
): HabitHeatDay[] {
  assertWindow(from, to);
  const values = asDayValues(logs);
  const days: HabitHeatDay[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const value = valueOf(values, day);
    days.push({ day, value, level: heatLevel(habit, value) });
  }
  return days;
}

interface EffectiveWindow {
  readonly from: string;
  readonly to: string;
}

/** Recorte da janela pedida: nada antes de `start_day`, nada depois de hoje nem do arquivamento. */
function effectiveWindow(
  habit: Habit,
  from: string,
  to: string,
  today: string,
  archived: string | null,
): EffectiveWindow | null {
  const start = from > habit.startDay ? from : habit.startDay;
  let end = to < today ? to : today;
  if (archived !== null && archived < end) {
    end = archived;
  }
  return start > end ? null : { from: start, to: end };
}

interface RateTally {
  readonly value: number;
  readonly scheduled: number;
  readonly done: number;
  readonly rate: number;
}

/**
 * Taxa de cumprimento de um período (2.5):
 *
 * - `daily`/`weekdays`: dias agendados cumpridos ÷ dias agendados no período;
 * - `weekly`: Σ min(cumpridos da semana, meta proporcional) ÷ Σ meta proporcional, em
 *   que a meta de uma semana parcial é `times_per_week × dias cobertos ÷ 7`.
 *
 * Dias futuros e dias anteriores a `start_day` ficam fora dos dois lados; o dia do
 * arquivamento ainda conta. Para `weekly`, `scheduled` e `done` são as somas
 * proporcionais arredondadas (o contrato pede inteiros) e `rate` é exato.
 */
export function completionRate(
  habit: Habit,
  logs: HabitValueSource,
  from: string,
  to: string,
  today: string,
  weekStartsOn: number,
  timeZone: string,
): HabitPeriod {
  assertWindow(from, to);
  // `weekOf` valida `weekStartsOn` também no caso `daily`, mantendo o erro uniforme.
  weekOf(from, weekStartsOn);
  const archived = archivedDay(habit, timeZone);
  const values = asDayValues(logs);
  const window = effectiveWindow(habit, from, to, today, archived);
  if (window === null) {
    return { from, to, value: 0, scheduled: 0, done: 0, rate: 0 };
  }

  let tally: RateTally;
  if (habit.frequency === 'weekly') {
    tally = weeklyTally(habit, values, window, weekStartsOn, archived);
  } else {
    let scheduled = 0;
    let done = 0;
    for (let day = window.from; day <= window.to; day = addDays(day, 1)) {
      if (!isScheduledOn(habit, day, archived)) {
        continue;
      }
      scheduled += 1;
      if (isDone(habit, valueOf(values, day))) {
        done += 1;
      }
    }
    tally = {
      value: sumRange(values, window.from, window.to),
      scheduled,
      done,
      rate: scheduled === 0 ? 0 : done / scheduled,
    };
  }

  return {
    from,
    to,
    value: tally.value,
    scheduled: tally.scheduled,
    done: tally.done,
    rate: tally.rate,
  };
}

function weeklyTally(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  window: EffectiveWindow,
  weekStartsOn: number,
  archived: string | null,
): RateTally {
  const target = habit.timesPerWeek ?? 7;
  let weight = 0;
  let achieved = 0;
  let value = 0;
  let cursor = weekOf(window.from, weekStartsOn).from;
  while (cursor <= window.to) {
    const week = weekOf(cursor, weekStartsOn);
    const weekFrom = week.from > window.from ? week.from : window.from;
    const weekTo = week.to < window.to ? week.to : window.to;
    const covered = daysBetween(weekFrom, weekTo) + 1;
    const proportionalTarget = (target * covered) / 7;
    let doneDays = 0;
    for (let day = weekFrom; day <= weekTo; day = addDays(day, 1)) {
      value += valueOf(values, day);
      if (isScheduledOn(habit, day, archived) && isDone(habit, valueOf(values, day))) {
        doneDays += 1;
      }
    }
    weight += proportionalTarget;
    achieved += Math.min(doneDays, proportionalTarget);
    cursor = addDays(week.from, 7);
  }
  return {
    value: roundValue(value),
    scheduled: Math.round(weight),
    done: Math.round(achieved),
    rate: weight === 0 ? 0 : Math.min(1, achieved / weight),
  };
}

function dailyStreak(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  today: string,
  archived: string | null,
): number {
  let current = 0;
  for (let day = today; day >= habit.startDay; day = addDays(day, -1)) {
    if (!isScheduledOn(habit, day, archived)) {
      continue;
    }
    if (isDone(habit, valueOf(values, day))) {
      current += 1;
      continue;
    }
    // Hoje (e só hoje) não quebra: a sequência é a que termina ontem (2.5).
    if (day === today) {
      continue;
    }
    break;
  }
  return current;
}

function dailyBest(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  today: string,
  archived: string | null,
): number {
  let run = 0;
  let best = 0;
  for (let day = habit.startDay; day <= today; day = addDays(day, 1)) {
    if (!isScheduledOn(habit, day, archived)) {
      continue;
    }
    if (isDone(habit, valueOf(values, day))) {
      run += 1;
      if (run > best) {
        best = run;
      }
    } else {
      run = 0;
    }
  }
  return best;
}

function doneDaysInWeek(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  weekStart: string,
  today: string,
  archived: string | null,
): number {
  const weekEnd = addDays(weekStart, 6);
  const upTo = weekEnd < today ? weekEnd : today;
  let done = 0;
  for (let day = weekStart; day <= upTo; day = addDays(day, 1)) {
    if (isScheduledOn(habit, day, archived) && isDone(habit, valueOf(values, day))) {
      done += 1;
    }
  }
  return done;
}

function weeklyStreak(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  today: string,
  weekStartsOn: number,
  archived: string | null,
): number {
  const target = habit.timesPerWeek ?? 7;
  const startWeek = weekOf(habit.startDay, weekStartsOn).from;
  const currentWeek = weekOf(today, weekStartsOn).from;
  let current = 0;
  for (let week = currentWeek; week >= startWeek; week = addDays(week, -7)) {
    if (doneDaysInWeek(habit, values, week, today, archived) >= target) {
      current += 1;
      continue;
    }
    // Semana corrente incompleta não quebra (2.5); as anteriores quebram.
    if (week === currentWeek) {
      continue;
    }
    break;
  }
  return current;
}

function weeklyBest(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  today: string,
  weekStartsOn: number,
  archived: string | null,
): number {
  const target = habit.timesPerWeek ?? 7;
  const startWeek = weekOf(habit.startDay, weekStartsOn).from;
  const currentWeek = weekOf(today, weekStartsOn).from;
  let run = 0;
  let best = 0;
  for (let week = startWeek; week <= currentWeek; week = addDays(week, 7)) {
    if (doneDaysInWeek(habit, values, week, today, archived) >= target) {
      run += 1;
      if (run > best) {
        best = run;
      }
    } else {
      run = 0;
    }
  }
  return best;
}

/**
 * Sequência atual e recorde (2.5). Dia para `daily`/`weekdays`, semana para `weekly`
 * (`HABIT_STREAK_UNITS`). Hoje e a semana corrente não quebram enquanto não terminarem.
 *
 * O **recorde** olha todo o mapa recebido: quem quer o histórico inteiro (2.5) passa os
 * registros desde `start_day`, não só os três anos da janela pedida (REV-4-19).
 */
export function streaks(
  habit: Habit,
  logs: HabitValueSource,
  today: string,
  weekStartsOn: number,
  timeZone: string,
): HabitStreak {
  const unit: HabitStreakUnit = habit.frequency === 'weekly' ? 'week' : 'day';
  // Valida o dia de hoje e a semana antes de devolver qualquer número.
  weekOf(today, weekStartsOn);
  const archived = archivedDay(habit, timeZone);
  const values = asDayValues(logs);
  if (habit.frequency === 'weekly') {
    return {
      unit,
      current: weeklyStreak(habit, values, today, weekStartsOn, archived),
      best: weeklyBest(habit, values, today, weekStartsOn, archived),
    };
  }
  if (today < habit.startDay) {
    return { unit, current: 0, best: 0 };
  }
  return {
    unit,
    current: dailyStreak(habit, values, today, archived),
    best: dailyBest(habit, values, today, archived),
  };
}

function monthKey(year: number, month: number): string {
  return `${pad(year, 4)}-${pad(month)}`;
}

function monthStart(year: number, month: number): string {
  return `${monthKey(year, month)}-01`;
}

function nextMonth(year: number, month: number): { readonly year: number; readonly month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/** Chave `AAAA-Www` da semana (numeração ISO, calculada pelo miolo da semana). */
function isoWeekKey(weekStart: string): string {
  const anchor = addDays(weekStart, 3);
  const parsed = parseDay(anchor);
  const thursday = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.date));
  const weekday = (thursday.getUTCDay() + 6) % 7;
  thursday.setUTCDate(thursday.getUTCDate() - weekday + 3);
  const isoYear = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  const firstWeekday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstWeekday + 3);
  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * DAY_MS));
  return `${pad(isoYear, 4)}-W${pad(week)}`;
}

/**
 * Série de quantidade (4.1): soma dos registros por `day`, `week` ou `month`. O balde
 * existe mesmo sem registro (valor 0), para o gráfico não ter buracos. A chave é
 * `AAAA-MM-DD` no dia, `AAAA-Www` na semana e `AAAA-MM` no mês; a semana segue
 * `weekStartsOn`. Só os valores entram aqui: taxa e contagens são de `completionRate`.
 */
export function series(
  logs: HabitValueSource,
  from: string,
  to: string,
  bucket: HabitStatsBucket,
  weekStartsOn = 0,
): HabitSeriesBucket[] {
  assertWindow(from, to);
  const values = asDayValues(logs);
  const buckets: HabitSeriesBucket[] = [];

  if (bucket === 'day') {
    for (let day = from; day <= to; day = addDays(day, 1)) {
      buckets.push({ key: day, from: day, to: day, value: valueOf(values, day) });
    }
    return buckets;
  }

  if (bucket === 'week') {
    let cursor = weekOf(from, weekStartsOn).from;
    while (cursor <= to) {
      const week = weekOf(cursor, weekStartsOn);
      const bucketFrom = week.from < from ? from : week.from;
      const bucketTo = week.to > to ? to : week.to;
      buckets.push({
        key: isoWeekKey(week.from),
        from: bucketFrom,
        to: bucketTo,
        value: sumRange(values, bucketFrom, bucketTo),
      });
      cursor = addDays(week.from, 7);
    }
    return buckets;
  }

  const first = parseDay(from);
  let year = first.year;
  let month = first.month;
  let start = monthStart(year, month);
  while (start <= to) {
    const following = nextMonth(year, month);
    const monthEnd = addDays(monthStart(following.year, following.month), -1);
    const bucketFrom = start < from ? from : start;
    const bucketTo = monthEnd > to ? to : monthEnd;
    buckets.push({
      key: monthKey(year, month),
      from: bucketFrom,
      to: bucketTo,
      value: sumRange(values, bucketFrom, bucketTo),
    });
    year = following.year;
    month = following.month;
    start = monthStart(year, month);
  }
  return buckets;
}

/**
 * Comparação entre dois períodos já calculados (4.1): devolve os dois períodos e as
 * diferenças de taxa e de soma. A escolha do período anterior é de quem chama.
 */
export function compare(current: HabitPeriod, previous: HabitPeriod): HabitComparison {
  return {
    current,
    previous,
    rateDelta: current.rate - previous.rate,
    valueDelta: roundValue(current.value - previous.value),
  };
}
