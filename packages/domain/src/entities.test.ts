import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ACTIVITY_ENTITY_TYPES,
  isActivityEntityType,
  REMINDER_SOURCES,
  reminderSourceSchema,
} from '@cupula/contracts';
import {
  activityLog,
  attachments,
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
  calendarSyncConflicts,
  circles,
  cupolaMembers,
  cupolas,
  dreamBoardItems,
  dreamBoards,
  dreamLinks,
  dreams,
  eventPeople,
  events,
  files,
  financeAccounts,
  financeBudgets,
  financeCategories,
  financeImportBatches,
  financeRecurrences,
  financeTransactions,
  goalCheckins,
  goalMilestones,
  goals,
  habitLogs,
  habits,
  journalDays,
  lifeAreas,
  lifeWheelScores,
  links,
  mcpApprovals,
  newId,
  pageContents,
  pages,
  people,
  personCircles,
  personDates,
  personEmails,
  personImportBatches,
  personInteractions,
  personLinks,
  personPhones,
  projectMemberAreas,
  projectMilestones,
  projects,
  projectStatuses,
  routines,
  routineSteps,
  taggings,
  tags,
  taskFocus,
  taskPeople,
  tasks,
  travelBudgets,
  travelChecklistItems,
  travelChecklists,
  travelChecklistTemplateItems,
  travelCompanions,
  travelExpenses,
  travelItineraryItems,
  travelPhotos,
  travelPlaces,
  travelRates,
  travelReservations,
  travelStops,
  travelTrips,
  users,
  weeklyReviews,
} from '@cupula/db';
import type { CupulaDatabase, JsonObject } from '@cupula/db';
import { ConflictError, NotFoundError, ValidationError } from './errors.ts';
import { assertUndoDestination, createRegistry, projectNoteState } from './entities.ts';
import type { UndoHandler } from './registry.ts';
import { cleanup, openVault, rawHandle } from './test-helpers.ts';

describe('registro de entidades da fase 1', () => {
  it('declara os tipos novos da seção 3.4 com vínculo, desfazer e busca conforme o contrato', () => {
    const registry = createRegistry();

    const page = registry.get('page');
    expect(page).toMatchObject({ linkable: true, undoable: true });
    expect(page.searchDoc).toBeTypeOf('function');
    expect(registry.searchableTypes()).toContain('page');

    expect(registry.get('note_template')).toMatchObject({ linkable: false, undoable: true });
    expect(registry.get('note_template').searchDoc).toBeUndefined();
    expect(registry.get('page_version')).toMatchObject({ linkable: false, undoable: false });
    expect(registry.get('note_db_row')).toMatchObject({ linkable: false, undoable: false });
  });

  it('tipo desconhecido continua sendo erro de validação', () => {
    expect(() => createRegistry().get('nave')).toThrow(ValidationError);
  });
});

describe('registro de entidades da fase 2 (contrato, seção 3.4)', () => {
  it('declara calendário, evento, tarefa, rotina, passo e marcação com as flags do contrato', () => {
    const registry = createRegistry();

    expect(registry.get('calendar')).toMatchObject({ linkable: false, undoable: true });
    expect(registry.get('event')).toMatchObject({ linkable: true, undoable: true });
    expect(registry.get('task')).toMatchObject({ linkable: true, undoable: true });
    expect(registry.get('routine')).toMatchObject({ linkable: true, undoable: true });
    expect(registry.get('routine_step')).toMatchObject({ linkable: false, undoable: true });
    expect(registry.get('routine_check')).toMatchObject({ linkable: false, undoable: true });
  });

  it('deixa `event_exception` fora do registro de topo', () => {
    expect(() => createRegistry().get('event_exception')).toThrow(ValidationError);
  });

  it('indexa evento, tarefa e rotina, e nenhum dos outros tipos novos', () => {
    const registry = createRegistry();

    expect(registry.searchableTypes()).toEqual(
      expect.arrayContaining(['event', 'task', 'routine']),
    );
    for (const type of ['calendar', 'routine_step', 'routine_check']) {
      expect(registry.get(type).searchDoc).toBeUndefined();
    }
  });

  it('tipo repetido continua sendo erro, tanto entidade quanto manipulador de desfazer', () => {
    const registry = createRegistry();

    expect(() => {
      registry.register(registry.get('event'));
    }).toThrow(/registrado duas vezes/);
    expect(() => {
      registry.registerUndoHandler({
        type: 'task',
        snapshot: () => null,
        restore: () => {},
      });
    }).toThrow(/registrado duas vezes/);
  });
});

describe('documento de busca das entidades da fase 2 (seção 3.5)', () => {
  afterEach(() => {
    cleanup();
  });

  it('evento indexa título, local e descrição; tarefa indexa título e notas', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const registry = createRegistry();
    const eventDoc = registry.get('event').searchDoc;
    const taskDoc = registry.get('task').searchDoc;
    expect(eventDoc).toBeTypeOf('function');
    expect(taskDoc).toBeTypeOf('function');
    if (eventDoc === undefined || taskDoc === undefined) {
      return;
    }

    expect(
      eventDoc(
        {
          id: newId(),
          userId: env.grant.userId,
          title: 'Dentista',
          location: 'Consultório da praça',
          description: 'Levar o cartão',
        },
        handle.db,
      ),
    ).toEqual({
      title: 'Dentista',
      body: 'Consultório da praça\nLevar o cartão',
    });

    expect(
      taskDoc(
        { id: newId(), userId: env.grant.userId, title: 'Pagar a conta', notes: 'Vence hoje' },
        handle.db,
      ),
    ).toEqual({ title: 'Pagar a conta', body: 'Vence hoje' });

    handle.close();
  });

  it('rotina lê o texto dos passos pelo banco, na ordem e sem passo excluído', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const now = env.clock.now();
    const userId = env.grant.userId;
    const routineId = newId();
    handle.db
      .insert(routines)
      .values({
        id: routineId,
        userId,
        createdAt: now,
        updatedAt: now,
        title: 'Rotina da manhã',
        startTime: '07:00',
        daysOfWeek: '1,2,3,4,5',
      })
      .run();
    handle.db
      .insert(routineSteps)
      .values([
        {
          id: newId(),
          userId,
          createdAt: now,
          updatedAt: now,
          routineId,
          title: 'Beber água',
          position: 0,
        },
        {
          id: newId(),
          userId,
          createdAt: now,
          updatedAt: now,
          routineId,
          title: 'Alongar',
          position: 1,
        },
        {
          id: newId(),
          userId,
          createdAt: now,
          updatedAt: now,
          routineId,
          title: 'Passo removido',
          position: 2,
          deletedAt: now,
        },
      ])
      .run();

    const registry = createRegistry();
    const routineDoc = registry.get('routine').searchDoc;
    expect(routineDoc).toBeTypeOf('function');
    if (routineDoc === undefined) {
      return;
    }
    expect(routineDoc({ id: routineId, userId, title: 'Rotina da manhã' }, handle.db)).toEqual({
      title: 'Rotina da manhã',
      body: 'Beber água\nAlongar',
    });

    handle.close();
  });
});

describe('registro de entidades da fase 3 (contrato, seção 3.4)', () => {
  it('declara os quatro tipos do Google com a tabela certa e sem vínculo, busca ou desfazer', () => {
    const registry = createRegistry();

    const expected = [
      ['calendar_account', calendarAccounts],
      ['calendar_account_calendar', calendarAccountCalendars],
      ['calendar_conflict', calendarSyncConflicts],
      ['calendar_mirror_series', calendarMirrorSeries],
    ] as const;
    for (const [type, table] of expected) {
      const definition = registry.get(type);
      expect(definition.table).toBe(table);
      expect(definition).toMatchObject({ linkable: false, undoable: false });
      expect(definition.searchDoc).toBeUndefined();
    }
  });

  it('não registra busca para os tipos novos', () => {
    const searchable = createRegistry().searchableTypes();
    for (const type of [
      'calendar_account',
      'calendar_account_calendar',
      'calendar_conflict',
      'calendar_mirror_series',
    ]) {
      expect(searchable).not.toContain(type);
    }
  });

  it('deixa o estado interno do motor fora do registro', () => {
    const registry = createRegistry();
    expect(() => registry.get('calendar_outbox')).toThrow(ValidationError);
    expect(() => registry.get('calendar_oauth_state')).toThrow(ValidationError);
    expect(registry.types()).not.toContain('calendar_outbox');
    expect(registry.types()).not.toContain('calendar_oauth_state');
  });
});

describe('registro de entidades da fase 4 (contrato, seção 3.4)', () => {
  afterEach(() => {
    cleanup();
  });

  it('declara os seis tipos com a tabela, o vínculo e o desfazer da tabela 3.4', () => {
    const registry = createRegistry();

    const expected = [
      ['habit', habits, true],
      ['habit_log', habitLogs, false],
      ['goal', goals, true],
      ['goal_checkin', goalCheckins, false],
      ['goal_milestone', goalMilestones, false],
      ['life_wheel_score', lifeWheelScores, false],
    ] as const;
    for (const [type, table, linkable] of expected) {
      const definition = registry.get(type);
      expect(definition.table).toBe(table);
      expect(definition.linkable).toBe(linkable);
      expect(definition.undoable).toBe(true);
    }
  });

  it('indexa só hábito e meta, e nenhum dos outros quatro tipos', () => {
    const registry = createRegistry();
    const searchable = registry.searchableTypes();

    expect(searchable).toEqual(expect.arrayContaining(['habit', 'goal']));
    for (const type of ['habit_log', 'goal_checkin', 'goal_milestone', 'life_wheel_score']) {
      expect(registry.get(type).searchDoc).toBeUndefined();
      expect(searchable).not.toContain(type);
    }
  });

  it('registro diário e check-in não aceitam tag nem vínculo; hábito e meta aceitam', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const registry = createRegistry();

    for (const type of ['habit_log', 'goal_checkin']) {
      expect(() => {
        registry.assertLinkable(handle.db, env.grant.userId, type, newId());
      }).toThrow(ValidationError);
    }
    for (const type of ['habit', 'goal']) {
      expect(() => {
        registry.assertLinkable(handle.db, env.grant.userId, type, newId());
      }).toThrow(NotFoundError);
    }

    handle.close();
  });
});

describe('documento de busca das entidades da fase 4 (seção 3.4)', () => {
  afterEach(() => {
    cleanup();
  });

  it('hábito indexa só o título; meta indexa título e descrição', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const registry = createRegistry();
    const habitDoc = registry.get('habit').searchDoc;
    const goalDoc = registry.get('goal').searchDoc;
    expect(habitDoc).toBeTypeOf('function');
    expect(goalDoc).toBeTypeOf('function');
    if (habitDoc === undefined || goalDoc === undefined) {
      return;
    }

    expect(
      habitDoc({ id: newId(), userId: env.grant.userId, title: 'Beber água' }, handle.db),
    ).toEqual({ title: 'Beber água', body: '' });
    expect(
      goalDoc(
        {
          id: newId(),
          userId: env.grant.userId,
          title: 'Ler 600 páginas',
          description: 'Até março',
        },
        handle.db,
      ),
    ).toEqual({ title: 'Ler 600 páginas', body: 'Até março' });
    expect(
      goalDoc(
        { id: newId(), userId: env.grant.userId, title: 'Correr 5 km', description: null },
        handle.db,
      ),
    ).toEqual({ title: 'Correr 5 km', body: '' });

    handle.close();
  });
});

describe('registro de entidades da fase 5 (contrato, seção 3.4)', () => {
  it('declara os seis tipos com a tabela, o vínculo e o desfazer da tabela 3.4', () => {
    const registry = createRegistry();

    const expected = [
      ['finance_account', financeAccounts, true],
      ['finance_category', financeCategories, false],
      ['finance_transaction', financeTransactions, true],
      ['finance_recurrence', financeRecurrences, true],
      ['finance_budget', financeBudgets, false],
      ['finance_import_batch', financeImportBatches, false],
    ] as const;
    for (const [type, table, linkable] of expected) {
      const definition = registry.get(type);
      expect(definition.table).toBe(table);
      expect(definition.linkable).toBe(linkable);
      expect(definition.undoable).toBe(true);
    }
  });

  it('indexa conta, lançamento e recorrência, e nenhum dos outros três tipos', () => {
    const registry = createRegistry();
    const searchable = registry.searchableTypes();

    expect(searchable).toEqual(
      expect.arrayContaining(['finance_account', 'finance_transaction', 'finance_recurrence']),
    );
    for (const type of ['finance_category', 'finance_budget', 'finance_import_batch']) {
      expect(registry.get(type).searchDoc).toBeUndefined();
      expect(searchable).not.toContain(type);
    }
  });

  it('categoria, orçamento e lote não aceitam tag nem vínculo; conta, lançamento e recorrência aceitam', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const registry = createRegistry();

    for (const type of ['finance_category', 'finance_budget', 'finance_import_batch']) {
      expect(() => {
        registry.assertLinkable(handle.db, env.grant.userId, type, newId());
      }).toThrow(ValidationError);
    }
    for (const type of ['finance_account', 'finance_transaction', 'finance_recurrence']) {
      expect(() => {
        registry.assertLinkable(handle.db, env.grant.userId, type, newId());
      }).toThrow(NotFoundError);
    }

    handle.close();
  });
});

describe('documento de busca das entidades da fase 5 (seção 3.4)', () => {
  it('conta indexa o nome; lançamento indexa descrição e nota; recorrência, a descrição', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const registry = createRegistry();
    const accountDoc = registry.get('finance_account').searchDoc;
    const transactionDoc = registry.get('finance_transaction').searchDoc;
    const recurrenceDoc = registry.get('finance_recurrence').searchDoc;
    expect(accountDoc).toBeTypeOf('function');
    expect(transactionDoc).toBeTypeOf('function');
    expect(recurrenceDoc).toBeTypeOf('function');
    if (accountDoc === undefined || transactionDoc === undefined || recurrenceDoc === undefined) {
      return;
    }

    expect(
      accountDoc({ id: newId(), userId: env.grant.userId, name: 'Nubank' }, handle.db),
    ).toEqual({ title: 'Nubank', body: '' });
    expect(
      transactionDoc(
        {
          id: newId(),
          userId: env.grant.userId,
          description: 'Mercado',
          note: 'Cupom fiscal na nota',
        },
        handle.db,
      ),
    ).toEqual({ title: 'Mercado', body: 'Cupom fiscal na nota' });
    expect(
      transactionDoc(
        { id: newId(), userId: env.grant.userId, description: 'Farmácia', note: null },
        handle.db,
      ),
    ).toEqual({ title: 'Farmácia', body: '' });
    expect(
      recurrenceDoc({ id: newId(), userId: env.grant.userId, description: 'Aluguel' }, handle.db),
    ).toEqual({ title: 'Aluguel', body: '' });

    handle.close();
  });
});

interface ProjectGraph {
  readonly cupolaId: string;
  readonly statusId: string;
  readonly otherStatusId: string;
  readonly projectId: string;
  readonly pageId: string;
  readonly parentPageId: string;
  readonly milestoneId: string;
  readonly areaId: string;
  readonly lifeAreaId: string;
  readonly taskId: string;
  readonly looseTaskId: string;
}

