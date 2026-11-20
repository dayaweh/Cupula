import type { Goal, GoalSeriesPoint, GoalStatus } from '@cupula/contracts';
import { addDays, daysBetween } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

export interface GoalProgressInput {
  readonly goal: Goal;
  readonly current: number;
  readonly today: string;
  readonly milestoneTotal?: number;
}

export interface GoalSeriesInput {
  readonly goal: Goal;
  readonly today: string;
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

export function percent(input: GoalProgressInput): number {
  switch (input.goal.kind) {
    case 'numeric': {
      const { start, target } = numericValues(input.goal);
      const current = currentValue(input);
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

const MAX_PROJECTION_DAYS = 36_525;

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
  return input.goal.kind !== 'numeric' && input.goal.completedAt !== null;
}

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
