import { afterEach, describe, expect, it, vi } from 'vitest';
import { MCP_LIMITS } from '@cupula/contracts';
import { rawHandle } from '../../../../packages/domain/src/test-helpers.ts';
import { FIXED_NOW } from '../../../../test-support/clock.ts';
import { Hono } from 'hono';
import type { App, AppEnv } from '../env.ts';
import { hostAllowlist } from '../security.ts';
import {
  API,
  call,
  cleanup,
  HOST,
  ORIGIN,
  PASSWORD,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

afterEach(() => {
  cleanup();
});

const MCP = '/mcp';
const ACCEPT = 'application/json, text/event-stream';

interface ClientBody {
  readonly id: string;
  readonly token?: string;
}

async function setup(
  options: { ai?: boolean; scope?: 'read' | 'write'; name?: string } = {},
): Promise<Signed & { client: ClientBody; token: string }> {
  const signed = await signedIn();
  if (options.ai !== false) {
    const enabled = await call(signed.app, `${API}/settings`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { ai: { enabled: true }, password: PASSWORD },
    });
    expect(enabled.status).toBe(200);
  }
  const created = await call(signed.app, `${API}/ai/clients`, {
    cookie: signed.cookie,
    json: {
      name: options.name ?? 'Claude Code',
      password: PASSWORD,
      scope: options.scope ?? 'read',
    },
  });
  expect(created.status).toBe(201);
  const body = (await readJson(created)) as unknown as ClientBody;
  return { ...signed, client: body, token: text(body.token) };
}

interface McpOptions {
  readonly token?: string | null;
  readonly headers?: Readonly<Record<string, string | null>>;
  readonly body?: string;
}

function mcpPost(app: App, body: unknown, options: McpOptions = {}): Promise<Response> {
  const headers = new Headers({
    Host: HOST,
    'Content-Type': 'application/json',
    Accept: ACCEPT,
  });
  if (options.token !== undefined && options.token !== null) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    if (value === null) {
      headers.delete(name);
    } else {
      headers.set(name, value);
    }
  }
  return Promise.resolve(
    app.request(`http://${HOST}${MCP}`, {
      method: 'POST',
      headers,
      body: options.body ?? JSON.stringify(body),
    }),
  );
}

let nextId = 1;

function rpc(method: string, params?: unknown): Record<string, unknown> {
  nextId += 1;
  return {
    jsonrpc: '2.0',
    id: nextId,
    method,
    ...(params === undefined ? {} : { params }),
  };
}

const INITIALIZE = {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'teste', version: '1.0.0' },
};

async function rpcCall(
  signed: Signed,
  token: string,
  method: string,
  params?: unknown,
): Promise<Record<string, unknown>> {
  const response = await mcpPost(signed.app, rpc(method, params), { token });
  expect(response.status).toBe(200);
  return readJson(response);
}

function rpcError(body: Record<string, unknown>): { code: number; message: string } {
  const error = body['error'];
  if (typeof error !== 'object' || error === null) {
    throw new Error('A resposta não trouxe erro JSON-RPC.');
  }
  const record = error as Record<string, unknown>;
  return { code: Number(record['code']), message: String(record['message']) };
}

interface ToolResult {
  readonly result: {
    readonly content: readonly { readonly type: string; readonly text: string }[];
    readonly structuredContent?: Record<string, unknown>;
  };
}

async function callTool(
  signed: Signed,
  token: string,
  name: string,
  args: unknown,
): Promise<Record<string, unknown>> {
  const body = await rpcCall(signed, token, 'tools/call', { name, arguments: args });
  const result = (body as unknown as ToolResult).result;
  const first = result.content[0];
  if (first === undefined) {
    throw new Error('A resposta da ferramenta não trouxe content.');
  }
  return JSON.parse(first.text) as Record<string, unknown>;
}

function todayInSaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(FIXED_NOW));
}

