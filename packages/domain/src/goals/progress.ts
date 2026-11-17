import type { Goal, GoalSeriesPoint, GoalStatus } from '@cupula/contracts';
import { addDays, daysBetween } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

/**
 * Progresso da meta (contrato da fase 4, seções 2.6 e 4.1).
 *
 * Módulo **puro**: não lê banco nem relógio global; o dia de hoje entra por parâmetro.
 *
 * **Entrada escolhida**: as fontes (`manual` e `habit`) são da B3, então este módulo não
 * lê check-ins nem logs. Quem chama resolve o valor atual e o entrega em `current`:
 *
 * - `numeric`: o valor atual da fonte (último check-in, `start_value` ou métrica do hábito);
 * - `boolean`: `1` quando concluída, `0` quando não;
 * - `milestones`: a quantidade de marcos concluídos, com o total em `milestoneTotal`.
 *
 * Assim o cálculo não depende do formato de armazenamento e a mesma regra vale para
 * qualquer fonte futura (I10). `currentValue` normaliza a entrada, `percent`, `idealAt`,
 * `projection` e `status` aplicam as fórmulas de 2.6 e `series` monta o gráfico.
 */

export interface GoalProgressInput {
  readonly goal: Goal;
  /** Valor atual já resolvido pela fonte (ver o comentário do módulo). */
  readonly current: number;
  /** Dia local `AAAA-MM-DD` de hoje. */
  readonly today: string;
  /** Total de marcos; só `milestones` usa (0 nos outros tipos). */
  readonly milestoneTotal?: number;
}

export interface GoalSeriesInput {
  readonly goal: Goal;
  readonly today: string;
  /** Pontos reais já resolvidos pela fonte (check-ins ou métrica do hábito). */
  readonly real: readonly GoalSeriesPoint[];
}

export interface GoalSeriesResult {
  readonly real: readonly GoalSeriesPoint[];
  readonly ideal: readonly GoalSeriesPoint[];
}

function assertFinite(value: number): number {
  if (!Number.isFinite(value)) {
    throw new ValidationError('Valor de progresso inválido.');
  }
  return value;
}

interface NumericValues {
  readonly start: number;
  readonly target: number;
}

