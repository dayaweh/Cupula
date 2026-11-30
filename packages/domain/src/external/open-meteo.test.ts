import { describe, expect, it, vi } from 'vitest';
import { ValidationError } from '../errors.ts';
import { ExternalError } from './http.ts';
import { createOpenMeteoWeatherClient } from './open-meteo.ts';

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
  return { fetcher, calls };
}

const FORECAST = {
  current: { temperature_2m: 23.4, weather_code: 61 },
  daily: {
    time: ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'],
    weather_code: [3, 61, 0, 95],
    temperature_2m_max: [27.1, 24.8, 30.2, 26.5],
    temperature_2m_min: [18.3, 17.9, 19.4, 18.1],
  },
};

const GEOCODE = {
  results: [
    {
      name: 'São Paulo',
      admin1: 'São Paulo',
      country: 'Brasil',
      latitude: -23.5505,
      longitude: -46.6333,
      timezone: 'America/Sao_Paulo',
    },
  ],
};

describe('cliente do Open-Meteo: previsão (2.13 e 4.3)', () => {
  it('pede a previsão com os parâmetros fechados e as coordenadas arredondadas a 2 casas', async () => {
    const { fetcher, calls } = fakeFetch(() => Response.json(FORECAST));
    const client = createOpenMeteoWeatherClient({ fetch: fetcher });
    await client.forecast(-23.5505, -46.6333, 'America/Sao_Paulo');
    const url = new URL(calls[0]?.url ?? '');
    expect(url.host).toBe('api.open-meteo.com');
    expect(url.pathname).toBe('/v1/forecast');
    expect(url.searchParams.get('latitude')).toBe('-23.55');
    expect(url.searchParams.get('longitude')).toBe('-46.63');
    expect(url.searchParams.get('current')).toBe('temperature_2m,weather_code');
    expect(url.searchParams.get('daily')).toBe(
      'weather_code,temperature_2m_max,temperature_2m_min',
    );
    expect(url.searchParams.get('forecast_days')).toBe('4');
    expect(url.searchParams.get('timezone')).toBe('America/Sao_Paulo');
    expect([...url.searchParams.keys()].sort()).toEqual([
      'current',
      'daily',
      'forecast_days',
      'latitude',
      'longitude',
      'timezone',
    ]);
  });

  it('devolve o agora e os quatro dias com código, mínima e máxima', async () => {
    const { fetcher } = fakeFetch(() => Response.json(FORECAST));
    const client = createOpenMeteoWeatherClient({ fetch: fetcher });
    const forecast = await client.forecast(-23.55, -46.63, 'America/Sao_Paulo');
    expect(forecast.current).toEqual({ temperatureC: 23.4, code: 61 });
    expect(forecast.days).toEqual([
      { day: '2026-11-30', code: 3, minC: 18.3, maxC: 27.1 },
      { day: '2026-12-01', code: 61, minC: 17.9, maxC: 24.8 },
      { day: '2026-12-02', code: 0, minC: 19.4, maxC: 30.2 },
      { day: '2026-12-03', code: 95, minC: 18.1, maxC: 26.5 },
    ]);
  });

  it('recusa resposta fora do formato, com listas de tamanhos diferentes ou com mais de 4 dias', async () => {
    const bodies = [
      {},
      { current: { temperature_2m: '23', weather_code: 61 }, daily: FORECAST.daily },
      { ...FORECAST, daily: { ...FORECAST.daily, weather_code: [3, 61] } },
      { ...FORECAST, daily: { ...FORECAST.daily, time: ['ontem'] } },
      {
        ...FORECAST,
        daily: {
          time: ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'],
          weather_code: [3, 61, 0, 95, 1],
          temperature_2m_max: [27.1, 24.8, 30.2, 26.5, 25],
          temperature_2m_min: [18.3, 17.9, 19.4, 18.1, 17],
        },
      },
    ];
    for (const body of bodies) {
      const { fetcher } = fakeFetch(() => Response.json(body));
      const client = createOpenMeteoWeatherClient({ fetch: fetcher });
      await expect(client.forecast(-23.55, -46.63, 'America/Sao_Paulo')).rejects.toBeInstanceOf(
        ExternalError,
      );
    }
  });

  it('usa 8 s de timeout por padrão no pedido externo', async () => {
    const captured: number[] = [];
    const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      captured.push(ms);
      return new AbortController().signal;
    });
    try {
      const { fetcher } = fakeFetch(() => Response.json(FORECAST));
      await createOpenMeteoWeatherClient({ fetch: fetcher }).forecast(
        -23.55,
        -46.63,
        'America/Sao_Paulo',
      );
      expect(captured).toEqual([8_000]);
    } finally {
      spy.mockRestore();
    }
  });

  it('deixa o relógio ser encurtado no teste e devolve timeout', async () => {
    const { fetcher } = fakeFetch((_url, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          const error = new Error('tempo esgotado');
          error.name = 'TimeoutError';
          reject(error);
        });
      });
    });
    const client = createOpenMeteoWeatherClient({ fetch: fetcher, timeoutMs: 10 });
    await expect(client.forecast(-23.55, -46.63, 'America/Sao_Paulo')).rejects.toMatchObject({
      code: 'timeout',
    });
  });

  it('recusa coordenada fora da faixa e fuso inválido antes do fetch', async () => {
    const { fetcher, calls } = fakeFetch(() => Response.json(FORECAST));
    const client = createOpenMeteoWeatherClient({ fetch: fetcher });
    await expect(client.forecast(91, -46.63, 'America/Sao_Paulo')).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(client.forecast(-23.55, 181, 'America/Sao_Paulo')).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(client.forecast(-23.55, -46.63, 'Marte/Olympus')).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(calls).toHaveLength(0);
  });

  it('recusa corpo maior que 256 KiB antes de interpretar', async () => {
    const { fetcher } = fakeFetch(() =>
      Response.json({ padding: 'a'.repeat(256 * 1_024), ...FORECAST }),
    );
    const client = createOpenMeteoWeatherClient({ fetch: fetcher });
    await expect(client.forecast(-23.55, -46.63, 'America/Sao_Paulo')).rejects.toMatchObject({
      code: 'network',
    });
  });
});

