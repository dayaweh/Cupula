import type { ProjectStatusKind } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { projectGoalFlags, projectGoalSeries, type ProjectGoalProject } from './goal-source.ts';

/**
 * Meta com fonte `project` (contrato da fase 6, seção 2.8).
 *
 * O valor é `start_value` + as conclusões registradas das tarefas do projeto, acumuladas
 * por dia local. Cada ocorrência de tarefa recorrente conta; subtarefa e tarefa cancelada
 * não chegam aqui (o serviço filtra).
 */

function project(overrides: Partial<ProjectGoalProject> = {}): ProjectGoalProject {
  return {
    deletedAt: overrides.deletedAt === undefined ? null : overrides.deletedAt,
    statusKind: overrides.statusKind === undefined ? 'active' : overrides.statusKind,
  };
}

describe('série da meta de projeto', () => {
  it('acumula as conclusões por dia e começa no valor inicial', () => {
    expect(
      projectGoalSeries(['2026-11-02', '2026-11-02', '2026-11-05'], '2026-11-01', '2026-11-07', 3),
    ).toEqual([
      { day: '2026-11-01', value: 3 },
      { day: '2026-11-02', value: 5 },
      { day: '2026-11-05', value: 6 },
    ]);
  });

  it('ignora conclusões fora da janela, antes do início e depois do fim', () => {
    expect(
      projectGoalSeries(['2026-10-31', '2026-11-03', '2026-11-10'], '2026-11-01', '2026-11-07', 0),
    ).toEqual([
      { day: '2026-11-01', value: 0 },
      { day: '2026-11-03', value: 1 },
    ]);
  });

  it('conclusão no dia de início soma no próprio ponto inicial', () => {
    expect(projectGoalSeries(['2026-11-01'], '2026-11-01', '2026-11-07', 0)).toEqual([
      { day: '2026-11-01', value: 1 },
    ]);
  });

  it('sem conclusão devolve só o ponto inicial', () => {
    expect(projectGoalSeries([], '2026-11-01', '2026-11-07', 7)).toEqual([
      { day: '2026-11-01', value: 7 },
    ]);
  });

  it('ordena a série mesmo com a entrada fora de ordem', () => {
    expect(
      projectGoalSeries(
        ['2026-11-06', '2026-11-02', '2026-11-04'],
        '2026-11-01',
        '2026-11-07',
        0,
      ).map((point) => point.day),
    ).toEqual(['2026-11-01', '2026-11-02', '2026-11-04', '2026-11-06']);
  });

  it('data inválida ou janela invertida é recusada', () => {
    expect(() => projectGoalSeries([], '2026-02-30', '2026-03-01', 0)).toThrow(ValidationError);
    expect(() => projectGoalSeries([], '2026-11-07', '2026-11-01', 0)).toThrow(ValidationError);
  });
});

describe('flags da meta de projeto', () => {
  it('projeto vivo e aberto não tem flag', () => {
    expect(projectGoalFlags(project())).toEqual({
      projectRemoved: false,
      projectCancelled: false,
    });
  });

  it('projeto cancelado congela a meta', () => {
    const kind: ProjectStatusKind = 'cancelled';
    expect(projectGoalFlags(project({ statusKind: kind }))).toEqual({
      projectRemoved: false,
      projectCancelled: true,
    });
  });

  it('projeto apagado ou fora do acesso é removido', () => {
    expect(projectGoalFlags(project({ deletedAt: 1_700_000_000_000 }))).toEqual({
      projectRemoved: true,
      projectCancelled: false,
    });
    expect(projectGoalFlags(null)).toEqual({
      projectRemoved: true,
      projectCancelled: false,
    });
  });

  it('apagado e cancelado ao mesmo tempo conta só como removido', () => {
    expect(
      projectGoalFlags(project({ deletedAt: 1_700_000_000_000, statusKind: 'cancelled' })),
    ).toEqual({ projectRemoved: true, projectCancelled: false });
  });
});
