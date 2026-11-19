import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  activityLog,
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
  calendarSyncConflicts,
  cupolaMembers,
  cupolas,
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
  lifeAreas,
  lifeWheelScores,
  newId,
  pages,
  projectMemberAreas,
  projectMilestones,
  projects,
  projectStatuses,
  routines,
  routineSteps,
  tasks,
} from '@cupula/db';
import type { CupulaDatabase, JsonObject } from '@cupula/db';
import { NotFoundError, ValidationError } from './errors.ts';
import { createRegistry, projectNoteState } from './entities.ts';
import type { UndoHandler } from './registry.ts';
import { cleanup, openVault, rawHandle } from './test-helpers.ts';

describe('registro de entidades da fase 1', () => {
  it('declara os tipos novos da seção 3.4 com vínculo, desfazer e busca conforme o contrato', () => {
    const registry = createRegistry();

    const page = registry.get('page');
    expect(page).toMatchObject({ linkable: true, undoable: true });
    // Só a página é indexada, e o corpo do texto vem de `page_contents` pelo banco.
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
    // A exceção só existe dentro da série; registrar daria a ela id, vínculo e desfazer
    // isolado, que deixaria a série incoerente (3.4).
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
        restore: () => {
          // Nada a restaurar: o registro recusa o tipo repetido antes de chamar isto.
        },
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
    // Fila de saída e `state`/PKCE são como `jobs` e `sessions`: não são entidade do usuário.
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
      // Toda escrita de hábito, meta, registro, marco e Roda entra no desfazer (I8).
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

    // Tag e vínculo passam pela mesma porta (`assertLinkable`): não ser linkable recusa as
    // duas coisas. O registro do dia e o check-in vivem dentro do pai (3.4).
    for (const type of ['habit_log', 'goal_checkin']) {
      expect(() => {
        registry.assertLinkable(handle.db, env.grant.userId, type, newId());
      }).toThrow(ValidationError);
    }
    // Hábito e meta passam pela porta e caem só na checagem de existência.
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
    // Meta sem descrição também é indexada — só pelo título.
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
      // Toda escrita de finanças entra no desfazer (I8).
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
    // Lançamento sem nota também é indexado — só pela descrição.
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

/* ------------------------------------------------------------------------------------------------
 * Fase 6 — registro de entidades, busca e desfazer (contrato, seções 3.4 e 9.1 item 3)
 * ---------------------------------------------------------------------------------------------- */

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

/** Semeia cúpula, status, projeto, nota, marco, área, tarefas e uma página-mãe. */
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

/** Entrada de atividade semeada, como o serviço da pista B3 vai gravar. */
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
      // Toda escrita de projeto e cúpula entra no desfazer (I9).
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
    // Projeto sem descrição também é indexado — só pelo nome.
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

    // A escrita da 2.2: projeto e marcos excluídos, tarefas em "Avulsas", áreas e nota soltas.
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

    // Estado pessoal: página na árvore, com pai, e projeto sem nota.
    db.update(pages)
      .set({ cupolaId: null, parentId: graph.parentPageId })
      .where(eq(pages.id, graph.pageId))
      .run();
    db.update(projects).set({ pageId: null }).where(eq(projects.id, graph.projectId)).run();
    // O serviço do vínculo informa a página que vai ser ligada: antes da escrita ela ainda
    // não é `project.page_id`.
    const before = projectNoteState(db, userId, graph.projectId, [graph.pageId]);
    expect(before).toMatchObject({
      notes: [{ id: graph.pageId, parentId: graph.parentPageId, cupolaId: null }],
    });

    // Vincular (2.2): solta o pai, entra na cúpula e o projeto aponta para a nota.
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

    // Sem área antes (linha da semente excluída): o retrato é nulo.
    db.update(projectMemberAreas)
      .set({ deletedAt: now })
      .where(eq(projectMemberAreas.id, graph.areaId))
      .run();
    const before = handler.snapshot(db, userId, graph.projectId);
    expect(before).toMatchObject({ projectId: graph.projectId, userId, area: null });

    // A escrita grava a linha do requester.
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
    // Projeto fechado antes: o retrato precisa devolver o `closed_at` que a escrita limpa.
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

    // Mover os projetos para o destino e apagar o status.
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

    // Tarefas voltam para "Sem marco" e o marco é excluído.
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

    // A exclusão lógica alcança a cúpula, os membros e os status na mesma transação.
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
