import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { createAwesomeApiRateClient } from './awesomeapi.ts';
import { ExternalError } from './http.ts';

interface Captured {
  readonly url: string;
}

function fakeFetch(payload: unknown): { fetcher: typeof fetch; calls: Captured[] } {
  const calls: Captured[] = [];
  const fetcher = (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url });
    return Promise.resolve(Response.json(payload));
  };
  return { fetcher: fetcher, calls };
}

const DAILY = [
  { bid: '6.1234', create_date: '2026-11-20 10:00:00', timestamp: '1763632800' },
  { bid: '6.05', create_date: '2026-11-19 10:00:00', timestamp: '1763546400' },
  { bid: '6.2', create_date: '2026-11-18 10:00:00', timestamp: '1763460000' },
];

describe('AwesomeAPI: série diária (2.5)', () => {
  it('pede a série do par no caminho fixo e escala a taxa para 1e8', async () => {
    const { fetcher, calls } = fakeFetch(DAILY);
    const client = createAwesomeApiRateClient({ fetch: fetcher });
    const points = await client.daily('EUR-BRL', 3);
    expect(calls[0]?.url).toBe('https://economia.awesomeapi.com.br/json/daily/EUR-BRL/3');
    expect(points).toEqual([
      { day: '2026-11-20', rateScaled: 612_340_000, source: 'awesomeapi' },
      { day: '2026-11-19', rateScaled: 605_000_000, source: 'awesomeapi' },
      { day: '2026-11-18', rateScaled: 620_000_000, source: 'awesomeapi' },
    ]);
  });

  it('recusa par fora da lista e janela fora de 1–30 antes de qualquer fetch', async () => {
    const { fetcher, calls } = fakeFetch(DAILY);
    const client = createAwesomeApiRateClient({ fetch: fetcher });
    for (const pair of ['eur-brl', 'USD-EUR', 'XXX-BRL', 'EUR-BRL/../x', '']) {
      await expect(client.daily(pair, 3)).rejects.toBeInstanceOf(ValidationError);
    }
    for (const days of [0, 31, 1.5]) {
      await expect(client.daily('EUR-BRL', days)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(calls).toHaveLength(0);
  });

  it('ignora linha sem dia real ou sem taxa válida e mantém a ordem do dia', async () => {
    const { fetcher } = fakeFetch([
      { bid: 'abc', create_date: '2026-11-20 10:00:00' },
      { bid: '0', create_date: '2026-11-19 10:00:00' },
      { bid: '6.10', create_date: '2026-02-30 10:00:00' },
      { bid: '6.123456789', create_date: '2026-11-17 10:00:00' },
      { bid: '5.9876', create_date: '2026-11-16 10:00:00' },
    ]);
    const client = createAwesomeApiRateClient({ fetch: fetcher });
    await expect(client.daily('EUR-BRL', 30)).resolves.toEqual([
      { day: '2026-11-16', rateScaled: 598_760_000, source: 'awesomeapi' },
    ]);
  });

  it('fecha em network quando a resposta não é uma série', async () => {
    const client = createAwesomeApiRateClient({ fetch: fakeFetch({ erro: true }).fetcher });
    await expect(client.daily('EUR-BRL', 3)).rejects.toBeInstanceOf(ExternalError);
  });
});

describe('AwesomeAPI: cotação por data (2.5)', () => {
  it('busca a janela de 30 dias e devolve só o dia pedido', async () => {
    const { fetcher, calls } = fakeFetch(DAILY);
    const client = createAwesomeApiRateClient({ fetch: fetcher });
    await expect(client.on('EUR-BRL', '2026-11-19')).resolves.toEqual({
      day: '2026-11-19',
      rateScaled: 605_000_000,
      source: 'awesomeapi',
    });
    expect(calls[0]?.url).toBe('https://economia.awesomeapi.com.br/json/daily/EUR-BRL/30');
  });

  it('devolve nulo quando o dia não está na janela', async () => {
    const { fetcher } = fakeFetch(DAILY);
    const client = createAwesomeApiRateClient({ fetch: fetcher });
    await expect(client.on('EUR-BRL', '2026-10-01')).resolves.toBeNull();
  });

  it('recusa dia que não existe antes de qualquer fetch', async () => {
    const { fetcher, calls } = fakeFetch(DAILY);
    const client = createAwesomeApiRateClient({ fetch: fetcher });
    for (const day of ['2026-02-30', '20/11/2026', '2026-1-1']) {
      await expect(client.on('EUR-BRL', day)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(calls).toHaveLength(0);
  });
});
