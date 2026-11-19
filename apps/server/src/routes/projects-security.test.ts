import { afterEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import {
  API,
  call,
  cleanup,
  PASSWORD,
  readError,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

/**
 * Testes de segurança das rotas novas da pista C2 (contrato da fase 6, seções 6.1, 6.2, 6.5 e
 * 6.7): 404 de id alheio ou inexistente em toda rota com id, tetos em `409`, validação de
 * entrada em `400` e CSRF/`Origin` nas rotas que escrevem.
 *
 * A matriz de papéis com usuário sintético (viewer escrevendo, editor apagando, não-membro
 * recebendo 404) é exercitada nos serviços (9.3); aqui a sessão é a do cofre, de um usuário só,
 * e as rotas provam o caminho do dono e o 404. Os ids "alheios" são ids válidos de outro cofre
 * ou simplesmente inexistentes neste — a resposta é a mesma, sem confirmar existência.
 */

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';
const HOUR = 3_600_000;

async function createCupola(signed: Signed, name = 'Casa'): Promise<string> {
  const response = await call(signed.app, `${API}/cupolas`, {
    cookie: signed.cookie,
    json: { name },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

async function createProject(signed: Signed, cupolaId: string): Promise<string> {
  const response = await call(signed.app, `${API}/projects`, {
    cookie: signed.cookie,
    json: { cupolaId, name: 'Reforma' },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

async function createTask(
  signed: Signed,
  body: Readonly<Record<string, unknown>>,
): Promise<string> {
  const response = await call(signed.app, `${API}/tasks`, { cookie: signed.cookie, json: body });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

/** Instante de 14h locais de amanhã, para a janela do bloco. */
function tomorrowAt14(): number {
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  // Meio-dia local de amanhã, mais duas horas: 14h no mesmo dia local.
  return noon.getTime() + 24 * HOUR + 2 * HOUR;
}

/** Id de um item de resposta, sem confiar no formato do objeto. */
function idOf(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const id: unknown = Reflect.get(value, 'id');
  return typeof id === 'string' ? id : null;
}

describe('404 de id alheio ou inexistente nas rotas novas (6.2)', () => {
  it('responde 404 na visão Tarefas, no bloco, na ligação de nota e no link-targets', async () => {
    const signed = await signedIn();
    const task = await createTask(signed, { title: 'Comprar tinta' });
    const startAt = tomorrowAt14();
    const cases: readonly (readonly [string, string, Record<string, unknown> | undefined])[] = [
      ['GET', `/projects/tasks?projectId=${MISSING_ID}`, undefined],
      ['GET', `/projects/tasks?cupolaId=${MISSING_ID}`, undefined],
      ['POST', `/tasks/${MISSING_ID}/time-blocks`, { startAt, endAt: startAt + HOUR }],
      ['GET', `/pages/link-targets?q=reforma&cupolaId=${MISSING_ID}`, undefined],
      ['POST', `/tasks`, { title: 'Com projeto alheio', projectId: MISSING_ID }],
      [
        'POST',
        `/tasks`,
        { title: 'Com marco alheio', projectId: MISSING_ID, milestoneId: MISSING_ID },
      ],
      ['PATCH', `/tasks/${task}`, { baseRevision: 1, projectId: MISSING_ID }],
    ];
    for (const [method, route, body] of cases) {
      const response = await call(signed.app, `${API}${route}`, {
        method,
        cookie: signed.cookie,
        ...(body === undefined ? {} : { json: body }),
      });
      expect([route, response.status]).toEqual([route, 404]);
      expect((await readError(response)).code).toBe('not_found');
    }
  });

  it('marco de outro projeto responde 404 na criação da tarefa', async () => {
    const signed = await signedIn();
    const cupolaId = await createCupola(signed);
    const first = await createProject(signed, cupolaId);
    const second = await createProject(signed, cupolaId);
    const added = await readJson(
      await call(signed.app, `${API}/projects/${first}/milestones`, {
        cookie: signed.cookie,
        json: { title: 'Demolição', day: '2027-02-01' },
      }),
    );
    const milestoneId = text(
      (Array.isArray(added.milestones) ? added.milestones : [])
        .map(idOf)
        .find((id): id is string => id !== null),
    );
    const response = await call(signed.app, `${API}/tasks`, {
      cookie: signed.cookie,
      json: { title: 'Tarefa', projectId: second, milestoneId },
    });
    expect(response.status).toBe(404);
    expect((await readError(response)).code).toBe('not_found');
  });
});

describe('tetos e validação de entrada das rotas novas (6.1 e 6.5)', () => {
  it('recusa `limit` acima de 100 na visão Tarefas e abaixo de 1 com 400', async () => {
    const signed = await signedIn();
    for (const limit of ['0', String(LIMITS.pageSize + 1)]) {
      const response = await call(signed.app, `${API}/projects/tasks?limit=${limit}`, {
        cookie: signed.cookie,
      });
      expect([limit, response.status]).toEqual([limit, 400]);
      expect((await readError(response)).code).toBe('validation_error');
    }
  });

  it('recusa o 51º marco do projeto com 409', async () => {
    const signed = await signedIn();
    const cupolaId = await createCupola(signed);
    const projectId = await createProject(signed, cupolaId);
    for (let index = 0; index < LIMITS.projectMilestones; index += 1) {
      const created = await call(signed.app, `${API}/projects/${projectId}/milestones`, {
        cookie: signed.cookie,
        json: { title: `Marco ${String(index)}`, day: '2027-02-01' },
      });
      expect(created.status).toBe(200);
    }
    const beyond = await call(signed.app, `${API}/projects/${projectId}/milestones`, {
      cookie: signed.cookie,
      json: { title: 'Além do teto', day: '2027-02-02' },
    });
    expect(beyond.status).toBe(409);
    expect((await readError(beyond)).code).toBe('conflict');
  });

  it('recusa a 1 001ª tarefa de primeiro nível do projeto com 409 (6.5)', async () => {
    const signed = await signedIn();
    const cupolaId = await createCupola(signed);
    const projectId = await createProject(signed, cupolaId);
    // A semeadura usa o serviço público; a rota prova o erro da milésima primeira.
    const grant = await signed.vault.login(PASSWORD);
    const ctx = signed.vault.ctx(grant, 'teste-teto-projeto');
    for (let index = 0; index < LIMITS.projectTasks; index += 1) {
      signed.vault.services.tasks.create(ctx, {
        title: `Tarefa ${String(index)}`,
        projectId,
      });
    }
    const beyond = await call(signed.app, `${API}/tasks`, {
      cookie: signed.cookie,
      json: { title: 'Além do teto', projectId },
    });
    expect(beyond.status).toBe(409);
    expect((await readError(beyond)).code).toBe('conflict');

    // Uma avulsa continua entrando, mas levar para o projeto cheio responde 409.
    const free = await createTask(signed, { title: 'Avulsa' });
    const moved = await call(signed.app, `${API}/tasks/${free}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, projectId },
    });
    expect(moved.status).toBe(409);
    expect((await readError(moved)).code).toBe('conflict');
  });

  it('valida a tarefa de projeto, o bloco e o marco com 400', async () => {
    const signed = await signedIn();
    const cupolaId = await createCupola(signed);
    const projectId = await createProject(signed, cupolaId);
    const task = await createTask(signed, { title: 'Comprar tinta', projectId });
    const parent = await createTask(signed, { title: 'Pai' });
    const startAt = tomorrowAt14();

    const invalidTasks: readonly Record<string, unknown>[] = [
      // Subtarefa não entra em projeto (2.4).
      { title: 'Subtarefa', parentId: parent, projectId },
      // Marco só existe com projeto (2.6).
      { title: 'Só marco', milestoneId: MISSING_ID },
      // Campo calculado não entra na escrita (5.7).
      { title: 'Com progresso', projectId, progress: { percent: 50 } },
    ];
    for (const body of invalidTasks) {
      const response = await call(signed.app, `${API}/tasks`, {
        cookie: signed.cookie,
        json: body,
      });
      expect([JSON.stringify(body), response.status]).toEqual([JSON.stringify(body), 400]);
      expect((await readError(response)).code).toBe('validation_error');
    }

    // Bloco: fim antes do início, duração fora de 5–480 e dia atravessado (6.1 e 6.4).
    const nineHundred = startAt + (LIMITS.projectBlockMinutesMax + 1) * 60_000;
    for (const body of [
      { startAt, endAt: startAt - HOUR },
      { startAt, endAt: startAt },
      { startAt, endAt: nineHundred },
      { startAt, endAt: startAt + (LIMITS.projectBlockMinutesMin - 1) * 60_000 },
      { startAt, endAt: startAt + 24 * HOUR },
    ]) {
      const response = await call(signed.app, `${API}/tasks/${task}/time-blocks`, {
        cookie: signed.cookie,
        json: body,
      });
      expect([JSON.stringify(body), response.status]).toEqual([JSON.stringify(body), 400]);
      expect((await readError(response)).code).toBe('validation_error');
    }

    // Fuso inválido no bloco também é entrada inválida (contrato do evento).
    const badCalendar = await call(signed.app, `${API}/tasks/${task}/time-blocks`, {
      cookie: signed.cookie,
      json: { startAt, endAt: startAt + HOUR, calendarId: 'nao-e-uuid' },
    });
    expect(badCalendar.status).toBe(400);
  });
});

describe('CSRF, `Origin` e sessão nas rotas novas (6.1)', () => {
  it('exige sessão, `X-Cupula-Request` e `Origin` no bloco e na leitura da visão', async () => {
    const signed = await signedIn();
    const cupolaId = await createCupola(signed);
    const projectId = await createProject(signed, cupolaId);
    const task = await createTask(signed, { title: 'Pintar parede', projectId });
    const startAt = tomorrowAt14();
    const blockRoute = `${API}/tasks/${task}/time-blocks`;
    const block = { startAt, endAt: startAt + HOUR };

    expect((await call(signed.app, blockRoute, { json: block })).status).toBe(401);
    expect(
      (
        await call(signed.app, blockRoute, {
          cookie: signed.cookie,
          json: block,
          headers: { 'X-Cupula-Request': null },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(signed.app, blockRoute, {
          cookie: signed.cookie,
          json: block,
          headers: { Origin: null },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(signed.app, blockRoute, {
          cookie: signed.cookie,
          json: block,
          headers: { Origin: 'https://exemplo.test' },
        })
      ).status,
    ).toBe(403);

    // Leitura nova: sem sessão é 401, com sessão é 200.
    expect((await call(signed.app, `${API}/projects/tasks`)).status).toBe(401);
    expect(
      (await call(signed.app, `${API}/projects/tasks`, { cookie: signed.cookie })).status,
    ).toBe(200);
    expect((await call(signed.app, `${API}/pages/link-targets?q=reforma`)).status).toBe(401);

    // A escrita de status continua protegida pelo guarda comum (amostra da fase 6).
    const statuses = await readJson(
      await call(signed.app, `${API}/projects/statuses?cupolaId=${cupolaId}`, {
        cookie: signed.cookie,
      }),
    );
    const statusId = text(
      (Array.isArray(statuses.items) ? statuses.items : [])
        .map(idOf)
        .find((id): id is string => id !== null),
    );
    const withoutCsrf = await call(signed.app, `${API}/projects/statuses/${statusId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Outro' },
      headers: { 'X-Cupula-Request': null },
    });
    expect(withoutCsrf.status).toBe(403);
  });
});
