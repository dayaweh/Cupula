import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { EXTERNAL_USER_AGENT, ExternalError } from './http.ts';
import { createOpenverseImageClient, OpenverseRateLimitedError } from './openverse.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const BY = '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0f1111';
const BY_NC = '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0f2222';
const MATURE = '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0f3333';
const CC0 = '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0f4444';
const BY_SA = '0f0a1f5e-0a70-4a2b-9e51-0e8a3f0f5555';

const LIGHTHOUSE = {
  id: BY,
  title: 'Farol na costa',
  creator: 'Ana Fotógrafa',
  creator_url: 'https://exemplo.org/ana',
  license: 'by',
  license_version: '4.0',
  license_url: 'https://creativecommons.org/licenses/by/4.0/',
  foreign_landing_url: 'https://exemplo.org/farol',
  width: 1024,
  height: 768,
  filetype: 'jpg',
  mature: false,
};

function searchPayload(): unknown {
  return {
    result_count: 45,
    page_count: 3,
    page_size: 20,
    page: 2,
    results: [
      LIGHTHOUSE,
      { ...LIGHTHOUSE, id: BY_NC, title: 'Proibida', license: 'by-nc' },
      { ...LIGHTHOUSE, id: MATURE, title: 'Adulto', mature: true },
      {
        ...LIGHTHOUSE,
        id: CC0,
        title: 'Domínio público',
        license: 'cc0',
        creator: null,
        creator_url: null,
        license_version: null,
        license_url: null,
        foreign_landing_url: null,
      },
      { ...LIGHTHOUSE, id: BY_SA, title: 'Compartilha igual', license: 'by-sa' },
    ],
  };
}

interface FakeCall {
  readonly url: string;
  readonly init: RequestInit | undefined;
}

function fakeFetch(responses: (() => Response | Promise<Response>)[]): {
  fetcher: typeof fetch;
  calls: FakeCall[];
} {
  const calls: FakeCall[] = [];
  const fetcher = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    const next = responses.shift();
    return Promise.resolve(next === undefined ? new Response('{}') : next());
  };
  return { fetcher, calls };
}

