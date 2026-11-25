import { describe, expect, it } from 'vitest';
import {
  GOAL_FINANCE_METRICS,
  GOAL_HABIT_METRICS,
  GOAL_KINDS,
  GOAL_SOURCES,
  GOAL_STATUSES,
  goalCheckinInputSchema,
  goalCheckinSchema,
  goalCreateInputSchema,
  goalDetailSchema,
  goalListQuerySchema,
  goalListSchema,
  goalMilestoneCreateInputSchema,
  goalMilestoneOrderInputSchema,
  goalMilestoneSchema,
  goalMilestoneUpdateInputSchema,
  goalOrderInputSchema,
  goalProgressSchema,
  goalProgressSummarySchema,
  goalSchema,
  goalSeriesPointSchema,
  goalUpdateInputSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

const numeric = {
  title: 'Ler 600 páginas',
  kind: 'numeric',
  unit: 'páginas',
  startValue: 0,
  targetValue: 600,
};

const goal = {
  id: ID,
  title: 'Ler 600 páginas',
  description: 'Até o fim de março.',
  lifeAreaId: OTHER_ID,
  kind: 'numeric',
  unit: 'páginas',
  startValue: 0,
  targetValue: 600,
  source: 'habit',
  habitId: OTHER_ID,
  habitMetric: 'sum',
  financeMetric: null,
  financeAccountIds: [],
  startDay: '2026-01-01',
  dueDay: '2026-03-31',
  completedAt: null,
  archivedAt: null,
  pageId: null,
  position: 0,
  revision: 1,
  habitRemoved: false,
  financeAccountWarning: false,
  createdAt: 1,
  updatedAt: 1,
  progress: { currentValue: 120, percent: 20, status: 'on_track' },
};

const milestone = {
  id: OTHER_ID,
  goalId: ID,
  title: 'Primeiro livro',
  dueDay: '2026-02-01',
  doneAt: null,
  position: 0,
};

const checkin = {
  id: OTHER_ID,
  goalId: ID,
  day: '2026-02-01',
  value: 120,
  note: 'Primeiro mês',
  createdAt: 1,
};

describe('metas — listas fechadas', () => {
  it('tipo, fonte, métrica e status são os do contrato', () => {
    expect(GOAL_KINDS).toEqual(['numeric', 'boolean', 'milestones']);
    expect(GOAL_SOURCES).toEqual(['manual', 'habit', 'finance', 'project']);
    expect(GOAL_HABIT_METRICS).toEqual(['sum', 'days']);
    expect(GOAL_FINANCE_METRICS).toEqual(['balance', 'saved']);
    expect(GOAL_STATUSES).toEqual(['on_track', 'behind', 'completed', 'no_due']);
  });
});

describe('metas — entrada', () => {
  it('numérica exige inicial e alvo diferentes (2.6)', () => {
    expect(goalCreateInputSchema.safeParse(numeric).success).toBe(true);
    expect(goalCreateInputSchema.safeParse({ ...numeric, startValue: undefined }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...numeric, targetValue: undefined }).success).toBe(
      false,
    );
    expect(
      goalCreateInputSchema.safeParse({ ...numeric, startValue: 10, targetValue: 10 }).success,
    ).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({ ...numeric, startValue: 80, targetValue: 70 }).success,
    ).toBe(true);
  });

  it('só a meta numérica tem valor inicial, alvo e unidade', () => {
    expect(
      goalCreateInputSchema.safeParse({ title: 'Correr uma maratona', kind: 'boolean' }).success,
    ).toBe(true);
    expect(
      goalCreateInputSchema.safeParse({
        title: 'Correr uma maratona',
        kind: 'boolean',
        startValue: 0,
      }).success,
    ).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({
        title: 'Correr uma maratona',
        kind: 'boolean',
        targetValue: 1,
      }).success,
    ).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({
        title: 'Correr uma maratona',
        kind: 'boolean',
        unit: 'km',
      }).success,
    ).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({ title: 'Por marcos', kind: 'milestones', unit: 'marcos' })
        .success,
    ).toBe(false);
  });

  it('meta por hábito é numérica, com hábito e métrica (2.6)', () => {
    const habitGoal = { ...numeric, source: 'habit', habitId: OTHER_ID, habitMetric: 'days' };
    expect(goalCreateInputSchema.safeParse(habitGoal).success).toBe(true);
    expect(
      goalCreateInputSchema.safeParse({
        ...habitGoal,
        kind: 'boolean',
      }).success,
    ).toBe(false);
    expect(goalCreateInputSchema.safeParse({ ...habitGoal, habitId: undefined }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...habitGoal, habitMetric: undefined }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...habitGoal, habitMetric: 'count' }).success).toBe(
      false,
    );
  });

  it('manual não aceita hábito nem métrica', () => {
    expect(goalCreateInputSchema.safeParse({ ...numeric, source: 'manual' }).success).toBe(true);
    expect(
      goalCreateInputSchema.safeParse({ ...numeric, source: 'manual', habitId: OTHER_ID }).success,
    ).toBe(false);
    expect(goalCreateInputSchema.safeParse({ ...numeric, habitMetric: 'sum' }).success).toBe(false);
  });

  it('o início da meta tem piso em 2000-01-01 (SEG-4-01)', () => {
    expect(goalCreateInputSchema.safeParse({ ...numeric, startDay: '2000-01-01' }).success).toBe(
      true,
    );
    expect(goalCreateInputSchema.safeParse({ ...numeric, startDay: '1999-12-31' }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...numeric, startDay: '0100-01-01' }).success).toBe(
      false,
    );
    expect(
      goalUpdateInputSchema.safeParse({ baseRevision: 1, startDay: '0100-01-01' }).success,
    ).toBe(false);
    expect(
      goalUpdateInputSchema.safeParse({ baseRevision: 1, startDay: '2026-01-01' }).success,
    ).toBe(true);
  });

  it('o prazo nunca é antes do início (3.1)', () => {
    expect(
      goalCreateInputSchema.safeParse({
        ...numeric,
        startDay: '2026-03-01',
        dueDay: '2026-03-31',
      }).success,
    ).toBe(true);
    expect(
      goalCreateInputSchema.safeParse({
        ...numeric,
        startDay: '2026-03-31',
        dueDay: '2026-03-01',
      }).success,
    ).toBe(false);
    expect(goalCreateInputSchema.safeParse({ ...numeric, dueDay: '2026-02-30' }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...numeric, startDay: '2026-13-01' }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...numeric, dueDay: null }).success).toBe(true);
  });

  it('valores de meta têm módulo até 1e9 e até quatro casas (3.1 e 6.1)', () => {
    expect(goalCreateInputSchema.safeParse({ ...numeric, targetValue: 0.125 }).success).toBe(true);
    expect(goalCreateInputSchema.safeParse({ ...numeric, targetValue: 0.12505 }).success).toBe(
      false,
    );
    expect(
      goalCreateInputSchema.safeParse({ ...numeric, targetValue: 1_000_000_001 }).success,
    ).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({ ...numeric, startValue: -1_000_000_001 }).success,
    ).toBe(false);
    expect(goalCreateInputSchema.safeParse({ ...numeric, targetValue: Number.NaN }).success).toBe(
      false,
    );
    expect(
      goalCreateInputSchema.safeParse({ ...numeric, targetValue: Number.POSITIVE_INFINITY })
        .success,
    ).toBe(false);
  });

  it('título, descrição e unidade têm teto (6.3)', () => {
    expect(goalCreateInputSchema.safeParse({ ...numeric, title: 'a'.repeat(121) }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...numeric, title: '   ' }).success).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({ ...numeric, description: 'a'.repeat(2_001) }).success,
    ).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({ ...numeric, description: 'a\nb'.repeat(900) }).success,
    ).toBe(false);
    expect(goalCreateInputSchema.safeParse({ ...numeric, unit: 'a'.repeat(25) }).success).toBe(
      false,
    );
  });

  it('nenhum campo calculado entra na criação', () => {
    for (const extra of [
      { percent: 20 },
      { status: 'on_track' },
      { progress: { currentValue: 1, percent: 1, status: 'behind' } },
      { completedAt: 1 },
      { revision: 2 },
      { position: -1 },
    ]) {
      expect(goalCreateInputSchema.safeParse({ ...numeric, ...extra }).success).toBe(false);
    }
  });

  it('edição exige baseRevision, um campo e coerência', () => {
    expect(goalUpdateInputSchema.safeParse({ title: 'Nova' }).success).toBe(false);
    expect(goalUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(goalUpdateInputSchema.safeParse({ baseRevision: 1, title: 'Nova' }).success).toBe(true);
    expect(
      goalUpdateInputSchema.safeParse({ baseRevision: 1, startValue: 5, targetValue: 5 }).success,
    ).toBe(false);
    expect(
      goalUpdateInputSchema.safeParse({ baseRevision: 1, kind: 'boolean', targetValue: 5 }).success,
    ).toBe(false);
    expect(
      goalUpdateInputSchema.safeParse({ baseRevision: 1, source: 'manual', habitId: OTHER_ID })
        .success,
    ).toBe(false);
    expect(
      goalUpdateInputSchema.safeParse({
        baseRevision: 1,
        startDay: '2026-03-31',
        dueDay: '2026-03-01',
      }).success,
    ).toBe(false);
    expect(goalUpdateInputSchema.safeParse({ baseRevision: 1, status: 'completed' }).success).toBe(
      false,
    );
  });

  it('check-in tem dia, valor e nota com teto', () => {
    expect(goalCheckinInputSchema.safeParse({ day: '2026-11-17', value: 120.5 }).success).toBe(
      true,
    );
    expect(
      goalCheckinInputSchema.safeParse({
        day: '2026-11-17',
        value: 120,
        note: 'a'.repeat(500),
      }).success,
    ).toBe(true);
    expect(
      goalCheckinInputSchema.safeParse({ day: '2026-11-17', value: 120, note: 'a'.repeat(501) })
        .success,
    ).toBe(false);
    expect(goalCheckinInputSchema.safeParse({ day: '2026-02-30', value: 1 }).success).toBe(false);
    expect(goalCheckinInputSchema.safeParse({ day: '2026-11-17' }).success).toBe(false);
    expect(
      goalCheckinInputSchema.safeParse({ day: '2026-11-17', value: 1, percent: 50 }).success,
    ).toBe(false);
  });

  it('marcos: criação, edição e reordenação', () => {
    expect(goalMilestoneCreateInputSchema.safeParse({ title: 'Primeiro livro' }).success).toBe(
      true,
    );
    expect(
      goalMilestoneCreateInputSchema.safeParse({ title: 'Primeiro livro', dueDay: '2026-02-30' })
        .success,
    ).toBe(false);
    expect(goalMilestoneCreateInputSchema.safeParse({ title: 'a'.repeat(121) }).success).toBe(
      false,
    );
    expect(goalMilestoneUpdateInputSchema.safeParse({}).success).toBe(false);
    expect(goalMilestoneUpdateInputSchema.safeParse({ done: true }).success).toBe(true);
    expect(goalMilestoneUpdateInputSchema.safeParse({ doneAt: 1 }).success).toBe(false);
    expect(goalMilestoneOrderInputSchema.safeParse({ ids: [ID, OTHER_ID] }).success).toBe(true);
    expect(goalMilestoneOrderInputSchema.safeParse({ ids: [ID, ID] }).success).toBe(false);
    expect(
      goalMilestoneOrderInputSchema.safeParse({
        ids: Array.from({ length: 51 }, () => ID),
      }).success,
    ).toBe(false);
  });

  it('reordenação de metas recusa repetição e teto', () => {
    expect(goalOrderInputSchema.safeParse({ ids: [ID] }).success).toBe(true);
    expect(goalOrderInputSchema.safeParse({ ids: [ID, ID] }).success).toBe(false);
    expect(
      goalOrderInputSchema.safeParse({
        ids: Array.from({ length: 201 }, () => ID),
      }).success,
    ).toBe(false);
  });
});

