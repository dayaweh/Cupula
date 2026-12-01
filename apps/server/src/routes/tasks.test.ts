import { afterEach, describe, expect, it } from 'vitest';
import { dayStartMs, formatDay } from '@cupula/domain';
import {
  API,
  PASSWORD,
  call,
  cleanup,
  createHarness,
  readError,
  readItems,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';
import { FIXED_NOW } from '../../../../test-support/clock.ts';

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';
const TIME_ZONE = 'America/Sao_Paulo';

function today(): string {
  return formatDay(FIXED_NOW, TIME_ZONE);
}

function dayOffset(days: number): string {
  return formatDay(FIXED_NOW + days * 86_400_000, TIME_ZONE);
}

async function createTask(
  signed: Signed,
  body: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/tasks`, { cookie: signed.cookie, json: body });
  expect(response.status).toBe(201);
  return readJson(response);
}

interface ForeignIds {
  readonly taskId: string;
  readonly pageId: string;
  readonly lifeAreaId: string;
}

async function foreignIds(): Promise<ForeignIds> {
  const other = createHarness();
  const grant = await other.vault.setup(PASSWORD);
  const ctx = other.vault.ctx({ userId: grant.userId }, 'teste-outro');
  const task = other.vault.services.tasks.create(ctx, { title: 'De outra pessoa' });
  const page = other.vault.services.pages.create(ctx, { title: 'Nota de outra pessoa' });
  const [lifeArea] = other.vault.services.lifeAreas.list(ctx).items;
  if (lifeArea === undefined) {
    throw new Error('Esperava as áreas da vida padrão do outro cofre.');
  }
  other.vault.close();
  return { taskId: task.id, pageId: page.id, lifeAreaId: lifeArea.id };
}

describe('tarefas: CRUD e revisão', () => {
  it('cria, lê, altera com revisão e conclui', async () => {
    const signed = await signedIn();
    const created = await createTask(signed, {
      title: 'Comprar pão',
      notes: 'na padaria da esquina',
      dueDate: today(),
      priority: 'high',
    });
    expect(created).toMatchObject({
      title: 'Comprar pão',
      notes: 'na padaria da esquina',
      dueDate: today(),
      dueAt: null,
      priority: 'high',
      status: 'open',
      completedAt: null,
      position: 0,
      revision: 1,
      tagIds: [],
      subtasks: [],
    });
    const id = text(created.id);

    const detail = await readJson(
      await call(signed.app, `${API}/tasks/${id}`, { cookie: signed.cookie }),
    );
    expect(detail).toMatchObject({ id, title: 'Comprar pão', revision: 1 });

    const updated = await call(signed.app, `${API}/tasks/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, title: 'Comprar pão e café' },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({ id, title: 'Comprar pão e café', revision: 2 });

    const stale = await call(signed.app, `${API}/tasks/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, title: 'Outro título' },
    });
    expect(stale.status).toBe(409);
    const conflict = await readError(stale);
    expect(conflict.code).toBe('conflict');
    expect(conflict.details).toMatchObject({ currentRevision: 2 });
    expect(
      await readJson(await call(signed.app, `${API}/tasks/${id}`, { cookie: signed.cookie })),
    ).toMatchObject({ title: 'Comprar pão e café', revision: 2 });

    const completed = await call(signed.app, `${API}/tasks/${id}/complete`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { baseRevision: 2 },
    });
    expect(completed.status).toBe(200);
    const result = await readJson(completed);
    expect(result.next).toBeNull();
    expect(record(result.task)).toMatchObject({ id, status: 'done', revision: 3 });
    expect(record(result.task).completedAt).toBeTypeOf('number');

    const twice = await call(signed.app, `${API}/tasks/${id}/complete`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { baseRevision: 3 },
    });
    expect(twice.status).toBe(400);
    expect((await readError(twice)).message).toBe('A tarefa já está concluída.');

    const reopened = await call(signed.app, `${API}/tasks/${id}/reopen`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { baseRevision: 3 },
    });
    expect(reopened.status).toBe(200);
    expect(await readJson(reopened)).toMatchObject({ id, status: 'open', revision: 4 });

    const removed = await call(signed.app, `${API}/tasks/${id}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
    expect((await call(signed.app, `${API}/tasks/${id}`, { cookie: signed.cookie })).status).toBe(
      404,
    );
  });

  it('erros: id inexistente dá 404, visão inválida dá 400 e revisão ausente dá 400', async () => {
    const signed = await signedIn();
    expect(
      (await call(signed.app, `${API}/tasks/${MISSING_ID}`, { cookie: signed.cookie })).status,
    ).toBe(404);
    expect(
      (await call(signed.app, `${API}/tasks?view=talvez`, { cookie: signed.cookie })).status,
    ).toBe(400);
    expect(
      (
        await call(signed.app, `${API}/tasks/${MISSING_ID}`, {
          method: 'PATCH',
          cookie: signed.cookie,
          json: { title: 'Sem revisão' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(signed.app, `${API}/tasks/${MISSING_ID}/complete`, {
          method: 'POST',
          cookie: signed.cookie,
          json: { baseRevision: 1 },
        })
      ).status,
    ).toBe(404);
  });
});

describe('tarefas: listas, hoje e cursor', () => {
  it('separa Hoje, Próximos e Atrasadas e pagina por cursor', async () => {
    const signed = await signedIn();
    await createTask(signed, { title: 'Hoje', dueDate: today() });
    await createTask(signed, { title: 'Atrasada', dueDate: dayOffset(-1) });
    await createTask(signed, { title: 'Próxima', dueDate: dayOffset(5) });

    const viewIds = async (view: string): Promise<string[]> =>
      (
        await readItems(
          await call(signed.app, `${API}/tasks?view=${view}`, { cookie: signed.cookie }),
        )
      ).map((item) => text(item.title));
    expect(await viewIds('today')).toEqual(['Hoje']);
    expect(await viewIds('overdue')).toEqual(['Atrasada']);
    expect(await viewIds('upcoming')).toEqual(['Próxima']);
    expect(await viewIds('no_date')).toEqual([]);
    expect(await viewIds('all')).toHaveLength(3);

    const first = await readJson(
      await call(signed.app, `${API}/tasks?view=all&limit=1`, { cookie: signed.cookie }),
    );
    const firstItems = Array.isArray(first.items) ? first.items : [];
    expect(firstItems).toHaveLength(1);
    const cursor = text(first.nextCursor);
    const second = await readJson(
      await call(signed.app, `${API}/tasks?view=all&limit=1&cursor=${encodeURIComponent(cursor)}`, {
        cookie: signed.cookie,
      }),
    );
    const secondItems = Array.isArray(second.items) ? second.items : [];
    expect(secondItems).toHaveLength(1);
    expect(record(secondItems[0]).id).not.toBe(record(firstItems[0]).id);
    expect(text(record(secondItems[0]).title)).not.toBe(text(record(firstItems[0]).title));
  });

  it('GET /tasks filtra pelo texto do título, sem acento e sem maiúscula', async () => {
    const signed = await signedIn();
    await createTask(signed, { title: 'Reunião com a equipe' });
    await createTask(signed, { title: 'Comprar pão' });
    await createTask(signed, { title: 'Pagar conta' });

    const response = await call(
      signed.app,
      `${API}/tasks?view=all&q=${encodeURIComponent('reuniao')}`,
      { cookie: signed.cookie },
    );
    expect(response.status).toBe(200);
    expect((await readItems(response)).map((item) => text(item.title))).toEqual([
      'Reunião com a equipe',
    ]);
  });

  it('GET /tasks/today devolve hoje e atrasadas em uma consulta', async () => {
    const signed = await signedIn();
    await createTask(signed, { title: 'Tomar remédio', dueDate: today() });
    await createTask(signed, { title: 'Pagar conta', dueDate: dayOffset(-2) });
    await createTask(signed, { title: 'Sem data' });

    const response = await call(signed.app, `${API}/tasks/today`, { cookie: signed.cookie });
    expect(response.status).toBe(200);
    const body = await readJson(response);
    const todayItems = Array.isArray(body.today) ? body.today : [];
    const overdueItems = Array.isArray(body.overdue) ? body.overdue : [];
    expect(todayItems.map((item) => text(record(item).title))).toEqual(['Tomar remédio']);
    expect(overdueItems.map((item) => text(record(item).title))).toEqual(['Pagar conta']);

    const explicit = await readJson(
      await call(signed.app, `${API}/tasks/today?date=${dayOffset(5)}`, { cookie: signed.cookie }),
    );
    expect(Array.isArray(explicit.today) ? explicit.today : []).toEqual([]);
    expect(
      Array.isArray(explicit.overdue)
        ? explicit.overdue.map((item) => text(record(item).title))
        : [],
    ).toEqual(['Pagar conta', 'Tomar remédio']);

    expect(
      (await call(signed.app, `${API}/tasks/today?date=2026-02-30`, { cookie: signed.cookie }))
        .status,
    ).toBe(400);
  });
});

describe('tarefas: ordem, nota e checklist', () => {
  it('reordena antes de outra tarefa e liga a nota', async () => {
    const signed = await signedIn();
    const first = await createTask(signed, { title: 'Primeira' });
    const second = await createTask(signed, { title: 'Segunda' });
    const firstId = text(first.id);
    const secondId = text(second.id);

    const moved = await call(signed.app, `${API}/tasks/${secondId}/move`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { beforeId: firstId, baseRevision: 1 },
    });
    expect(moved.status).toBe(200);
    expect(await readJson(moved)).toMatchObject({ id: secondId, position: 0 });

    const order = await readItems(
      await call(signed.app, `${API}/tasks?view=no_date`, { cookie: signed.cookie }),
    );
    expect(order.map((item) => text(item.title))).toEqual(['Segunda', 'Primeira']);

    const page = await call(signed.app, `${API}/pages`, {
      cookie: signed.cookie,
      json: { title: 'Projeto' },
    });
    const pageId = text((await readJson(page)).id);
    const linked = await call(signed.app, `${API}/tasks/${firstId}/page`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { pageId },
    });
    expect(linked.status).toBe(200);
    expect(await readJson(linked)).toMatchObject({ id: firstId, pageId, revision: 2 });

    const unknownPage = await call(signed.app, `${API}/tasks/${firstId}/page`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { pageId: MISSING_ID },
    });
    expect(unknownPage.status).toBe(404);
  });

  it('cria tarefa a partir de item de checklist, ligada à nota', async () => {
    const signed = await signedIn();
    const blockId = '01234567-89ab-7def-8123-456789abcdea';
    const page = await call(signed.app, `${API}/pages`, {
      cookie: signed.cookie,
      json: {
        title: 'Lista de compras',
        doc: {
          type: 'doc',
          attrs: { version: 1 },
          content: [{ type: 'paragraph', attrs: { blockId }, content: [] }],
        },
      },
    });
    const pageId = text((await readJson(page)).id);

    const created = await call(signed.app, `${API}/tasks/from-checklist`, {
      cookie: signed.cookie,
      json: { pageId, blockId, text: '  Levar o lixo  ' },
    });
    expect(created.status).toBe(201);
    const task = await readJson(created);
    expect(task).toMatchObject({ title: 'Levar o lixo', pageId, status: 'open', revision: 1 });
    const note = await readJson(
      await call(signed.app, `${API}/pages/${pageId}`, { cookie: signed.cookie }),
    );
    expect(JSON.stringify(note.doc)).toContain(blockId);

    const missingBlock = await call(signed.app, `${API}/tasks/from-checklist`, {
      cookie: signed.cookie,
      json: { pageId, blockId: MISSING_ID, text: 'Fantasma' },
    });
    expect(missingBlock.status).toBe(404);
    const emptyText = await call(signed.app, `${API}/tasks/from-checklist`, {
      cookie: signed.cookie,
      json: { pageId, blockId, text: '   ' },
    });
    expect(emptyText.status).toBe(400);
  });
});