function numericValues(goal: Goal): NumericValues {
  if (goal.startValue === null || goal.targetValue === null) {
    throw new ValidationError('Meta numérica sem valor inicial ou alvo.');
  }
  assertFinite(goal.startValue);
  assertFinite(goal.targetValue);
  if (goal.startValue === goal.targetValue) {
    throw new ValidationError('O alvo precisa ser diferente do valor inicial.');
  }
  return { start: goal.startValue, target: goal.targetValue };
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

function milestoneTotal(input: GoalProgressInput): number {
  return Math.max(0, input.milestoneTotal ?? 0);
}

/** Valor atual normalizado pelo tipo da meta (ver o comentário do módulo). */
export function currentValue(input: GoalProgressInput): number {
  const current = assertFinite(input.current);
  switch (input.goal.kind) {
    case 'numeric':
      return current;
    case 'boolean':
      return current > 0 ? 1 : 0;
    case 'milestones': {
      const done = Math.max(0, Math.round(current));
      const total = milestoneTotal(input);
      return total > 0 ? Math.min(done, total) : done;
    }
  }
}

/** Percentual de 0 a 100 (2.6), limitado ao intervalo e válido também na meta de redução. */
export function percent(input: GoalProgressInput): number {
  switch (input.goal.kind) {
    case 'numeric': {
      const { start, target } = numericValues(input.goal);
      const current = currentValue(input);
      // `target − start` nunca é zero: o contrato recusa alvo igual ao inicial (2.6).
      return clampPercent(((current - start) / (target - start)) * 100);
    }
    case 'boolean':
      return currentValue(input) >= 1 ? 100 : 0;
    case 'milestones': {
      const total = milestoneTotal(input);
      if (total === 0) {
        return 0;
      }
      return clampPercent((currentValue(input) / total) * 100);
    }
  }
}

/**
 * Ritmo ideal no dia (2.6): reta de `start_value` em `start_day` até `target_value` em
 * `due_day`. Devolve `null` fora de meta numérica com prazo; antes do início vale o
 * inicial e depois do prazo vale o alvo.
 */
export function idealAt(goal: Goal, day: string): number | null {
  if (goal.kind !== 'numeric' || goal.dueDay === null) {
    return null;
  }
  const { start, target } = numericValues(goal);
  const total = daysBetween(goal.startDay, goal.dueDay);
  if (total <= 0) {
    return target;
  }
  const elapsed = daysBetween(goal.startDay, day);
  if (elapsed <= 0) {
    return start;
  }
  if (elapsed >= total) {
    return target;
  }
  return start + (target - start) * (elapsed / total);
}

/**
 * Teto da projeção em dias (100 anos): um alvo de 1e9 com velocidade de 1 por dia projetaria
 * uma data fora do calendário (`Date` estoura e o dia virava `0NaN-NaN-NaN`, SEG-4). Acima
 * disso a resposta é "sem projeção", não uma data inventada.
 */
const MAX_PROJECTION_DAYS = 36_525;

/**
 * Projeção da data de chegada (2.6): velocidade média desde `start_day`, projetada até
 * o alvo. Devolve `null` sem velocidade positiva rumo ao alvo (parado, andando para o
 * lado errado ou ainda no primeiro dia). Chegar ou passar do alvo projeta hoje; uma
 * chegada a mais de 100 anos também devolve `null` (SEG-4, projeção fora do calendário).
 */
export function projection(input: GoalProgressInput): GoalSeriesPoint | null {
  if (input.goal.kind !== 'numeric') {
    return null;
  }
  const { start, target } = numericValues(input.goal);
  const current = currentValue(input);
  const direction = target > start ? 1 : -1;
  if (input.today < input.goal.startDay) {
    return null;
  }
  const elapsed = daysBetween(input.goal.startDay, input.today);
  const reached = direction * (current - target) >= 0;
  if (elapsed <= 0) {
    return reached ? { day: input.today, value: target } : null;
  }
  const perDay = (current - start) / elapsed;
  if (perDay * direction <= 0) {
    return null;
  }
  const remaining = (target - current) / perDay;
  if (remaining <= 0) {
    return { day: input.today, value: target };
  }
  const days = Math.ceil(remaining);
  if (!Number.isFinite(days) || days > MAX_PROJECTION_DAYS) {
    return null;
  }
  return { day: addDays(input.today, days), value: target };
}

function isCompleted(input: GoalProgressInput): boolean {
  if (percent(input) >= 100) {
    return true;
  }
  // Em `boolean` e `milestones` o dono pode marcar a conclusão sem o cálculo chegar a 100.
  return input.goal.kind !== 'numeric' && input.goal.completedAt !== null;
}

/**
 * Status calculado (2.6): `completed` ao atingir (ou ao dono marcar, em `boolean` e
 * `milestones`), `no_due` sem prazo, `behind` quando o percentual está mais de cinco
 * pontos abaixo do ideal de hoje ou o prazo venceu sem atingir, senão `on_track`.
 * A fronteira é estrita: exatamente cinco pontos abaixo ainda é `on_track`.
 */
export function status(input: GoalProgressInput): GoalStatus {
  if (isCompleted(input)) {
    return 'completed';
  }
  if (input.goal.dueDay === null) {
    return 'no_due';
  }
  if (input.today > input.goal.dueDay) {
    return 'behind';
  }
  if (input.goal.kind !== 'numeric') {
    return 'on_track';
  }
  const ideal = idealAt(input.goal, input.today);
  if (ideal === null) {
    return 'on_track';
  }
  const { start, target } = numericValues(input.goal);
  const idealPercent = clampPercent(((ideal - start) / (target - start)) * 100);
  return percent(input) < idealPercent - 5 ? 'behind' : 'on_track';
}

/**
 * Série do gráfico (4.1): pontos reais dentro de `[start_day, today]`, em ordem e um
 * por dia (vale o último), e a reta ideal com os dois extremos. Sem prazo (ou fora de
 * meta numérica) a reta ideal é vazia.
 */
export function series(input: GoalSeriesInput): GoalSeriesResult {
  const sorted = input.real
    .filter((point) => point.day >= input.goal.startDay && point.day <= input.today)
    .sort((left, right) => (left.day < right.day ? -1 : left.day > right.day ? 1 : 0));

  const real: GoalSeriesPoint[] = [];
  for (const point of sorted) {
    const last = real[real.length - 1];
    if (last !== undefined && last.day === point.day) {
      real[real.length - 1] = { day: point.day, value: point.value };
    } else {
      real.push({ day: point.day, value: point.value });
    }
  }

  if (input.goal.kind !== 'numeric' || input.goal.dueDay === null) {
    return { real, ideal: [] };
  }
  const { start, target } = numericValues(input.goal);
  if (input.goal.dueDay === input.goal.startDay) {
    return { real, ideal: [{ day: input.goal.startDay, value: start }] };
  }
  return {
    real,
    ideal: [
      { day: input.goal.startDay, value: start },
      { day: input.goal.dueDay, value: target },
    ],
  };
}
