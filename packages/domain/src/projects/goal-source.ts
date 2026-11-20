import type { GoalSeriesPoint, ProjectStatusKind } from '@cupula/contracts';
import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

export interface ProjectGoalProject {
  readonly deletedAt: number | null;
  readonly statusKind: ProjectStatusKind;
}

export interface ProjectGoalFlags {
  readonly projectRemoved: boolean;
  readonly projectCancelled: boolean;
}

function assertValue(value: number): number {
  if (!Number.isFinite(value)) {
    throw new ValidationError('Valor de progresso inválido.');
  }
  return value;
}

export function projectGoalSeries(
  completions: readonly string[],
  startDay: string,
  endDay: string,
  startValue: number,
): GoalSeriesPoint[] {
  parseDay(startDay);
  parseDay(endDay);
  if (endDay < startDay) {
    throw new ValidationError('Janela da meta inválida.');
  }
  const start = assertValue(startValue);

  const counts = new Map<string, number>();
  for (const day of completions) {
    parseDay(day);
    if (day < startDay || day > endDay) {
      continue;
    }
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }

  const completionDays = [...counts.keys()].sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  const days = completionDays[0] === startDay ? completionDays : [startDay, ...completionDays];

  let current = start;
  return days.map((day) => {
    current += counts.get(day) ?? 0;
    return { day, value: current };
  });
}

export function projectGoalFlags(project: ProjectGoalProject | null): ProjectGoalFlags {
  const projectRemoved = project === null || project.deletedAt !== null;
  return {
    projectRemoved,
    projectCancelled: !projectRemoved && project.statusKind === 'cancelled',
  };
}
