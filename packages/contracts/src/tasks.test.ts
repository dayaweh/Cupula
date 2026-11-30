import { describe, expect, it } from 'vitest';
import {
  LIMITS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_VIEWS,
  taskCompleteInputSchema,
  taskCompleteResultSchema,
  taskCreateInputSchema,
  taskDetailSchema,
  taskFromChecklistInputSchema,
  taskListQuerySchema,
  taskListSchema,
  taskMoveInputSchema,
  taskPrioritySchema,
  taskSummarySchema,
  taskTimeBlockInputSchema,
  taskTodaySchema,
  taskUpdateInputSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

const summary = {
  id: ID,
  title: 'Pagar conta',
  dueAt: null,
  dueDate: '2026-11-15',
  priority: 'medium',
  status: 'open',
  completedAt: null,
  rrule: null,
  estimateMinutes: 15,
  parentId: null,
  position: 0,
  pageId: null,
  lifeAreaId: null,
  projectId: null,
  revision: 1,
  createdAt: 1,
  updatedAt: 1,
};

describe('tarefas — listas fechadas', () => {
  it('prioridades, estados e views são as do contrato', () => {
    expect(TASK_PRIORITIES).toEqual(['none', 'low', 'medium', 'high']);
    expect(TASK_STATUSES).toEqual(['open', 'done', 'cancelled']);
    expect(TASK_VIEWS).toEqual(['today', 'upcoming', 'overdue', 'no_date', 'all']);
    expect(taskPrioritySchema.safeParse('urgent').success).toBe(false);
  });
});

describe('tarefas — entrada', () => {
  it('criação exige título e recusa campo extra', () => {
    expect(taskCreateInputSchema.safeParse({ title: 'Ligar' }).success).toBe(true);
    expect(taskCreateInputSchema.safeParse({ title: '  Ligar  ' }).success).toBe(true);
    expect(taskCreateInputSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(taskCreateInputSchema.safeParse({ title: 'a'.repeat(301) }).success).toBe(false);
    expect(taskCreateInputSchema.safeParse({ title: 'Ligar', cupolaId: ID }).success).toBe(false);
  });

  it('no máximo um entre dueAt e dueDate', () => {
    expect(taskCreateInputSchema.safeParse({ title: 'x', dueDate: '2026-11-15' }).success).toBe(
      true,
    );
    expect(
      taskCreateInputSchema.safeParse({ title: 'x', dueAt: 1, dueDate: '2026-11-15' }).success,
    ).toBe(false);
    expect(
      taskUpdateInputSchema.safeParse({
        baseRevision: 1,
        dueAt: 1,
        dueDate: '2026-11-15',
      }).success,
    ).toBe(false);
    expect(
      taskUpdateInputSchema.safeParse({
        baseRevision: 1,
        dueAt: null,
        dueDate: '2026-11-15',
      }).success,
    ).toBe(true);
  });

  it('estimativa, notas e teto de tags', () => {
    expect(taskCreateInputSchema.safeParse({ title: 'x', estimateMinutes: 0 }).success).toBe(false);
    expect(taskCreateInputSchema.safeParse({ title: 'x', estimateMinutes: 10_081 }).success).toBe(
      false,
    );
    expect(taskCreateInputSchema.safeParse({ title: 'x', estimateMinutes: 10_080 }).success).toBe(
      true,
    );
    expect(taskCreateInputSchema.safeParse({ title: 'x', notes: 'a'.repeat(10_001) }).success).toBe(
      false,
    );
    const tagIds = Array.from({ length: 101 }, () => ID);
    expect(taskCreateInputSchema.safeParse({ title: 'x', tagIds }).success).toBe(false);
  });

  it('lembrete da tarefa: offset de 0 a 10 080 minutos, ou nulo (2.11)', () => {
    expect(taskCreateInputSchema.safeParse({ title: 'x', reminderOffsetMinutes: 0 }).success).toBe(
      true,
    );
    expect(
      taskCreateInputSchema.safeParse({ title: 'x', reminderOffsetMinutes: 10_080 }).success,
    ).toBe(true);
    expect(
      taskCreateInputSchema.safeParse({ title: 'x', reminderOffsetMinutes: null }).success,
    ).toBe(true);
    expect(
      taskCreateInputSchema.safeParse({ title: 'x', reminderOffsetMinutes: 10_081 }).success,
    ).toBe(false);
    expect(taskCreateInputSchema.safeParse({ title: 'x', reminderOffsetMinutes: -1 }).success).toBe(
      false,
    );
    expect(
      taskCreateInputSchema.safeParse({ title: 'x', reminderOffsetMinutes: 10.5 }).success,
    ).toBe(false);
    expect(
      taskUpdateInputSchema.safeParse({ baseRevision: 1, reminderOffsetMinutes: 30 }).success,
    ).toBe(true);
    expect(
      taskUpdateInputSchema.safeParse({ baseRevision: 1, reminderOffsetMinutes: null }).success,
    ).toBe(true);
    const detail = { ...summary, notes: null, tagIds: [], subtasks: [] };
    expect(taskDetailSchema.safeParse({ ...detail, reminderOffsetMinutes: 30 }).success).toBe(true);
    expect(taskDetailSchema.safeParse({ ...detail, reminderOffsetMinutes: null }).success).toBe(
      true,
    );
    const withoutOffset: Record<string, unknown> = { ...detail, reminderOffsetMinutes: 30 };
    delete withoutOffset['reminderOffsetMinutes'];
    expect(taskDetailSchema.safeParse(withoutOffset).success).toBe(false);
  });

  it('atualização exige baseRevision e ao menos um campo', () => {
    expect(taskUpdateInputSchema.safeParse({ title: 'Novo' }).success).toBe(false);
    expect(taskUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(taskUpdateInputSchema.safeParse({ baseRevision: 1, priority: 'high' }).success).toBe(
      true,
    );
    expect(
      taskUpdateInputSchema.safeParse({ baseRevision: 1, rrule: 'FREQ=WEEKLY;BYDAY=MO' }).success,
    ).toBe(true);
    expect(taskUpdateInputSchema.safeParse({ baseRevision: 1, rrule: 'FREQ=HOURLY' }).success).toBe(
      false,
    );
  });

  it('conclusão, reordenação e checklist', () => {
    expect(taskCompleteInputSchema.safeParse({ baseRevision: 1 }).success).toBe(true);
    expect(taskCompleteInputSchema.safeParse({}).success).toBe(false);
    expect(taskMoveInputSchema.safeParse({ beforeId: null, baseRevision: 1 }).success).toBe(true);
    expect(
      taskMoveInputSchema.safeParse({ beforeId: null, baseRevision: 1, milestoneId: OTHER_ID })
        .success,
    ).toBe(true);
    expect(taskMoveInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(
      taskFromChecklistInputSchema.safeParse({ pageId: ID, blockId: OTHER_ID, text: 'Comprar pão' })
        .success,
    ).toBe(true);
    expect(
      taskFromChecklistInputSchema.safeParse({ pageId: ID, blockId: OTHER_ID, text: '  ' }).success,
    ).toBe(false);
  });

  it('consulta por view, com cursor e data', () => {
    expect(taskListQuerySchema.parse({})).toMatchObject({ view: 'all', limit: 50 });
    expect(taskListQuerySchema.parse({ view: 'today', date: '2026-11-15' }).view).toBe('today');
    expect(taskListQuerySchema.safeParse({ view: 'amanha' }).success).toBe(false);
    expect(taskListQuerySchema.safeParse({ view: 'today', date: '2026-02-30' }).success).toBe(
      false,
    );
  });

  it('a lista filtra pelo foco da semana, que só aceita segunda-feira', () => {
    expect(taskListQuerySchema.parse({ focusWeek: '2026-11-09' }).focusWeek).toBe('2026-11-09');
    expect(taskListQuerySchema.parse({}).focusWeek).toBeUndefined();
    expect(taskListQuerySchema.safeParse({ focusWeek: '2026-11-10' }).success).toBe(false);
    expect(taskListQuerySchema.safeParse({ focusWeek: '2026-11-15' }).success).toBe(false);
    expect(taskListQuerySchema.safeParse({ focusWeek: '2026-02-30' }).success).toBe(false);
    expect(taskListQuerySchema.safeParse({ focusWeek: 'semana' }).success).toBe(false);
  });

  it('a busca da lista apara o texto e aceita vazio como sem filtro', () => {
    expect(taskListQuerySchema.parse({ q: '  reunião  ' }).q).toBe('reunião');
    expect(taskListQuerySchema.parse({ q: '' }).q).toBe('');
    expect(taskListQuerySchema.parse({}).q).toBeUndefined();
  });

  it('a busca da lista recusa mais de 200 caracteres', () => {
    expect(taskListQuerySchema.safeParse({ q: 'a'.repeat(LIMITS.searchQuery) }).success).toBe(true);
    expect(taskListQuerySchema.safeParse({ q: 'a'.repeat(LIMITS.searchQuery + 1) }).success).toBe(
      false,
    );
  });

  it('a tarefa do projeto leva projectId e milestoneId; a subtarefa não entra em projeto', () => {
    expect(taskCreateInputSchema.safeParse({ title: 'x', projectId: ID }).success).toBe(true);
    expect(
      taskCreateInputSchema.safeParse({ title: 'x', projectId: ID, milestoneId: OTHER_ID }).success,
    ).toBe(true);
    expect(taskCreateInputSchema.safeParse({ title: 'x', milestoneId: OTHER_ID }).success).toBe(
      false,
    );
    expect(
      taskCreateInputSchema.safeParse({ title: 'x', parentId: ID, projectId: OTHER_ID }).success,
    ).toBe(false);
    expect(
      taskCreateInputSchema.safeParse({ title: 'x', parentId: ID, milestoneId: OTHER_ID }).success,
    ).toBe(false);
    expect(
      taskUpdateInputSchema.safeParse({ baseRevision: 1, projectId: ID, milestoneId: OTHER_ID })
        .success,
    ).toBe(true);
    expect(
      taskUpdateInputSchema.safeParse({ baseRevision: 1, parentId: ID, projectId: OTHER_ID })
        .success,
    ).toBe(false);
    expect(
      taskUpdateInputSchema.safeParse({ baseRevision: 1, projectId: null, milestoneId: null })
        .success,
    ).toBe(true);
  });

  it('bloco de tempo: fim depois do início, de 5 a 480 minutos (2.7)', () => {
    const start = 1_765_000_000_000;
    const minute = 60_000;
    expect(
      taskTimeBlockInputSchema.safeParse({ startAt: start, endAt: start + 5 * minute }).success,
    ).toBe(true);
    expect(
      taskTimeBlockInputSchema.safeParse({ startAt: start, endAt: start + 480 * minute }).success,
    ).toBe(true);
    expect(
      taskTimeBlockInputSchema.safeParse({
        startAt: start,
        endAt: start + 30 * minute,
        calendarId: ID,
      }).success,
    ).toBe(true);
    expect(
      taskTimeBlockInputSchema.safeParse({ startAt: start, endAt: start + 4 * minute }).success,
    ).toBe(false);
    expect(
      taskTimeBlockInputSchema.safeParse({ startAt: start, endAt: start + 481 * minute }).success,
    ).toBe(false);
    expect(taskTimeBlockInputSchema.safeParse({ startAt: start, endAt: start }).success).toBe(
      false,
    );
    expect(
      taskTimeBlockInputSchema.safeParse({ startAt: start, endAt: start - minute }).success,
    ).toBe(false);
    expect(
      taskTimeBlockInputSchema.safeParse({ startAt: start, endAt: start + minute, taskId: ID })
        .success,
    ).toBe(false);
  });
});

describe('tarefas — respostas', () => {
  it('resumo, lista e detalhe com subtarefas', () => {
    expect(taskSummarySchema.safeParse(summary).success).toBe(true);
    expect(taskSummarySchema.parse({ ...summary, milestoneId: OTHER_ID }).milestoneId).toBe(
      OTHER_ID,
    );
    expect(taskSummarySchema.parse(summary).milestoneId).toBeUndefined();
    expect(taskSummarySchema.safeParse({ ...summary, status: 'waiting' }).success).toBe(false);
    expect(taskListSchema.safeParse({ items: [summary], nextCursor: null }).success).toBe(true);
    const detail = {
      ...summary,
      notes: 'notas',
      reminderOffsetMinutes: 15,
      tagIds: [ID],
      subtasks: [{ ...summary, id: OTHER_ID, parentId: ID, title: 'Subtarefa' }],
    };
    expect(taskDetailSchema.safeParse(detail).success).toBe(true);
    expect(
      taskDetailSchema.safeParse({
        ...detail,
        subtasks: Array.from({ length: 51 }, () => summary),
      }).success,
    ).toBe(false);
  });

  it('conclusão devolve a tarefa e a próxima ocorrência', () => {
    expect(
      taskCompleteResultSchema.safeParse({
        task: { ...summary, notes: null, reminderOffsetMinutes: null, tagIds: [], subtasks: [] },
        next: { ...summary, id: OTHER_ID },
      }).success,
    ).toBe(true);
    expect(
      taskCompleteResultSchema.safeParse({
        task: { ...summary, notes: null, reminderOffsetMinutes: null, tagIds: [], subtasks: [] },
        next: null,
      }).success,
    ).toBe(true);
  });

  it('bloco de hoje tem teto de 50 em cada lista', () => {
    expect(taskTodaySchema.safeParse({ today: [summary], overdue: [] }).success).toBe(true);
    expect(
      taskTodaySchema.safeParse({
        today: Array.from({ length: 51 }, () => summary),
        overdue: [],
      }).success,
    ).toBe(false);
  });
});

describe('tarefa com pessoas (2.8)', () => {
  const person = { id: OTHER_ID, name: 'Helena Prado', nickname: 'Hel', photoFileId: null };

  it('criação e edição aceitam até 20 pessoas', () => {
    expect(taskCreateInputSchema.safeParse({ title: 'Ligar', personIds: [ID] }).success).toBe(true);
    expect(
      taskCreateInputSchema.safeParse({
        title: 'Ligar',
        personIds: Array.from({ length: LIMITS.taskPeople }, () => ID),
      }).success,
    ).toBe(true);
    expect(
      taskCreateInputSchema.safeParse({
        title: 'Ligar',
        personIds: Array.from({ length: LIMITS.taskPeople + 1 }, () => ID),
      }).success,
    ).toBe(false);
    expect(taskUpdateInputSchema.safeParse({ baseRevision: 1, personIds: [] }).success).toBe(true);
    expect(
      taskUpdateInputSchema.safeParse({
        baseRevision: 1,
        personIds: Array.from({ length: LIMITS.taskPeople + 1 }, () => ID),
      }).success,
    ).toBe(false);
    expect(taskCreateInputSchema.safeParse({ title: 'Ligar', personIds: ['helena'] }).success).toBe(
      false,
    );
  });

  it('o detalhe devolve as pessoas com nome, apelido e foto', () => {
    const detail = {
      ...summary,
      notes: null,
      reminderOffsetMinutes: null,
      tagIds: [],
      subtasks: [],
    };
    expect(taskDetailSchema.safeParse({ ...detail, people: [person] }).success).toBe(true);
    expect(taskDetailSchema.safeParse({ ...detail, people: [] }).success).toBe(true);
    expect(
      taskDetailSchema.safeParse({ ...detail, people: [{ id: OTHER_ID, name: 'Helena' }] }).success,
    ).toBe(false);
  });
});