describe('metas — consultas', () => {
  it('filtra por status e inclui arquivadas quando pedido', () => {
    expect(goalListQuerySchema.parse({})).toEqual({ archived: false });
    expect(goalListQuerySchema.parse({ status: 'behind' }).status).toBe('behind');
    expect(goalListQuerySchema.parse({ archived: '1' }).archived).toBe(true);
    expect(goalListQuerySchema.safeParse({ status: 'late' }).success).toBe(false);
    expect(goalListQuerySchema.safeParse({ includeArchived: true }).success).toBe(false);
  });
});

describe('metas — respostas', () => {
  it('a meta traz o progresso resumido', () => {
    expect(goalSchema.safeParse(goal).success).toBe(true);
    expect(
      goalSchema.safeParse({ ...goal, progress: { ...goal.progress, status: 'late' } }).success,
    ).toBe(false);
    expect(
      goalSchema.safeParse({ ...goal, progress: { ...goal.progress, percent: 101 } }).success,
    ).toBe(false);
    expect(goalProgressSummarySchema.safeParse(goal.progress).success).toBe(true);
    expect(
      goalProgressSummarySchema.safeParse({ currentValue: 0, percent: 0, status: 'no_due' })
        .success,
    ).toBe(true);
    expect(goalListSchema.safeParse({ items: [goal] }).success).toBe(true);
    expect(
      goalListSchema.safeParse({ items: Array.from({ length: 201 }, () => goal) }).success,
    ).toBe(false);
  });

  it('marca o hábito removido na meta e na lista (4.3)', () => {
    const removed = { ...goal, habitRemoved: true };
    expect(goalSchema.safeParse(removed).success).toBe(true);
    expect(goalListSchema.safeParse({ items: [removed] }).success).toBe(true);

    const withoutField: Record<string, unknown> = { ...goal };
    delete withoutField['habitRemoved'];
    expect(goalSchema.safeParse(withoutField).success).toBe(false);
    expect(goalSchema.safeParse({ ...goal, habitRemoved: 'sim' }).success).toBe(false);
  });

  it('o detalhe tem marcos e check-ins com teto', () => {
    const detail = { ...goal, milestones: [milestone], checkins: [checkin] };
    expect(goalDetailSchema.safeParse(detail).success).toBe(true);
    expect(goalMilestoneSchema.safeParse(milestone).success).toBe(true);
    expect(goalCheckinSchema.safeParse(checkin).success).toBe(true);
    expect(
      goalDetailSchema.safeParse({
        ...detail,
        milestones: Array.from({ length: 51 }, () => milestone),
      }).success,
    ).toBe(false);
    expect(
      goalDetailSchema.safeParse({
        ...detail,
        checkins: Array.from({ length: 2_001 }, () => checkin),
      }).success,
    ).toBe(false);
  });

  it('o progresso traz série real, reta ideal, projeção e status (4.1)', () => {
    const progress = {
      goalId: ID,
      currentValue: 120,
      percent: 20,
      status: 'on_track',
      habitRemoved: false,
      real: [
        { day: '2026-01-31', value: 60 },
        { day: '2026-02-28', value: 120 },
      ],
      ideal: [
        { day: '2026-01-01', value: 0 },
        { day: '2026-03-31', value: 600 },
      ],
      projection: { day: '2026-09-30', value: 600 },
    };
    expect(goalProgressSchema.safeParse(progress).success).toBe(true);
    expect(goalProgressSchema.safeParse({ ...progress, projection: null }).success).toBe(true);
    expect(goalProgressSchema.safeParse({ ...progress, habitRemoved: true }).success).toBe(true);
    expect(goalProgressSchema.safeParse({ ...progress, habitRemoved: 'sim' }).success).toBe(false);
    expect(goalProgressSchema.safeParse({ ...progress, status: 'done' }).success).toBe(false);
    expect(
      goalProgressSchema.safeParse({
        ...progress,
        ideal: [...progress.ideal, { day: '2026-04-01', value: 610 }],
      }).success,
    ).toBe(false);
    expect(goalSeriesPointSchema.safeParse({ day: '2026-02-30', value: 1 }).success).toBe(false);
  });
});

