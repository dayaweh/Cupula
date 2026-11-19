import type { GoalSeriesPoint, ProjectStatusKind } from '@cupula/contracts';
import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

/**
 * Meta com fonte `project` (contrato da fase 6, seção 2.8).
 *
 * Módulo **puro** da série e das flags. O serviço já resolveu o fuso e filtrou as
 * conclusões das tarefas do projeto (primeiro nível, vivas, não canceladas; cada
 * ocorrência de recorrente conta); aqui as conclusões chegam como dias locais.
 *
 * - a série acumula um ponto por dia de conclusão dentro de `[startDay, endDay]`, mais o
 *   ponto inicial com `startValue`;
 * - `projectGoalFlags` marca projeto apagado/fora do acesso (`projectRemoved`) e projeto
 *   cancelado (`projectCancelled`), que congela a meta.
 */

/** Projeto como as flags precisam: linha viva (ou não) e tipo do status atual. */
export interface ProjectGoalProject {
  readonly deletedAt: number | null;
  readonly statusKind: ProjectStatusKind;
}

/** Flags de saída da meta de projeto (5.6). */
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

/**
 * Série da meta (2.8): acumulado por dia de conclusão, no fuso já aplicado pelo serviço,
 * começando em `startValue` no `startDay`. Conclusão no dia inicial soma no próprio ponto
 * inicial; fora da janela, não entra.
 */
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

/**
 * Flags da meta (2.8): projeto apagado, fora do acesso (`null`) ou na lixeira é
 * `projectRemoved`; projeto vivo em status `cancelled` é `projectCancelled`. Removido vence
 * cancelado, porque a tela oferece converter para manual antes de qualquer outra ação.
 */
export function projectGoalFlags(project: ProjectGoalProject | null): ProjectGoalFlags {
  const projectRemoved = project === null || project.deletedAt !== null;
  return {
    projectRemoved,
    projectCancelled: !projectRemoved && project.statusKind === 'cancelled',
  };
}