describe('cliente do Open-Meteo: busca de cidade (2.13 e 6.3)', () => {
  it('pede o lugar com nome, 8 resultados, idioma pt e formato json', async () => {
    const { fetcher, calls } = fakeFetch(() => Response.json(GEOCODE));
    const client = createOpenMeteoWeatherClient({ fetch: fetcher });
    const places = await client.geocode('São Paulo');
    const url = new URL(calls[0]?.url ?? '');
    expect(url.host).toBe('geocoding-api.open-meteo.com');
    expect(url.pathname).toBe('/v1/search');
    expect(url.searchParams.get('name')).toBe('São Paulo');
    expect(url.searchParams.get('count')).toBe('8');
    expect(url.searchParams.get('language')).toBe('pt');
    expect(url.searchParams.get('format')).toBe('json');
    expect([...url.searchParams.keys()].sort()).toEqual(['count', 'format', 'language', 'name']);
    expect(places).toEqual([
      {
        name: 'São Paulo',
        admin: 'São Paulo',
        country: 'Brasil',
        latitude: -23.5505,
        longitude: -46.6333,
        timeZone: 'America/Sao_Paulo',
      },
    ]);
  });

  it('descarta resultado sem nome, país, coordenada ou fuso e mantém os válidos', async () => {
    const { fetcher } = fakeFetch(() =>
      Response.json({
        results: [
          {
            name: 'Lisboa',
            admin1: 'Lisboa',
            country: 'Portugal',
            latitude: 38.72,
            longitude: -9.14,
            timezone: 'Europe/Lisbon',
          },
          {
            name: '',
            country: 'Portugal',
            latitude: 38.72,
            longitude: -9.14,
            timezone: 'Europe/Lisbon',
          },
          {
            name: 'Fora',
            country: 'Brasil',
            latitude: 120,
            longitude: -9.14,
            timezone: 'America/Sao_Paulo',
          },
          { name: 'Sem fuso', country: 'Brasil', latitude: -23, longitude: -46 },
          {
            name: 'Brasília',
            country: 'Brasil',
            latitude: -15.78,
            longitude: -47.93,
            timezone: 'America/Sao_Paulo',
          },
        ],
      }),
    );
    const client = createOpenMeteoWeatherClient({ fetch: fetcher });
    const places = await client.geocode('capital');
    expect(places.map((place) => place.name)).toEqual(['Lisboa', 'Brasília']);
    expect(places[0]?.admin).toBe('Lisboa');
    expect(places[1]?.admin).toBeNull();
  });

  it('sem resultados devolve lista vazia e resposta fora do formato vira falha externa', async () => {
    const empty = fakeFetch(() => Response.json({ generationtime_ms: 0.1 }));
    await expect(
      createOpenMeteoWeatherClient({ fetch: empty.fetcher }).geocode('Nárnia'),
    ).resolves.toEqual([]);

    const garbage = fakeFetch(() => Response.json({ results: [42] }));
    await expect(
      createOpenMeteoWeatherClient({ fetch: garbage.fetcher }).geocode('Nárnia'),
    ).resolves.toEqual([]);

    for (const body of [[], 'texto', { results: 'nada' }, { results: {} }]) {
      const broken = fakeFetch(() => Response.json(body));
      await expect(
        createOpenMeteoWeatherClient({ fetch: broken.fetcher }).geocode('Nárnia'),
      ).rejects.toBeInstanceOf(ExternalError);
    }
  });
});
