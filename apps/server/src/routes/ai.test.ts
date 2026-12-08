import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@cupula/contracts';
import { calendars, mcpApprovals, mcpClients, newId, users } from '@cupula/db';
import { rawHandle } from '../../../../packages/domain/src/test-helpers.ts';
import type { DatabaseHandle } from '@cupula/db';
import { FIXED_NOW } from '../../../../test-support/clock.ts';
import type { App } from '../env.ts';
import {
  API,
  call,
  cleanup,
  HOST,
  PASSWORD,
  readError,
  readItems,
  readJson,
  signedIn,
  text,
  WRONG_PASSWORD,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

afterEach(() => {
  cleanup();
});

interface ClientBody {
  readonly id: string;
  readonly name: string;
  readonly scope: string;
  readonly token?: string;
}

async function createClient(
  app: App,
  cookie: string,
  input: { name?: string; password?: string; scope?: string } = {},
): Promise<Response> {
  return call(app, `${API}/ai/clients`, {
    cookie,
    json: {
      name: input.name ?? 'Claude Code',
      password: input.password ?? PASSWORD,
      ...(input.scope === undefined ? {} : { scope: input.scope }),
    },
  });
}

async function createdClient(
  app: App,
  cookie: string,
  scope: 'read' | 'write' = 'read',
): Promise<ClientBody> {
  const response = await createClient(app, cookie, { scope });
  expect(response.status).toBe(201);
  return (await readJson(response)) as unknown as ClientBody;
}

async function enableAi(signed: Signed): Promise<void> {
  const response = await call(signed.app, `${API}/settings`, {
    method: 'PATCH',
    cookie: signed.cookie,
    json: { ai: { enabled: true }, password: PASSWORD },
  });
  expect(response.status).toBe(200);
}

async function mcpRpc(
  signed: Signed,
  token: string,
  method: string,
  params: unknown,
  id = 1,
): Promise<Record<string, unknown>> {
  const response = await signed.app.request(`http://${HOST}/mcp`, {
    method: 'POST',
    headers: {
      Host: HOST,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  expect(response.status).toBe(200);
  return readJson(response);
}

interface ResultBody {
  readonly result: {
    readonly content: readonly { readonly type: string; readonly text: string }[];
  };
}

function resultData(body: Record<string, unknown>): Record<string, unknown> {
  const parsed = body as unknown as ResultBody;
  const first = parsed.result.content[0];
  if (first === undefined) {
    throw new Error('A resposta não trouxe content.');
  }
  return JSON.parse(first.text) as Record<string, unknown>;
}

function insertOtherOwner(handle: DatabaseHandle): {
  clientId: string;
  approvalId: string;
} {
  const now = FIXED_NOW;
  const userId = newId();
  const clientId = newId();
  const approvalId = newId();
  handle.db
    .insert(users)
    .values({
      id: userId,
      createdAt: now,
      updatedAt: now,
      displayName: 'Outra pessoa',
      locale: 'pt-BR',
      timezone: 'UTC',
    })
    .run();
  handle.db
    .insert(mcpClients)
    .values({
      id: clientId,
      userId,
      createdAt: now,
      updatedAt: now,
      name: 'Cliente de outra pessoa',
      tokenHash: 'a'.repeat(64),
      scope: 'read',
    })
    .run();
  handle.db
    .insert(mcpApprovals)
    .values({
      id: approvalId,
      userId,
      clientId,
      createdAt: now,
      updatedAt: now,
      tool: 'apagar_tarefa',
      argsJson: { args: { id: newId() }, itemUpdatedAt: now, subtaskCount: 0 },
      summary: 'Apagar tarefa alheia',
      status: 'pending',
      expiresAt: now + 86_400_000,
    })
    .run();
  return { clientId, approvalId };
}

describe('rotas /ai/* (fase 11, 5.2)', () => {
  it('cria cliente com a senha mestra e mostra o token uma vez só', async () => {
    const signed = await signedIn();
    const missing = await call(signed.app, `${API}/ai/clients`, {
      cookie: signed.cookie,
      json: { name: 'Claude Code' },
    });
    expect(missing.status).toBe(400);
    const wrong = await createClient(signed.app, signed.cookie, { password: WRONG_PASSWORD });
    expect(wrong.status).toBe(401);
    expect((await readError(wrong)).code).toBe('unauthorized');

    const response = await createClient(signed.app, signed.cookie);
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const created = (await readJson(response)) as unknown as ClientBody;
    expect(created.token).toMatch(/^cmcp_[A-Za-z0-9_-]{43}$/);
    expect(created.scope).toBe('read');
    expect(JSON.stringify(created)).not.toContain('tokenHash');

    const list = await call(signed.app, `${API}/ai/clients`, { cookie: signed.cookie });
    expect(list.status).toBe(200);
    const listed = await readJson(list);
    const raw = JSON.stringify(listed);
    expect(raw).not.toContain(created.token ?? '');
    expect(raw).not.toContain('cmcp_');
    expect(raw).not.toContain('tokenHash');
    const items = listed['items'];
    if (!Array.isArray(items)) {
      throw new Error('A lista não trouxe items.');
    }
    expect(items[0]).toMatchObject({ id: created.id, name: 'Claude Code', scope: 'read' });
  });

  it('liga a escrita só com a senha; renomear e revogar não pedem senha', async () => {
    const signed = await signedIn();
    const client = await createdClient(signed.app, signed.cookie);
    const noPassword = await call(signed.app, `${API}/ai/clients/${client.id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { scope: 'write' },
    });
    expect(noPassword.status).toBe(400);
    const wrong = await call(signed.app, `${API}/ai/clients/${client.id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { scope: 'write', password: WRONG_PASSWORD },
    });
    expect(wrong.status).toBe(401);

    const write = await call(signed.app, `${API}/ai/clients/${client.id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { scope: 'write', password: PASSWORD },
    });
    expect(write.status).toBe(200);
    expect((await readJson(write)).scope).toBe('write');

    const rename = await call(signed.app, `${API}/ai/clients/${client.id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { name: 'Outro nome' },
    });
    expect(rename.status).toBe(200);
    expect((await readJson(rename)).name).toBe('Outro nome');

    const revoke = await call(signed.app, `${API}/ai/clients/${client.id}/revoke`, {
      method: 'POST',
      cookie: signed.cookie,
      json: {},
    });
    expect(revoke.status).toBe(200);
    expect((await readJson(revoke)).revokedAt).not.toBeNull();
  });

  it('a IA e os módulos sensíveis pedem a senha; desligar não pede', async () => {
    const signed = await signedIn();
    for (const input of [
      { ai: { enabled: true } },
      { ai: { modules: { finance: true } } },
      { ai: { modules: { people: true } } },
      { ai: { modules: { journal: true } } },
    ]) {
      const noPassword = await call(signed.app, `${API}/settings`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json: input,
      });
      expect(noPassword.status).toBe(403);
      const wrong = await call(signed.app, `${API}/settings`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json: { ...input, password: WRONG_PASSWORD },
      });
      expect(wrong.status).toBe(401);
    }

    await enableAi(signed);
    for (const module of ['finance', 'people', 'journal']) {
      const withPassword = await call(signed.app, `${API}/settings`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json: { ai: { modules: { [module]: true } }, password: PASSWORD },
      });
      expect(withPassword.status).toBe(200);
    }
    const enabled = await call(signed.app, `${API}/settings`, { cookie: signed.cookie });
    expect((await readJson(enabled)).ai).toEqual({
      enabled: true,
      modules: {
        ...DEFAULT_SETTINGS.ai.modules,
        finance: true,
        people: true,
        journal: true,
      },
    });

    const disableAll = await call(signed.app, `${API}/settings`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { ai: { enabled: false, modules: { finance: false, people: false, journal: false } } },
    });
    expect(disableAll.status).toBe(200);
    expect((await readJson(disableAll)).ai).toEqual({
      enabled: false,
      modules: {
        ...DEFAULT_SETTINGS.ai.modules,
        finance: false,
        people: false,
        journal: false,
      },
    });
  });

  it('cliente e pedido de outro usuário dão 404', async () => {
    const signed = await signedIn();
    const handle = await rawHandle(signed.dataDir);
    try {
      const other = insertOtherOwner(handle);
      const patch = await call(signed.app, `${API}/ai/clients/${other.clientId}`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json: { name: 'Invadido' },
      });
      expect(patch.status).toBe(404);
      const revoke = await call(signed.app, `${API}/ai/clients/${other.clientId}/revoke`, {
        method: 'POST',
        cookie: signed.cookie,
        json: {},
      });
      expect(revoke.status).toBe(404);
      const approve = await call(signed.app, `${API}/ai/approvals/${other.approvalId}/approve`, {
        method: 'POST',
        cookie: signed.cookie,
        json: {},
      });
      expect(approve.status).toBe(404);
      const reject = await call(signed.app, `${API}/ai/approvals/${other.approvalId}/reject`, {
        method: 'POST',
        cookie: signed.cookie,
        json: {},
      });
      expect(reject.status).toBe(404);
    } finally {
      handle.close();
    }
  });

  it('pedido de criar evento num Google, aprovado em clique duplo, cria um evento só', async () => {
    const signed = await signedIn();
    await enableAi(signed);
    const client = await createdClient(signed.app, signed.cookie, 'write');
    const calendarId = newId();
    const setup = await rawHandle(signed.dataDir);
    try {
      const owner = setup.sqlite.prepare('SELECT id FROM users').get() as { id: string };
      setup.db
        .insert(calendars)
        .values({
          id: calendarId,
          userId: owner.id,
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
          name: 'Trabalho',
          palette: 'blue',
          position: 5,
          isVisible: true,
          isDefault: false,
          origin: 'google',
          googleCalendarId: 'google-trabalho',
        })
        .run();
    } finally {
      setup.close();
    }

    const created = await mcpRpc(signed, client.token ?? '', 'tools/call', {
      name: 'criar_evento',
      arguments: {
        titulo: 'Reunião de clique duplo',
        calendarioId: calendarId,
        inicio: FIXED_NOW + 3_600_000,
        fim: FIXED_NOW + 7_200_000,
      },
    });
    const pedido = resultData(created)['pedido'] as Record<string, unknown>;
    expect(pedido['status']).toBe('pending');
    const approvalId = text(pedido['id']);

    const [first, second] = await Promise.all([
      call(signed.app, `${API}/ai/approvals/${approvalId}/approve`, {
        method: 'POST',
        cookie: signed.cookie,
        json: {},
      }),
      call(signed.app, `${API}/ai/approvals/${approvalId}/approve`, {
        method: 'POST',
        cookie: signed.cookie,
        json: {},
      }),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect((await readJson(first)).status).toBe('executed');
    expect((await readJson(second)).status).toBe('executed');

    const handle = await rawHandle(signed.dataDir);
    try {
      const counted = handle.sqlite
        .prepare('SELECT COUNT(*) AS total FROM events WHERE title = ?')
        .get('Reunião de clique duplo') as { total: number };
      expect(counted.total).toBe(1);
    } finally {
      handle.close();
    }

    const queried = await mcpRpc(signed, client.token ?? '', 'tools/call', {
      name: 'consultar_pedido',
      arguments: { id: approvalId },
    });
    expect(resultData(queried)['status']).toBe('executed');

    const activity = await call(signed.app, `${API}/ai/activity?kind=approval`, {
      cookie: signed.cookie,
    });
    expect(activity.status).toBe(200);
    const [item] = await readItems(activity);
    expect(item).toMatchObject({ kind: 'approval', tool: 'criar_evento' });
  });

  it('GET /ai/approvals traz a prévia do evento com descrição e lembretes inteiros', async () => {
    const signed = await signedIn();
    await enableAi(signed);
    const client = await createdClient(signed.app, signed.cookie, 'write');
    const calendarId = newId();
    const setup = await rawHandle(signed.dataDir);
    try {
      const owner = setup.sqlite.prepare('SELECT id FROM users').get() as { id: string };
      setup.db
        .insert(calendars)
        .values({
          id: calendarId,
          userId: owner.id,
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
          name: 'Trabalho',
          palette: 'blue',
          position: 5,
          isVisible: true,
          isDefault: false,
          origin: 'google',
          googleCalendarId: 'google-previa',
        })
        .run();
    } finally {
      setup.close();
    }
    const descricao = `Pauta completa.
${'Item de pauta. '.repeat(30)}FIM`;
    await mcpRpc(signed, client.token ?? '', 'tools/call', {
      name: 'criar_evento',
      arguments: {
        titulo: 'Reunião com prévia',
        calendarioId: calendarId,
        inicio: FIXED_NOW + 3_600_000,
        fim: FIXED_NOW + 7_200_000,
        descricao,
        local: 'Sala 2',
        lembretes: [10, 30],
      },
    });

    const listed = await call(signed.app, `${API}/ai/approvals`, { cookie: signed.cookie });
    expect(listed.status).toBe(200);
    const [item] = await readItems(listed);
    const fields = (item?.['preview'] as { fields: { key: string; value: string }[] }).fields;
    const valueOf = (key: string) => fields.find((field) => field.key === key)?.value;
    expect(valueOf('titulo')).toBe('Reunião com prévia');
    expect(valueOf('descricao')).toBe(descricao);
    expect(valueOf('local')).toBe('Sala 2');
    expect(valueOf('lembretes')).toBe('10 min antes, 30 min antes');
  });

  it('pedido vencido antes da tarefa dá expired e não apaga nada', async () => {
    const signed = await signedIn();
    await enableAi(signed);
    const client = await createdClient(signed.app, signed.cookie, 'write');
    const taskResponse = await call(signed.app, `${API}/tasks`, {
      cookie: signed.cookie,
      json: { title: 'Pagar IPTU' },
    });
    const taskId = text((await readJson(taskResponse)).id);
    const created = await mcpRpc(signed, client.token ?? '', 'tools/call', {
      name: 'apagar_tarefa',
      arguments: { id: taskId },
    });
    const pedido = resultData(created)['pedido'] as Record<string, unknown>;
    const approvalId = text(pedido['id']);

    const handle = await rawHandle(signed.dataDir);
    try {
      handle.sqlite
        .prepare('UPDATE mcp_approvals SET expires_at = ? WHERE id = ?')
        .run(FIXED_NOW - 1_000, approvalId);
    } finally {
      handle.close();
    }

    const approve = await call(signed.app, `${API}/ai/approvals/${approvalId}/approve`, {
      method: 'POST',
      cookie: signed.cookie,
      json: {},
    });
    expect(approve.status).toBe(200);
    expect((await readJson(approve)).status).toBe('expired');
    expect(
      (await call(signed.app, `${API}/tasks/${taskId}`, { cookie: signed.cookie })).status,
    ).toBe(200);
  });

  it('informa a porta do servidor e o caminho da ponte para as receitas', async () => {
    const signed = await signedIn();
    const response = await call(signed.app, `${API}/ai/connection`, { cookie: signed.cookie });
    expect(response.status).toBe(200);
    const body = (await readJson(response)) as { port: number; bridgePath: string };
    expect(body.port).toBe(4317);
    expect(path.isAbsolute(body.bridgePath)).toBe(true);
    expect(body.bridgePath.endsWith(path.join('scripts', 'mcp-ponte.ts'))).toBe(true);
    expect(existsSync(body.bridgePath)).toBe(true);
    expect((await call(signed.app, `${API}/ai/connection`)).status).toBe(401);
  });

  it('recusa sem sessão, sem CSRF e com Origin estranho', async () => {
    const signed = await signedIn();
    expect((await call(signed.app, `${API}/ai/clients`)).status).toBe(401);
    expect((await call(signed.app, `${API}/ai/activity`)).status).toBe(401);
    const noCsrf = await call(signed.app, `${API}/ai/clients`, {
      cookie: signed.cookie,
      json: { name: 'Claude Code', password: PASSWORD },
      headers: { 'X-Cupula-Request': null },
    });
    expect(noCsrf.status).toBe(403);
    const wrongOrigin = await call(signed.app, `${API}/ai/clients`, {
      cookie: signed.cookie,
      json: { name: 'Claude Code', password: PASSWORD },
      headers: { Origin: 'http://localhost:4317' },
    });
    expect(wrongOrigin.status).toBe(403);
  });
});
