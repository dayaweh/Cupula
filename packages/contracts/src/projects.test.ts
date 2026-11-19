import { describe, expect, it } from 'vitest';
import {
  PROJECT_DUE_FILTERS,
  PROJECT_PALETTES,
  PROJECT_PRIORITIES,
  PROJECT_STATUS_KINDS,
  PROJECT_VIEWS,
  projectAgendaQuerySchema,
  projectAgendaSchema,
  projectAreaInputSchema,
  projectBoardSchema,
  projectCardSchema,
  projectCreateInputSchema,
  projectDetailSchema,
  projectListSchema,
  projectMemberAreaSchema,
  projectMilestoneCreateInputSchema,
  projectMilestoneUpdateInputSchema,
  projectNoteSchema,
  projectOverviewSchema,
  projectStatusCreateInputSchema,
  projectStatusOrderInputSchema,
  projectStatusSchema,
  projectStatusUpdateInputSchema,
  projectTaskItemSchema,
  projectTaskPageSchema,
  projectTasksQuerySchema,
  projectUpdateInputSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

// Mínimo aceito: cúpula e nome. O resto tem padrão no serviço.
const minimal = { cupolaId: ID, name: 'Reforma da cozinha' };

describe('projeto — listas fechadas', () => {
  it('prioridades, visões, filtros de prazo e paletas são as do contrato', () => {
    expect(PROJECT_PRIORITIES).toEqual(['none', 'low', 'medium', 'high']);
    expect(PROJECT_VIEWS).toEqual(['board', 'list', 'archive']);
    expect(PROJECT_DUE_FILTERS).toEqual(['overdue', 'week', 'month', 'none']);
    expect(PROJECT_PALETTES).toEqual([
      'blue',
      'amber',
      'orange',
      'green',
      'violet',
      'red',
      'teal',
      'magenta',
    ]);
  });
});

describe('projeto — entrada (2.2 e 6.1)', () => {
  it('exige nome de uma linha e recusa nome vazio', () => {
    expect(projectCreateInputSchema.safeParse({ name: 'Reforma' }).success).toBe(true);
    expect(projectCreateInputSchema.safeParse({ name: '  Reforma  ' }).success).toBe(true);
    expect(projectCreateInputSchema.safeParse({ cupolaId: ID, name: '' }).success).toBe(false);
    expect(projectCreateInputSchema.safeParse({ cupolaId: ID, name: '   ' }).success).toBe(false);
    expect(
      projectCreateInputSchema.safeParse({ cupolaId: ID, name: 'a'.repeat(121) }).success,
    ).toBe(false);
  });

  it('ícone é emoji ou nome do design system, nunca URL', () => {
    expect(projectCreateInputSchema.safeParse({ ...minimal, icon: '🍳' }).success).toBe(true);
    expect(projectCreateInputSchema.safeParse({ ...minimal, icon: 'folder-kanban' }).success).toBe(
      true,
    );
    expect(projectCreateInputSchema.safeParse({ ...minimal, icon: null }).success).toBe(true);
    expect(
      projectCreateInputSchema.safeParse({ ...minimal, icon: 'https://x.test/i.png' }).success,
    ).toBe(false);
    expect(
      projectCreateInputSchema.safeParse({ ...minimal, icon: 'dois emojis 🍳🔥' }).success,
    ).toBe(false);
    expect(projectCreateInputSchema.safeParse({ ...minimal, icon: 'a'.repeat(17) }).success).toBe(
      false,
    );
  });

  it('paleta fora da lista e prioridade desconhecida são recusadas', () => {
    expect(projectCreateInputSchema.safeParse({ ...minimal, palette: 'teal' }).success).toBe(true);
    expect(projectCreateInputSchema.safeParse({ ...minimal, palette: '#1f6feb' }).success).toBe(
      false,
    );
    expect(projectCreateInputSchema.safeParse({ ...minimal, palette: 'verde' }).success).toBe(
      false,
    );
    expect(projectCreateInputSchema.safeParse({ ...minimal, priority: 'high' }).success).toBe(true);
    expect(projectCreateInputSchema.safeParse({ ...minimal, priority: 'urgent' }).success).toBe(
      false,
    );
  });

  it('due_day antes de start_day é recusado, e dia inexistente também', () => {
    expect(
      projectCreateInputSchema.safeParse({
        ...minimal,
        startDay: '2026-02-10',
        dueDay: '2026-02-09',
      }).success,
    ).toBe(false);
    expect(
      projectCreateInputSchema.safeParse({
        ...minimal,
        startDay: '2026-02-10',
        dueDay: '2026-02-10',
      }).success,
    ).toBe(true);
    expect(projectCreateInputSchema.safeParse({ ...minimal, dueDay: '2026-02-30' }).success).toBe(
      false,
    );
  });

  it('manualProgress é inteiro de 0 a 100, ou nulo para limpar', () => {
    expect(projectCreateInputSchema.safeParse({ ...minimal, manualProgress: 0 }).success).toBe(
      true,
    );
    expect(projectCreateInputSchema.safeParse({ ...minimal, manualProgress: 100 }).success).toBe(
      true,
    );
    expect(projectCreateInputSchema.safeParse({ ...minimal, manualProgress: 101 }).success).toBe(
      false,
    );
    expect(projectCreateInputSchema.safeParse({ ...minimal, manualProgress: -1 }).success).toBe(
      false,
    );
    expect(projectCreateInputSchema.safeParse({ ...minimal, manualProgress: 1.5 }).success).toBe(
      false,
    );
    expect(
      projectUpdateInputSchema.safeParse({ baseRevision: 1, manualProgress: null }).success,
    ).toBe(true);
    expect(
      projectUpdateInputSchema.safeParse({ baseRevision: 1, manualProgress: 101 }).success,
    ).toBe(false);
  });

  it('a criação aceita a área do criador, no formato de id das áreas da vida', () => {
    // 4.4 e 5.3: `create` grava a área do criador junto com o projeto.
    expect(projectCreateInputSchema.safeParse({ ...minimal, lifeAreaId: ID }).success).toBe(true);
    expect(projectCreateInputSchema.safeParse({ ...minimal, lifeAreaId: null }).success).toBe(true);
    expect(projectCreateInputSchema.safeParse({ ...minimal }).success).toBe(true);
    expect(projectCreateInputSchema.safeParse({ ...minimal, lifeAreaId: 'casa' }).success).toBe(
      false,
    );
    expect(projectCreateInputSchema.safeParse({ ...minimal, lifeAreaId: 42 }).success).toBe(false);
  });

  it('a edição exige baseRevision, ao menos um campo e a mesma regra de datas', () => {
    expect(projectUpdateInputSchema.safeParse({ name: 'Outro' }).success).toBe(false);
    expect(projectUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(projectUpdateInputSchema.safeParse({ baseRevision: 1, name: 'Outro' }).success).toBe(
      true,
    );
    expect(
      projectUpdateInputSchema.safeParse({
        baseRevision: 1,
        startDay: '2026-03-10',
        dueDay: '2026-03-09',
      }).success,
    ).toBe(false);
    // Cúpula e área não entram na edição (2.2 e 4.4).
    expect(projectUpdateInputSchema.safeParse({ baseRevision: 1, cupolaId: ID }).success).toBe(
      false,
    );
    expect(projectUpdateInputSchema.safeParse({ baseRevision: 1, lifeAreaId: ID }).success).toBe(
      false,
    );
    // Campo calculado não entra na escrita (5.7).
    expect(projectUpdateInputSchema.safeParse({ baseRevision: 1, closedAt: 1 }).success).toBe(
      false,
    );
  });
});
describe('status do projeto — tipos e entrada (2.3)', () => {
  const status = {
    id: ID,
    cupolaId: ID,
    name: 'Em andamento',
    kind: 'active',
    palette: 'amber',
    position: 2,
    revision: 1,
  };

  it('os tipos são a lista fechada do contrato', () => {
    expect(PROJECT_STATUS_KINDS).toEqual(['not_started', 'active', 'paused', 'done', 'cancelled']);
    expect(projectStatusSchema.safeParse(status).success).toBe(true);
    expect(projectStatusSchema.safeParse({ ...status, kind: 'waiting' }).success).toBe(false);
    expect(projectStatusSchema.safeParse({ ...status, kind: 'open' }).success).toBe(false);
  });

  it('criar exige nome de 1 a 40, tipo da lista e paleta da lista', () => {
    expect(
      projectStatusCreateInputSchema.safeParse({
        cupolaId: ID,
        name: 'Mãos à obra',
        kind: 'active',
        palette: 'teal',
      }).success,
    ).toBe(true);
    expect(
      projectStatusCreateInputSchema.safeParse({ name: 'Ideia', kind: 'not_started' }).success,
    ).toBe(false);
    expect(
      projectStatusCreateInputSchema.safeParse({
        name: 'Ideia',
        kind: 'not_started',
        palette: 'blue',
      }).success,
    ).toBe(true);
    expect(
      projectStatusCreateInputSchema.safeParse({ name: '', kind: 'active', palette: 'blue' })
        .success,
    ).toBe(false);
    expect(
      projectStatusCreateInputSchema.safeParse({
        name: 'a'.repeat(41),
        kind: 'active',
        palette: 'blue',
      }).success,
    ).toBe(false);
    expect(
      projectStatusCreateInputSchema.safeParse({
        name: 'Em revisão',
        kind: 'reviewing',
        palette: 'blue',
      }).success,
    ).toBe(false);
    expect(
      projectStatusCreateInputSchema.safeParse({
        name: 'Em revisão',
        kind: 'active',
        palette: '#ff0000',
      }).success,
    ).toBe(false);
  });

  it('a edição muda nome e paleta, nunca o tipo', () => {
    expect(
      projectStatusUpdateInputSchema.safeParse({ baseRevision: 1, name: 'Mãos à obra' }).success,
    ).toBe(true);
    expect(
      projectStatusUpdateInputSchema.safeParse({ baseRevision: 1, palette: 'orange' }).success,
    ).toBe(true);
    expect(
      projectStatusUpdateInputSchema.safeParse({ baseRevision: 1, kind: 'done' }).success,
    ).toBe(false);
    expect(projectStatusUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(projectStatusUpdateInputSchema.safeParse({ baseRevision: 1, position: 3 }).success).toBe(
      false,
    );
  });

  it('a ordem é uma lista de ids sem repetição, com teto de status', () => {
    expect(projectStatusOrderInputSchema.safeParse({ cupolaId: ID, ids: [ID] }).success).toBe(true);
    expect(projectStatusOrderInputSchema.safeParse({ cupolaId: ID, ids: [ID, ID] }).success).toBe(
      false,
    );
    expect(projectStatusOrderInputSchema.safeParse({ cupolaId: ID, ids: [] }).success).toBe(false);
    expect(
      projectStatusOrderInputSchema.safeParse({
        cupolaId: ID,
        ids: Array.from(
          { length: 51 },
          (_, index) => `01938f3e-7b2a-7c41-9d3e-5a1b2c3d4${index.toString(16).padStart(3, '0')}`,
        ),
      }).success,
    ).toBe(false);
  });
});

describe('nota e área do projeto (2.2)', () => {
  it('a nota do projeto é pageId, título, lixeira e papel de quem vê', () => {
    const note = { pageId: ID, title: 'Reforma da cozinha', deletedAt: null, myRole: 'viewer' };
    expect(projectNoteSchema.safeParse(note).success).toBe(true);
    expect(projectNoteSchema.safeParse({ ...note, myRole: 'admin' }).success).toBe(false);
    expect(projectNoteSchema.safeParse({ pageId: ID, title: 'x' }).success).toBe(false);
  });

  it('a área é só o lifeAreaId do próprio membro', () => {
    expect(projectAreaInputSchema.safeParse({ lifeAreaId: ID }).success).toBe(true);
    expect(projectAreaInputSchema.safeParse({ lifeAreaId: null }).success).toBe(true);
    expect(projectAreaInputSchema.safeParse({}).success).toBe(false);
    expect(projectAreaInputSchema.safeParse({ lifeAreaId: ID, userId: ID }).success).toBe(false);
    const line = { projectId: ID, userId: ID, lifeAreaId: OTHER_ID, revision: 1 };
    expect(projectMemberAreaSchema.safeParse(line).success).toBe(true);
    expect(projectMemberAreaSchema.safeParse({ ...line, lifeAreaId: null }).success).toBe(true);
  });
});

describe('projeto — saída, quadro e detalhe (5.3)', () => {
  const status = {
    id: OTHER_ID,
    cupolaId: ID,
    name: 'Em andamento',
    kind: 'active',
    palette: 'amber',
    position: 2,
    revision: 1,
  };
  const card = {
    id: ID,
    cupolaId: OTHER_ID,
    name: 'Reforma da cozinha',
    description: 'Pintar, trocar pia e armários.',
    icon: '🍳',
    palette: 'teal',
    priority: 'high',
    status,
    startDay: '2026-11-01',
    dueDay: '2026-12-15',
    isOverdue: false,
    progress: { percent: 40, mode: 'tasks', done: 2, total: 5 },
    tasksOpen: 3,
    tasksDone: 2,
    tasksCancelled: 0,
    tasksRecurring: 1,
    milestoneCount: 1,
    lifeAreaId: null,
    revision: 1,
  };

  it('o card valida progresso, contadores e área de quem vê', () => {
    expect(projectCardSchema.safeParse(card).success).toBe(true);
    expect(projectCardSchema.safeParse({ ...card, priority: 'urgent' }).success).toBe(false);
    expect(
      projectCardSchema.safeParse({
        ...card,
        progress: { percent: 101, mode: 'tasks', done: 1, total: 1 },
      }).success,
    ).toBe(false);
    expect(
      projectCardSchema.safeParse({ ...card, progress: { ...card.progress, mode: 'auto' } })
        .success,
    ).toBe(false);
    // Área e padrão de abertura são só saída: campo calculado não entra na escrita.
    expect(projectCreateInputSchema.safeParse({ ...minimal, isOverdue: true }).success).toBe(false);
    expect(
      projectCreateInputSchema.safeParse({ ...minimal, progress: card.progress }).success,
    ).toBe(false);
  });

  it('o detalhe acrescenta marcos, manual, fechamento e nota', () => {
    const detail = {
      ...card,
      milestones: [
        { id: OTHER_ID, projectId: ID, title: 'Demolição', day: '2026-11-20', revision: 1 },
      ],
      manualProgress: null,
      closedAt: null,
      note: { pageId: OTHER_ID, title: 'Diário da obra', deletedAt: null, myRole: 'editor' },
      pageId: OTHER_ID,
      remindEnabled: true,
    };
    expect(projectDetailSchema.safeParse(detail).success).toBe(true);
    expect(projectDetailSchema.safeParse({ ...detail, note: null }).success).toBe(true);
    expect(projectDetailSchema.safeParse({ ...detail, note: { pageId: OTHER_ID } }).success).toBe(
      false,
    );
  });

  it('o quadro agrupa por status e conta o arquivo', () => {
    const board = {
      cupola: {
        id: ID,
        name: 'Casa',
        isPersonal: false,
        role: 'owner',
        memberCount: 2,
        projectCount: 1,
        revision: 1,
      },
      statuses: [{ status, projects: [card] }],
      archiveCount: 1,
    };
    expect(projectBoardSchema.safeParse(board).success).toBe(true);
    expect(
      projectBoardSchema.safeParse({ ...board, statuses: [{ status, projects: [card] }, {}] })
        .success,
    ).toBe(false);
    expect(projectListSchema.safeParse({ items: [card] }).success).toBe(true);
  });

  it('a visão de tarefas pagina por cursor e marca projeto ou Avulsas', () => {
    const task = {
      id: ID,
      title: 'Demolir a parede',
      dueAt: null,
      dueDate: '2026-11-20',
      priority: 'high',
      status: 'open',
      completedAt: null,
      rrule: null,
      estimateMinutes: 60,
      parentId: null,
      position: 0,
      pageId: null,
      lifeAreaId: null,
      projectId: OTHER_ID,
      milestoneId: null,
      revision: 1,
      createdAt: 1,
      updatedAt: 1,
      projectName: 'Reforma da cozinha',
      projectPalette: 'teal',
    };
    expect(projectTaskItemSchema.safeParse(task).success).toBe(true);
    expect(
      projectTaskItemSchema.safeParse({ ...task, projectName: null, projectPalette: null }).success,
    ).toBe(true);
    expect(projectTaskItemSchema.safeParse({ ...task, projectPalette: '#1f6feb' }).success).toBe(
      false,
    );
    expect(projectTaskPageSchema.safeParse({ items: [task], nextCursor: null }).success).toBe(true);
    expect(projectTasksQuerySchema.parse({}).limit).toBe(50);
    expect(projectTasksQuerySchema.safeParse({ statusKind: 'open' }).success).toBe(false);
  });

  it('a agenda do projeto usa a mesma ocorrência e a janela do feed', () => {
    const day = Date.UTC(2026, 10, 1);
    const occurrence = {
      kind: 'project',
      id: ID,
      occurrenceAt: day,
      title: 'Reforma da cozinha',
      start: day,
      end: day,
      allDay: true,
      timeZone: 'America/Sao_Paulo',
      palette: 'teal',
      icon: 'folder-kanban',
      sourceId: null,
      navigable: true,
      meta: { projectId: ID, projectName: 'Reforma', projectItem: 'deadline' },
    };
    expect(projectAgendaSchema.safeParse({ items: [occurrence] }).success).toBe(true);
    expect(
      projectAgendaQuerySchema.safeParse({ from: day, to: day + 62 * 86_400_000 }).success,
    ).toBe(true);
    expect(
      projectAgendaQuerySchema.safeParse({ from: day, to: day + 63 * 86_400_000 }).success,
    ).toBe(false);
  });

  it('o overview separa ativos e próximos prazos/marcos de 30 dias', () => {
    const overview = {
      active: [card, { ...card, id: OTHER_ID }],
      upcoming: [
        {
          projectId: ID,
          projectName: 'Reforma da cozinha',
          palette: 'teal',
          kind: 'deadline',
          title: 'Reforma da cozinha',
          day: '2026-12-15',
          milestoneId: null,
        },
        {
          projectId: ID,
          projectName: 'Reforma da cozinha',
          palette: 'teal',
          kind: 'milestone',
          title: 'Demolição',
          day: '2026-11-20',
          milestoneId: OTHER_ID,
        },
      ],
    };
    expect(projectOverviewSchema.safeParse(overview).success).toBe(true);
    expect(
      projectOverviewSchema.safeParse({
        ...overview,
        upcoming: [{ ...overview.upcoming[0], kind: 'start' }],
      }).success,
    ).toBe(false);
    // O cartão da Início mostra até 3 ativos (7.9).
    expect(
      projectOverviewSchema.safeParse({ ...overview, active: [card, card, card, card] }).success,
    ).toBe(false);
  });

  it('marcos: criação e edição com data real, título de 1 a 120', () => {
    expect(
      projectMilestoneCreateInputSchema.safeParse({ title: 'Demolição', day: '2026-11-20' })
        .success,
    ).toBe(true);
    expect(
      projectMilestoneCreateInputSchema.safeParse({ title: '', day: '2026-11-20' }).success,
    ).toBe(false);
    expect(
      projectMilestoneCreateInputSchema.safeParse({ title: 'Demolição', day: '2026-02-30' })
        .success,
    ).toBe(false);
    expect(
      projectMilestoneUpdateInputSchema.safeParse({ baseRevision: 1, day: '2026-11-21' }).success,
    ).toBe(true);
    expect(projectMilestoneUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
  });
});
