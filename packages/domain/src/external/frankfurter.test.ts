import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { createFrankfurterRateClient } from './frankfurter.ts';
import { ExternalError } from './http.ts';

function fakeFetch(payload: unknown): { fetcher: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetcher = (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    return Promise.resolve(Response.json(payload));
  };
  return { fetcher: fetcher, calls };
}

describe('Frankfurter: série diária (2.5)', () => {
  it('pede a série do intervalo até hoje, com base e BRL, e escala as taxas', async () => {
    const { fetcher, calls } = fakeFetch({
      base: 'EUR',
      start_date: '2026-11-18',
      end_date: '2026-11-20',
      rates: {
        '2026-11-18': { BRL: 6.1 },
        '2026-11-19': { BRL: 6.2 },
        '2026-11-20': { BRL: 6.1234 },
      },
    });
    const client = createFrankfurterRateClient({ fetch: fetcher, today: () => '2026-11-20' });
    const points = await client.daily('EUR-BRL', 3);
    expect(calls[0]).toBe(
      'https://api.frankfurter.app/v1/2026-11-18..2026-11-20?base=EUR&symbols=BRL',
    );
    expect(points).toEqual([
      { day: '2026-11-18', rateScaled: 610_000_000, source: 'frankfurter' },
      { day: '2026-11-19', rateScaled: 620_000_000, source: 'frankfurter' },
      { day: '2026-11-20', rateScaled: 612_340_000, source: 'frankfurter' },
    ]);
  });

  it('recusa par fora da lista e janela fora de 1–30 antes de qualquer fetch', async () => {
    const { fetcher, calls } = fakeFetch({ rates: {} });
    const client = createFrankfurterRateClient({ fetch: fetcher, today: () => '2026-11-20' });
    for (const pair of ['EUR-USD', 'XXX-BRL', 'BRL-BRL', 'eur-brl']) {
      await expect(client.daily(pair, 3)).rejects.toBeInstanceOf(ValidationError);
    }
    for (const days of [0, 31, 2.5]) {
      await expect(client.daily('EUR-BRL', days)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(calls).toHaveLength(0);
  });

  it('fecha em network quando a resposta não traz taxas por dia', async () => {
    const single = fakeFetch({ rates: { '2026-11-20': { BRL: 6.12 } } });
    const oneDay = createFrankfurterRateClient({
      fetch: single.fetcher,
      today: () => '2026-11-20',
    });
    await expect(oneDay.daily('EUR-BRL', 1)).resolves.toEqual([
      { day: '2026-11-20', rateScaled: 612_000_000, source: 'frankfurter' },
    ]);
    expect(single.calls[0]).toBe('https://api.frankfurter.app/v1/2026-11-20?base=EUR&symbols=BRL');

    const client = createFrankfurterRateClient({
      fetch: fakeFetch({ rates: { '2026-11-20': { BRL: 'seis' } } }).fetcher,
      today: () => '2026-11-20',
    });
    const points = await client.daily('EUR-BRL', 1);
    expect(points).toEqual([]);

    const malformed = createFrankfurterRateClient({
      fetch: fakeFetch(['nada']).fetcher,
      today: () => '2026-11-20',
    });
    await expect(malformed.daily('EUR-BRL', 1)).rejects.toBeInstanceOf(ExternalError);
  });
});

describe('Frankfurter: cotação por data (2.5)', () => {
  it('pede a data exata e devolve o dia que o Banco Central informou', async () => {
    const { fetcher, calls } = fakeFetch({
      base: 'EUR',
      date: '2026-11-20',
      rates: { BRL: 6.1234 },
    });
    const client = createFrankfurterRateClient({ fetch: fetcher, today: () => '2026-11-20' });
    await expect(client.on('EUR-BRL', '2026-11-21')).resolves.toEqual({
      day: '2026-11-20',
      rateScaled: 612_340_000,
      source: 'frankfurter',
    });
    expect(calls[0]).toBe('https://api.frankfurter.app/v1/2026-11-21?base=EUR&symbols=BRL');
  });

  it('recusa dia inválido e resposta sem a moeda', async () => {
    const { fetcher } = fakeFetch({ base: 'EUR', date: '2026-11-20', rates: {} });
    const client = createFrankfurterRateClient({ fetch: fetcher, today: () => '2026-11-20' });
    await expect(client.on('EUR-BRL', '2026-02-30')).rejects.toBeInstanceOf(ValidationError);
    await expect(client.on('EUR-BRL', '2026-11-20')).rejects.toBeInstanceOf(ExternalError);
  });
});
