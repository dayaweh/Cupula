import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Core, createRegistry, silentLogger } from '@cupula/domain';
import { DiskFileStore } from '@cupula/storage';
import { createServices } from '../../../../packages/domain/src/services/index.ts';
import {
  cleanup as cleanupDomain,
  openVault,
  rawHandle,
} from '../../../../packages/domain/src/test-helpers.ts';
import type { OpenVault } from '../../../../packages/domain/src/test-helpers.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import { API, PORT, call, cleanup, readError, readItems, readJson, text } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface ReviewsHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly app: App;
  readonly cookie: string;
  close(): void;
}

let harness: ReviewsHarness | undefined;

function current(): ReviewsHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<ReviewsHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-reviews-test')),
    filesKey: Buffer.alloc(32, 71),
    dbKey: Buffer.alloc(32, 72),
    logger: silentLogger,
    now: env.clock.now,
  });
  const services = createServices(core, {});
  Object.defineProperty(env.vault, 'services', { value: services, configurable: true });
  const app = createApp({
    vault: env.vault,
    port: PORT,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    version: '9.9.9',
    webDist: path.join(env.dataDir, 'sem-front'),
  });
  return {
    env,
    core,
    app,
    cookie: `${SESSION_COOKIE}=${env.grant.token}`,
    close() {
      handle.close();
      cleanupDomain();
    },
  };
}

afterEach(() => {
  harness?.close();
  harness = undefined;
  cleanup();
});

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

const PENDING_WEEK = '2027-01-04';
const CURRENT_WEEK = '2027-01-11';

describe('revisão: pendência', () => {
  it('aponta a semana anterior enquanto ela não tem revisão', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/reviews/pending`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({ weekStart: PENDING_WEEK });
  });

  it('pular a semana limpa a pendência com 204', async () => {
    harness = await openHarness();
    const skipped = await call(current().app, `${API}/reviews/${PENDING_WEEK}/skip`, {
      method: 'POST',
      cookie: current().cookie,
    });
    expect(skipped.status).toBe(200);
    expect(await readJson(skipped)).toMatchObject({
      weekStart: PENDING_WEEK,
      status: 'skipped',
      pageId: null,
    });

    const pending = await call(current().app, `${API}/reviews/pending`, {
      cookie: current().cookie,
    });
    expect(pending.status).toBe(204);
    expect(await pending.text()).toBe('');
  });
  it('pular uma semana já concluída responde 409 conflict e mantém a nota', async () => {
    harness = await openHarness();
    const done = await readJson(
      await call(current().app, `${API}/reviews/${PENDING_WEEK}/complete`, {
        method: 'POST',
        cookie: current().cookie,
        json: { answers: { highlight: 'O mar.' }, keepFocus: [], newFocus: [] },
      }),
    );
    const skipped = await call(current().app, `${API}/reviews/${PENDING_WEEK}/skip`, {
      method: 'POST',
      cookie: current().cookie,
    });
    expect(skipped.status).toBe(409);
    expect((await readError(skipped)).code).toBe('conflict');
    const review = await readJson(
      await call(current().app, `${API}/reviews/${PENDING_WEEK}`, { cookie: current().cookie }),
    );
    expect(review).toMatchObject({ status: 'done', pageId: text(done.pageId) });
  });
});

describe('revisão: concluir', () => {
  it('conclui, grava a nota na coleção "Revisões" e copia o destaque', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/reviews/${PENDING_WEEK}/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: {
        answers: { good: 'A casa cheia.', highlight: 'O mar no fim da tarde.' },
        keepFocus: [],
        newFocus: [],
      },
    });
    expect(response.status).toBe(200);
    const review = await readJson(response);
    expect(review).toMatchObject({
      weekStart: PENDING_WEEK,
      status: 'done',
      highlight: 'O mar no fim da tarde.',
      revision: 1,
    });
    expect(review.answers).toEqual({
      good: 'A casa cheia.',
      highlight: 'O mar no fim da tarde.',
    });
    expect(review.completedAt).toEqual(expect.any(Number));

    const pageId = text(review.pageId);
    const page = await readJson(
      await call(current().app, `${API}/pages/${pageId}`, { cookie: current().cookie }),
    );
    expect(page).toMatchObject({ title: 'Revisão: semana 1 (4 a 10 de jan. de 2027)' });
    const mother = await readJson(
      await call(current().app, `${API}/pages/${text(page.parentId)}`, {
        cookie: current().cookie,
      }),
    );
    expect(mother).toMatchObject({ title: 'Revisões' });

    const pending = await call(current().app, `${API}/reviews/pending`, {
      cookie: current().cookie,
    });
    expect(pending.status).toBe(204);
  });

  it('aplica o foco escolhido na semana seguinte e lista as revisões do ano', async () => {
    harness = await openHarness();
    const created = await call(current().app, `${API}/tasks`, {
      cookie: current().cookie,
      json: { title: 'Terminar o capítulo' },
    });
    const taskId = text((await readJson(created)).id);

    await call(current().app, `${API}/reviews/${PENDING_WEEK}/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { answers: {}, keepFocus: [], newFocus: [taskId] },
    });

    const focus = await readJson(
      await call(current().app, `${API}/tasks/focus?weekStart=${CURRENT_WEEK}`, {
        cookie: current().cookie,
      }),
    );
    expect(focus.count).toBe(1);
    expect(focus.items).toEqual([expect.objectContaining({ id: taskId, weekStart: CURRENT_WEEK })]);

    const items = await readItems(
      await call(current().app, `${API}/reviews?year=2027`, { cookie: current().cookie }),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ weekStart: PENDING_WEEK, status: 'done' });
  });
});

