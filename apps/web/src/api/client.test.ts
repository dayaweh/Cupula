import { okSchema, tagSchema } from '@cupula/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest, onSessionSignal, type SessionSignal } from './client.ts';

function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(body), { ...init, headers });
}

function stubFetch(reply: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return Promise.resolve().then(reply);
  });
  return calls;
}

async function failureOf(promise: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof ApiError)) throw new Error('A chamada deveria falhar com ApiError.');
  return error;
}

const signals: SessionSignal[] = [];
const stopListening = onSessionSignal((signal) => {
  signals.push(signal);
});

afterEach(() => {
  signals.length = 0;
});

describe('cliente da API', () => {
  it('GET: mesma origem, com cookie, sem o cabeçalho de alteração e sem corpo', async () => {
    const calls = stubFetch(() => json({ ok: true }));
    await apiRequest({ path: '/tags', query: { limit: 5, cursor: undefined }, schema: okSchema });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('/api/v1/tags?limit=5');
    const headers = new Headers(calls[0]?.init.headers);
    expect(calls[0]?.init.credentials).toBe('same-origin');
    expect(headers.has('X-Cupula-Request')).toBe(false);
    expect(calls[0]?.init.body).toBeUndefined();
  });

  it('requisição de fundo leva X-Cupula-Background: 1; a comum não (SEG-0-05)', async () => {
    const calls = stubFetch(() => json({ ok: true }));
    await apiRequest({ path: '/notifications', schema: okSchema, background: true });
    await apiRequest({ path: '/notifications', schema: okSchema });
    expect(new Headers(calls[0]?.init.headers).get('X-Cupula-Background')).toBe('1');
    expect(new Headers(calls[1]?.init.headers).has('X-Cupula-Background')).toBe(false);
  });

  it.each(['POST', 'PATCH', 'PUT', 'DELETE'] as const)(
    '%s leva X-Cupula-Request: 1 e Content-Type JSON',
    async (method) => {
      const calls = stubFetch(() => json({ ok: true }));
      await apiRequest({ method, path: '/tags', body: { name: 'casa' }, schema: okSchema });

      const headers = new Headers(calls[0]?.init.headers);
      expect(headers.get('X-Cupula-Request')).toBe('1');
      expect(headers.get('Content-Type')).toBe('application/json');
      expect(calls[0]?.init.credentials).toBe('same-origin');
      expect(calls[0]?.init.body).toBe(method === 'DELETE' ? undefined : '{"name":"casa"}');
    },
  );

  it('alteração sem dados manda um objeto JSON vazio', async () => {
    const calls = stubFetch(() => json({ ok: true }));
    await apiRequest({ method: 'POST', path: '/auth/lock', schema: okSchema });
    expect(calls[0]?.init.body).toBe('{}');
  });

  it('transforma o envelope de erro em ApiError', async () => {
    stubFetch(() =>
      json({ error: { code: 'conflict', message: 'Já existe uma tag.' } }, { status: 409 }),
    );
    const error = await failureOf(
      apiRequest({ method: 'POST', path: '/tags', body: {}, schema: tagSchema }),
    );
    expect(error.code).toBe('conflict');
    expect(error.message).toBe('Já existe uma tag.');
    expect(error.status).toBe(409);
    expect(error.retryAfterMs).toBeUndefined();
  });

  it('lê o Retry-After (segundos) como milissegundos', async () => {
    stubFetch(() =>
      json(
        { error: { code: 'rate_limited', message: 'Muitas tentativas.' } },
        { status: 429, headers: { 'Retry-After': '30' } },
      ),
    );
    const error = await failureOf(
      apiRequest({ method: 'POST', path: '/auth/login', schema: okSchema, silent: true }),
    );
    expect(error.status).toBe(429);
    expect(error.code).toBe('rate_limited');
    expect(error.retryAfterMs).toBe(30_000);
  });

  it('204 com emptyAsNull devolve null sem exigir corpo', async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    await expect(
      apiRequest({ path: '/weather', schema: okSchema, emptyAsNull: true }),
    ).resolves.toBeNull();
  });

  it('204 sem emptyAsNull continua sendo resposta inválida', async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    const error = await failureOf(apiRequest({ path: '/weather', schema: okSchema }));
    expect(error.code).toBe('invalid_response');
    expect(error.status).toBe(204);
  });

  it('resposta 200 fora do schema vira erro de resposta inválida', async () => {
    stubFetch(() => json({ id: 'não é um id', name: 3 }));
    const error = await failureOf(apiRequest({ path: '/tags/1', schema: tagSchema }));
    expect(error.code).toBe('invalid_response');
    expect(error.status).toBe(200);
  });

  it('erro sem envelope (ou que não é JSON) também vira resposta inválida', async () => {
    stubFetch(() => new Response('<html>502</html>', { status: 502 }));
    const error = await failureOf(apiRequest({ path: '/tags', schema: okSchema }));
    expect(error.code).toBe('invalid_response');
    expect(error.status).toBe(502);
  });

  it('falha de rede vira network_error com status 0', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    const error = await failureOf(apiRequest({ path: '/tags', schema: okSchema }));
    expect(error.code).toBe('network_error');
    expect(error.status).toBe(0);
  });

  it('401 e 423 avisam o portão de sessão; chamadas silenciosas não', async () => {
    stubFetch(() =>
      json({ error: { code: 'unauthorized', message: 'Sessão inválida.' } }, { status: 401 }),
    );
    await failureOf(apiRequest({ path: '/tags', schema: okSchema }));
    expect(signals).toEqual(['unauthorized']);

    stubFetch(() => json({ error: { code: 'locked', message: 'Bloqueada.' } }, { status: 423 }));
    await failureOf(apiRequest({ path: '/tags', schema: okSchema }));
    expect(signals).toEqual(['unauthorized', 'locked']);

    await failureOf(apiRequest({ path: '/tags', schema: okSchema, silent: true }));
    expect(signals).toEqual(['unauthorized', 'locked']);
  });

  it('para de avisar quem cancelou a inscrição', async () => {
    stopListening();
    stubFetch(() => json({ error: { code: 'locked', message: 'Bloqueada.' } }, { status: 423 }));
    await failureOf(apiRequest({ path: '/tags', schema: okSchema }));
    expect(signals).toEqual([]);
  });
});