function seedProjectGraph(db: CupulaDatabase, userId: string, now: number): ProjectGraph {
  const graph = {
    cupolaId: newId(),
    statusId: newId(),
    otherStatusId: newId(),
    projectId: newId(),
    pageId: newId(),
    parentPageId: newId(),
    milestoneId: newId(),
    areaId: newId(),
    lifeAreaId: newId(),
    taskId: newId(),
    looseTaskId: newId(),
  };
  const stamps = { userId, createdAt: now, updatedAt: now };
  db.insert(cupolas)
    .values({ ...stamps, id: graph.cupolaId, name: 'Casa', isPersonal: false, revision: 1 })
    .run();
  db.insert(cupolaMembers)
    .values({ ...stamps, id: newId(), cupolaId: graph.cupolaId, role: 'owner', revision: 1 })
    .run();
  db.insert(projectStatuses)
    .values([
      {
        ...stamps,
        id: graph.statusId,
        cupolaId: graph.cupolaId,
        name: 'Em andamento',
        kind: 'active',
        palette: 'amber',
        position: 0,
        revision: 1,
      },
      {
        ...stamps,
        id: graph.otherStatusId,
        cupolaId: graph.cupolaId,
        name: 'Pausado',
        kind: 'paused',
        palette: 'orange',
        position: 1,
        revision: 1,
      },
    ])
    .run();
  db.insert(lifeAreas)
    .values({ ...stamps, id: graph.lifeAreaId, name: 'Casa', position: 0 })
    .run();
  db.insert(pages)
    .values({ ...stamps, id: graph.parentPageId, title: 'Casa', titleKey: 'casa' })
    .run();
  db.insert(pages)
    .values({
      ...stamps,
      id: graph.pageId,
      title: 'Reforma',
      titleKey: 'reforma',
      cupolaId: graph.cupolaId,
    })
    .run();
  db.insert(projects)
    .values({
      ...stamps,
      id: graph.projectId,
      cupolaId: graph.cupolaId,
      statusId: graph.statusId,
      name: 'Reforma da cozinha',
      description: 'Até o Natal',
      palette: 'blue',
      priority: 'high',
      pageId: graph.pageId,
      revision: 1,
    })
    .run();
  db.insert(projectMilestones)
    .values({
      ...stamps,
      id: graph.milestoneId,
      projectId: graph.projectId,
      title: 'Demolição',
      day: '2026-12-01',
      revision: 1,
    })
    .run();
  db.insert(projectMemberAreas)
    .values({
      ...stamps,
      id: graph.areaId,
      projectId: graph.projectId,
      lifeAreaId: graph.lifeAreaId,
      revision: 1,
    })
    .run();
  db.insert(tasks)
    .values([
      {
        ...stamps,
        id: graph.taskId,
        title: 'Quebrar parede',
        position: 0,
        projectId: graph.projectId,
        milestoneId: graph.milestoneId,
      },
      {
        ...stamps,
        id: graph.looseTaskId,
        title: 'Comprar tinta',
        position: 1,
        projectId: graph.projectId,
      },
    ])
    .run();
  return graph;
}

function otherUser(db: CupulaDatabase, name: string, now: number): string {
  const id = newId();
  db.insert(users).values({ id, displayName: name, createdAt: now, updatedAt: now }).run();
  return id;
}

function recordEntry(
  db: CupulaDatabase,
  options: {
    readonly userId: string;
    readonly now: number;
    readonly action: 'create' | 'delete' | 'update';
    readonly entityType: string;
    readonly entityId: string;
    readonly before: JsonObject | null;
    readonly after: JsonObject | null;
  },
): string {
  const id = newId();
  db.insert(activityLog)
    .values({
      id,
      userId: options.userId,
      createdAt: options.now,
      updatedAt: options.now,
      actorType: 'user',
      actorId: null,
      action: options.action,
      entityType: options.entityType,
      entityId: options.entityId,
      summary: 'Retrato de teste',
      beforeJson: options.before,
      afterJson: options.after,
      requestId: null,
      undoOfId: null,
      undoable: true,
    })
    .run();
  return id;
}

function handlerFor(type: string): UndoHandler {
  const handler = createRegistry().findUndoHandler(type);
  if (handler === undefined) {
    throw new Error(`Manipulador de desfazer ausente: ${type}`);
  }
  return handler;
}

describe('registro de entidades da fase 6 (contrato, seção 3.4)', () => {
  afterEach(() => {
    cleanup();
  });

  it('declara os seis tipos com a tabela, o vínculo e o desfazer da tabela 3.4', () => {
    const registry = createRegistry();

    const expected = [
      ['cupola', cupolas, false],
      ['cupola_member', cupolaMembers, false],
      ['project', projects, true],
      ['project_status', projectStatuses, false],
      ['project_milestone', projectMilestones, false],
      ['project_member_area', projectMemberAreas, false],
    ] as const;
    for (const [type, table, linkable] of expected) {
      const definition = registry.get(type);
      expect(definition.table).toBe(table);
      expect(definition.linkable).toBe(linkable);
      expect(definition.undoable).toBe(true);
    }
  });

  it('projeto é pesquisável pelo nome e pela descrição', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const registry = createRegistry();

    expect(registry.searchableTypes()).toContain('project');
    const doc = registry.get('project').searchDoc;
    expect(doc).toBeTypeOf('function');
    if (doc === undefined) {
      return;
    }
    expect(
      doc(
        {
          id: newId(),
          userId: env.grant.userId,
          name: 'Reforma da cozinha',
          description: 'Até o Natal',
        },
        handle.db,
      ),
    ).toEqual({ title: 'Reforma da cozinha', body: 'Até o Natal' });
    expect(
      doc(
        { id: newId(), userId: env.grant.userId, name: 'Reforma da cozinha', description: null },
        handle.db,
      ),
    ).toEqual({ title: 'Reforma da cozinha', body: '' });

    handle.close();
  });

  it('tipo repetido é erro, tanto entidade quanto manipulador de desfazer', () => {
    const registry = createRegistry();

    expect(() => {
      registry.register(registry.get('project'));
    }).toThrow(/registrado duas vezes/);
    expect(() => {
      registry.registerUndoHandler({
        type: 'cupola_delete',
        snapshot: () => null,
        restore: () => undefined,
      });
    }).toThrow(/registrado duas vezes/);
  });

  it('apagar projeto tem retrato e restauração de tarefas, marcos, áreas e nota', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedProjectGraph(db, userId, now);
    const handler = handlerFor('project_delete');

    const before = handler.snapshot(db, userId, graph.projectId);
    expect(before).not.toBeNull();

    db.update(projects)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(projects.id, graph.projectId))
      .run();
    db.update(projectMilestones)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(projectMilestones.projectId, graph.projectId))
      .run();
    db.update(projectMemberAreas)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(projectMemberAreas.projectId, graph.projectId))
      .run();
    db.update(tasks)
      .set({ projectId: null, milestoneId: null, updatedAt: now })
      .where(eq(tasks.projectId, graph.projectId))
      .run();
    db.update(pages)
      .set({ cupolaId: null, parentId: null, updatedAt: now })
      .where(eq(pages.id, graph.pageId))
      .run();

    const after = handler.snapshot(db, userId, graph.projectId);
    expect(after).not.toEqual(before);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'project_delete',
      entityId: graph.projectId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(projects).where(eq(projects.id, graph.projectId)).get()).toMatchObject({
      deletedAt: null,
      pageId: graph.pageId,
      name: 'Reforma da cozinha',
    });
    expect(db.select().from(pages).where(eq(pages.id, graph.pageId)).get()).toMatchObject({
      cupolaId: graph.cupolaId,
      parentId: null,
    });
    expect(
      db.select().from(projectMilestones).where(eq(projectMilestones.id, graph.milestoneId)).get(),
    ).toMatchObject({ deletedAt: null, title: 'Demolição' });
    expect(
      db.select().from(projectMemberAreas).where(eq(projectMemberAreas.id, graph.areaId)).get(),
    ).toMatchObject({ deletedAt: null, lifeAreaId: graph.lifeAreaId });
    expect(db.select().from(tasks).where(eq(tasks.id, graph.taskId)).get()).toMatchObject({
      projectId: graph.projectId,
      milestoneId: graph.milestoneId,
      position: 0,
    });
    expect(db.select().from(tasks).where(eq(tasks.id, graph.looseTaskId)).get()).toMatchObject({
      projectId: graph.projectId,
      milestoneId: null,
      position: 1,
    });

    handle.close();
  });

  it('vincular a nota tem retrato e restauração da cúpula e do pai', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedProjectGraph(db, userId, now);

    db.update(pages)
      .set({ cupolaId: null, parentId: graph.parentPageId })
      .where(eq(pages.id, graph.pageId))
      .run();
    db.update(projects).set({ pageId: null }).where(eq(projects.id, graph.projectId)).run();
    const before = projectNoteState(db, userId, graph.projectId, [graph.pageId]);
    expect(before).toMatchObject({
      notes: [{ id: graph.pageId, parentId: graph.parentPageId, cupolaId: null }],
    });

    db.update(pages)
      .set({ cupolaId: graph.cupolaId, parentId: null })
      .where(eq(pages.id, graph.pageId))
      .run();
    db.update(projects).set({ pageId: graph.pageId }).where(eq(projects.id, graph.projectId)).run();
    const after = projectNoteState(db, userId, graph.projectId, [graph.pageId]);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'project_note',
      entityId: graph.projectId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(pages).where(eq(pages.id, graph.pageId)).get()).toMatchObject({
      cupolaId: null,
      parentId: graph.parentPageId,
    });
    expect(db.select().from(projects).where(eq(projects.id, graph.projectId)).get()).toMatchObject({
      pageId: null,
    });

    handle.close();
  });

  it('associar a área do projeto tem retrato e restauração', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedProjectGraph(db, userId, now);
    const handler = handlerFor('project_area');

    db.update(projectMemberAreas)
      .set({ deletedAt: now })
      .where(eq(projectMemberAreas.id, graph.areaId))
      .run();
    const before = handler.snapshot(db, userId, graph.projectId);
    expect(before).toMatchObject({ projectId: graph.projectId, userId, area: null });

    const newAreaId = newId();
    db.insert(projectMemberAreas)
      .values({
        id: newAreaId,
        userId,
        createdAt: now,
        updatedAt: now,
        projectId: graph.projectId,
        lifeAreaId: graph.lifeAreaId,
        revision: 1,
      })
      .run();
    const after = handler.snapshot(db, userId, graph.projectId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'create',
      entityType: 'project_area',
      entityId: graph.projectId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    const live = db
      .select()
      .from(projectMemberAreas)
      .where(
        and(
          eq(projectMemberAreas.projectId, graph.projectId),
          isNull(projectMemberAreas.deletedAt),
        ),
      )
      .all();
    expect(live).toEqual([]);

    handle.close();
  });

  it('apagar status com `moveTo` tem retrato e restauração do status e dos projetos', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedProjectGraph(db, userId, now);
    db.update(projects)
      .set({ closedAt: now - 1_000 })
      .where(eq(projects.id, graph.projectId))
      .run();
    const handler = handlerFor('project_status_delete');

    const before = handler.snapshot(db, userId, graph.statusId);
    expect(before).toMatchObject({
      status: { name: 'Em andamento', deletedAt: null },
      projects: [{ id: graph.projectId, statusId: graph.statusId, closedAt: now - 1_000 }],
    });

    db.update(projects)
      .set({ statusId: graph.otherStatusId, closedAt: null, revision: 2 })
      .where(eq(projects.statusId, graph.statusId))
      .run();
    db.update(projectStatuses)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(projectStatuses.id, graph.statusId))
      .run();
    const after = handler.snapshot(db, userId, graph.statusId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'project_status_delete',
      entityId: graph.statusId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(projectStatuses).where(eq(projectStatuses.id, graph.statusId)).get(),
    ).toMatchObject({ deletedAt: null, name: 'Em andamento' });
    expect(db.select().from(projects).where(eq(projects.id, graph.projectId)).get()).toMatchObject({
      statusId: graph.statusId,
      closedAt: now - 1_000,
    });

    handle.close();
  });

  it('apagar marco tem retrato e restauração das tarefas do marco', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedProjectGraph(db, userId, now);
    const handler = handlerFor('project_milestone_delete');

    const before = handler.snapshot(db, userId, graph.milestoneId);
    expect(before).toMatchObject({
      milestone: { title: 'Demolição', deletedAt: null },
      tasks: [{ id: graph.taskId, milestoneId: graph.milestoneId, position: 0 }],
    });

    db.update(tasks)
      .set({ milestoneId: null, position: 0 })
      .where(eq(tasks.milestoneId, graph.milestoneId))
      .run();
    db.update(projectMilestones)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(projectMilestones.id, graph.milestoneId))
      .run();
    const after = handler.snapshot(db, userId, graph.milestoneId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'project_milestone_delete',
      entityId: graph.milestoneId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(projectMilestones).where(eq(projectMilestones.id, graph.milestoneId)).get(),
    ).toMatchObject({ deletedAt: null, title: 'Demolição' });
    expect(db.select().from(tasks).where(eq(tasks.id, graph.taskId)).get()).toMatchObject({
      milestoneId: graph.milestoneId,
      position: 0,
    });

    handle.close();
  });

  it('apagar cúpula tem retrato e restauração de membros e status', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedProjectGraph(db, userId, now);
    const handler = handlerFor('cupola_delete');

    const before = handler.snapshot(db, userId, graph.cupolaId);
    expect(before).toMatchObject({
      cupola: { name: 'Casa', deletedAt: null },
      members: [{ role: 'owner' }],
    });

    db.update(cupolas)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(cupolas.id, graph.cupolaId))
      .run();
    db.update(cupolaMembers)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(cupolaMembers.cupolaId, graph.cupolaId))
      .run();
    db.update(projectStatuses)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(projectStatuses.cupolaId, graph.cupolaId))
      .run();
    const after = handler.snapshot(db, userId, graph.cupolaId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'cupola_delete',
      entityId: graph.cupolaId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(cupolas).where(eq(cupolas.id, graph.cupolaId)).get()).toMatchObject({
      deletedAt: null,
      name: 'Casa',
    });
    expect(
      db.select().from(cupolaMembers).where(eq(cupolaMembers.cupolaId, graph.cupolaId)).all(),
    ).toHaveLength(1);
    expect(
      db
        .select()
        .from(projectStatuses)
        .where(eq(projectStatuses.cupolaId, graph.cupolaId))
        .all()
        .every((row) => row.deletedAt === null),
    ).toBe(true);

    handle.close();
  });

  it('área por membro é desfazível pelo desfazer genérico', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedProjectGraph(db, userId, now);
    const registry = createRegistry();
    const definition = registry.get('project_member_area');

    const after = registry.snapshot(db, definition, userId, graph.areaId);
    if (after === null) {
      throw new Error('Retrato da área por membro ausente.');
    }
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'create',
      entityType: 'project_member_area',
      entityId: graph.areaId,
      before: null,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(projectMemberAreas).where(eq(projectMemberAreas.id, graph.areaId)).get(),
    ).toMatchObject({ deletedAt: now });

    handle.close();
  });
});

interface PersonGraph {
  readonly areaId: string;
  readonly circleId: string;
  readonly personId: string;
  readonly notePageId: string;
  readonly photoFileId: string;
  readonly emailId: string;
  readonly phoneId: string;
  readonly personLinkId: string;
  readonly dateId: string;
  readonly personCircleId: string;
  readonly interactionId: string;
  readonly eventId: string;
  readonly eventPersonId: string;
  readonly taskId: string;
  readonly taskPersonId: string;
  readonly mentionLinkId: string;
  readonly tagId: string;
  readonly taggingId: string;
}

