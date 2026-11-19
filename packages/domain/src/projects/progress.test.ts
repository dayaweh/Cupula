import type { TaskStatus } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { isOverdue, projectCounts, projectProgress, type ProjectProgressTask } from './progress.ts';

/**
 * Progresso de projeto (contrato da fase 6, seção 2.5).
 *
 * Os valores esperados são calculados à mão a partir da regra do contrato, nunca
 * recalculados do jeito que o módulo calcula.
 */
function task(overrides: Partial<ProjectProgressTask> = {}): ProjectProgressTask {
  const status: TaskStatus = overrides.status ?? 'open';
  return {
    status,
    parentId: overrides.parentId ?? null,
    rrule: overrides.rrule === undefined ? null : overrides.rrule,
    ...(overrides.deletedAt === undefined ? {} : { deletedAt: overrides.deletedAt }),
  };
}

describe('progresso do projeto: automático por tarefas', () => {
  it('conta as concluídas sobre as contáveis e arredonda', () => {
    const tasks = [task({ status: 'done' }), task(), task()];
    expect(projectProgress(tasks, null)).toEqual({
      percent: 33,
      mode: 'tasks',
      done: 1,
      total: 3,
    });
  });

  it('duas de três arredonda para 67', () => {
    const tasks = [task({ status: 'done' }), task({ status: 'done' }), task()];
    expect(projectProgress(tasks, null).percent).toBe(67);
  });

  it('sem tarefas concluídas fica em 0 e com todas concluídas em 100', () => {
    expect(projectProgress([task(), task()], null)).toEqual({
      percent: 0,
      mode: 'tasks',
      done: 0,
      total: 2,
    });
    expect(projectProgress([task({ status: 'done' })], null)).toEqual({
      percent: 100,
      mode: 'tasks',
      done: 1,
      total: 1,
    });
  });

  it('lista vazia sem manual é o modo vazio', () => {
    expect(projectProgress([], null)).toEqual({ percent: 0, mode: 'empty', done: 0, total: 0 });
  });
});

describe('progresso do projeto: o que fica de fora da conta', () => {
  it('cancelada não entra no numerador nem no denominador', () => {
    const tasks = [task({ status: 'done' }), task(), task({ status: 'cancelled' })];
    expect(projectProgress(tasks, null)).toEqual({
      percent: 50,
      mode: 'tasks',
      done: 1,
      total: 2,
    });
  });

  it('subtarefa não conta: o pai é a unidade', () => {
    const tasks = [
      task({ status: 'done' }),
      task({ parentId: 'pai-1', status: 'done' }),
      task({ parentId: 'pai-2' }),
    ];
    expect(projectProgress(tasks, null)).toEqual({
      percent: 100,
      mode: 'tasks',
      done: 1,
      total: 1,
    });
  });

  it('recorrente não conta, mesmo aberta', () => {
    const tasks = [task({ status: 'done' }), task(), task({ rrule: 'FREQ=WEEKLY' })];
    expect(projectProgress(tasks, null)).toEqual({
      percent: 50,
      mode: 'tasks',
      done: 1,
      total: 2,
    });
  });

  it('tarefa excluída logicamente não conta', () => {
    const tasks = [task({ status: 'done' }), task(), task({ deletedAt: 1_700_000_000_000 })];
    expect(projectProgress(tasks, null)).toEqual({
      percent: 50,
      mode: 'tasks',
      done: 1,
      total: 2,
    });
  });
});

describe('progresso do projeto: contadores da 2.5', () => {
  it('conta abertas, concluídas, canceladas e recorrentes de primeiro nível', () => {
    const tasks = [
      task({ status: 'open' }),
      task({ status: 'done' }),
      task({ status: 'cancelled' }),
      task({ status: 'open', rrule: 'FREQ=WEEKLY' }),
      task({ status: 'done', parentId: 'pai-1' }),
      task({ status: 'open', deletedAt: 1_700_000_000_000 }),
    ];
    expect(projectCounts(tasks)).toEqual({ open: 2, done: 1, cancelled: 1, recurring: 1 });
  });

  it('projeto sem tarefa tem todos os contadores zerados', () => {
    expect(projectCounts([])).toEqual({ open: 0, done: 0, cancelled: 0, recurring: 0 });
  });
});

describe('progresso do projeto: atraso', () => {
  it('prazo antes de hoje com status aberto está atrasado', () => {
    expect(isOverdue('2026-11-18', 'active', '2026-11-19')).toBe(true);
  });

  it('prazo de hoje ainda não está atrasado', () => {
    expect(isOverdue('2026-11-19', 'active', '2026-11-19')).toBe(false);
  });

  it('projeto concluído ou cancelado não aparece atrasado', () => {
    expect(isOverdue('2026-11-18', 'done', '2026-11-19')).toBe(false);
    expect(isOverdue('2026-11-18', 'cancelled', '2026-11-19')).toBe(false);
  });

  it('sem prazo nunca está atrasado', () => {
    expect(isOverdue(null, 'active', '2026-11-19')).toBe(false);
  });
});

describe('progresso do projeto: manual', () => {
  it('sem tarefa contável vale o manual', () => {
    expect(projectProgress([], 40)).toEqual({ percent: 40, mode: 'manual', done: 0, total: 0 });
  });

  it('manual zero ainda é o modo manual, não vazio', () => {
    expect(projectProgress([], 0)).toEqual({ percent: 0, mode: 'manual', done: 0, total: 0 });
  });

  it('só canceladas e recorrentes deixam o manual disponível', () => {
    const tasks = [task({ status: 'cancelled' }), task({ rrule: 'FREQ=DAILY' })];
    expect(projectProgress(tasks, 25)).toEqual({
      percent: 25,
      mode: 'manual',
      done: 0,
      total: 0,
    });
  });

  it('com tarefa contável o manual é ignorado e vale a conta das tarefas', () => {
    const tasks = [task({ status: 'done' }), task()];
    expect(projectProgress(tasks, 90)).toEqual({
      percent: 50,
      mode: 'tasks',
      done: 1,
      total: 2,
    });
  });

  it('manual fora de 0–100 ou fracionário é recusado', () => {
    expect(() => projectProgress([], 101)).toThrow(ValidationError);
    expect(() => projectProgress([], -1)).toThrow(ValidationError);
    expect(() => projectProgress([], 40.5)).toThrow(ValidationError);
  });
});