describe('rota POST /mcp (fase 11, 5.1 e 5.3)', () => {
  it('faz initialize, tools/list e tools/call de ida e volta', async () => {
    const signed = await setup({ scope: 'write' });
    const init = await rpcCall(signed, signed.token, 'initialize', INITIALIZE);
    expect((init['result'] as Record<string, unknown>)['serverInfo']).toMatchObject({
      name: 'cupula',
    });

    const listed = await rpcCall(signed, signed.token, 'tools/list', {});
    const tools = (listed['result'] as { tools: readonly { name: string }[] }).tools;
    const names = tools.map((tool) => tool.name);
    expect(names).toContain('buscar');
    expect(names).toContain('criar_nota');
    const buscar = tools.find((tool) => tool.name === 'buscar');
    expect(buscar).toHaveProperty('inputSchema');

    const search = await callTool(signed, signed.token, 'buscar', { texto: 'mercado' });
    expect(search).toHaveProperty('itens');
    const note = await callTool(signed, signed.token, 'criar_nota', {
      titulo: 'Mercado',
      texto: 'lista de compras',
    });
    expect(note['titulo']).toBe('Mercado');
  });

  it('initialize passa com a IA desligada e tools/list dá -32003', async () => {
    const signed = await setup({ ai: false });
    const init = await rpcCall(signed, signed.token, 'initialize', INITIALIZE);
    expect((init['result'] as Record<string, unknown>)['serverInfo']).toMatchObject({
      name: 'cupula',
    });

    const listed = await rpcCall(signed, signed.token, 'tools/list', {});
    expect(rpcError(listed)).toEqual({
      code: -32003,
      message: 'A IA conectada está desligada nas Configurações.',
    });
    const called = await rpcCall(signed, signed.token, 'tools/call', {
      name: 'buscar',
      arguments: { texto: 'mercado' },
    });
    expect(rpcError(called).code).toBe(-32003);
  });

  it('recusa token ausente, errado, revogado e em query string com o mesmo corpo', async () => {
    const signed = await setup();
    const missing = await mcpPost(signed.app, rpc('tools/list', {}), { token: null });
    expect(missing.status).toBe(401);
    expect(missing.headers.get('www-authenticate')).toBe('Bearer');

    const wrong = await mcpPost(signed.app, rpc('tools/list', {}), {
      token: `cmcp_${'a'.repeat(43)}`,
    });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('www-authenticate')).toBe('Bearer');

    const revoked = await setup();
    const revoke = await call(revoked.app, `${API}/ai/clients/${revoked.client.id}/revoke`, {
      method: 'POST',
      cookie: revoked.cookie,
      json: {},
    });
    expect(revoke.status).toBe(200);
    const revokedResponse = await mcpPost(revoked.app, rpc('tools/list', {}), {
      token: revoked.token,
    });
    expect(revokedResponse.status).toBe(401);

    const missingBody = await missing.text();
    const wrongBody = await wrong.text();
    const revokedBody = await revokedResponse.text();
    expect(missingBody).toBe(wrongBody);
    expect(wrongBody).toBe(revokedBody);
    expect(missingBody).not.toContain(signed.token);

    const inQuery = await signed.app.request(`http://${HOST}${MCP}?token=${signed.token}`, {
      method: 'POST',
      headers: {
        Host: HOST,
        Authorization: `Bearer ${signed.token}`,
        'Content-Type': 'application/json',
        Accept: ACCEPT,
      },
      body: JSON.stringify(rpc('tools/list', {})),
    });
    expect(inQuery.status).toBe(401);
  });

  it('21 falhas com um token desconhecido bloqueiam só esse token; o token válido segue passando', async () => {
    const signed = await setup();
    const unknown = `cmcp_${'b'.repeat(43)}`;
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      const response = await mcpPost(signed.app, rpc('tools/list', {}), { token: unknown });
      expect(response.status).toBe(401);
    }
    const blocked = await mcpPost(signed.app, rpc('tools/list', {}), { token: unknown });
    expect(blocked.status).toBe(429);
    const valid = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(valid.status).toBe(200);
  });

  it('60 s depois do bloqueio, o token desconhecido volta a receber 401 e não 429', async () => {
    const signed = await setup();
    const unknown = `cmcp_${'b'.repeat(43)}`;
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      await mcpPost(signed.app, rpc('tools/list', {}), { token: unknown });
    }
    const blocked = await mcpPost(signed.app, rpc('tools/list', {}), { token: unknown });
    expect(blocked.status).toBe(429);

    vi.setSystemTime(FIXED_NOW + 61_000);
    const after = await mcpPost(signed.app, rpc('tools/list', {}), { token: unknown });
    expect(after.status).toBe(401);
  });

  it('21 requisições sem token bloqueiam a chave anônima, também com token na query; o token válido passa', async () => {
    const signed = await setup();
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      const response = await mcpPost(signed.app, rpc('tools/list', {}));
      expect(response.status).toBe(401);
    }
    const blocked = await mcpPost(signed.app, rpc('tools/list', {}));
    expect(blocked.status).toBe(429);

    const inQuery = await signed.app.request(`http://${HOST}${MCP}?token=${signed.token}`, {
      method: 'POST',
      headers: { Host: HOST, 'Content-Type': 'application/json', Accept: ACCEPT },
      body: JSON.stringify(rpc('tools/list', {})),
    });
    expect(inQuery.status).toBe(429);

    const valid = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(valid.status).toBe(200);
  });

  it('201 falhas em tokens diferentes, cada um abaixo de 20, bloqueiam tudo por 60 s, inclusive o válido', async () => {
    const signed = await setup();
    for (let attempt = 1; attempt <= 200; attempt += 1) {
      const response = await mcpPost(signed.app, rpc('tools/list', {}), {
        token: `cmcp_${String(attempt).padStart(43, '0')}`,
      });
      expect(response.status).toBe(401);
    }
    const ceiling = await mcpPost(signed.app, rpc('tools/list', {}), {
      token: `cmcp_${String(201).padStart(43, '0')}`,
    });
    expect(ceiling.status).toBe(429);
    const valid = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(valid.status).toBe(429);

    vi.setSystemTime(FIXED_NOW + 61_000);
    const after = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(after.status).toBe(200);
  });

  it('o dono que já autenticou segue passando durante o bloqueio geral', async () => {
    const signed = await setup();
    const first = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(first.status).toBe(200);
    for (let attempt = 1; attempt <= 200; attempt += 1) {
      const response = await mcpPost(signed.app, rpc('tools/list', {}), {
        token: `cmcp_${String(attempt).padStart(43, '0')}`,
      });
      expect(response.status).toBe(401);
    }
    const ceiling = await mcpPost(signed.app, rpc('tools/list', {}), {
      token: `cmcp_${String(201).padStart(43, '0')}`,
    });
    expect(ceiling.status).toBe(429);
    const owner = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(owner.status).toBe(200);
  });

  it('um token válido que não autenticou antes do bloqueio geral recebe 429', async () => {
    const signed = await setup();
    for (let attempt = 1; attempt <= 201; attempt += 1) {
      await mcpPost(signed.app, rpc('tools/list', {}), {
        token: `cmcp_${String(attempt).padStart(43, '0')}`,
      });
    }
    const stranger = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(stranger.status).toBe(429);
  });

  it('o dono que não autentica há mais de 10 minutos recebe 429 no bloqueio geral novo', async () => {
    const signed = await setup();
    const first = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(first.status).toBe(200);
    vi.setSystemTime(FIXED_NOW + 10 * 60_000 + 1_000);
    for (let attempt = 1; attempt <= 201; attempt += 1) {
      await mcpPost(signed.app, rpc('tools/list', {}), {
        token: `cmcp_${String(attempt).padStart(43, '0')}`,
      });
    }
    const stale = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(stale.status).toBe(429);
  });

  it('as recusas durante o bloqueio geral não contam como falha quando ele acaba', async () => {
    const signed = await setup();
    for (let attempt = 1; attempt <= 201; attempt += 1) {
      await mcpPost(signed.app, rpc('tools/list', {}), {
        token: `cmcp_${String(attempt).padStart(43, '0')}`,
      });
    }
    vi.setSystemTime(FIXED_NOW + 30_000);
    for (let attempt = 1; attempt <= 200; attempt += 1) {
      const refused = await mcpPost(signed.app, rpc('tools/list', {}), {
        token: `cmcp_${String(1000 + attempt).padStart(43, '0')}`,
      });
      expect(refused.status).toBe(429);
    }
    vi.setSystemTime(FIXED_NOW + 61_000);
    const fresh = await mcpPost(signed.app, rpc('tools/list', {}), {
      token: `cmcp_${String(5000).padStart(43, '0')}`,
    });
    expect(fresh.status).toBe(401);
    const next = await mcpPost(signed.app, rpc('tools/list', {}), {
      token: `cmcp_${String(5001).padStart(43, '0')}`,
    });
    expect(next.status).toBe(401);
  });

  it('o token cru não aparece nos logs das falhas, nem no bloqueio', async () => {
    const signed = await setup();
    const unknown = `cmcp_${'c'.repeat(43)}`;
    for (let attempt = 1; attempt <= 21; attempt += 1) {
      await mcpPost(signed.app, rpc('tools/list', {}), { token: unknown });
    }
    expect(JSON.stringify(signed.logs)).not.toContain(unknown);
  });

  it('com o cofre selado responde -32001 a um Bearer válido e 401 ao inválido', async () => {
    const signed = await setup({ ai: false });
    signed.vault.close();
    const sealed = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(sealed.status).toBe(200);
    expect(rpcError(await readJson(sealed))).toEqual({
      code: -32001,
      message: 'A Cúpula está fechada. Abra o app e entre com a senha.',
    });
    const malformed = await mcpPost(signed.app, rpc('tools/list', {}), { token: 'cmcp_curto' });
    expect(malformed.status).toBe(401);
  });

  it('com todas as sessões bloqueadas responde -32002', async () => {
    const signed = await setup();
    const lock = await call(signed.app, `${API}/auth/lock`, {
      method: 'POST',
      cookie: signed.cookie,
      json: {},
    });
    expect(lock.status).toBe(200);
    const locked = await mcpPost(signed.app, rpc('tools/list', {}), { token: signed.token });
    expect(locked.status).toBe(200);
    expect(rpcError(await readJson(locked))).toEqual({
      code: -32002,
      message: 'A Cúpula está bloqueada. Desbloqueie o app para a IA continuar.',
    });
  });

  it('depois de 120 chamadas, tools/list responde -32005 pelo try/catch do handler', async () => {
    const signed = await setup();
    for (let index = 0; index < MCP_LIMITS.callsPerMinute; index += 1) {
      const listed = await rpcCall(signed, signed.token, 'tools/list', {});
      expect(listed['result']).toBeDefined();
    }
    const limited = await rpcCall(signed, signed.token, 'tools/list', {});
    expect(rpcError(limited).code).toBe(-32005);
  });

  it('um módulo desligado por id dá -32004 e um cliente read dá -32006', async () => {
    const signed = await setup({ scope: 'read' });
    const opened = await call(signed.app, `${API}/journal/${todayInSaoPaulo()}/open`, {
      method: 'POST',
      cookie: signed.cookie,
      json: {},
    });
    expect(opened.status).toBe(200);
    const pageId = text((await readJson(opened)).pageId);
    const journal = await rpcCall(signed, signed.token, 'tools/call', {
      name: 'ler_nota',
      arguments: { id: pageId },
    });
    expect(rpcError(journal).code).toBe(-32004);

    const write = await rpcCall(signed, signed.token, 'tools/call', {
      name: 'criar_nota',
      arguments: { titulo: 'Mercado', texto: 'lista' },
    });
    expect(rpcError(write).code).toBe(-32006);
  });

  it('recusa Host e Origin estranhos sem crescer a exceção da rota', async () => {
    const signed = await setup();
    for (const host of ['localhost:4317', '[::1]:4317', 'cupula.localhost:9999']) {
      const response = await mcpPost(signed.app, rpc('tools/list', {}), {
        token: signed.token,
        headers: { Host: host },
      });
      expect(response.status).toBe(403);
    }
    const badOrigin = await mcpPost(signed.app, rpc('tools/list', {}), {
      token: signed.token,
      headers: { Origin: 'http://localhost:4317' },
    });
    expect(badOrigin.status).toBe(403);
    const canonicalOrigin = await mcpPost(signed.app, rpc('tools/list', {}), {
      token: signed.token,
      headers: { Origin: ORIGIN },
    });
    expect(canonicalOrigin.status).toBe(200);
  });

  it('GET e DELETE respondem 405', async () => {
    const signed = await setup();
    const get = await signed.app.request(`http://${HOST}${MCP}`, {
      method: 'GET',
      headers: { Host: HOST, Accept: ACCEPT },
    });
    expect(get.status).toBe(405);
    const del = await signed.app.request(`http://${HOST}${MCP}`, {
      method: 'DELETE',
      headers: { Host: HOST, Accept: ACCEPT },
    });
    expect(del.status).toBe(405);
  });

  it('recusa corpo acima de 256 KiB e Content-Type errado', async () => {
    const signed = await setup();
    const big = 'x'.repeat(MCP_LIMITS.maxBodyBytes + 1);
    const payload = JSON.stringify(rpc('tools/list', {})) + big;
    const tooBig = await mcpPost(signed.app, null, { token: signed.token, body: payload });
    expect(tooBig.status).toBe(413);

    const wrongType = await mcpPost(signed.app, rpc('tools/list', {}), {
      token: signed.token,
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(wrongType.status).toBe(415);
  });

  it('a chamada MCP não mexe em last_seen_at', async () => {
    const signed = await setup();
    const handle = await rawHandle(signed.dataDir);
    try {
      const before = handle.sqlite
        .prepare('SELECT id, last_seen_at FROM sessions ORDER BY id')
        .all();
      await callTool(signed, signed.token, 'buscar', { texto: 'mercado' });
      const after = handle.sqlite
        .prepare('SELECT id, last_seen_at FROM sessions ORDER BY id')
        .all();
      expect(after).toEqual(before);
    } finally {
      handle.close();
    }
  });

  it('as exceções de middleware não vazam para /api/v1', async () => {
    const signed = await signedIn();
    const apiOnLoopback = await call(signed.app, `${API}/mcp`, {
      headers: { Host: '127.0.0.1:4317' },
    });
    expect(apiOnLoopback.status).toBe(403);
    const noCsrf = await call(signed.app, `${API}/mcp`, {
      method: 'POST',
      cookie: signed.cookie,
      json: {},
      headers: { 'X-Cupula-Request': null },
    });
    expect(noCsrf.status).toBe(403);
    const legacy = await signed.app.request('http://cupula.localhost:4317/mcpx', {
      headers: { Host: 'localhost:4317' },
    });
    expect(legacy.status).toBe(308);
  });

  it('um POST em /api/v1 com o Host, o Origin e o corpo que /mcp aceita segue as regras de /api', async () => {
    const signed = await signedIn();
    const body = JSON.stringify({ name: 'Claude Code', password: PASSWORD, scope: 'read' });
    const withoutCsrf = await call(signed.app, `${API}/ai/clients`, {
      method: 'POST',
      cookie: signed.cookie,
      body,
      headers: { 'Content-Type': 'application/json', 'X-Cupula-Request': null },
    });
    expect(withoutCsrf.status).toBe(403);

    const loopbackHost = await call(signed.app, `${API}/ai/clients`, {
      method: 'POST',
      cookie: signed.cookie,
      body,
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:4317' },
    });
    expect(loopbackHost.status).toBe(403);

    const semOrigin = await call(signed.app, `${API}/ai/clients`, {
      method: 'POST',
      cookie: signed.cookie,
      body,
      headers: { 'Content-Type': 'application/json', Origin: null, 'X-Cupula-Request': '1' },
    });
    expect(semOrigin.status).toBe(403);

    const crossSite = await call(signed.app, `${API}/ai/clients`, {
      method: 'POST',
      cookie: signed.cookie,
      body,
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
    });
    expect(crossSite.status).toBe(403);

    const preflight = await call(signed.app, `${API}/ai/clients`, {
      method: 'OPTIONS',
      cookie: signed.cookie,
    });
    expect(preflight.status).toBe(403);

    const aboveMcpLimit = await call(signed.app, `${API}/ai/clients`, {
      method: 'POST',
      cookie: signed.cookie,
      body: 'x'.repeat(MCP_LIMITS.maxBodyBytes + 1),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(aboveMcpLimit.status).toBe(400);

    const aboveApiLimit = await call(signed.app, `${API}/ai/clients`, {
      method: 'POST',
      cookie: signed.cookie,
      body: 'x'.repeat(1024 * 1024 + 1),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(aboveApiLimit.status).toBe(413);
  });

  it('o token nunca aparece no log', async () => {
    const signed = await setup();
    await mcpPost(signed.app, rpc('tools/list', {}), { token: `cmcp_${'c'.repeat(43)}` });
    await mcpPost(signed.app, rpc('tools/list', {}), { token: null });
    await signed.app.request(`http://${HOST}${MCP}?token=${signed.token}`, {
      method: 'POST',
      headers: {
        Host: HOST,
        Authorization: `Bearer ${signed.token}`,
        'Content-Type': 'application/json',
        Accept: ACCEPT,
      },
      body: JSON.stringify(rpc('tools/list', {})),
    });
    expect(JSON.stringify(signed.logs)).not.toContain('cmcp_');
    expect(JSON.stringify(signed.logs)).not.toContain(signed.token);
  });

  it('a descoberta OAuth responde 404 limpo, sem o HTML do app', async () => {
    const signed = await signedIn();
    for (const path of [
      '/.well-known/oauth-authorization-server',
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-anything',
    ]) {
      const response = await call(signed.app, path, { headers: { Host: HOST } });
      expect(response.status).toBe(404);
      expect(response.headers.get('content-type')).not.toContain('text/html');
    }
  });
});

describe('reavaliação do PR #37: ordem, descoberta e porta 80', () => {
  it('a descoberta OAuth também responde 404 com Host 127.0.0.1', async () => {
    const signed = await signedIn();
    const response = await call(signed.app, '/.well-known/oauth-protected-resource', {
      headers: { Host: '127.0.0.1:4317' },
    });
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).not.toContain('text/html');
  });

  it('JSON malformado com token desconhecido dá 401, não -32700', async () => {
    const signed = await setup();
    const response = await mcpPost(signed.app, null, {
      token: `cmcp_${'d'.repeat(43)}`,
      body: '{',
    });
    expect(response.status).toBe(401);
  });

  it('JSON malformado com token válido dá -32700', async () => {
    const signed = await setup();
    const response = await mcpPost(signed.app, null, { token: signed.token, body: '{' });
    expect(response.status).toBe(200);
    expect(rpcError(await readJson(response)).code).toBe(-32700);
  });

  it('lote com tools/call e a IA desligada não executa nada', async () => {
    const signed = await setup({ ai: false });
    const response = await mcpPost(
      signed.app,
      [rpc('tools/call', { name: 'buscar', arguments: { texto: 'mercado' } })],
      { token: signed.token },
    );
    const raw = await response.text();
    expect(raw).not.toContain('"content"');
    expect(raw).not.toContain('structuredContent');
  });

  it('/mcp/ com barra no fim segue as regras normais do app', async () => {
    const signed = await setup();
    const response = await signed.app.request(`http://127.0.0.1:4317${MCP}/`, {
      method: 'POST',
      headers: {
        Host: '127.0.0.1:4317',
        Authorization: `Bearer ${signed.token}`,
        'Content-Type': 'application/json',
        Accept: ACCEPT,
      },
      body: JSON.stringify(rpc('tools/list', {})),
    });
    expect(response.status).toBe(403);
  });

  it('ligar módulos comuns ou repetir a IA ligada não pede senha', async () => {
    const signed = await setup();
    for (const json of [
      { ai: { modules: { travel: true, notes: true } } },
      { ai: { enabled: true } },
    ]) {
      const response = await call(signed.app, `${API}/settings`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json,
      });
      expect(response.status).toBe(200);
    }
  });

  it('na porta 80 o Host 127.0.0.1 sem porta é aceito em /mcp', async () => {
    const app = new Hono<AppEnv>();
    app.use('*', hostAllowlist(80));
    app.post(MCP, (c) => c.text('ok'));
    const response = await app.request('http://127.0.0.1/mcp', {
      method: 'POST',
      headers: { Host: '127.0.0.1' },
    });
    expect(response.status).toBe(200);
  });
});