function seedPersonGraph(
  db: CupulaDatabase,
  options: { userId: string; now: number; calendarId: string },
): PersonGraph {
  const { userId, now, calendarId } = options;
  const graph = {
    areaId: newId(),
    circleId: newId(),
    personId: newId(),
    notePageId: newId(),
    photoFileId: newId(),
    emailId: newId(),
    phoneId: newId(),
    personLinkId: newId(),
    dateId: newId(),
    personCircleId: newId(),
    interactionId: newId(),
    eventId: newId(),
    eventPersonId: newId(),
    taskId: newId(),
    taskPersonId: newId(),
    mentionLinkId: newId(),
    tagId: newId(),
    taggingId: newId(),
  };
  const stamps = { userId, createdAt: now, updatedAt: now };
  db.insert(lifeAreas)
    .values({ ...stamps, id: graph.areaId, name: 'Casa', position: 0 })
    .run();
  db.insert(pages)
    .values({ ...stamps, id: graph.notePageId, title: 'Helena', titleKey: 'helena' })
    .run();
  db.insert(files)
    .values({
      ...stamps,
      id: graph.photoFileId,
      storageKey: `photos/${graph.photoFileId}`,
      sha256: 'a'.repeat(64),
      mime: 'image/webp',
      size: 1_024,
      originalName: 'helena.webp',
    })
    .run();
  db.insert(circles)
    .values({
      ...stamps,
      id: graph.circleId,
      name: 'Vizinhança',
      nameKey: 'vizinhanca',
      palette: 'magenta',
      position: 0,
      revision: 1,
    })
    .run();
  db.insert(people)
    .values({
      ...stamps,
      id: graph.personId,
      name: 'Helena Prado',
      nameKey: 'helena prado',
      nickname: 'Hel',
      photoFileId: graph.photoFileId,
      company: 'Prado Arquitetura',
      role: 'Arquiteta',
      metWhere: 'Festa da Ana',
      pageId: graph.notePageId,
      lifeAreaId: graph.areaId,
      birthMonth: 11,
      birthDay: 12,
      birthYear: 1992,
      revision: 1,
    })
    .run();
  db.insert(personEmails)
    .values({
      ...stamps,
      id: graph.emailId,
      personId: graph.personId,
      label: 'Pessoal',
      address: 'helena@example.com',
      addressKey: 'helena@example.com',
      revision: 1,
    })
    .run();
  db.insert(personPhones)
    .values({
      ...stamps,
      id: graph.phoneId,
      personId: graph.personId,
      label: 'Celular',
      number: '(11) 98765-4321',
      numberKey: '11987654321',
      revision: 1,
    })
    .run();
  db.insert(personLinks)
    .values({
      ...stamps,
      id: graph.personLinkId,
      personId: graph.personId,
      label: 'Instagram',
      url: 'https://instagram.com/helena',
      revision: 1,
    })
    .run();
  db.insert(personDates)
    .values({
      ...stamps,
      id: graph.dateId,
      personId: graph.personId,
      label: 'Casamento',
      month: 5,
      day: 3,
      year: 2018,
      yearly: true,
      revision: 1,
    })
    .run();
  db.insert(personCircles)
    .values({
      ...stamps,
      id: graph.personCircleId,
      personId: graph.personId,
      circleId: graph.circleId,
      revision: 1,
    })
    .run();
  db.insert(personInteractions)
    .values({
      ...stamps,
      id: graph.interactionId,
      personId: graph.personId,
      kind: 'call',
      occurredOn: '2026-11-10',
      summary: 'Liguei para combinar o almoço',
      revision: 1,
    })
    .run();
  db.insert(events)
    .values({
      ...stamps,
      id: graph.eventId,
      calendarId,
      title: 'Almoço com a Helena',
      startAt: now - 86_400_000,
      endAt: now - 82_800_000,
      timeZone: 'America/Sao_Paulo',
    })
    .run();
  db.insert(eventPeople)
    .values({
      ...stamps,
      id: graph.eventPersonId,
      eventId: graph.eventId,
      personId: graph.personId,
      revision: 1,
    })
    .run();
  db.insert(tasks)
    .values({ ...stamps, id: graph.taskId, title: 'Ligar para a Helena' })
    .run();
  db.insert(taskPeople)
    .values({
      ...stamps,
      id: graph.taskPersonId,
      taskId: graph.taskId,
      personId: graph.personId,
      revision: 1,
    })
    .run();
  db.insert(links)
    .values({
      ...stamps,
      id: graph.mentionLinkId,
      sourceType: 'page',
      sourceId: graph.notePageId,
      targetType: 'person',
      targetId: graph.personId,
      targetTitleKey: null,
      relation: 'mentions',
      metaJson: { name: 'Helena Prado' },
    })
    .run();
  db.insert(tags)
    .values({ ...stamps, id: graph.tagId, name: 'Família', nameKey: 'familia' })
    .run();
  db.insert(taggings)
    .values({
      ...stamps,
      id: graph.taggingId,
      tagId: graph.tagId,
      entityType: 'person',
      entityId: graph.personId,
    })
    .run();
  return graph;
}

function softDeletePersonGraph(db: CupulaDatabase, graph: PersonGraph, now: number): void {
  db.update(people)
    .set({
      deletedAt: now,
      updatedAt: now,
      pageId: null,
      photoFileId: null,
      revision: 2,
    })
    .where(eq(people.id, graph.personId))
    .run();
  for (const table of [personEmails, personPhones, personLinks, personDates, personCircles]) {
    db.update(table)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(table.personId, graph.personId))
      .run();
  }
  db.update(personInteractions)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(personInteractions.personId, graph.personId))
    .run();
  db.update(eventPeople)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(eventPeople.personId, graph.personId))
    .run();
  db.update(taskPeople)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(taskPeople.personId, graph.personId))
    .run();
  db.update(links)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(links.id, graph.mentionLinkId))
    .run();
  db.update(taggings)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(taggings.id, graph.taggingId))
    .run();
  db.update(files)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(files.id, graph.photoFileId))
    .run();
}

describe('registro de entidades da fase 7 (contrato, seção 3.4)', () => {
  afterEach(() => {
    cleanup();
  });

  it('pessoa é pesquisável e o documento de busca tem os dígitos do telefone', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const now = env.clock.now();
    const userId = env.grant.userId;
    const personId = newId();
    const stamps = { userId, createdAt: now, updatedAt: now };
    handle.db
      .insert(people)
      .values({
        ...stamps,
        id: personId,
        name: 'Helena Prado',
        nameKey: 'helena prado',
        nickname: 'Hel',
        company: 'Prado Arquitetura',
        role: 'Arquiteta',
        revision: 1,
      })
      .run();
    handle.db
      .insert(personEmails)
      .values({
        ...stamps,
        id: newId(),
        personId,
        label: 'Pessoal',
        address: 'Helena@Example.com',
        addressKey: 'helena@example.com',
        revision: 1,
      })
      .run();
    handle.db
      .insert(personPhones)
      .values({
        ...stamps,
        id: newId(),
        personId,
        label: 'Celular',
        number: '(11) 98765-4321',
        numberKey: '11987654321',
        revision: 1,
      })
      .run();
    handle.db
      .insert(personLinks)
      .values({
        ...stamps,
        id: newId(),
        personId,
        label: 'Instagram',
        url: 'https://instagram.com/helena',
        revision: 1,
      })
      .run();

    const registry = createRegistry();
    expect(registry.searchableTypes()).toContain('person');
    const doc = registry.get('person').searchDoc;
    expect(doc).toBeTypeOf('function');
    if (doc === undefined) {
      return;
    }
    const personRow = handle.db.select().from(people).where(eq(people.id, personId)).get();
    if (personRow === undefined) {
      throw new Error('Pessoa de teste ausente.');
    }
    expect(doc(personRow, handle.db)).toEqual({
      title: 'Helena Prado',
      body: [
        'Hel',
        'Prado Arquitetura',
        'Arquiteta',
        'Helena@Example.com',
        'helena@example.com',
        '(11) 98765-4321',
        '11987654321',
        'Instagram',
      ].join('\n'),
    });

    handle.close();
  });

  it('declara os tipos novos sem repetição e com o vínculo da tabela 3.4', async () => {
    const registry = createRegistry();
    const expected = [
      ['person', people, true],
      ['circle', circles, false],
      ['person_circle', personCircles, false],
      ['person_interaction', personInteractions, false],
      ['person_date', personDates, false],
      ['person_email', personEmails, false],
      ['person_phone', personPhones, false],
      ['person_link', personLinks, false],
      ['event_person', eventPeople, false],
      ['task_person', taskPeople, false],
    ] as const;
    for (const [type, table, linkable] of expected) {
      const definition = registry.get(type);
      expect(definition.table).toBe(table);
      expect(definition.linkable).toBe(linkable);
      expect(definition.undoable).toBe(true);
    }
    expect(new Set(registry.types()).size).toBe(registry.types().length);
    expect(registry.searchableTypes()).toContain('person');
    for (const type of [
      'circle',
      'person_circle',
      'person_interaction',
      'person_date',
      'person_email',
      'person_phone',
      'person_link',
      'event_person',
      'task_person',
    ]) {
      expect(registry.get(type).searchDoc).toBeUndefined();
    }
    expect(registry.findUndoHandler('person_import_batch')).toBeDefined();
    expect(() => {
      registry.register(registry.get('person'));
    }).toThrow(/registrado duas vezes/);

    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    expect(() => {
      registry.assertLinkable(handle.db, env.grant.userId, 'person', newId());
    }).toThrow(NotFoundError);
    expect(() => {
      registry.assertLinkable(handle.db, env.grant.userId, 'person_email', newId());
    }).toThrow(ValidationError);
    handle.close();
  });

  it('apagar pessoa tem retrato e restaura filhos, interações, vínculos, menção, foto e nota', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const calendar = env.vault.services.calendars.list(env.ctx).items[0];
    if (calendar === undefined) {
      throw new Error('Calendário padrão ausente.');
    }
    const graph = seedPersonGraph(db, { userId, now, calendarId: calendar.id });
    const handler = handlerFor('person_delete');

    const before = handler.snapshot(db, userId, graph.personId);
    expect(before).toMatchObject({
      person: {
        name: 'Helena Prado',
        pageId: graph.notePageId,
        photoFileId: graph.photoFileId,
        deletedAt: null,
      },
      emails: [{ id: graph.emailId, address: 'helena@example.com' }],
      phones: [{ id: graph.phoneId, numberKey: '11987654321' }],
      personLinks: [{ id: graph.personLinkId, label: 'Instagram' }],
      dates: [{ id: graph.dateId, label: 'Casamento' }],
      taggings: [{ id: graph.taggingId, tagId: graph.tagId }],
      circles: [{ id: graph.personCircleId, circleId: graph.circleId }],
      interactions: [{ id: graph.interactionId, kind: 'call' }],
      eventPeople: [{ id: graph.eventPersonId, eventId: graph.eventId }],
      taskPeople: [{ id: graph.taskPersonId, taskId: graph.taskId }],
      mentions: [{ id: graph.mentionLinkId }],
      photo: { id: graph.photoFileId, deletedAt: null },
    });

    softDeletePersonGraph(db, graph, now);
    const after = handler.snapshot(db, userId, graph.personId);
    expect(after).not.toEqual(before);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'person_delete',
      entityId: graph.personId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(people).where(eq(people.id, graph.personId)).get()).toMatchObject({
      deletedAt: null,
      name: 'Helena Prado',
      pageId: graph.notePageId,
      photoFileId: graph.photoFileId,
    });
    expect(
      db.select().from(personEmails).where(eq(personEmails.id, graph.emailId)).get(),
    ).toMatchObject({ deletedAt: null, address: 'helena@example.com' });
    expect(
      db.select().from(personPhones).where(eq(personPhones.id, graph.phoneId)).get(),
    ).toMatchObject({ deletedAt: null, numberKey: '11987654321' });
    expect(
      db.select().from(personLinks).where(eq(personLinks.id, graph.personLinkId)).get(),
    ).toMatchObject({ deletedAt: null, label: 'Instagram' });
    expect(
      db.select().from(personDates).where(eq(personDates.id, graph.dateId)).get(),
    ).toMatchObject({ deletedAt: null, label: 'Casamento', yearly: true });
    expect(
      db.select().from(personCircles).where(eq(personCircles.id, graph.personCircleId)).get(),
    ).toMatchObject({ deletedAt: null, circleId: graph.circleId });
    expect(
      db
        .select()
        .from(personInteractions)
        .where(eq(personInteractions.id, graph.interactionId))
        .get(),
    ).toMatchObject({ deletedAt: null, kind: 'call' });
    expect(
      db.select().from(eventPeople).where(eq(eventPeople.id, graph.eventPersonId)).get(),
    ).toMatchObject({ deletedAt: null, eventId: graph.eventId });
    expect(
      db.select().from(taskPeople).where(eq(taskPeople.id, graph.taskPersonId)).get(),
    ).toMatchObject({ deletedAt: null, taskId: graph.taskId });
    expect(db.select().from(links).where(eq(links.id, graph.mentionLinkId)).get()).toMatchObject({
      deletedAt: null,
      relation: 'mentions',
      targetId: graph.personId,
    });
    expect(db.select().from(taggings).where(eq(taggings.id, graph.taggingId)).get()).toMatchObject({
      deletedAt: null,
      tagId: graph.tagId,
    });
    expect(db.select().from(files).where(eq(files.id, graph.photoFileId)).get()).toMatchObject({
      deletedAt: null,
    });

    handle.close();
  });

  it('`person_import_batch` desfaz o lote, as pessoas e os filhos', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const stamps = { userId, createdAt: now, updatedAt: now };
    const batchId = newId();
    const firstId = newId();
    const secondId = newId();
    const firstEmailId = newId();
    const secondEmailId = newId();
    db.insert(personImportBatches)
      .values({
        ...stamps,
        id: batchId,
        fileName: 'contatos.vcf',
        contactCount: 2,
        importedCount: 2,
        duplicateCount: 0,
        skippedCount: 0,
      })
      .run();
    db.insert(people)
      .values([
        {
          ...stamps,
          id: firstId,
          name: 'Helena Prado',
          nameKey: 'helena prado',
          importBatchId: batchId,
          revision: 1,
        },
        {
          ...stamps,
          id: secondId,
          name: 'Tomás Lima',
          nameKey: 'tomas lima',
          importBatchId: batchId,
          revision: 1,
        },
      ])
      .run();
    db.insert(personEmails)
      .values([
        {
          ...stamps,
          id: firstEmailId,
          personId: firstId,
          label: 'Pessoal',
          address: 'helena@example.com',
          addressKey: 'helena@example.com',
          revision: 1,
        },
        {
          ...stamps,
          id: secondEmailId,
          personId: secondId,
          label: 'Trabalho',
          address: 'tomas@example.com',
          addressKey: 'tomas@example.com',
          revision: 1,
        },
      ])
      .run();
    const handler = handlerFor('person_import_batch');
    const before = handler.snapshot(db, userId, batchId);
    expect(before).toMatchObject({
      batch: { id: batchId, fileName: 'contatos.vcf', deletedAt: null },
      people: [{ id: firstId }, { id: secondId }],
    });

    db.update(people)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(people.importBatchId, batchId))
      .run();
    db.update(personEmails)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(personEmails.personId, firstId), eq(personEmails.id, firstEmailId)))
      .run();
    db.update(personImportBatches)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(personImportBatches.id, batchId))
      .run();
    const after = handler.snapshot(db, userId, batchId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'person_import_batch',
      entityId: batchId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(personImportBatches).where(eq(personImportBatches.id, batchId)).get(),
    ).toMatchObject({ deletedAt: null, fileName: 'contatos.vcf' });
    expect(
      db
        .select()
        .from(people)
        .where(and(eq(people.importBatchId, batchId), isNull(people.deletedAt)))
        .all(),
    ).toHaveLength(2);
    expect(
      db.select().from(personEmails).where(eq(personEmails.id, firstEmailId)).get(),
    ).toMatchObject({ deletedAt: null, address: 'helena@example.com' });

    handle.close();
  });

  it('`person_photo` devolve o arquivo antigo e o vínculo', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const calendar = env.vault.services.calendars.list(env.ctx).items[0];
    if (calendar === undefined) {
      throw new Error('Calendário padrão ausente.');
    }
    const graph = seedPersonGraph(db, { userId, now, calendarId: calendar.id });
    const newFileId = newId();
    const handler = handlerFor('person_photo');
    const before = handler.snapshot(db, userId, graph.personId);
    expect(before).toMatchObject({
      person: { photoFileId: graph.photoFileId },
      photo: { id: graph.photoFileId, deletedAt: null },
    });

    db.insert(files)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: newFileId,
        storageKey: `photos/${newFileId}`,
        sha256: 'b'.repeat(64),
        mime: 'image/webp',
        size: 2_048,
        originalName: 'helena-nova.webp',
      })
      .run();
    db.update(files)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(files.id, graph.photoFileId))
      .run();
    db.update(people)
      .set({ photoFileId: newFileId, revision: 2, updatedAt: now })
      .where(eq(people.id, graph.personId))
      .run();
    const after = handler.snapshot(db, userId, graph.personId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'person_photo',
      entityId: graph.personId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(people).where(eq(people.id, graph.personId)).get()).toMatchObject({
      photoFileId: graph.photoFileId,
      revision: 1,
    });
    expect(db.select().from(files).where(eq(files.id, graph.photoFileId)).get()).toMatchObject({
      deletedAt: null,
    });
    expect(db.select().from(files).where(eq(files.id, newFileId)).get()).toMatchObject({
      deletedAt: now,
    });

    handle.close();
  });

  it('`circle_delete` devolve as associações sem apagar a pessoa', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const calendar = env.vault.services.calendars.list(env.ctx).items[0];
    if (calendar === undefined) {
      throw new Error('Calendário padrão ausente.');
    }
    const graph = seedPersonGraph(db, { userId, now, calendarId: calendar.id });
    const handler = handlerFor('circle_delete');
    const before = handler.snapshot(db, userId, graph.circleId);
    expect(before).toMatchObject({
      circle: { id: graph.circleId, name: 'Vizinhança', deletedAt: null },
      associations: [{ id: graph.personCircleId, personId: graph.personId, deletedAt: null }],
    });

    db.update(personCircles)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(personCircles.circleId, graph.circleId))
      .run();
    db.update(circles)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(circles.id, graph.circleId))
      .run();
    const after = handler.snapshot(db, userId, graph.circleId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'circle_delete',
      entityId: graph.circleId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(circles).where(eq(circles.id, graph.circleId)).get()).toMatchObject({
      deletedAt: null,
      name: 'Vizinhança',
    });
    expect(
      db.select().from(personCircles).where(eq(personCircles.id, graph.personCircleId)).get(),
    ).toMatchObject({ deletedAt: null, circleId: graph.circleId, personId: graph.personId });
    expect(db.select().from(people).where(eq(people.id, graph.personId)).get()).toMatchObject({
      deletedAt: null,
      name: 'Helena Prado',
    });

    handle.close();
  });

  it('`person_link`, `event_person` e `task_person` são desfazíveis pelo registro genérico', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const calendar = env.vault.services.calendars.list(env.ctx).items[0];
    if (calendar === undefined) {
      throw new Error('Calendário padrão ausente.');
    }
    const graph = seedPersonGraph(db, { userId, now, calendarId: calendar.id });
    const registry = createRegistry();
    const cases = [
      ['person_link', personLinks, graph.personLinkId],
      ['event_person', eventPeople, graph.eventPersonId],
      ['task_person', taskPeople, graph.taskPersonId],
    ] as const;

    for (const [type, table, id] of cases) {
      const definition = registry.get(type);
      const before = registry.snapshot(db, definition, userId, id);
      expect(before).toMatchObject({ id, deletedAt: null });
      db.update(table).set({ deletedAt: now, updatedAt: now }).where(eq(table.id, id)).run();
      const after = registry.snapshot(db, definition, userId, id);
      const activityId = recordEntry(db, {
        userId,
        now,
        action: 'delete',
        entityType: type,
        entityId: id,
        before,
        after,
      });
      env.vault.services.activity.undo(env.ctx, activityId);
      expect(db.select().from(table).where(eq(table.id, id)).get()).toMatchObject({
        deletedAt: null,
      });
    }

    handle.close();
  });

  it('`taggings` da pessoa é desfazível pelo serviço de tags', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const calendar = env.vault.services.calendars.list(env.ctx).items[0];
    if (calendar === undefined) {
      throw new Error('Calendário padrão ausente.');
    }
    const graph = seedPersonGraph(db, { userId, now, calendarId: calendar.id });
    const { services } = env.vault;

    services.tags.setTaggings(env.ctx, {
      entityType: 'person',
      entityId: graph.personId,
      tagIds: [],
    });
    const entry = services.activity.list(env.ctx, {
      limit: 20,
      entityType: 'tagging',
      entityId: graph.personId,
    }).items[0];
    expect(entry).toMatchObject({ undoable: true, action: 'update' });
    expect(
      services.tags.listTaggings(env.ctx, { entityType: 'person', entityId: graph.personId })
        .tagIds,
    ).toEqual([]);

    if (entry === undefined) {
      throw new Error('Atividade das tags ausente.');
    }
    services.activity.undo(env.ctx, entry.id);

    expect(
      services.tags.listTaggings(env.ctx, { entityType: 'person', entityId: graph.personId })
        .tagIds,
    ).toEqual([graph.tagId]);

    handle.close();
  });

  it('desfazer pessoa com a nota já ligada a outra pessoa ou a uma cúpula responde 409', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const calendar = env.vault.services.calendars.list(env.ctx).items[0];
    if (calendar === undefined) {
      throw new Error('Calendário padrão ausente.');
    }
    const graph = seedPersonGraph(db, { userId, now, calendarId: calendar.id });
    const handler = handlerFor('person_delete');
    const before = handler.snapshot(db, userId, graph.personId);
    softDeletePersonGraph(db, graph, now);
    const after = handler.snapshot(db, userId, graph.personId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'person_delete',
      entityId: graph.personId,
      before,
      after,
    });

    const cupolaId = newId();
    db.insert(cupolas)
      .values({ userId, createdAt: now, updatedAt: now, id: cupolaId, name: 'Casa', revision: 1 })
      .run();
    db.update(pages).set({ cupolaId }).where(eq(pages.id, graph.notePageId)).run();
    expect(() => env.vault.services.activity.undo(env.ctx, activityId)).toThrow(ConflictError);

    db.update(pages).set({ cupolaId: null }).where(eq(pages.id, graph.notePageId)).run();
    db.insert(people)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: newId(),
        name: 'Tomás Lima',
        nameKey: 'tomas lima',
        pageId: graph.notePageId,
        revision: 1,
      })
      .run();
    expect(() => env.vault.services.activity.undo(env.ctx, activityId)).toThrow(ConflictError);

    expect(db.select().from(people).where(eq(people.id, graph.personId)).get()).toMatchObject({
      deletedAt: now,
      pageId: null,
    });
    expect(
      db.select().from(personEmails).where(eq(personEmails.id, graph.emailId)).get(),
    ).toMatchObject({ deletedAt: now });

    handle.close();
  });
});

