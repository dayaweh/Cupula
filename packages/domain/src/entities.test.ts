import { afterEach, describe, expect, it } from 'vitest';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
  calendarSyncConflicts,
  newId,
  routines,
  routineSteps,
} from '@cupula/db';
import { ValidationError } from './errors.ts';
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
