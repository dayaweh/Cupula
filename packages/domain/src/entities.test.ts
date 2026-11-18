import { afterEach, describe, expect, it } from 'vitest';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
  calendarSyncConflicts,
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
  lifeWheelScores,
  newId,
  routines,
  routineSteps,
} from '@cupula/db';
import { NotFoundError, ValidationError } from './errors.ts';
import { createRegistry } from './entities.ts';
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