describe('registro de entidades da fase 8 (contrato, seção 3.4)', () => {
  afterEach(() => {
    cleanup();
  });

  it('viagem é pesquisável pelo nome e pelas paradas, na ordem', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const stamps = { userId, createdAt: now, updatedAt: now };
    const tripId = newId();
    db.insert(travelTrips)
      .values({
        ...stamps,
        id: tripId,
        name: 'Lisboa e Porto 2027',
        status: 'planning',
        timeZone: 'Europe/Lisbon',
        startDay: '2027-03-03',
        endDay: '2027-03-09',
        position: 0,
        revision: 1,
      })
      .run();
    db.insert(travelStops)
      .values([
        {
          ...stamps,
          id: newId(),
          tripId,
          city: 'Lisboa',
          country: 'Portugal',
          startDay: '2027-03-03',
          endDay: '2027-03-06',
          position: 0,
          revision: 1,
        },
        {
          ...stamps,
          id: newId(),
          tripId,
          city: 'Porto',
          country: 'Portugal',
          startDay: '2027-03-06',
          endDay: '2027-03-09',
          position: 1,
          revision: 1,
        },
      ])
      .run();
    const doc = createRegistry().get('travel_trip').searchDoc;
    expect(doc).toBeTypeOf('function');
    if (doc === undefined) {
      return;
    }
    const row = db.select().from(travelTrips).where(eq(travelTrips.id, tripId)).get();
    if (row === undefined) {
      throw new Error('Viagem de teste ausente.');
    }
    expect(doc(row, db)).toEqual({
      title: 'Lisboa e Porto 2027',
      body: 'Lisboa\nPortugal\nPorto\nPortugal',
    });

    handle.close();
  });

  it('reserva é pesquisável pelo título, tipo, local, código e voo', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const stamps = { userId, createdAt: now, updatedAt: now };
    const tripId = newId();
    const reservationId = newId();
    db.insert(travelTrips)
      .values({
        ...stamps,
        id: tripId,
        name: 'Lisboa e Porto 2027',
        status: 'planning',
        timeZone: 'Europe/Lisbon',
        revision: 1,
      })
      .run();
    db.insert(travelReservations)
      .values({
        ...stamps,
        id: reservationId,
        tripId,
        type: 'flight',
        title: 'Voo de ida',
        startAt: now + 86_400_000,
        endAt: now + 90_000_000,
        timeZone: 'Europe/Lisbon',
        place: 'Aeroporto de Lisboa',
        confirmationCode: 'TP7Q2K',
        status: 'confirmed',
        airline: 'TAP Air Portugal',
        flightNumber: 'TP123',
        revision: 1,
      })
      .run();
    const doc = createRegistry().get('travel_reservation').searchDoc;
    expect(doc).toBeTypeOf('function');
    if (doc === undefined) {
      return;
    }
    const row = db
      .select()
      .from(travelReservations)
      .where(eq(travelReservations.id, reservationId))
      .get();
    if (row === undefined) {
      throw new Error('Reserva de teste ausente.');
    }
    expect(doc(row, db)).toEqual({
      title: 'Voo de ida',
      body: 'flight\nAeroporto de Lisboa\nTP7Q2K\nTAP Air Portugal\nTP123',
    });

    handle.close();
  });

  it('lugar é pesquisável pelo nome, cidade, país e nota', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const placeId = newId();
    db.insert(travelPlaces)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: placeId,
        name: 'Miradouro da Graça',
        city: 'Lisboa',
        country: 'Portugal',
        countryCode: 'PT',
        note: 'Vista do fim da tarde',
        kind: 'wish',
        revision: 1,
      })
      .run();
    const doc = createRegistry().get('travel_place').searchDoc;
    expect(doc).toBeTypeOf('function');
    if (doc === undefined) {
      return;
    }
    const row = db.select().from(travelPlaces).where(eq(travelPlaces.id, placeId)).get();
    if (row === undefined) {
      throw new Error('Lugar de teste ausente.');
    }
    expect(doc(row, db)).toEqual({
      title: 'Miradouro da Graça',
      body: 'Lisboa\nPortugal\nVista do fim da tarde',
    });

    handle.close();
  });

  it('declara os tipos de viagem sem repetição, com o vínculo e a busca da tabela 3.4', async () => {
    const registry = createRegistry();
    const expected = [
      ['travel_trip', travelTrips, true],
      ['travel_stop', travelStops, false],
      ['travel_itinerary_item', travelItineraryItems, false],
      ['travel_reservation', travelReservations, true],
      ['travel_budget', travelBudgets, false],
      ['travel_rate', travelRates, false],
      ['travel_checklist', travelChecklists, false],
      ['travel_checklist_item', travelChecklistItems, false],
      ['travel_checklist_template_item', travelChecklistTemplateItems, false],
      ['travel_place', travelPlaces, true],
      ['travel_companion', travelCompanions, false],
    ] as const;
    for (const [type, table, linkable] of expected) {
      const definition = registry.get(type);
      expect(definition.table).toBe(table);
      expect(definition.linkable).toBe(linkable);
      expect(definition.undoable).toBe(true);
    }
    expect(registry.findUndoHandler('travel_expense')).toBeDefined();
    expect(registry.findUndoHandler('travel_photo')).toBeDefined();
    expect(registry.findUndoHandler('travel_checklist_template')).toBeDefined();
    expect(new Set(registry.types()).size).toBe(registry.types().length);
    expect(registry.searchableTypes()).toEqual(
      expect.arrayContaining(['travel_trip', 'travel_reservation', 'travel_place']),
    );
    for (const type of [
      'travel_stop',
      'travel_itinerary_item',
      'travel_budget',
      'travel_rate',
      'travel_checklist',
      'travel_checklist_item',
      'travel_checklist_template_item',
      'travel_companion',
    ]) {
      expect(registry.get(type).searchDoc).toBeUndefined();
    }
    expect(() => {
      registry.register(registry.get('travel_trip'));
    }).toThrow(/registrado duas vezes/);

    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    expect(() => {
      registry.assertLinkable(handle.db, env.grant.userId, 'travel_place', newId());
    }).toThrow(NotFoundError);
    expect(() => {
      registry.assertLinkable(handle.db, env.grant.userId, 'travel_stop', newId());
    }).toThrow(ValidationError);
    handle.close();
  });

  it('`travel_trip_delete` tem retrato e restaura viagem, filhos, gasto, lançamento, foto e nota', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedTravelGraph(db, { userId, now });
    const handler = handlerFor('travel_trip_delete');

    const before = handler.snapshot(db, userId, graph.tripId);
    expect(before).toMatchObject({
      trip: {
        id: graph.tripId,
        name: 'Lisboa e Porto 2027',
        pageId: graph.pageId,
        coverFileId: graph.photoFileId,
        deletedAt: null,
      },
      stops: [{ id: graph.stopId }],
      itineraryItems: [{ id: graph.itemId }],
      reservations: [{ id: graph.reservationId }],
      expenses: [{ id: graph.expenseId, transactionId: graph.transactionId }],
      transactions: [{ id: graph.transactionId, deletedAt: null }],
      photos: [{ id: graph.photoId, fileId: graph.photoFileId }],
      files: [{ id: graph.photoFileId, deletedAt: null }],
      budgets: [{ id: graph.budgetId }],
      checklists: [{ id: graph.checklistId }],
      checklistItems: [{ id: graph.checklistItemId }],
      companions: [{ id: graph.companionId }],
      taggings: [{ id: graph.taggingId }],
    });

    softDeleteTravelGraph(db, graph, now);
    const after = handler.snapshot(db, userId, graph.tripId);
    expect(after).not.toEqual(before);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'travel_trip_delete',
      entityId: graph.tripId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(travelTrips).where(eq(travelTrips.id, graph.tripId)).get(),
    ).toMatchObject({
      deletedAt: null,
      pageId: graph.pageId,
      coverFileId: graph.photoFileId,
      defaultAccountId: graph.accountId,
    });
    for (const [table, id] of [
      [travelStops, graph.stopId],
      [travelItineraryItems, graph.itemId],
      [travelReservations, graph.reservationId],
      [travelExpenses, graph.expenseId],
      [financeTransactions, graph.transactionId],
      [travelPhotos, graph.photoId],
      [files, graph.photoFileId],
      [travelBudgets, graph.budgetId],
      [travelChecklists, graph.checklistId],
      [travelChecklistItems, graph.checklistItemId],
      [travelCompanions, graph.companionId],
      [taggings, graph.taggingId],
    ] as const) {
      expect(db.select().from(table).where(eq(table.id, id)).get()).toMatchObject({
        deletedAt: null,
      });
    }

    handle.close();
  });

  it('desfazer a exclusão da viagem responde 409 quando a nota já foi ligada a outra viagem', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedTravelGraph(db, { userId, now });
    const handler = handlerFor('travel_trip_delete');
    const before = handler.snapshot(db, userId, graph.tripId);
    softDeleteTravelGraph(db, graph, now);
    const after = handler.snapshot(db, userId, graph.tripId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'travel_trip_delete',
      entityId: graph.tripId,
      before,
      after,
    });
    db.insert(travelTrips)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: newId(),
        name: 'Porto 2028',
        pageId: graph.pageId,
        status: 'dream',
        timeZone: 'Europe/Lisbon',
        revision: 1,
      })
      .run();
    expect(() => env.vault.services.activity.undo(env.ctx, activityId)).toThrow(ConflictError);

    expect(
      db.select().from(travelTrips).where(eq(travelTrips.id, graph.tripId)).get(),
    ).toMatchObject({ deletedAt: now, pageId: null });
    expect(
      db.select().from(travelStops).where(eq(travelStops.id, graph.stopId)).get(),
    ).toMatchObject({ deletedAt: now });

    handle.close();
  });

  it('desfazer a exclusão da viagem devolve a cúpula e o pai da nota', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedTravelGraph(db, { userId, now });
    const cupolaId = newId();
    const parentId = newId();
    db.insert(cupolas)
      .values({ id: cupolaId, userId, createdAt: now, updatedAt: now, name: 'Casa' })
      .run();
    db.insert(pages)
      .values({
        id: parentId,
        userId,
        createdAt: now,
        updatedAt: now,
        title: 'Viagens',
        titleKey: 'viagens',
      })
      .run();
    db.update(pages).set({ cupolaId, parentId }).where(eq(pages.id, graph.pageId)).run();
    const handler = handlerFor('travel_trip_delete');

    const before = handler.snapshot(db, userId, graph.tripId);
    expect(before).toMatchObject({ page: { id: graph.pageId, cupolaId, parentId } });

    softDeleteTravelGraph(db, graph, now);
    db.update(pages)
      .set({ cupolaId: null, parentId: null, updatedAt: now })
      .where(eq(pages.id, graph.pageId))
      .run();
    const after = handler.snapshot(db, userId, graph.tripId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'travel_trip_delete',
      entityId: graph.tripId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(pages).where(eq(pages.id, graph.pageId)).get()).toMatchObject({
      deletedAt: null,
      cupolaId,
      parentId,
    });

    handle.close();
  });

  it('o retrato da exclusão da viagem traz os filhos criados por outro membro', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedTravelGraph(db, { userId, now });
    const memberId = otherUser(db, 'Editor', now);
    const editorItemId = newId();
    const editorChecklistId = newId();
    const editorChecklistItemId = newId();
    const editorCompanionId = newId();
    const stamps = { createdAt: now, updatedAt: now };
    db.insert(travelItineraryItems)
      .values({
        ...stamps,
        id: editorItemId,
        userId: memberId,
        tripId: graph.tripId,
        day: '2027-03-04',
        position: 1,
        title: 'Jantar',
        revision: 1,
      })
      .run();
    db.insert(travelChecklists)
      .values({
        ...stamps,
        id: editorChecklistId,
        userId: memberId,
        tripId: graph.tripId,
        name: 'Do editor',
        position: 1,
        checkedCount: 0,
        itemCount: 1,
        revision: 1,
      })
      .run();
    db.insert(travelChecklistItems)
      .values({
        ...stamps,
        id: editorChecklistItemId,
        userId: memberId,
        checklistId: editorChecklistId,
        title: 'Escova',
        checked: false,
        position: 0,
        revision: 1,
      })
      .run();
    db.insert(travelCompanions)
      .values({
        ...stamps,
        id: editorCompanionId,
        userId: memberId,
        tripId: graph.tripId,
        personId: graph.personId,
        revision: 1,
      })
      .run();
    const handler = handlerFor('travel_trip_delete');

    const before = handler.snapshot(db, userId, graph.tripId);
    expect(before).toMatchObject({
      itineraryItems: [{ id: graph.itemId }, { id: editorItemId }],
      checklists: [{ id: graph.checklistId }, { id: editorChecklistId }],
      checklistItems: [{ id: graph.checklistItemId }, { id: editorChecklistItemId }],
      companions: [{ id: graph.companionId }, { id: editorCompanionId }],
    });

    softDeleteTravelGraph(db, graph, now);
    db.update(travelChecklistItems)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(travelChecklistItems.checklistId, editorChecklistId))
      .run();
    const after = handler.snapshot(db, userId, graph.tripId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'travel_trip_delete',
      entityId: graph.tripId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    for (const [table, id] of [
      [travelItineraryItems, editorItemId],
      [travelChecklists, editorChecklistId],
      [travelChecklistItems, editorChecklistItemId],
      [travelCompanions, editorCompanionId],
    ] as const) {
      expect(db.select().from(table).where(eq(table.id, id)).get()).toMatchObject({
        deletedAt: null,
      });
    }
    expect(
      db.select().from(travelItineraryItems).where(eq(travelItineraryItems.id, editorItemId)).get(),
    ).toMatchObject({ userId: memberId });

    handle.close();
  });

  it('desfazer a exclusão da viagem devolve o anexo enviado à reserva', async () => {
    const env = await openVault();
    const ctx = env.ctx;
    const trip = env.vault.services.travelTrips.create(ctx, {
      name: 'Lisboa e Porto 2027',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const reservation = env.vault.services.travelReservations.create(ctx, trip.id, {
      type: 'flight',
      title: 'Voo de ida',
      startAt: Date.UTC(2027, 2, 3, 22, 40),
      endAt: Date.UTC(2027, 2, 4, 6, 0),
      timeZone: 'Europe/Lisbon',
    });
    const bytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1');
    const attachment = await env.vault.services.travelReservations.addFile(
      ctx,
      trip.id,
      reservation.id,
      bytes,
      'bilhete.pdf',
    );

    env.vault.services.travelTrips.remove(ctx, trip.id);
    const entry = env.vault.services.activity.list(ctx, {
      limit: 10,
      entityType: 'travel_trip_delete',
      entityId: trip.id,
    }).items[0];
    env.vault.services.activity.undo(ctx, entry?.id ?? '');

    const restored = env.vault.services.travelReservations.get(ctx, trip.id, reservation.id);
    expect(restored.files.map((file) => file.id)).toEqual([attachment.id]);
    const content = await env.vault.services.files.getContent(ctx, attachment.id);
    expect(content.bytes.equals(bytes)).toBe(true);
    expect(content.mime).toBe('application/pdf');
  });

  it('desfazer a exclusão da viagem religa o lugar visitado ao item do roteiro', async () => {
    const env = await openVault();
    const ctx = env.ctx;
    const trip = env.vault.services.travelTrips.create(ctx, {
      name: 'Lisboa e Porto 2027',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const item = env.vault.services.travelItinerary.create(ctx, trip.id, {
      day: '2027-03-04',
      title: 'Alfama a pé',
    });
    const place = env.vault.services.travelPlaces.create(ctx, {
      name: 'Miradouro da Graça',
      city: 'Lisboa',
      country: 'Portugal',
      kind: 'visited',
      visitedDay: '2027-03-04',
      itineraryItemId: item.id,
    });

    env.vault.services.travelTrips.remove(ctx, trip.id);
    const unlinked = env.vault.services.travelPlaces
      .visited(ctx)
      .items.find((entry) => entry.id === place.id);
    expect(unlinked?.tripId).toBeNull();
    expect(unlinked?.itineraryItemId).toBeNull();
    const activity = env.vault.services.activity.list(ctx, {
      limit: 10,
      entityType: 'travel_trip_delete',
      entityId: trip.id,
    }).items[0];
    env.vault.services.activity.undo(ctx, activity?.id ?? '');

    const restored = env.vault.services.travelPlaces
      .visited(ctx)
      .items.find((entry) => entry.id === place.id);
    expect(restored?.tripId).toBe(trip.id);
    expect(restored?.itineraryItemId).toBe(item.id);
  });

  it('desfazer a exclusão responde 409 quando o lugar já foi ligado a outra viagem', async () => {
    const env = await openVault();
    const ctx = env.ctx;
    const first = env.vault.services.travelTrips.create(ctx, {
      name: 'Lisboa e Porto 2027',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const item = env.vault.services.travelItinerary.create(ctx, first.id, {
      day: '2027-03-04',
      title: 'Alfama a pé',
    });
    const place = env.vault.services.travelPlaces.create(ctx, {
      name: 'Miradouro da Graça',
      city: 'Lisboa',
      country: 'Portugal',
      kind: 'visited',
      visitedDay: '2027-03-04',
      itineraryItemId: item.id,
    });
    const second = env.vault.services.travelTrips.create(ctx, {
      name: 'Porto 2028',
      startDay: '2028-04-01',
      endDay: '2028-04-05',
    });

    env.vault.services.travelTrips.remove(ctx, first.id);
    env.vault.services.travelPlaces.visit(ctx, place.id, {
      day: '2028-04-02',
      tripId: second.id,
    });
    const activity = env.vault.services.activity.list(ctx, {
      limit: 10,
      entityType: 'travel_trip_delete',
      entityId: first.id,
    }).items[0];

    expect(() => env.vault.services.activity.undo(ctx, activity?.id ?? '')).toThrow(ConflictError);
    const linked = env.vault.services.travelPlaces
      .visited(ctx)
      .items.find((entry) => entry.id === place.id);
    expect(linked?.tripId).toBe(second.id);
    expect(() => env.vault.services.travelTrips.get(ctx, first.id)).toThrow(NotFoundError);
  });

  it('desfazer a exclusão devolve o anexo enviado por outro membro da cúpula', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const ctx = env.ctx;
    const cupola = env.vault.services.cupolas.create(ctx, { name: 'Casa' });
    const memberId = otherUser(handle.db, 'Helena Prado', env.clock.now());
    env.vault.services.cupolas.addMember(ctx, cupola.id, memberId, 'editor');
    const member = env.vault.ctx({ userId: memberId }, 'req-member');
    const trip = env.vault.services.travelTrips.create(ctx, {
      name: 'Lisboa e Porto 2027',
      cupolaId: cupola.id,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const reservation = env.vault.services.travelReservations.create(member, trip.id, {
      type: 'stay',
      title: 'Hotel em Lisboa',
      startAt: Date.UTC(2027, 2, 3, 15, 0),
      endAt: Date.UTC(2027, 2, 6, 11, 0),
      timeZone: 'Europe/Lisbon',
    });
    const bytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1');
    const attachment = await env.vault.services.travelReservations.addFile(
      member,
      trip.id,
      reservation.id,
      bytes,
      'voucher.pdf',
    );

    env.vault.services.travelTrips.remove(ctx, trip.id);
    const activity = env.vault.services.activity.list(ctx, {
      limit: 10,
      entityType: 'travel_trip_delete',
      entityId: trip.id,
    }).items[0];
    env.vault.services.activity.undo(ctx, activity?.id ?? '');

    const restored = env.vault.services.travelReservations.get(member, trip.id, reservation.id);
    expect(restored.files.map((file) => file.id)).toEqual([attachment.id]);
    const content = await env.vault.services.files.getContent(ctx, attachment.id);
    expect(content.bytes.equals(bytes)).toBe(true);

    handle.close();
  });

  it('o desfazer genérico ignora o ator e confere o papel atual na cúpula', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedTravelGraph(db, { userId, now });
    const editorId = otherUser(db, 'Editor', now);
    const cupolaId = newId();
    db.insert(cupolas)
      .values({ id: cupolaId, userId, createdAt: now, updatedAt: now, name: 'Casa' })
      .run();
    db.insert(cupolaMembers)
      .values({
        id: newId(),
        userId: editorId,
        createdAt: now,
        updatedAt: now,
        cupolaId,
        role: 'editor',
      })
      .run();
    db.update(travelTrips).set({ cupolaId }).where(eq(travelTrips.id, graph.tripId)).run();
    const registry = createRegistry();
    const ctx = env.vault.ctx({ userId: editorId }, 'req-editor');

    expect(
      registry.snapshot(db, registry.get('travel_trip'), editorId, graph.tripId),
    ).toMatchObject({ id: graph.tripId, name: 'Lisboa e Porto 2027' });

    const tripBefore = registry.snapshot(db, registry.get('travel_trip'), userId, graph.tripId);
    db.update(travelTrips)
      .set({ name: 'Depois', revision: 2, updatedAt: now })
      .where(eq(travelTrips.id, graph.tripId))
      .run();
    const tripAfter = registry.snapshot(db, registry.get('travel_trip'), userId, graph.tripId);
    const tripActivity = recordEntry(db, {
      userId: editorId,
      now,
      action: 'update',
      entityType: 'travel_trip',
      entityId: graph.tripId,
      before: tripBefore,
      after: tripAfter,
    });
    env.vault.services.activity.undo(ctx, tripActivity);
    expect(
      db.select().from(travelTrips).where(eq(travelTrips.id, graph.tripId)).get(),
    ).toMatchObject({ name: 'Lisboa e Porto 2027' });

    const budgetBefore = registry.snapshot(
      db,
      registry.get('travel_budget'),
      userId,
      graph.budgetId,
    );
    db.update(travelBudgets)
      .set({ plannedCents: 300_000, revision: 2, updatedAt: now })
      .where(eq(travelBudgets.id, graph.budgetId))
      .run();
    const budgetAfter = registry.snapshot(
      db,
      registry.get('travel_budget'),
      userId,
      graph.budgetId,
    );
    const budgetActivity = recordEntry(db, {
      userId: editorId,
      now,
      action: 'update',
      entityType: 'travel_budget',
      entityId: graph.budgetId,
      before: budgetBefore,
      after: budgetAfter,
    });
    env.vault.services.activity.undo(ctx, budgetActivity);
    expect(
      db.select().from(travelBudgets).where(eq(travelBudgets.id, graph.budgetId)).get(),
    ).toMatchObject({ plannedCents: 120_000 });

    const lateBefore = registry.snapshot(db, registry.get('travel_trip'), userId, graph.tripId);
    db.update(travelTrips)
      .set({ name: 'Depois de novo', revision: 3, updatedAt: now })
      .where(eq(travelTrips.id, graph.tripId))
      .run();
    const lateAfter = registry.snapshot(db, registry.get('travel_trip'), userId, graph.tripId);
    const lateActivity = recordEntry(db, {
      userId: editorId,
      now,
      action: 'update',
      entityType: 'travel_trip',
      entityId: graph.tripId,
      before: lateBefore,
      after: lateAfter,
    });
    db.update(cupolaMembers)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, editorId)))
      .run();
    expect(() => env.vault.services.activity.undo(ctx, lateActivity)).toThrow(ConflictError);
    expect(
      db.select().from(travelTrips).where(eq(travelTrips.id, graph.tripId)).get(),
    ).toMatchObject({ name: 'Depois de novo' });

    handle.close();
  });

  it('`travel_cover` e `travel_reservation_file` conferem o papel atual e o destino', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedTravelGraph(db, { userId, now });
    const editorId = otherUser(db, 'Editor', now);
    const cupolaId = newId();
    const fileId = newId();
    const attachmentId = newId();
    db.insert(cupolas)
      .values({ id: cupolaId, userId, createdAt: now, updatedAt: now, name: 'Casa' })
      .run();
    db.insert(cupolaMembers)
      .values({
        id: newId(),
        userId: editorId,
        createdAt: now,
        updatedAt: now,
        cupolaId,
        role: 'editor',
      })
      .run();
    db.update(travelTrips).set({ cupolaId }).where(eq(travelTrips.id, graph.tripId)).run();
    db.insert(files)
      .values({
        id: fileId,
        userId,
        createdAt: now,
        updatedAt: now,
        storageKey: fileId,
        sha256: 'd'.repeat(64),
        mime: 'application/pdf',
        size: 2_048,
        originalName: 'bilhete.pdf',
      })
      .run();
    db.insert(attachments)
      .values({
        id: attachmentId,
        userId,
        createdAt: now,
        updatedAt: now,
        fileId,
        entityType: 'travel_reservation',
        entityId: graph.reservationId,
        position: 0,
      })
      .run();

    const cover = { tripId: graph.tripId, coverFileId: graph.photoFileId };
    expect(() => {
      assertUndoDestination(db, editorId, 'travel_cover', graph.tripId, cover);
    }).not.toThrow();
    expect(() => {
      assertUndoDestination(db, editorId, 'travel_cover', graph.tripId, {
        tripId: graph.tripId,
        coverFileId: newId(),
      });
    }).toThrow(ConflictError);

    const fileRow = db.select().from(files).where(eq(files.id, fileId)).get() ?? null;
    const attachmentRow =
      db.select().from(attachments).where(eq(attachments.id, attachmentId)).get() ?? null;
    const fileSnapshot = { file: fileRow, attachments: [attachmentRow] } as unknown as JsonObject;
    expect(() => {
      assertUndoDestination(db, editorId, 'travel_reservation_file', fileId, fileSnapshot);
    }).not.toThrow();

    db.update(cupolaMembers)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, editorId)))
      .run();
    expect(() => {
      assertUndoDestination(db, editorId, 'travel_cover', graph.tripId, cover);
    }).toThrow(ConflictError);
    expect(() => {
      assertUndoDestination(db, editorId, 'travel_reservation_file', fileId, fileSnapshot);
    }).toThrow(ConflictError);

    handle.close();
  });

  it('`travel_expense_undo` devolve o gasto e o lançamento', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedTravelGraph(db, { userId, now });
    const handler = handlerFor('travel_expense_delete');

    const before = handler.snapshot(db, userId, graph.expenseId);
    expect(before).toMatchObject({
      expense: { id: graph.expenseId, deletedAt: null, brlCents: 257_040 },
      transaction: { id: graph.transactionId, deletedAt: null, amountCents: 257_040 },
    });

    db.update(travelExpenses)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(travelExpenses.id, graph.expenseId))
      .run();
    db.update(financeTransactions)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(financeTransactions.id, graph.transactionId))
      .run();
    const after = handler.snapshot(db, userId, graph.expenseId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'travel_expense_delete',
      entityId: graph.expenseId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(travelExpenses).where(eq(travelExpenses.id, graph.expenseId)).get(),
    ).toMatchObject({ deletedAt: null, brlCents: 257_040, transactionId: graph.transactionId });
    expect(
      db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.id, graph.transactionId))
        .get(),
    ).toMatchObject({ deletedAt: null, amountCents: 257_040, travelExpenseId: graph.expenseId });

    handle.close();
  });

  it('`travel_photo` devolve o arquivo, a foto e a capa da viagem', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedTravelGraph(db, { userId, now });
    const handler = handlerFor('travel_photo');

    const before = handler.snapshot(db, userId, graph.photoId);
    expect(before).toMatchObject({
      photo: { id: graph.photoId, fileId: graph.photoFileId, deletedAt: null },
      file: { id: graph.photoFileId, deletedAt: null },
      cover: { tripId: graph.tripId, coverFileId: graph.photoFileId },
    });

    db.update(travelPhotos)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(travelPhotos.id, graph.photoId))
      .run();
    db.update(files)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(files.id, graph.photoFileId))
      .run();
    db.update(travelTrips)
      .set({ coverFileId: null, updatedAt: now })
      .where(eq(travelTrips.id, graph.tripId))
      .run();
    const after = handler.snapshot(db, userId, graph.photoId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'travel_photo',
      entityId: graph.photoId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(travelPhotos).where(eq(travelPhotos.id, graph.photoId)).get(),
    ).toMatchObject({ deletedAt: null, fileId: graph.photoFileId });
    expect(db.select().from(files).where(eq(files.id, graph.photoFileId)).get()).toMatchObject({
      deletedAt: null,
    });
    expect(
      db.select().from(travelTrips).where(eq(travelTrips.id, graph.tripId)).get(),
    ).toMatchObject({ coverFileId: graph.photoFileId });

    handle.close();
  });

  it('`travel_checklist_apply` desfaz a checklist e os itens copiados do modelo', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedTravelGraph(db, { userId, now });
    const checklistId = newId();
    const firstItemId = newId();
    const secondItemId = newId();
    const stamps = { userId, createdAt: now, updatedAt: now };
    const handler = handlerFor('travel_checklist_apply');

    const before = handler.snapshot(db, userId, checklistId);
    expect(before).toEqual({ checklist: null, items: [] });

    db.insert(travelChecklists)
      .values({
        ...stamps,
        id: checklistId,
        tripId: graph.tripId,
        name: 'Antes de sair',
        position: 1,
        checkedCount: 0,
        itemCount: 2,
        revision: 1,
      })
      .run();
    db.insert(travelChecklistItems)
      .values([
        {
          ...stamps,
          id: firstItemId,
          checklistId,
          title: 'Reservas conferidas',
          checked: false,
          position: 0,
          revision: 1,
        },
        {
          ...stamps,
          id: secondItemId,
          checklistId,
          title: 'Check-in feito',
          checked: false,
          position: 1,
          revision: 1,
        },
      ])
      .run();
    const after = handler.snapshot(db, userId, checklistId);
    expect(after).toMatchObject({
      checklist: { id: checklistId, itemCount: 2, deletedAt: null },
      items: [{ id: firstItemId }, { id: secondItemId }],
    });
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'create',
      entityType: 'travel_checklist_apply',
      entityId: checklistId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(travelChecklists).where(eq(travelChecklists.id, checklistId)).get(),
    ).toMatchObject({ deletedAt: now });
    expect(
      db
        .select()
        .from(travelChecklistItems)
        .where(eq(travelChecklistItems.checklistId, checklistId))
        .all(),
    ).toEqual([
      expect.objectContaining({ id: firstItemId, deletedAt: now }),
      expect.objectContaining({ id: secondItemId, deletedAt: now }),
    ]);
    expect(
      db.select().from(travelChecklists).where(eq(travelChecklists.id, graph.checklistId)).get(),
    ).toMatchObject({ deletedAt: null });

    handle.close();
  });

  it('`travel_itinerary_move` guarda as ordens antiga e nova e restaura o dia e a posição', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedTravelGraph(db, { userId, now });
    const secondItemId = newId();
    const thirdItemId = newId();
    const stamps = { userId, createdAt: now, updatedAt: now };
    db.insert(travelItineraryItems)
      .values([
        {
          ...stamps,
          id: secondItemId,
          tripId: graph.tripId,
          day: '2027-03-04',
          position: 1,
          title: 'Almoço no Mercado',
          revision: 1,
        },
        {
          ...stamps,
          id: thirdItemId,
          tripId: graph.tripId,
          day: '2027-03-05',
          position: 0,
          title: 'Livraria Lello',
          revision: 1,
        },
      ])
      .run();
    const handler = handlerFor('travel_itinerary_move');

    const before = handler.snapshot(db, userId, thirdItemId);
    expect(before).toEqual({
      itemId: thirdItemId,
      tripId: graph.tripId,
      items: [
        { id: graph.itemId, day: '2027-03-04', position: 0 },
        { id: secondItemId, day: '2027-03-04', position: 1 },
        { id: thirdItemId, day: '2027-03-05', position: 0 },
      ],
    });

    db.update(travelItineraryItems)
      .set({ day: '2027-03-04', position: 1, revision: 2, updatedAt: now })
      .where(eq(travelItineraryItems.id, thirdItemId))
      .run();
    db.update(travelItineraryItems)
      .set({ position: 2, revision: 2, updatedAt: now })
      .where(eq(travelItineraryItems.id, secondItemId))
      .run();
    const after = handler.snapshot(db, userId, thirdItemId);
    expect(after).toEqual({
      itemId: thirdItemId,
      tripId: graph.tripId,
      items: [
        { id: graph.itemId, day: '2027-03-04', position: 0 },
        { id: thirdItemId, day: '2027-03-04', position: 1 },
        { id: secondItemId, day: '2027-03-04', position: 2 },
      ],
    });
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'travel_itinerary_move',
      entityId: thirdItemId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(travelItineraryItems).where(eq(travelItineraryItems.id, thirdItemId)).get(),
    ).toMatchObject({ day: '2027-03-05', position: 0 });
    expect(
      db.select().from(travelItineraryItems).where(eq(travelItineraryItems.id, secondItemId)).get(),
    ).toMatchObject({ day: '2027-03-04', position: 1 });

    handle.close();
  });
});