describe('metas — fonte financeira (fase 5, 2.7)', () => {
  const financeGoal = {
    ...numeric,
    unit: 'R$',
    source: 'finance',
    financeMetric: 'balance',
    financeAccountIds: [ID],
  };

  it('só a meta numérica aceita a fonte financeira, com métrica e contas', () => {
    expect(goalCreateInputSchema.safeParse(financeGoal).success).toBe(true);
    expect(
      goalCreateInputSchema.safeParse({
        ...financeGoal,
        financeMetric: 'saved',
        financeAccountIds: [ID, OTHER_ID],
      }).success,
    ).toBe(true);
    expect(goalCreateInputSchema.safeParse({ ...financeGoal, kind: 'boolean' }).success).toBe(
      false,
    );
    expect(
      goalCreateInputSchema.safeParse({ ...financeGoal, financeMetric: undefined }).success,
    ).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({ ...financeGoal, financeAccountIds: undefined }).success,
    ).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({ ...financeGoal, financeMetric: 'profit' }).success,
    ).toBe(false);
    expect(goalCreateInputSchema.safeParse({ ...financeGoal, unit: 'reais' }).success).toBe(false);
  });

  it('as contas são de 1 a 10 e não repetem (2.7)', () => {
    expect(goalCreateInputSchema.safeParse({ ...financeGoal, financeAccountIds: [] }).success).toBe(
      false,
    );
    expect(
      goalCreateInputSchema.safeParse({
        ...financeGoal,
        financeAccountIds: [ID, ID],
      }).success,
    ).toBe(false);
    const eleven = Array.from(
      { length: 11 },
      (_, index) => `01938f3e-7b2a-7c41-9d3e-5a1b2c3d${String(index).padStart(4, '0')}`,
    );
    expect(
      goalCreateInputSchema.safeParse({ ...financeGoal, financeAccountIds: eleven }).success,
    ).toBe(false);
  });

  it('as outras fontes não aceitam campos de finanças', () => {
    expect(
      goalCreateInputSchema.safeParse({
        ...numeric,
        source: 'manual',
        financeMetric: 'balance',
      }).success,
    ).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({
        ...numeric,
        source: 'manual',
        financeAccountIds: [ID],
      }).success,
    ).toBe(false);
    const habitGoal = { ...numeric, source: 'habit', habitId: OTHER_ID, habitMetric: 'days' };
    expect(goalCreateInputSchema.safeParse({ ...habitGoal, financeMetric: 'saved' }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...habitGoal, financeAccountIds: [ID] }).success).toBe(
      false,
    );
  });

  it('a meta financeira não aceita hábito nem métrica de hábito', () => {
    expect(goalCreateInputSchema.safeParse({ ...financeGoal, habitId: OTHER_ID }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...financeGoal, habitMetric: 'sum' }).success).toBe(
      false,
    );
  });

  it('a edição segue as mesmas regras', () => {
    expect(
      goalUpdateInputSchema.safeParse({
        baseRevision: 1,
        source: 'finance',
        financeMetric: 'saved',
        financeAccountIds: [ID],
      }).success,
    ).toBe(true);
    expect(
      goalUpdateInputSchema.safeParse({ baseRevision: 1, financeMetric: 'balance' }).success,
    ).toBe(true);
    expect(
      goalUpdateInputSchema.safeParse({
        baseRevision: 1,
        source: 'finance',
        kind: 'boolean',
      }).success,
    ).toBe(false);
    expect(
      goalUpdateInputSchema.safeParse({
        baseRevision: 1,
        source: 'manual',
        financeMetric: 'balance',
      }).success,
    ).toBe(false);
    expect(
      goalUpdateInputSchema.safeParse({
        baseRevision: 1,
        source: 'finance',
        financeAccountIds: [ID, ID],
      }).success,
    ).toBe(false);
  });

  it('a saída tem métrica, contas e o aviso de conta removida ou arquivada', () => {
    const output = {
      ...goal,
      source: 'finance',
      habitId: null,
      habitMetric: null,
      unit: 'R$',
      financeMetric: 'balance',
      financeAccountIds: [OTHER_ID],
    };
    expect(goalSchema.safeParse(output).success).toBe(true);
    expect(goalSchema.safeParse({ ...output, financeAccountWarning: true }).success).toBe(true);
    expect(goalSchema.safeParse({ ...output, financeMetric: 'profit' }).success).toBe(false);
    expect(
      goalSchema.safeParse({
        ...output,
        financeAccountIds: Array.from({ length: 11 }, () => OTHER_ID),
      }).success,
    ).toBe(false);
    const withoutWarning: Record<string, unknown> = { ...output };
    delete withoutWarning['financeAccountWarning'];
    delete withoutWarning['financeMetric'];
    delete withoutWarning['financeAccountIds'];
    const parsed = goalSchema.parse(withoutWarning);
    expect(parsed.financeAccountWarning).toBe(false);
    expect(parsed.financeMetric).toBeNull();
    expect(parsed.financeAccountIds).toEqual([]);
  });
});

