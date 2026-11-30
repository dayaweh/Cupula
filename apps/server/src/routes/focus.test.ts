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
import { API, PORT, call, cleanup, readError, readJson, text } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface FocusHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly app: App;
  readonly cookie: string;
  close(): void;
}

let harness: FocusHarness | undefined;

function current(): FocusHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<FocusHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-focus-test')),
    filesKey: Buffer.alloc(32, 73),
    dbKey: Buffer.alloc(32, 74),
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

const WEEK = '2027-01-11';
const NEXT_WEEK = '2027-01-18';

async function createTask(title: string): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/tasks`, {
    cookie: current().cookie,
    json: { title },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function focusList(weekStart?: string): Promise<Record<string, unknown>> {
  const query = weekStart === undefined ? '' : `?weekStart=${weekStart}`;
  return readJson(
    await call(current().app, `${API}/tasks/focus${query}`, { cookie: current().cookie }),
  );
}

describe('foco da semana', () => {
  it('lista vazio e usa a semana corrente quando não vem weekStart', async () => {
    harness = await openHarness();
    expect(await focusList(WEEK)).toEqual({ items: [], count: 0 });
    expect(await focusList()).toEqual({ items: [], count: 0 });
  });

  it('marca e devolve a tarefa em foco com a semana', async () => {
    harness = await openHarness();
    const task = await createTask('Terminar o capítulo');
    const marked = await call(current().app, `${API}/tasks/${text(task.id)}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });
    expect(marked.status).toBe(200);
    expect(await readJson(marked)).toEqual({ ok: true });

    const list = await focusList(WEEK);
    expect(list.count).toBe(1);
    expect(list.items).toEqual([
      expect.objectContaining({
        id: task.id,
        title: 'Terminar o capítulo',
        status: 'open',
        weekStart: WEEK,
      }),
    ]);
    expect((await focusList(NEXT_WEEK)).items).toEqual([]);
  });

  it('marcar de novo não duplica e desmarcar tira da lista', async () => {
    harness = await openHarness();
    const task = await createTask('Terminar o capítulo');
    const taskId = text(task.id);
    await call(current().app, `${API}/tasks/${taskId}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });
    await call(current().app, `${API}/tasks/${taskId}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });
    expect((await focusList(WEEK)).count).toBe(1);

    const removed = await call(current().app, `${API}/tasks/${taskId}/focus?weekStart=${WEEK}`, {
      method: 'DELETE',
      cookie: current().cookie,
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
    expect(await focusList(WEEK)).toEqual({ items: [], count: 0 });
  });

  it('concluir a tarefa mantém a marca até o fim da semana', async () => {
    harness = await openHarness();
    const task = await createTask('Terminar o capítulo');
    const taskId = text(task.id);
    await call(current().app, `${API}/tasks/${taskId}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });
    await call(current().app, `${API}/tasks/${taskId}/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { baseRevision: Number(task.revision) },
    });
    const list = await focusList(WEEK);
    expect(list.count).toBe(1);
    expect(list.items).toEqual([expect.objectContaining({ id: taskId, status: 'done' })]);
  });

  it('recusa tarefa concluída e semana que não é segunda', async () => {
    harness = await openHarness();
    const task = await createTask('Terminar o capítulo');
    const taskId = text(task.id);
    await call(current().app, `${API}/tasks/${taskId}/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { baseRevision: Number(task.revision) },
    });
    const closed = await call(current().app, `${API}/tasks/${taskId}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });
    expect(closed.status).toBe(400);
    expect((await readError(closed)).code).toBe('focus_task_closed');

    const other = await createTask('Outra tarefa');
    const badWeek = await call(current().app, `${API}/tasks/${text(other.id)}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: '2027-01-12' },
    });
    expect(badWeek.status).toBe(400);
  });

  it('tarefa que não existe responde 404', async () => {
    harness = await openHarness();
    const response = await call(
      current().app,
      `${API}/tasks/01234567-89ab-7def-8123-456789abcdef/focus`,
      {
        method: 'PUT',
        cookie: current().cookie,
        json: { weekStart: WEEK },
      },
    );
    expect(response.status).toBe(404);
  });

  it('devolve o papel do usuário em cada tarefa em foco', async () => {
    harness = await openHarness();
    const personal = await createTask('Terminar o capítulo');
    await call(current().app, `${API}/tasks/${text(personal.id)}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });

    const ctx = current().env.vault.ctx(current().env.grant, 'semente');
    const cupola = current().env.vault.services.cupolas.create(ctx, { name: 'Casa' });
    const project = current().env.vault.services.projects.create(ctx, {
      cupolaId: cupola.id,
      name: 'Reforma',
    });
    const shared = current().env.vault.services.tasks.create(ctx, {
      title: 'Comprar tinta',
      projectId: project.id,
    });
    await call(current().app, `${API}/tasks/${shared.id}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });

    const items = (await focusList(WEEK)).items as { id: string; myRole: string | null }[];
    expect(items.find((item) => item.id === personal.id)?.myRole).toBeNull();
    expect(items.find((item) => item.id === shared.id)?.myRole).toBe('owner');
  });
});

describe('foco da semana: teto', () => {
  it('recusa a 51ª tarefa da semana com focus_limit', async () => {
    harness = await openHarness();
    const ctx = current().env.vault.ctx(current().env.grant, 'semente');
    for (let index = 1; index <= 50; index += 1) {
      const task = current().env.vault.services.tasks.create(ctx, {
        title: `Tarefa ${String(index)}`,
      });
      const response = await call(current().app, `${API}/tasks/${task.id}/focus`, {
        method: 'PUT',
        cookie: current().cookie,
        json: { weekStart: WEEK },
      });
      expect(response.status).toBe(200);
    }
    const extra = current().env.vault.services.tasks.create(ctx, { title: 'A 51ª' });
    const limited = await call(current().app, `${API}/tasks/${extra.id}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });
    expect(limited.status).toBe(400);
    expect((await readError(limited)).code).toBe('focus_limit');
  });
});