describe('registro de entidades da fase 9 (contrato, seção 3.4)', () => {
  afterEach(() => {
    cleanup();
  });

  it('sonho é pesquisável pelo título, pela frase, pelas tags e pelo horizonte', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const graph = seedDreamGraph(db, { userId: env.grant.userId, now: env.clock.now() });
    const doc = createRegistry().get('dream').searchDoc;
    expect(doc).toBeTypeOf('function');
    if (doc === undefined) {
      return;
    }
    const row = db.select().from(dreams).where(eq(dreams.id, graph.dreamId)).get();
    if (row === undefined) {
      throw new Error('Sonho de teste ausente.');
    }
    expect(doc(row, db)).toEqual({
      title: 'Casa de pedra',
      body: 'Com um fogão a lenha\nFamília\nViagem\n2027',
    });

    handle.close();
  });

  it('sonho "algum dia" e com data entram na busca pelo horizonte em texto', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const stamps = { userId, createdAt: now, updatedAt: now };
    const somedayId = newId();
    const dateId = newId();
    db.insert(dreams)
      .values([
        {
          ...stamps,
          id: somedayId,
          title: 'Aprender a velejar',
          horizonKind: 'someday',
          revision: 1,
        },
        {
          ...stamps,
          id: dateId,
          title: 'Ver a aurora',
          horizonKind: 'date',
          horizonDay: '2027-03-15',
          revision: 1,
        },
      ])
      .run();
    const doc = createRegistry().get('dream').searchDoc;
    if (doc === undefined) {
      throw new Error('Documento de busca do sonho ausente.');
    }
    const someday = db.select().from(dreams).where(eq(dreams.id, somedayId)).get();
    const date = db.select().from(dreams).where(eq(dreams.id, dateId)).get();
    if (someday === undefined || date === undefined) {
      throw new Error('Sonho de teste ausente.');
    }
    expect(doc(someday, db)).toEqual({ title: 'Aprender a velejar', body: 'Algum dia' });
    expect(doc(date, db)).toEqual({ title: 'Ver a aurora', body: '2027-03-15' });

    handle.close();
  });

  it('quadro é pesquisável pelo nome', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const graph = seedDreamGraph(db, { userId: env.grant.userId, now: env.clock.now() });
    const doc = createRegistry().get('dream_board').searchDoc;
    expect(doc).toBeTypeOf('function');
    if (doc === undefined) {
      return;
    }
    const row = db.select().from(dreamBoards).where(eq(dreamBoards.id, graph.boardId)).get();
    if (row === undefined) {
      throw new Error('Quadro de teste ausente.');
    }
    expect(doc(row, db)).toEqual({ title: 'Meu quadro', body: '' });

    handle.close();
  });

  it('declara os quatro tipos sem repetição, com o vínculo e o desfazer da tabela 3.4', () => {
    const registry = createRegistry();
    const expected = [
      ['dream', dreams, true],
      ['dream_board', dreamBoards, false],
      ['dream_board_item', dreamBoardItems, false],
      ['dream_link', dreamLinks, false],
    ] as const;
    for (const [type, table, linkable] of expected) {
      const definition = registry.get(type);
      expect(definition.table).toBe(table);
      expect(definition.linkable).toBe(linkable);
      expect(definition.undoable).toBe(true);
    }
    expect(new Set(registry.types()).size).toBe(registry.types().length);
    expect(registry.searchableTypes()).toEqual(expect.arrayContaining(['dream', 'dream_board']));
    expect(registry.get('dream_board_item').searchDoc).toBeUndefined();
    expect(registry.get('dream_link').searchDoc).toBeUndefined();
  });

  it('`dream_delete` restaura os itens com a geometria, as ligações, as tags e as menções', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedDreamGraph(db, { userId, now });
    const handler = handlerFor('dream_delete');

    const before = handler.snapshot(db, userId, graph.dreamId);
    expect(before).toMatchObject({
      dream: { id: graph.dreamId, deletedAt: null, status: 'dreaming' },
      items: [{ id: graph.itemId, x: 120, y: -40, width: 300, height: 240, rotation: -8, z: 3 }],
      links: [{ id: graph.linkId, targetId: graph.goalId }],
      mentions: [{ id: graph.mentionId, relation: 'mentions' }],
    });
    expect(before?.taggings).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: graph.taggingId })]),
    );

    softDeleteDreamGraph(db, graph, now);
    const after = handler.snapshot(db, userId, graph.dreamId);
    expect(after?.items).toEqual([]);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'dream_delete',
      entityId: graph.dreamId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(dreams).where(eq(dreams.id, graph.dreamId)).get()).toMatchObject({
      deletedAt: null,
      status: 'dreaming',
    });
    expect(
      db.select().from(dreamBoardItems).where(eq(dreamBoardItems.id, graph.itemId)).get(),
    ).toMatchObject({
      deletedAt: null,
      x: 120,
      y: -40,
      width: 300,
      height: 240,
      rotation: -8,
      z: 3,
    });
    expect(db.select().from(dreamLinks).where(eq(dreamLinks.id, graph.linkId)).get()).toMatchObject(
      { deletedAt: null, targetId: graph.goalId },
    );
    expect(db.select().from(taggings).where(eq(taggings.id, graph.taggingId)).get()).toMatchObject({
      deletedAt: null,
    });
    expect(db.select().from(links).where(eq(links.id, graph.mentionId)).get()).toMatchObject({
      deletedAt: null,
    });

    handle.close();
  });

  it('`dream_board_delete` restaura o quadro, os itens e o principal anterior', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedDreamGraph(db, { userId, now });
    const otherBoardId = newId();
    db.insert(dreamBoards)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: otherBoardId,
        name: 'Sonhos da casa',
        isMain: false,
        background: 'lavender',
        layoutRevision: 1,
        position: 1,
        revision: 1,
      })
      .run();
    const handler = handlerFor('dream_board_delete');

    const before = handler.snapshot(db, userId, graph.boardId);
    expect(before).toMatchObject({
      board: { id: graph.boardId, isMain: true, deletedAt: null },
      main: { id: graph.boardId, isMain: true },
    });
    expect(before?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: graph.itemId }),
        expect.objectContaining({ id: graph.textItemId }),
      ]),
    );

    db.update(dreamBoards)
      .set({ deletedAt: now, updatedAt: now, isMain: false })
      .where(eq(dreamBoards.id, graph.boardId))
      .run();
    db.update(dreamBoardItems)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(dreamBoardItems.boardId, graph.boardId))
      .run();
    db.update(dreamBoards)
      .set({ isMain: true, updatedAt: now })
      .where(eq(dreamBoards.id, otherBoardId))
      .run();
    const after = handler.snapshot(db, userId, graph.boardId);
    expect(after?.main).toMatchObject({ id: otherBoardId, isMain: true });
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'dream_board_delete',
      entityId: graph.boardId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(dreamBoards).where(eq(dreamBoards.id, graph.boardId)).get(),
    ).toMatchObject({ deletedAt: null, isMain: true });
    expect(
      db.select().from(dreamBoards).where(eq(dreamBoards.id, otherBoardId)).get(),
    ).toMatchObject({ deletedAt: null, isMain: false });
    for (const id of [graph.itemId, graph.textItemId]) {
      expect(
        db.select().from(dreamBoardItems).where(eq(dreamBoardItems.id, id)).get(),
      ).toMatchObject({ deletedAt: null });
    }

    handle.close();
  });

  it('`dream_board_layout` restaura a geometria anterior dos itens tocados', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedDreamGraph(db, { userId, now });
    const handler = handlerFor('dream_board_layout');

    const before = handler.snapshot(db, userId, graph.boardId);
    expect(before).toMatchObject({ boardId: graph.boardId });
    expect(before?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: graph.itemId,
          x: 120,
          y: -40,
          width: 300,
          height: 240,
          rotation: -8,
          z: 3,
          revision: 1,
        }),
        expect.objectContaining({
          id: graph.textItemId,
          x: 0,
          y: 0,
          width: 400,
          height: 120,
          rotation: 0,
          z: 1,
        }),
      ]),
    );

    db.update(dreamBoardItems)
      .set({
        x: 640,
        y: 220,
        width: 320,
        height: 260,
        rotation: 12,
        z: 5,
        revision: 2,
        updatedAt: now,
      })
      .where(eq(dreamBoardItems.id, graph.itemId))
      .run();
    const after = handler.snapshot(db, userId, graph.boardId);
    expect(after).not.toEqual(before);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'dream_board_layout',
      entityId: graph.boardId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(dreamBoardItems).where(eq(dreamBoardItems.id, graph.itemId)).get(),
    ).toMatchObject({
      x: 120,
      y: -40,
      width: 300,
      height: 240,
      rotation: -8,
      z: 3,
      revision: 1,
    });
    expect(
      db.select().from(dreamBoardItems).where(eq(dreamBoardItems.id, graph.textItemId)).get(),
    ).toMatchObject({ x: 0, y: 0, width: 400, height: 120, rotation: 0, z: 1 });

    handle.close();
  });

  it('`dream_transform` desfaz o alvo e a ligação e devolve o status anterior', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const stamps = { userId, createdAt: now, updatedAt: now };
    const dreamId = seedDream(db, { userId, now });
    const handler = handlerFor('dream_transform');

    const before = handler.snapshot(db, userId, dreamId);
    expect(before).toMatchObject({
      dream: { id: dreamId, status: 'dreaming', revision: 2 },
      entries: [],
    });

    const goalId = newId();
    db.insert(goals)
      .values({
        ...stamps,
        id: goalId,
        title: 'Juntar a entrada',
        kind: 'numeric',
        startDay: '2026-11-25',
        position: 0,
        revision: 1,
      })
      .run();
    const linkId = newId();
    db.insert(dreamLinks)
      .values({ ...stamps, id: linkId, dreamId, targetType: 'goal', targetId: goalId, revision: 1 })
      .run();
    db.update(dreams)
      .set({ status: 'on_the_way', revision: 3, updatedAt: now })
      .where(eq(dreams.id, dreamId))
      .run();

    const after = handler.snapshot(db, userId, dreamId);
    expect(after).toMatchObject({
      dream: { status: 'on_the_way', revision: 3 },
      entries: [
        {
          link: { id: linkId, targetType: 'goal', targetId: goalId },
          targetType: 'goal',
          target: { id: goalId, deletedAt: null },
        },
      ],
    });
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'dream_transform',
      entityId: dreamId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(dreams).where(eq(dreams.id, dreamId)).get()).toMatchObject({
      status: 'dreaming',
      revision: 2,
    });
    expect(db.select().from(goals).where(eq(goals.id, goalId)).get()).toMatchObject({
      deletedAt: now,
    });
    expect(db.select().from(dreamLinks).where(eq(dreamLinks.id, linkId)).get()).toMatchObject({
      deletedAt: now,
    });

    handle.close();
  });

  it('`dream_transform` desfaz só a viagem e a ligação da transformação, preservando as anteriores', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedDreamGraph(db, { userId, now });
    const stamps = { userId, createdAt: now, updatedAt: now };
    const handler = handlerFor('dream_transform');
    const before = handler.snapshot(db, userId, graph.dreamId);

    const tripId = newId();
    db.insert(travelTrips)
      .values({
        ...stamps,
        id: tripId,
        name: 'Lisboa, Portugal',
        status: 'dream',
        timeZone: 'Europe/Lisbon',
        revision: 1,
      })
      .run();
    const linkId = newId();
    db.insert(dreamLinks)
      .values({
        ...stamps,
        id: linkId,
        dreamId: graph.dreamId,
        targetType: 'travel_trip',
        targetId: tripId,
        revision: 1,
      })
      .run();
    db.update(dreams)
      .set({ status: 'on_the_way', revision: 3, updatedAt: now })
      .where(eq(dreams.id, graph.dreamId))
      .run();
    const after = handler.snapshot(db, userId, graph.dreamId);
    expect(after?.entries).toHaveLength(2);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'dream_transform',
      entityId: graph.dreamId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(travelTrips).where(eq(travelTrips.id, tripId)).get()).toMatchObject({
      deletedAt: now,
    });
    expect(db.select().from(dreamLinks).where(eq(dreamLinks.id, linkId)).get()).toMatchObject({
      deletedAt: now,
    });
    expect(db.select().from(dreamLinks).where(eq(dreamLinks.id, graph.linkId)).get()).toMatchObject(
      {
        deletedAt: null,
      },
    );
    expect(db.select().from(goals).where(eq(goals.id, graph.goalId)).get()).toMatchObject({
      deletedAt: null,
    });
    expect(db.select().from(dreams).where(eq(dreams.id, graph.dreamId)).get()).toMatchObject({
      status: 'dreaming',
    });

    handle.close();
  });

  it('desfazer o desfazer de `dream_transform` devolve o alvo e a ligação', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const stamps = { userId, createdAt: now, updatedAt: now };
    const dreamId = seedDream(db, { userId, now });
    const handler = handlerFor('dream_transform');
    const before = handler.snapshot(db, userId, dreamId);

    const goalId = newId();
    db.insert(goals)
      .values({
        ...stamps,
        id: goalId,
        title: 'Juntar a entrada',
        kind: 'numeric',
        startDay: '2026-11-25',
        position: 0,
        revision: 1,
      })
      .run();
    const linkId = newId();
    db.insert(dreamLinks)
      .values({ ...stamps, id: linkId, dreamId, targetType: 'goal', targetId: goalId, revision: 1 })
      .run();
    db.update(dreams)
      .set({ status: 'on_the_way', revision: 3, updatedAt: now })
      .where(eq(dreams.id, dreamId))
      .run();
    const after = handler.snapshot(db, userId, dreamId);
    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'dream_transform',
      entityId: dreamId,
      before,
      after,
    });

    const undoEntry = env.vault.services.activity.undo(env.ctx, activityId);
    env.vault.services.activity.undo(env.ctx, undoEntry.id);

    expect(db.select().from(goals).where(eq(goals.id, goalId)).get()).toMatchObject({
      deletedAt: null,
      title: 'Juntar a entrada',
    });
    expect(db.select().from(dreamLinks).where(eq(dreamLinks.id, linkId)).get()).toMatchObject({
      deletedAt: null,
    });
    expect(db.select().from(dreams).where(eq(dreams.id, dreamId)).get()).toMatchObject({
      status: 'on_the_way',
      revision: 3,
    });

    handle.close();
  });

  it('o desfazer confere o papel na cúpula antes de restaurar sonho, quadro e layout', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const graph = seedDreamGraph(db, { userId, now });
    const personalDreamId = seedDream(db, { userId, now });
    const cupolaId = newId();
    db.insert(cupolas)
      .values({ id: cupolaId, userId, createdAt: now, updatedAt: now, name: 'Casa' })
      .run();
    const editorId = otherUser(db, 'Editor', now);
    const viewerId = otherUser(db, 'Leitor', now);
    db.insert(cupolaMembers)
      .values([
        { id: newId(), userId, createdAt: now, updatedAt: now, cupolaId, role: 'owner' },
        { id: newId(), userId: editorId, createdAt: now, updatedAt: now, cupolaId, role: 'editor' },
        { id: newId(), userId: viewerId, createdAt: now, updatedAt: now, cupolaId, role: 'viewer' },
      ])
      .run();
    db.update(dreams).set({ cupolaId }).where(eq(dreams.id, graph.dreamId)).run();
    db.update(dreamBoards).set({ cupolaId }).where(eq(dreamBoards.id, graph.boardId)).run();
    const dreamSnapshot = { dream: { id: graph.dreamId, userId, cupolaId } };
    const solutionSnapshot = { board: { id: graph.boardId, userId, cupolaId } };
    const layoutSnapshot = { boardId: graph.boardId };

    expect(() => {
      assertUndoDestination(db, editorId, 'dream_delete', graph.dreamId, dreamSnapshot);
    }).not.toThrow();
    expect(() => {
      assertUndoDestination(db, viewerId, 'dream_delete', graph.dreamId, dreamSnapshot);
    }).toThrow(ConflictError);
    expect(() => {
      assertUndoDestination(db, editorId, 'dream_transform', graph.dreamId, dreamSnapshot);
    }).not.toThrow();
    expect(() => {
      assertUndoDestination(db, editorId, 'dream_board_delete', graph.boardId, solutionSnapshot);
    }).toThrow(ConflictError);
    expect(() => {
      assertUndoDestination(db, userId, 'dream_board_delete', graph.boardId, solutionSnapshot);
    }).not.toThrow();
    expect(() => {
      assertUndoDestination(db, viewerId, 'dream_board_layout', graph.boardId, layoutSnapshot);
    }).toThrow(ConflictError);
    expect(() => {
      assertUndoDestination(db, editorId, 'dream_board_layout', graph.boardId, layoutSnapshot);
    }).not.toThrow();
    expect(() => {
      assertUndoDestination(db, editorId, 'dream_delete', personalDreamId, {
        dream: { id: personalDreamId, userId, cupolaId: null },
      });
    }).toThrow(ConflictError);

    handle.close();
  });
});