describe('revisão: erros de semana', () => {
  it('semana que não é segunda responde 400 com review_invalid_week', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/reviews/2027-01-05`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(400);
    expect((await readError(response)).code).toBe('review_invalid_week');
  });

  it('semana futura responde 400 com review_future_week', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/reviews/2027-01-18`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(400);
    expect((await readError(response)).code).toBe('review_future_week');
  });

  it('revisão que não existe responde 404', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/reviews/2026-12-28`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(404);
    expect((await readError(response)).message).toBe('Revisão não encontrada.');
  });
});

describe('revisão: resumo da semana', () => {
  it('traz números, gráfico de humor, dinheiro, metas, sonhos, viagens e foco restante', async () => {
    harness = await openHarness();
    const task = await readJson(
      await call(current().app, `${API}/tasks`, {
        cookie: current().cookie,
        json: { title: 'Regar as plantas' },
      }),
    );
    await call(current().app, `${API}/tasks/${text(task.id)}/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { baseRevision: Number(task.revision) },
    });
    await call(current().app, `${API}/journal/2027-01-12`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { mood: 4 },
    });

    const response = await call(current().app, `${API}/reviews/${CURRENT_WEEK}/summary`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    const summary = await readJson(response);
    expect(summary).toMatchObject({
      weekStart: CURRENT_WEEK,
      weekEnd: '2027-01-17',
      numbers: {
        tasksDone: 1,
        tasksOverdue: 0,
        habitMarks: 0,
        habitExpected: 0,
        events: 0,
        moodAverage: 4,
      },
      previous: null,
      mood: [null, 4, null, null, null, null, null],
    });
    expect(summary.money).toMatchObject({
      weekSpentCents: 0,
      monthSpentCents: 0,
      monthBudgetCents: null,
      topExpenses: [],
    });
    expect(record(summary)).toMatchObject({ goals: [], dreams: [], trips: [], focusLeft: [] });
  });

  it('concluir de novo atualiza a mesma nota e as respostas', async () => {
    harness = await openHarness();
    const first = await readJson(
      await call(current().app, `${API}/reviews/${PENDING_WEEK}/complete`, {
        method: 'POST',
        cookie: current().cookie,
        json: { answers: { good: 'Um' }, keepFocus: [], newFocus: [] },
      }),
    );
    const second = await readJson(
      await call(current().app, `${API}/reviews/${PENDING_WEEK}/complete`, {
        method: 'POST',
        cookie: current().cookie,
        json: { answers: { good: 'Dois', highlight: 'Outro' }, keepFocus: [], newFocus: [] },
      }),
    );
    expect(second).toMatchObject({
      weekStart: PENDING_WEEK,
      pageId: first.pageId,
      revision: 2,
      highlight: 'Outro',
    });
    expect(second.answers).toEqual({ good: 'Dois', highlight: 'Outro' });
  });

  it('uma semana pulada pode ser feita depois e vira done', async () => {
    harness = await openHarness();
    const skipped = await readJson(
      await call(current().app, `${API}/reviews/${PENDING_WEEK}/skip`, {
        method: 'POST',
        cookie: current().cookie,
      }),
    );
    expect(skipped).toMatchObject({ status: 'skipped', pageId: null });

    const done = await readJson(
      await call(current().app, `${API}/reviews/${PENDING_WEEK}/complete`, {
        method: 'POST',
        cookie: current().cookie,
        json: { answers: { good: 'Feita depois' }, keepFocus: [], newFocus: [] },
      }),
    );
    expect(done).toMatchObject({ weekStart: PENDING_WEEK, status: 'done' });
    expect(done.pageId).toEqual(expect.any(String));
    expect(done.answers).toEqual({ good: 'Feita depois' });
  });
});