describe('S6: tarefa, nota e área de outro usuário dão 404', () => {
  it('GET, PATCH, DELETE e concluir não enxergam a tarefa alheia', async () => {
    const signed = await signedIn();
    const foreign = await foreignIds();

    const read = await call(signed.app, `${API}/tasks/${foreign.taskId}`, {
      cookie: signed.cookie,
    });
    expect(read.status).toBe(404);
    expect((await readError(read)).code).toBe('not_found');

    expect(
      (
        await call(signed.app, `${API}/tasks/${foreign.taskId}`, {
          method: 'PATCH',
          cookie: signed.cookie,
          json: { baseRevision: 1, title: 'Invadida' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(signed.app, `${API}/tasks/${foreign.taskId}/complete`, {
          method: 'POST',
          cookie: signed.cookie,
          json: { baseRevision: 1 },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(signed.app, `${API}/tasks/${foreign.taskId}`, {
          method: 'DELETE',
          cookie: signed.cookie,
        })
      ).status,
    ).toBe(404);
  });

  it('pageId e lifeAreaId alheios são conferidos como do usuário (6.6)', async () => {
    const signed = await signedIn();
    const foreign = await foreignIds();

    expect(
      (
        await call(signed.app, `${API}/tasks`, {
          cookie: signed.cookie,
          json: { title: 'Com nota alheia', pageId: foreign.pageId },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(signed.app, `${API}/tasks`, {
          cookie: signed.cookie,
          json: { title: 'Com área alheia', lifeAreaId: foreign.lifeAreaId },
        })
      ).status,
    ).toBe(404);
    expect(
      (await readItems(await call(signed.app, `${API}/tasks?view=all`, { cookie: signed.cookie })))
        .length,
    ).toBe(0);

    const own = await createTask(signed, { title: 'Minha tarefa' });
    const ownId = text(own.id);
    expect(
      (
        await call(signed.app, `${API}/tasks/${ownId}/page`, {
          method: 'PUT',
          cookie: signed.cookie,
          json: { pageId: foreign.pageId },
        })
      ).status,
    ).toBe(404);
    expect(
      (await call(signed.app, `${API}/tasks?pageId=${foreign.pageId}`, { cookie: signed.cookie }))
        .status,
    ).toBe(404);
  });
});

describe('bloco de tempo da tarefa (2.7 e 5.4)', () => {
  it('cria bloco local ligado à tarefa, aparece no detalhe do evento e some com a tarefa', async () => {
    const signed = await signedIn();
    const space = await call(signed.app, `${API}/cupolas`, {
      cookie: signed.cookie,
      json: { name: 'Casa' },
    });
    const cupolaId = text((await readJson(space)).id);
    const project = await call(signed.app, `${API}/projects`, {
      cookie: signed.cookie,
      json: { cupolaId, name: 'Reforma' },
    });
    const projectId = text((await readJson(project)).id);
    const task = await createTask(signed, {
      title: 'Pintar parede',
      projectId,
      estimateMinutes: 60,
    });
    const taskId = text(task.id);

    const startAt = dayStartMs(dayOffset(1), TIME_ZONE) + 14 * 3_600_000;
    const endAt = startAt + 60 * 60_000;
    const response = await call(signed.app, `${API}/tasks/${taskId}/time-blocks`, {
      cookie: signed.cookie,
      json: { startAt, endAt },
    });
    expect(response.status).toBe(201);
    const block = await readJson(response);
    const blockId = text(block.id);
    expect(block).toMatchObject({
      id: blockId,
      taskId,
      title: 'Pintar parede',
      startAt,
      endAt,
      allDay: false,
      rrule: null,
      origin: 'local',
    });

    const eventDetail = await readJson(
      await call(signed.app, `${API}/events/${blockId}`, { cookie: signed.cookie }),
    );
    expect(eventDetail).toMatchObject({ id: blockId, taskId, taskOccurrenceAt: null });

    const tooLong = await call(signed.app, `${API}/tasks/${taskId}/time-blocks`, {
      cookie: signed.cookie,
      json: { startAt, endAt: startAt + 600 * 60_000 },
    });
    expect(tooLong.status).toBe(400);
    expect((await readError(tooLong)).code).toBe('validation_error');

    expect(
      (
        await call(signed.app, `${API}/tasks/${taskId}`, {
          method: 'DELETE',
          cookie: signed.cookie,
        })
      ).status,
    ).toBe(200);
    expect(
      (await call(signed.app, `${API}/events/${blockId}`, { cookie: signed.cookie })).status,
    ).toBe(404);
  });

  it('o POST /events genérico não aceita `taskId`', async () => {
    const signed = await signedIn();
    const task = await createTask(signed, { title: 'Pintar parede' });
    const calendarId = text(
      (await readItems(await call(signed.app, `${API}/calendars`, { cookie: signed.cookie })))[0]
        ?.id,
    );
    const startAt = dayStartMs(dayOffset(1), TIME_ZONE) + 14 * 3_600_000;
    const response = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: {
        calendarId,
        title: 'Bloco forjado',
        allDay: false,
        startAt,
        endAt: startAt + 60 * 60_000,
        timeZone: TIME_ZONE,
        taskId: text(task.id),
      },
    });
    expect(response.status).toBe(400);
    expect((await readError(response)).code).toBe('validation_error');
  });
});

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}