interface DreamGraph {
  readonly dreamId: string;
  readonly boardId: string;
  readonly itemId: string;
  readonly textItemId: string;
  readonly goalId: string;
  readonly linkId: string;
  readonly tagId: string;
  readonly taggingId: string;
  readonly mentionId: string;
}

function seedDream(db: CupulaDatabase, options: { userId: string; now: number }): string {
  const { userId, now } = options;
  const dreamId = newId();
  db.insert(dreams)
    .values({
      userId,
      createdAt: now,
      updatedAt: now,
      id: dreamId,
      title: 'Casa de pedra',
      phrase: 'Com um fogão a lenha',
      horizonKind: 'year',
      horizonYear: 2027,
      status: 'dreaming',
      position: 0,
      revision: 2,
    })
    .run();
  return dreamId;
}

function seedDreamGraph(db: CupulaDatabase, options: { userId: string; now: number }): DreamGraph {
  const { userId, now } = options;
  const stamps = { userId, createdAt: now, updatedAt: now };
  const dreamId = seedDream(db, options);
  const boardId = newId();
  db.insert(dreamBoards)
    .values({
      ...stamps,
      id: boardId,
      name: 'Meu quadro',
      isMain: true,
      background: 'paper',
      layoutRevision: 3,
      position: 0,
      revision: 1,
    })
    .run();
  const itemId = newId();
  db.insert(dreamBoardItems)
    .values({
      ...stamps,
      id: itemId,
      boardId,
      kind: 'dream',
      dreamId,
      x: 120,
      y: -40,
      width: 300,
      height: 240,
      rotation: -8,
      z: 3,
      mosaicPosition: 0,
      revision: 1,
    })
    .run();
  const textItemId = newId();
  db.insert(dreamBoardItems)
    .values({
      ...stamps,
      id: textItemId,
      boardId,
      kind: 'text',
      text: 'Um dia',
      textStyle: 'phrase',
      x: 0,
      y: 0,
      width: 400,
      height: 120,
      rotation: 0,
      z: 1,
      mosaicPosition: 1,
      revision: 1,
    })
    .run();
  const goalId = newId();
  db.insert(goals)
    .values({
      ...stamps,
      id: goalId,
      title: 'Juntar a entrada',
      kind: 'numeric',
      startDay: '2026-11-25',
      position: 0,
      revision: 1,
    })
    .run();
  const linkId = newId();
  db.insert(dreamLinks)
    .values({ ...stamps, id: linkId, dreamId, targetType: 'goal', targetId: goalId, revision: 1 })
    .run();
  const tagVoyageId = newId();
  const tagFamilyId = newId();
  db.insert(tags)
    .values([
      { ...stamps, id: tagVoyageId, name: 'Viagem', nameKey: 'viagem' },
      { ...stamps, id: tagFamilyId, name: 'Família', nameKey: 'familia' },
    ])
    .run();
  const taggingId = newId();
  const familyTaggingId = newId();
  db.insert(taggings)
    .values([
      { ...stamps, id: taggingId, tagId: tagVoyageId, entityType: 'dream', entityId: dreamId },
      {
        ...stamps,
        id: familyTaggingId,
        tagId: tagFamilyId,
        entityType: 'dream',
        entityId: dreamId,
      },
    ])
    .run();
  const mentionId = newId();
  db.insert(links)
    .values({
      ...stamps,
      id: mentionId,
      sourceType: 'page',
      sourceId: newId(),
      targetType: 'dream',
      targetId: dreamId,
      relation: 'mentions',
    })
    .run();
  return {
    dreamId,
    boardId,
    itemId,
    textItemId,
    goalId,
    linkId,
    tagId: tagVoyageId,
    taggingId,
    mentionId,
  };
}

