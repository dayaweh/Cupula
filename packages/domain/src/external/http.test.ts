import { describe, expect, it } from 'vitest';
import { DomainError } from '../errors.ts';
import { EXTERNAL_HOSTS, fetchBytes, fetchJson, fetchText } from './http.ts';

interface Captured {
  readonly url: string;
  readonly init: RequestInit;
}

function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>): {
  fetcher: typeof fetch;
  calls: Captured[];
} {
  const calls: Captured[] = [];
  const fetcher = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const captured: Captured = { url, init: init ?? {} };
    calls.push(captured);
    return Promise.resolve(handler(url, captured.init));
  };
  return { fetcher: fetcher, calls };
}

async function externalError(promise: Promise<unknown>): Promise<DomainError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) {
      return error;
    }
    throw error;
  }
  throw new Error('esperava um DomainError');
}

describe('http externo: host e caminho fechados (6.2)', () => {
  it('monta a URL só com o host fixo do chamador e as peças validadas', async () => {
    const { fetcher, calls } = fakeFetch(() => new Response('ok'));
    const text = await fetchText(
      { fetch: fetcher },
      {
        host: EXTERNAL_HOSTS.awesomeapi,
        path: '/json/last/EUR-BRL',
        query: { q: 'Sintra & Porto' },
        maxBytes: 1024,
      },
    );
    expect(text).toBe('ok');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      'https://economia.awesomeapi.com.br/json/last/EUR-BRL?q=Sintra+%26+Porto',
    );
  });

  it('recusa host fora da lista fixa antes de qualquer fetch', async () => {
    const { fetcher, calls } = fakeFetch(() => new Response('ok'));
    const error = await externalError(
      fetchText({ fetch: fetcher }, { host: 'evil.test' as never, path: '/x', maxBytes: 16 }),
    );
    expect(error.code).toBe('validation_error');
    expect(calls).toHaveLength(0);
  });

  it('recusa caminho com URL absoluta, barra dupla, `..` e controle', async () => {
    const { fetcher, calls } = fakeFetch(() => new Response('ok'));
    for (const path of [
      'https://evil.test/x',
      '//evil.test/x',
      '/a/../../b',
      '/a/./b',
      '/a b',
      '/a\nb',
      '/a?b=c',
      '/a#b',
    ]) {
      const error = await externalError(
        fetchText({ fetch: fetcher }, { host: EXTERNAL_HOSTS.nominatim, path, maxBytes: 16 }),
      );
      expect(error.code).toBe('validation_error');
    }
    expect(calls).toHaveLength(0);
  });

  it('usa User-Agent genérico, sem credenciais, sem cache e sem redirect', async () => {
    const { fetcher, calls } = fakeFetch(() => new Response('ok'));
    await fetchText(
      { fetch: fetcher },
      { host: EXTERNAL_HOSTS.frankfurter, path: '/v1/latest', maxBytes: 16 },
    );
    const init = calls[0]?.init;
    expect(init?.redirect).toBe('error');
    expect(init?.credentials).toBe('omit');
    expect(init?.cache).toBe('no-store');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(init?.headers);
    expect(headers.get('user-agent')).toBe('Cupula/0.0 (app local)');
    expect(headers.get('accept')).toBe('*/*');
    expect([...headers.keys()].sort()).toEqual(['accept', 'user-agent']);
    expect(headers.get('cookie')).toBeNull();
    expect(headers.get('referer')).toBeNull();
    expect(headers.get('authorization')).toBeNull();
  });
});

describe('http externo: Openverse no mesmo molde (fase 9, 4.6)', () => {
  it('o host do Openverse está na lista fixa', () => {
    expect(EXTERNAL_HOSTS.openverse).toBe('api.openverse.org');
  });

  it('429 vira rate_limited sem vazar o corpo', async () => {
    const { fetcher } = fakeFetch(() => new Response('{"detail":"throttled"}', { status: 429 }));
    const error = await externalError(
      fetchText(
        { fetch: fetcher },
        { host: EXTERNAL_HOSTS.openverse, path: '/v1/images/', maxBytes: 16 },
      ),
    );
    expect(error.code).toBe('rate_limited');
    expect(error.message).not.toContain('throttled');
  });

  it('aceita teto por chamada acima de 2 MiB', async () => {
    const body = 'a'.repeat(3 * 1_024 * 1_024);
    const { fetcher } = fakeFetch(() => new Response(body));
    const bytes = await fetchBytes(
      { fetch: fetcher },
      { host: EXTERNAL_HOSTS.openverse, path: '/v1/images/', maxBytes: 3 * 1_024 * 1_024 },
    );
    expect(bytes.bytes.length).toBe(body.length);
  });

  it('aceita a barra final do caminho fixo do Openverse', async () => {
    const { fetcher, calls } = fakeFetch(() => new Response('{}'));
    await fetchText(
      { fetch: fetcher },
      { host: EXTERNAL_HOSTS.openverse, path: '/v1/images/', query: { q: 'farol' }, maxBytes: 64 },
    );
    expect(calls[0]?.url).toBe('https://api.openverse.org/v1/images/?q=farol');
  });
});