describe('Openverse: leitura da busca (2.11 e 6.2)', () => {
  it('monta o endereço fixo com o termo, a licença fechada, o filtro adulto e a página', async () => {
    const { fetcher, calls } = fakeFetch([() => Response.json(searchPayload())]);
    const client = createOpenverseImageClient({ fetch: fetcher });
    const page = await client.search('  farol  ', 2);
    expect(calls[0]?.url).toBe(
      'https://api.openverse.org/v1/images/?q=farol&license=cc0%2Cby%2Cby-sa&mature=false&page_size=20&page=2',
    );
    const init = calls[0]?.init;
    expect(init).toMatchObject({
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
    });
    expect(new Headers(init?.headers).get('user-agent')).toBe(EXTERNAL_USER_AGENT);
    expect(new Headers(init?.headers).get('accept')).toBe('application/json');
    expect([...new Headers(init?.headers).keys()].sort()).toEqual(['accept', 'user-agent']);
    expect(page.page).toBe(2);
    expect(page.hasMore).toBe(true);
    expect(page.items).toHaveLength(3);
    expect(page.items[0]).toEqual({
      id: BY,
      title: 'Farol na costa',
      creator: 'Ana Fotógrafa',
      creatorUrl: 'https://exemplo.org/ana',
      license: 'by',
      licenseVersion: '4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      landingUrl: 'https://exemplo.org/farol',
      width: 1024,
      height: 768,
      filetype: 'jpg',
      mature: false,
    });
    expect(page.items.map((item) => item.license)).toEqual(['by', 'cc0', 'by-sa']);
    expect(page.items[1]?.creator).toBeNull();
  });

  it('descarta mature, licença fora da lista, id inválido e corta os textos', async () => {
    const payload = {
      page_count: 1,
      page: 1,
      results: [
        { ...LIGHTHOUSE, id: 'não-é-uuid' },
        { ...LIGHTHOUSE, mature: true },
        { ...LIGHTHOUSE, mature: 'true' },
        { ...LIGHTHOUSE, license: 'by-nc-sa' },
        { ...LIGHTHOUSE, license: 'by-sa', id: BY_SA },
        {
          ...LIGHTHOUSE,
          title: `Farol ${'a'.repeat(400)}`,
          creator: `Ana ${'b'.repeat(300)}`,
          license_version: '9'.repeat(40),
          license_url: `https://exemplo.org/${'c'.repeat(3_000)}`,
          creator_url: 'http://inseguro.exemplo.org/ana',
          foreign_landing_url: 'javascript:alert(1)',
        },
      ],
    };
    const { fetcher } = fakeFetch([() => Response.json(payload)]);
    const client = createOpenverseImageClient({ fetch: fetcher });
    const page = await client.search('farol', 1);
    expect(page.items).toHaveLength(2);
    const capped = page.items[1];
    expect(capped?.title).toHaveLength(200);
    expect(capped?.creator).toHaveLength(200);
    expect(capped?.licenseVersion).toHaveLength(10);
    expect(capped?.licenseUrl).toHaveLength(2_048);
    expect(capped?.creatorUrl).toBeNull();
    expect(capped?.landingUrl).toBeNull();
    expect(page.hasMore).toBe(false);
  });

  it('recusa termo vazio, longo ou com controle e HTML, e página fora de 1 a 5', async () => {
    const { fetcher, calls } = fakeFetch([]);
    const client = createOpenverseImageClient({ fetch: fetcher });
    for (const term of ['', '   ', 'a'.repeat(121), 'farol\ncosta', 'farol <b>', 'farol >']) {
      await expect(client.search(term, 1)).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(client.search('farol', 0)).rejects.toBeInstanceOf(ValidationError);
    await expect(client.search('farol', 6)).rejects.toBeInstanceOf(ValidationError);
    expect(calls).toHaveLength(0);
  });

  it('fecha em network quando o corpo não é JSON ou passa de 256 KiB', async () => {
    const notJson = createOpenverseImageClient({
      fetch: fakeFetch([() => new Response('<html></html>')]).fetcher,
    });
    await expect(notJson.search('farol', 1)).rejects.toBeInstanceOf(ExternalError);

    const huge = createOpenverseImageClient({
      fetch: fakeFetch([() => new Response(JSON.stringify({ pad: 'a'.repeat(262_145) }))]).fetcher,
    });
    await expect(huge.search('farol', 1)).rejects.toBeInstanceOf(ExternalError);
  });

  it('429 vira rate_limited e 500 vira network', async () => {
    const limited = createOpenverseImageClient({
      fetch: fakeFetch([() => new Response('{}', { status: 429 })]).fetcher,
    });
    const error = await limited.search('farol', 1).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(OpenverseRateLimitedError);
    expect(error).toMatchObject({ code: 'rate_limited' });

    const down = createOpenverseImageClient({
      fetch: fakeFetch([() => new Response('{}', { status: 500 })]).fetcher,
    });
    await expect(down.search('farol', 1)).rejects.toBeInstanceOf(ExternalError);
  });

  it('timeout e falha de rede fecham no código externo certo', async () => {
    const timeout = createOpenverseImageClient({
      fetch: () => Promise.reject(Object.assign(new Error('demorou'), { name: 'TimeoutError' })),
    });
    const error = await timeout.search('farol', 1).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(ExternalError);
    expect(error).toMatchObject({ code: 'timeout' });

    const network = createOpenverseImageClient({
      fetch: () => Promise.reject(new TypeError('redirect')),
    });
    await expect(network.search('farol', 1)).rejects.toMatchObject({ code: 'network' });
  });
});

describe('Openverse: repasse da imagem (2.11)', () => {
  it('busca a miniatura no caminho fixo com full_size e devolve os bytes', async () => {
    const { fetcher, calls } = fakeFetch([() => new Response(PNG)]);
    const client = createOpenverseImageClient({ fetch: fetcher });
    const asset = await client.thumb(BY, { fullSize: true });
    expect(calls[0]?.url).toBe(`https://api.openverse.org/v1/images/${BY}/thumb/?full_size=true`);
    expect(calls[0]?.init).toMatchObject({ redirect: 'error', credentials: 'omit' });
    expect(Buffer.from(asset.bytes).equals(PNG)).toBe(true);
    expect(asset.fullSize).toBe(true);
  });

  it('sem full_size chama o caminho sem parâmetro', async () => {
    const { fetcher, calls } = fakeFetch([() => new Response(PNG)]);
    const client = createOpenverseImageClient({ fetch: fetcher });
    const asset = await client.thumb(BY);
    expect(calls[0]?.url).toBe(`https://api.openverse.org/v1/images/${BY}/thumb/`);
    expect(asset.fullSize).toBe(false);
  });

  it('a miniatura grande da queda pede compressed=false', async () => {
    const { fetcher, calls } = fakeFetch([() => new Response(PNG)]);
    const client = createOpenverseImageClient({ fetch: fetcher });
    const asset = await client.thumb(BY, { fullSize: false });
    expect(calls[0]?.url).toBe(`https://api.openverse.org/v1/images/${BY}/thumb/?compressed=false`);
    expect(asset.fullSize).toBe(false);
  });

  it('a original falha sem segunda chamada: a queda é da fila, um pedido por vez', async () => {
    const { fetcher, calls } = fakeFetch([
      () => {
        throw new TypeError('redirect');
      },
      () => new Response(PNG),
    ]);
    const client = createOpenverseImageClient({ fetch: fetcher });
    await expect(client.thumb(BY, { fullSize: true })).rejects.toMatchObject({ code: 'network' });
    expect(calls.map((call) => call.url)).toEqual([
      `https://api.openverse.org/v1/images/${BY}/thumb/?full_size=true`,
    ]);
  });

  it('recusa o redirecionamento sem seguir para outro host', async () => {
    const redirecting = createOpenverseImageClient({
      fetch: () => Promise.reject(new TypeError('redirect mode is set to error')),
    });
    await expect(redirecting.thumb(BY)).rejects.toMatchObject({ code: 'network' });
    const limited = createOpenverseImageClient({
      fetch: () => Promise.reject(new TypeError('redirect mode is set to error')),
    });
    await expect(limited.search('farol', 1)).rejects.toMatchObject({ code: 'network' });
  });

  it('recusa id inválido, imagem acima de 15 MiB e 429', async () => {
    const { fetcher, calls } = fakeFetch([
      () => new Response(Buffer.alloc(15_728_641)),
      () => new Response('{}', { status: 429 }),
    ]);
    const client = createOpenverseImageClient({ fetch: fetcher });
    await expect(client.thumb('não-é-uuid')).rejects.toBeInstanceOf(ValidationError);
    await expect(client.thumb(BY)).rejects.toMatchObject({ code: 'network' });
    await expect(client.thumb(BY)).rejects.toBeInstanceOf(OpenverseRateLimitedError);
    expect(calls).toHaveLength(2);
  });
});