function softDeleteDreamGraph(db: CupulaDatabase, graph: DreamGraph, now: number): void {
  db.update(dreams)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(dreams.id, graph.dreamId))
    .run();
  db.update(dreamBoardItems)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(dreamBoardItems.dreamId, graph.dreamId))
    .run();
  db.update(dreamLinks)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(dreamLinks.dreamId, graph.dreamId))
    .run();
  db.update(taggings)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(taggings.entityType, 'dream'), eq(taggings.entityId, graph.dreamId)))
    .run();
  db.update(links)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(links.targetType, 'dream'), eq(links.targetId, graph.dreamId)))
    .run();
}

interface TravelGraph {
  readonly accountId: string;
  readonly categoryId: string;
  readonly pageId: string;
  readonly photoFileId: string;
  readonly personId: string;
  readonly tagId: string;
  readonly tripId: string;
  readonly stopId: string;
  readonly itemId: string;
  readonly reservationId: string;
  readonly expenseId: string;
  readonly transactionId: string;
  readonly photoId: string;
  readonly budgetId: string;
  readonly checklistId: string;
  readonly checklistItemId: string;
  readonly companionId: string;
  readonly taggingId: string;
}

function seedTravelGraph(
  db: CupulaDatabase,
  options: { userId: string; now: number },
): TravelGraph {
  const { userId, now } = options;
  const graph = {
    accountId: newId(),
    categoryId: newId(),
    pageId: newId(),
    photoFileId: newId(),
    personId: newId(),
    tagId: newId(),
    tripId: newId(),
    stopId: newId(),
    itemId: newId(),
    reservationId: newId(),
    expenseId: newId(),
    transactionId: newId(),
    photoId: newId(),
    budgetId: newId(),
    checklistId: newId(),
    checklistItemId: newId(),
    companionId: newId(),
    taggingId: newId(),
  };
  const stamps = { userId, createdAt: now, updatedAt: now };
  db.insert(financeAccounts)
    .values({
      ...stamps,
      id: graph.accountId,
      name: 'Conta viagem',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
      color: 'teal',
      position: 0,
      revision: 1,
    })
    .run();
  db.insert(financeCategories)
    .values({
      ...stamps,
      id: graph.categoryId,
      name: 'Viagem',
      kind: 'expense',
      color: 'teal',
      position: 0,
    })
    .run();
  db.insert(pages)
    .values({ ...stamps, id: graph.pageId, title: 'Lisboa e Porto 2027', titleKey: 'lisboa' })
    .run();
  db.insert(files)
    .values({
      ...stamps,
      id: graph.photoFileId,
      storageKey: `photos/${graph.photoFileId}`,
      sha256: 'c'.repeat(64),
      mime: 'image/webp',
      size: 4_096,
      originalName: 'lisboa.webp',
    })
    .run();
  db.insert(people)
    .values({
      ...stamps,
      id: graph.personId,
      name: 'Helena Prado',
      nameKey: 'helena prado',
      revision: 1,
    })
    .run();
  db.insert(tags)
    .values({ ...stamps, id: graph.tagId, name: 'Lazer', nameKey: 'lazer' })
    .run();
  db.insert(travelTrips)
    .values({
      ...stamps,
      id: graph.tripId,
      name: 'Lisboa e Porto 2027',
      coverFileId: graph.photoFileId,
      pageId: graph.pageId,
      status: 'planning',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      timeZone: 'Europe/Lisbon',
      defaultAccountId: graph.accountId,
      budgetTotalCents: 120_000,
      position: 0,
      revision: 1,
    })
    .run();
  db.insert(travelStops)
    .values({
      ...stamps,
      id: graph.stopId,
      tripId: graph.tripId,
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
      startDay: '2027-03-03',
      endDay: '2027-03-06',
      timeZone: 'Europe/Lisbon',
      latE6: 38_722_000,
      lonE6: -9_139_000,
      position: 0,
      revision: 1,
    })
    .run();
  db.insert(travelItineraryItems)
    .values({
      ...stamps,
      id: graph.itemId,
      tripId: graph.tripId,
      day: '2027-03-04',
      position: 0,
      title: 'Alfama a pé',
      time: '10:00',
      place: 'Alfama',
      note: 'Levar água',
      revision: 1,
    })
    .run();
  db.insert(travelReservations)
    .values({
      ...stamps,
      id: graph.reservationId,
      tripId: graph.tripId,
      type: 'flight',
      title: 'Voo de ida',
      startAt: 1_801_000_000_000,
      endAt: 1_801_003_600_000,
      timeZone: 'Europe/Lisbon',
      place: 'Aeroporto de Lisboa',
      confirmationCode: 'TP7Q2K',
      amountMinor: 42_000,
      currency: 'EUR',
      status: 'confirmed',
      paid: true,
      airline: 'TAP Air Portugal',
      flightNumber: 'TP123',
      origin: 'GRU',
      destination: 'LIS',
      revision: 1,
    })
    .run();
  db.insert(travelExpenses)
    .values({
      ...stamps,
      id: graph.expenseId,
      tripId: graph.tripId,
      category: 'transport',
      description: 'Voo de ida',
      day: '2027-03-03',
      amountMinor: 42_000,
      currency: 'EUR',
      rateScaled: 612_000_000,
      rateSource: 'api',
      rateDay: '2027-03-03',
      brlCents: 257_040,
      accountId: graph.accountId,
      paidByUserId: userId,
      reservationId: graph.reservationId,
      revision: 1,
    })
    .run();
  db.insert(financeTransactions)
    .values({
      ...stamps,
      id: graph.transactionId,
      kind: 'expense',
      day: '2027-03-03',
      amountCents: 257_040,
      accountId: graph.accountId,
      categoryId: graph.categoryId,
      description: 'Voo de ida',
      note: 'Viagem: Lisboa e Porto 2027',
      status: 'cleared',
      travelExpenseId: graph.expenseId,
      revision: 1,
    })
    .run();
  db.update(travelExpenses)
    .set({ transactionId: graph.transactionId })
    .where(eq(travelExpenses.id, graph.expenseId))
    .run();
  db.insert(travelPhotos)
    .values({
      ...stamps,
      id: graph.photoId,
      tripId: graph.tripId,
      fileId: graph.photoFileId,
      position: 0,
      caption: 'Miradouro',
      takenDay: '2027-03-04',
      revision: 1,
    })
    .run();
  db.insert(travelBudgets)
    .values({
      ...stamps,
      id: graph.budgetId,
      tripId: graph.tripId,
      category: 'transport',
      plannedCents: 120_000,
      revision: 1,
    })
    .run();
  db.insert(travelChecklists)
    .values({
      ...stamps,
      id: graph.checklistId,
      tripId: graph.tripId,
      name: 'Mala',
      position: 0,
      checkedCount: 1,
      itemCount: 1,
      revision: 1,
    })
    .run();
  db.insert(travelChecklistItems)
    .values({
      ...stamps,
      id: graph.checklistItemId,
      checklistId: graph.checklistId,
      title: 'Documentos',
      checked: true,
      position: 0,
      revision: 1,
    })
    .run();
  db.insert(travelCompanions)
    .values({
      ...stamps,
      id: graph.companionId,
      tripId: graph.tripId,
      personId: graph.personId,
      revision: 1,
    })
    .run();
  db.insert(taggings)
    .values({
      ...stamps,
      id: graph.taggingId,
      tagId: graph.tagId,
      entityType: 'travel_trip',
      entityId: graph.tripId,
    })
    .run();
  return graph;
}