describe('http externo: Open-Meteo no mesmo molde (fase 10, 2.13)', () => {
  it('os dois hosts do Open-Meteo estão na lista fixa', () => {
    expect(EXTERNAL_HOSTS.openmeteo).toBe('api.open-meteo.com');
    expect(EXTERNAL_HOSTS.openmeteoGeo).toBe('geocoding-api.open-meteo.com');
  });

  it('aceita a previsão no host fixo e recusa qualquer outro', async () => {
    const { fetcher, calls } = fakeFetch(() => Response.json({ ok: true }));
    await expect(
      fetchJson(
        { fetch: fetcher },
        {
          host: EXTERNAL_HOSTS.openmeteo,
          path: '/v1/forecast',
          query: { latitude: '-23.55', longitude: '-46.63' },
          maxBytes: 1_024,
        },
      ),
    ).resolves.toEqual({ ok: true });
    expect(calls[0]?.url).toBe(
      'https://api.open-meteo.com/v1/forecast?latitude=-23.55&longitude=-46.63',
    );
    await expect(
      fetchText(
        { fetch: fetcher },
        { host: 'geocoding-api.open-meteo.com.evil.test' as never, path: '/x', maxBytes: 16 },
      ),
    ).rejects.toBeInstanceOf(DomainError);
    expect(calls).toHaveLength(1);
  });
});

describe('http externo: erro fechado (4.9)', () => {
  it('trata resposta não-2xx, redirect bloqueado e falha de socket como network', async () => {
    const nonOk = fakeFetch(() => new Response('erro', { status: 500 }));
    expect(
      (
        await externalError(
          fetchText(
            { fetch: nonOk.fetcher },
            {
              host: EXTERNAL_HOSTS.awesomeapi,
              path: '/x',
              maxBytes: 16,
            },
          ),
        )
      ).code,
    ).toBe('network');

    const redirect = fakeFetch(() => {
      throw new TypeError('redirect mode is error');
    });
    expect(
      (
        await externalError(
          fetchText(
            { fetch: redirect.fetcher },
            {
              host: EXTERNAL_HOSTS.awesomeapi,
              path: '/x',
              maxBytes: 16,
            },
          ),
        )
      ).code,
    ).toBe('network');
  });

  it('separa timeout de falha de rede', async () => {
    const timeout = fakeFetch(() => {
      const error = new Error('tempo esgotado');
      error.name = 'TimeoutError';
      throw error;
    });
    const timedOut = await externalError(
      fetchText(
        { fetch: timeout.fetcher },
        {
          host: EXTERNAL_HOSTS.nominatim,
          path: '/search',
          maxBytes: 16,
        },
      ),
    );
    expect(timedOut.code).toBe('timeout');
    expect(timedOut.message).not.toContain('nominatim');
  });
});

describe('http externo: teto de resposta (4.9)', () => {
  it('aceita o corpo no teto e recusa um byte acima', async () => {
    const atCap = fakeFetch(() => new Response('a'.repeat(64)));
    await expect(
      fetchText(
        { fetch: atCap.fetcher },
        {
          host: EXTERNAL_HOSTS.awesomeapi,
          path: '/x',
          maxBytes: 64,
        },
      ),
    ).resolves.toBe('a'.repeat(64));

    const overCap = fakeFetch(() => new Response('a'.repeat(65)));
    expect(
      (
        await externalError(
          fetchText(
            { fetch: overCap.fetcher },
            {
              host: EXTERNAL_HOSTS.awesomeapi,
              path: '/x',
              maxBytes: 64,
            },
          ),
        )
      ).code,
    ).toBe('network');
  });

  it('devolve bytes crus para tile e glifo', async () => {
    const { fetcher } = fakeFetch(() => new Response(new Uint8Array([0, 1, 2, 255])));
    const bytes = await fetchBytes(
      { fetch: fetcher },
      {
        host: EXTERNAL_HOSTS.openfreemap,
        path: '/planet/4/8/5.pbf',
        maxBytes: 16,
      },
    );
    expect([...bytes.bytes]).toEqual([0, 1, 2, 255]);
  });
});

describe('http externo: JSON', () => {
  it('lê JSON e recusa corpo que não é JSON', async () => {
    const ok = fakeFetch(() => Response.json({ hello: 'mundo' }));
    await expect(
      fetchJson(
        { fetch: ok.fetcher },
        {
          host: EXTERNAL_HOSTS.frankfurter,
          path: '/v1/latest',
          maxBytes: 1024,
        },
      ),
    ).resolves.toEqual({ hello: 'mundo' });

    const invalid = fakeFetch(() => new Response('não é json'));
    expect(
      (
        await externalError(
          fetchJson(
            { fetch: invalid.fetcher },
            {
              host: EXTERNAL_HOSTS.frankfurter,
              path: '/v1/latest',
              maxBytes: 1024,
            },
          ),
        )
      ).code,
    ).toBe('network');
  });
});