describe('metas — fonte de projeto (fase 6, 2.8)', () => {
  const projectGoal = {
    title: 'Concluir 10 tarefas da Reforma',
    kind: 'numeric',
    unit: 'tarefas',
    startValue: 0,
    targetValue: 10,
    source: 'project',
    projectId: ID,
  };

  it('a lista de fontes ganha project, no fim', () => {
    expect(GOAL_SOURCES).toEqual(['manual', 'habit', 'finance', 'project']);
    expect(goalCreateInputSchema.safeParse(projectGoal).success).toBe(true);
  });

  it('meta de projeto exige o projeto, é numérica e a unidade é "tarefas"', () => {
    const withoutProject: Record<string, unknown> = { ...projectGoal };
    delete withoutProject['projectId'];
    expect(goalCreateInputSchema.safeParse(withoutProject).success).toBe(false);
    expect(goalCreateInputSchema.safeParse({ ...projectGoal, kind: 'milestones' }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...projectGoal, kind: 'boolean' }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...projectGoal, unit: 'páginas' }).success).toBe(
      false,
    );
    expect(goalCreateInputSchema.safeParse({ ...projectGoal, unit: null }).success).toBe(true);
    expect(goalCreateInputSchema.safeParse({ ...numeric, projectId: ID }).success).toBe(false);
    expect(
      goalCreateInputSchema.safeParse({
        title: 'Ler',
        kind: 'numeric',
        startValue: 0,
        targetValue: 10,
        source: 'habit',
        habitId: OTHER_ID,
        habitMetric: 'sum',
        projectId: ID,
      }).success,
    ).toBe(false);
  });

  it('a edição aceita o projeto e não inventa as regras da criação', () => {
    expect(goalUpdateInputSchema.safeParse({ baseRevision: 1, projectId: ID }).success).toBe(true);
    expect(
      goalUpdateInputSchema.safeParse({ baseRevision: 1, source: 'project', projectId: ID })
        .success,
    ).toBe(true);
    expect(goalUpdateInputSchema.safeParse({ baseRevision: 1, source: 'project' }).success).toBe(
      true,
    );
  });

  it('a saída traz projectId e as flags com padrão de resposta antiga', () => {
    const parsed = goalSchema.parse(goal);
    expect(parsed.projectId).toBeNull();
    expect(parsed.projectRemoved).toBe(false);
    expect(parsed.projectCancelled).toBe(false);
    expect(goalSchema.parse({ ...goal, projectId: ID }).projectId).toBe(ID);
    expect(goalSchema.safeParse({ ...goal, projectId: ID, projectCancelled: 'sim' }).success).toBe(
      false,
    );
  });
});

describe('sonho de origem nas outras áreas (5.5, 5.6)', () => {
  it('o detalhe da meta leva o sonho visível de origem', () => {
    const detail = { ...goal, milestones: [], checkins: [] };
    expect(goalDetailSchema.safeParse(detail).success).toBe(true);
    expect(
      goalDetailSchema.safeParse({ ...detail, dream: { id: OTHER_ID, title: 'Casa de pedra' } })
        .success,
    ).toBe(true);
    expect(goalDetailSchema.safeParse({ ...detail, dream: null }).success).toBe(true);
    expect(goalDetailSchema.safeParse({ ...detail, dream: { id: OTHER_ID } }).success).toBe(false);
  });
});