function softDeleteTravelGraph(db: CupulaDatabase, graph: TravelGraph, now: number): void {
  db.update(travelTrips)
    .set({ deletedAt: now, updatedAt: now, pageId: null, coverFileId: null, revision: 2 })
    .where(eq(travelTrips.id, graph.tripId))
    .run();
  for (const [table, condition] of [
    [travelStops, eq(travelStops.tripId, graph.tripId)],
    [travelItineraryItems, eq(travelItineraryItems.tripId, graph.tripId)],
    [travelReservations, eq(travelReservations.tripId, graph.tripId)],
    [travelExpenses, eq(travelExpenses.tripId, graph.tripId)],
    [travelPhotos, eq(travelPhotos.tripId, graph.tripId)],
    [travelBudgets, eq(travelBudgets.tripId, graph.tripId)],
    [travelChecklists, eq(travelChecklists.tripId, graph.tripId)],
    [travelCompanions, eq(travelCompanions.tripId, graph.tripId)],
  ] as const) {
    db.update(table).set({ deletedAt: now, updatedAt: now }).where(condition).run();
  }
  db.update(financeTransactions)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(financeTransactions.id, graph.transactionId))
    .run();
  db.update(travelChecklistItems)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(travelChecklistItems.checklistId, graph.checklistId))
    .run();
  db.update(files)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(files.id, graph.photoFileId))
    .run();
  db.update(taggings)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(taggings.id, graph.taggingId))
    .run();
}

describe('registro de entidades da fase 10 (contrato, seção 3.4)', () => {
  it('declara os três tipos novos sem vínculo e sem busca', () => {
    const registry = createRegistry();
    const expected = [
      ['journal_day', journalDays],
      ['weekly_review', weeklyReviews],
      ['task_focus', taskFocus],
    ] as const;
    for (const [type, table] of expected) {
      const definition = registry.get(type);
      expect(definition.table).toBe(table);
      expect(definition.linkable).toBe(false);
      expect(definition.undoable).toBe(true);
      expect(definition.searchDoc).toBeUndefined();
    }
    expect(registry.searchableTypes()).not.toContain('journal_day');
    expect(registry.searchableTypes()).not.toContain('weekly_review');
    expect(registry.searchableTypes()).not.toContain('task_focus');
    expect(new Set(registry.types()).size).toBe(registry.types().length);
  });

  it('aceita os seis tipos de atividade da fase 10 e não desfaz o diário aberto', () => {
    const registry = createRegistry();
    const types = [
      'journal_open',
      'journal_star',
      'review_complete',
      'review_skip',
      'task_focus',
      'task_unfocus',
    ];
    for (const type of types) {
      expect(isActivityEntityType(type)).toBe(true);
      expect(ACTIVITY_ENTITY_TYPES).toContain(type);
    }
    expect(registry.findUndoHandler('journal_open')).toBeUndefined();
    expect(registry.find('journal_open')).toBeUndefined();
  });

  it('`journal_star` guarda a estrela e o destaque anteriores, e o desfazer volta', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    db.insert(journalDays)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: newId(),
        day: '2026-11-30',
        mood: 4,
        starred: false,
        highlight: null,
      })
      .run();
    const handler = handlerFor('journal_star');

    const before = handler.snapshot(db, userId, '2026-11-30');
    expect(before).toMatchObject({
      day: '2026-11-30',
      row: { starred: false, highlight: null, mood: 4 },
    });

    db.update(journalDays)
      .set({ starred: true, highlight: 'O dia rendeu', updatedAt: now })
      .where(and(eq(journalDays.userId, userId), eq(journalDays.day, '2026-11-30')))
      .run();
    const after = handler.snapshot(db, userId, '2026-11-30');
    expect(after).toMatchObject({ row: { starred: true, highlight: 'O dia rendeu' } });

    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'journal_star',
      entityId: '2026-11-30',
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db
        .select()
        .from(journalDays)
        .where(and(eq(journalDays.userId, userId), eq(journalDays.day, '2026-11-30')))
        .get(),
    ).toMatchObject({ starred: false, highlight: null, mood: 4, deletedAt: null });

    handle.close();
  });

  it('`journal_star` desfaz a estrela de um dia sem linha anterior, apagando a linha', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const handler = handlerFor('journal_star');

    const before = handler.snapshot(db, userId, '2026-12-01');
    expect(before).toEqual({ day: '2026-12-01', row: null });

    db.insert(journalDays)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: newId(),
        day: '2026-12-01',
        starred: true,
        highlight: 'Primeiro dia com estrela',
      })
      .run();
    const after = handler.snapshot(db, userId, '2026-12-01');
    expect(after).toMatchObject({ row: { starred: true, highlight: 'Primeiro dia com estrela' } });

    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'journal_star',
      entityId: '2026-12-01',
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db
        .select()
        .from(journalDays)
        .where(and(eq(journalDays.userId, userId), eq(journalDays.day, '2026-12-01')))
        .get(),
    ).toMatchObject({ deletedAt: now });

    handle.close();
  });

  it('`review_skip` apaga a linha da semana ao desfazer', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const weekStart = '2026-11-23';
    const handler = handlerFor('review_skip');

    const before = handler.snapshot(db, userId, weekStart);
    expect(before).toMatchObject({ weekStart, review: null });

    db.insert(weeklyReviews)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: newId(),
        weekStart,
        status: 'skipped',
        pageId: null,
        answersJson: null,
        highlight: null,
        completedAt: null,
        revision: 1,
      })
      .run();
    const after = handler.snapshot(db, userId, weekStart);
    expect(after).toMatchObject({ review: { status: 'skipped', pageId: null } });

    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'create',
      entityType: 'review_skip',
      entityId: weekStart,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db
        .select()
        .from(weeklyReviews)
        .where(and(eq(weeklyReviews.userId, userId), eq(weeklyReviews.weekStart, weekStart)))
        .get(),
    ).toMatchObject({ deletedAt: now });

    handle.close();
  });

  it('`review_complete` apaga a linha e manda a nota criada para a lixeira', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const weekStart = '2026-11-23';
    const handler = handlerFor('review_complete');

    const before = handler.snapshot(db, userId, weekStart);
    expect(before).toMatchObject({ weekStart, review: null, note: null });
    expect(before?.focus).toMatchObject({ rows: [] });

    const pageId = newId();
    db.insert(pages)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: pageId,
        title: 'Revisão: semana 48 (23 a 29 de nov. de 2026)',
        titleKey: 'revisao: semana 48 (23 a 29 de nov. de 2026)',
        position: 0,
      })
      .run();
    db.insert(pageContents)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: newId(),
        pageId,
        contentJson: {},
        contentText: 'A semana em números',
        contentBytes: 19,
        contentHash: 'hash-revisao',
        revision: 1,
      })
      .run();
    db.insert(weeklyReviews)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: newId(),
        weekStart,
        status: 'done',
        pageId,
        answersJson: { highlight: 'Uma semana inteira' },
        highlight: 'Uma semana inteira',
        completedAt: now,
        revision: 1,
      })
      .run();

    const after = handler.snapshot(db, userId, weekStart);
    expect(after).toMatchObject({
      review: { status: 'done', pageId },
      note: { page: { id: pageId, deletedAt: null } },
    });

    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'create',
      entityType: 'review_complete',
      entityId: weekStart,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db
        .select()
        .from(weeklyReviews)
        .where(and(eq(weeklyReviews.userId, userId), eq(weeklyReviews.weekStart, weekStart)))
        .get(),
    ).toMatchObject({ deletedAt: now });
    expect(db.select().from(pages).where(eq(pages.id, pageId)).get()).toMatchObject({
      deletedAt: now,
    });

    handle.close();
  });

  it('`review_complete` restaura a linha e o conteúdo anterior da nota atualizada', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const weekStart = '2026-11-23';
    const pageId = newId();
    const contentId = newId();
    const reviewId = newId();
    db.insert(pages)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: pageId,
        title: 'Revisão: semana 48',
        titleKey: 'revisao: semana 48',
        position: 0,
      })
      .run();
    db.insert(pageContents)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: contentId,
        pageId,
        contentJson: {},
        contentText: 'Rascunho anterior',
        contentBytes: 16,
        contentHash: 'hash-antigo',
        revision: 1,
      })
      .run();
    db.insert(weeklyReviews)
      .values({
        userId,
        createdAt: now,
        updatedAt: now,
        id: reviewId,
        weekStart,
        status: 'done',
        pageId,
        answersJson: { highlight: 'Destaque antigo' },
        highlight: 'Destaque antigo',
        completedAt: now,
        revision: 1,
      })
      .run();
    const handler = handlerFor('review_complete');

    const before = handler.snapshot(db, userId, weekStart);
    expect(before).toMatchObject({
      review: { id: reviewId, revision: 1, highlight: 'Destaque antigo' },
      note: { page: { id: pageId }, content: { id: contentId, contentText: 'Rascunho anterior' } },
    });

    db.update(pages)
      .set({ title: 'Revisão: semana 48 (reaberta)', updatedAt: now })
      .where(eq(pages.id, pageId))
      .run();
    db.update(pageContents)
      .set({ contentText: 'Texto novo', revision: 2, updatedAt: now })
      .where(eq(pageContents.id, contentId))
      .run();
    db.update(weeklyReviews)
      .set({
        answersJson: { highlight: 'Destaque novo' },
        highlight: 'Destaque novo',
        revision: 2,
        updatedAt: now,
      })
      .where(eq(weeklyReviews.id, reviewId))
      .run();
    const after = handler.snapshot(db, userId, weekStart);
    expect(after).toMatchObject({
      review: { revision: 2, highlight: 'Destaque novo' },
      note: { content: { contentText: 'Texto novo', revision: 2 } },
    });

    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'review_complete',
      entityId: weekStart,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(weeklyReviews).where(eq(weeklyReviews.id, reviewId)).get(),
    ).toMatchObject({
      deletedAt: null,
      revision: 1,
      highlight: 'Destaque antigo',
      answersJson: { highlight: 'Destaque antigo' },
    });
    expect(db.select().from(pages).where(eq(pages.id, pageId)).get()).toMatchObject({
      deletedAt: null,
      title: 'Revisão: semana 48',
    });
    expect(
      db.select().from(pageContents).where(eq(pageContents.id, contentId)).get(),
    ).toMatchObject({
      deletedAt: null,
      contentText: 'Rascunho anterior',
      revision: 1,
    });

    handle.close();
  });

  it('`review_complete` reverte o foco aplicado: apaga as marcas criadas e devolve as soltas', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const weekStart = '2026-11-23';
    const nextWeek = '2026-11-30';
    const stamps = { userId, createdAt: now, updatedAt: now };
    const releasedTaskId = newId();
    const keptTaskId = newId();
    const addedTaskId = newId();
    db.insert(tasks)
      .values([
        { ...stamps, id: releasedTaskId, title: 'Soltar a mudança' },
        { ...stamps, id: keptTaskId, title: 'Manter a escrita' },
        { ...stamps, id: addedTaskId, title: 'Começar a correr' },
      ])
      .run();
    const releasedFocusId = newId();
    const keptFocusId = newId();
    db.insert(taskFocus)
      .values([
        { ...stamps, id: releasedFocusId, taskId: releasedTaskId, weekStart },
        { ...stamps, id: keptFocusId, taskId: keptTaskId, weekStart },
      ])
      .run();
    const handler = handlerFor('review_complete');

    const before = handler.snapshot(db, userId, weekStart);
    expect(before?.focus).toMatchObject({
      weekStarts: [weekStart, nextWeek],
      rows: [{ id: releasedFocusId }, { id: keptFocusId }],
    });

    db.update(taskFocus)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(taskFocus.id, releasedFocusId))
      .run();
    const addedFocusId = newId();
    db.insert(taskFocus)
      .values({ ...stamps, id: addedFocusId, taskId: addedTaskId, weekStart: nextWeek })
      .run();
    const after = handler.snapshot(db, userId, weekStart);
    expect(after?.focus).toMatchObject({
      rows: [{ id: keptFocusId }, { id: addedFocusId }],
    });

    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'update',
      entityType: 'review_complete',
      entityId: weekStart,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(
      db.select().from(taskFocus).where(eq(taskFocus.id, releasedFocusId)).get(),
    ).toMatchObject({ deletedAt: null });
    expect(db.select().from(taskFocus).where(eq(taskFocus.id, keptFocusId)).get()).toMatchObject({
      deletedAt: null,
    });
    expect(db.select().from(taskFocus).where(eq(taskFocus.id, addedFocusId)).get()).toMatchObject({
      deletedAt: now,
    });

    handle.close();
  });

  it('`task_unfocus` remarca a tarefa ao desfazer a soltura', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const weekStart = '2026-11-23';
    const taskId = newId();
    db.insert(tasks)
      .values({ userId, createdAt: now, updatedAt: now, id: taskId, title: 'Foco' })
      .run();
    const focusId = newId();
    db.insert(taskFocus)
      .values({ userId, createdAt: now, updatedAt: now, id: focusId, taskId, weekStart })
      .run();
    const handler = handlerFor('task_unfocus');

    const before = handler.snapshot(db, userId, focusId);
    expect(before).toMatchObject({ focus: { id: focusId, taskId, weekStart, deletedAt: null } });

    db.update(taskFocus)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(taskFocus.id, focusId))
      .run();
    const after = handler.snapshot(db, userId, focusId);
    expect(after).toMatchObject({ focus: { id: focusId, deletedAt: now } });

    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'delete',
      entityType: 'task_unfocus',
      entityId: focusId,
      before,
      after,
    });
    env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(taskFocus).where(eq(taskFocus.id, focusId)).get()).toMatchObject({
      deletedAt: null,
      taskId,
      weekStart,
    });

    handle.close();
  });

  it('`task_focus` desfaz a marca da semana pelo caminho genérico do registro', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    const { db } = handle;
    const now = env.clock.now();
    const userId = env.grant.userId;
    const weekStart = '2026-11-23';
    const taskId = newId();
    db.insert(tasks)
      .values({ userId, createdAt: now, updatedAt: now, id: taskId, title: 'Marcar foco' })
      .run();
    const focusId = newId();
    db.insert(taskFocus)
      .values({ userId, createdAt: now, updatedAt: now, id: focusId, taskId, weekStart })
      .run();
    const registry = createRegistry();
    const after = registry.snapshot(db, registry.get('task_focus'), userId, focusId);
    expect(after).toMatchObject({ taskId, weekStart, deletedAt: null });

    const activityId = recordEntry(db, {
      userId,
      now,
      action: 'create',
      entityType: 'task_focus',
      entityId: focusId,
      before: null,
      after,
    });
    const undoEntry = env.vault.services.activity.undo(env.ctx, activityId);

    expect(db.select().from(taskFocus).where(eq(taskFocus.id, focusId)).get()).toMatchObject({
      deletedAt: now,
    });
    env.vault.services.activity.undo(env.ctx, undoEntry.id);
    expect(db.select().from(taskFocus).where(eq(taskFocus.id, focusId)).get()).toMatchObject({
      deletedAt: null,
    });

    handle.close();
  });

  it('as duas fontes novas do sino entram em REMINDER_SOURCES e são aceitas', () => {
    expect(REMINDER_SOURCES).toContain('journal_daily');
    expect(REMINDER_SOURCES).toContain('weekly_review');
    for (const source of ['journal_daily', 'weekly_review'] as const) {
      expect(reminderSourceSchema.parse(source)).toBe(source);
    }
    expect(new Set(REMINDER_SOURCES).size).toBe(REMINDER_SOURCES.length);
  });
});

describe('registro de entidades da fase 11 (contrato, seção 3.4)', () => {
  it('declara mcp_approval sem vínculo, sem desfazer e sem busca', () => {
    const registry = createRegistry();
    const definition = registry.get('mcp_approval');
    expect(definition.table).toBe(mcpApprovals);
    expect(definition.linkable).toBe(false);
    expect(definition.undoable).toBe(false);
    expect(definition.searchDoc).toBeUndefined();
    expect(registry.searchableTypes()).not.toContain('mcp_approval');
    expect(new Set(registry.types()).size).toBe(registry.types().length);
  });
});
