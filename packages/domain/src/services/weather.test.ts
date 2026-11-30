import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { weatherSchema } from '@cupula/contracts';
import type { WeatherPlace } from '@cupula/contracts';
import { newId, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { InvalidStateError, ValidationError } from '../errors.ts';
import { ExternalError } from '../external/http.ts';
import type { WeatherClient } from '../external/open-meteo.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createFakeWeatherClient } from '../test-support/weather-fake.ts';
import type { FakeWeatherClient } from '../test-support/weather-fake.ts';
import { createSettingsService } from './settings.ts';
import type { SettingsService } from './settings.ts';
import { createWeatherService } from './weather.ts';
import type { WeatherService } from './weather.ts';

const HOUR = 60 * 60 * 1_000;

const SAO_PAULO: WeatherPlace = {
  name: 'São Paulo',
  admin: 'São Paulo',
  country: 'Brasil',
  latitude: -23.5505,
  longitude: -46.6333,
  timeZone: 'America/Sao_Paulo',
};

const LISBOA: WeatherPlace = {
  name: 'Lisboa',
  admin: 'Lisboa',
  country: 'Portugal',
  latitude: 38.72,
  longitude: -9.14,
  timeZone: 'Europe/Lisbon',
};

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly fake: FakeWeatherClient;
  readonly weather: WeatherService;
  readonly settings: SettingsService;
  readonly waits: number[];
}

let fixture: Fixture;

async function openFixture(client?: WeatherClient): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-clima-teste')),
    filesKey: Buffer.alloc(32, 131),
    dbKey: Buffer.alloc(32, 132),
    logger: silentLogger,
    now: env.clock.now,
  });
  const fake = createFakeWeatherClient();
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    fake,
    waits: [],
    settings: createSettingsService(core),
    weather: createWeatherService(core, {
      client: client ?? fake.client,
      wait: (ms) => {
        fixture.waits.push(ms);
        env.clock.advance(ms);
        return Promise.resolve();
      },
    }),
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function withCity(city: WeatherPlace | null = SAO_PAULO): void {
  fixture.settings.patch(fixture.ctx, { weather: { city } });
}

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra-pessoa', fixture.env.clock.now);
}

describe('clima: leitura com cidade e cache de 1 hora (2.13)', () => {
  it('sem cidade nos ajustes devolve nada e não chama o cliente', async () => {
    await expect(fixture.weather.read(fixture.ctx)).resolves.toBeNull();
    expect(fixture.fake.callCount()).toBe(0);
  });

  it('busca a previsão com as coordenadas arredondadas a 2 casas e o fuso da cidade', async () => {
    withCity();
    const weather = await fixture.weather.read(fixture.ctx);
    expect(fixture.fake.forecastCalls).toEqual([
      { latitude: -23.55, longitude: -46.63, timeZone: 'America/Sao_Paulo' },
    ]);
    expect(weather).not.toBeNull();
    expect(weatherSchema.parse(weather)).toEqual(weather);
    expect(weather?.city).toEqual(SAO_PAULO);
    expect(weather?.stale).toBe(false);
    expect(weather?.fetchedAt).toBe(fixture.env.clock.now());
  });

  it('traduz o código WMO do agora e dos quatro dias para as 9 condições', async () => {
    withCity();
    const weather = await fixture.weather.read(fixture.ctx);
    expect(weather?.current).toEqual({ temperatureC: 23.4, condition: 'rain' });
    expect(weather?.days).toEqual([
      { day: '2026-11-30', condition: 'cloudy', minC: 18.3, maxC: 27.1 },
      { day: '2026-12-01', condition: 'rain', minC: 17.9, maxC: 24.8 },
      { day: '2026-12-02', condition: 'clear', minC: 19.4, maxC: 30.2 },
      { day: '2026-12-03', condition: 'thunderstorm', minC: 18.1, maxC: 26.5 },
    ]);
  });

  it('código WMO desconhecido cai em nublado em vez de vazar', async () => {
    const client = createFakeWeatherClient({
      forecast: {
        current: { temperatureC: 10, code: 802 },
        days: [{ day: '2026-11-30', code: 42, minC: 8, maxC: 12 }],
      },
    });
    const local = await openFixture(client.client);
    try {
      local.settings.patch(local.ctx, { weather: { city: SAO_PAULO } });
      const weather = await local.weather.read(local.ctx);
      expect(weather?.current.condition).toBe('cloudy');
      expect(weather?.days[0]?.condition).toBe('cloudy');
    } finally {
      local.handle.close();
    }
  });

  it('dentro de 1 hora devolve o cache sem pedir de novo', async () => {
    withCity();
    await fixture.weather.read(fixture.ctx);
    fixture.env.clock.advance(HOUR);
    const again = await fixture.weather.read(fixture.ctx);
    expect(fixture.fake.forecastCalls).toHaveLength(1);
    expect(again?.stale).toBe(false);
    expect(again?.fetchedAt).toBe(fixture.env.clock.now() - HOUR);
  });

  it('passada 1 hora tenta atualizar e grava o dado novo', async () => {
    withCity();
    const first = await fixture.weather.read(fixture.ctx);
    fixture.env.clock.advance(HOUR + 1);
    const second = await fixture.weather.read(fixture.ctx);
    expect(fixture.fake.forecastCalls).toHaveLength(2);
    expect(second?.stale).toBe(false);
    expect(second?.fetchedAt).toBe(fixture.env.clock.now());
    expect(first?.fetchedAt).not.toBe(second?.fetchedAt);
  });

  it('passada 1 hora com falha devolve o último com stale e o fetchedAt antigo', async () => {
    withCity();
    const first = await fixture.weather.read(fixture.ctx);
    fixture.env.clock.advance(HOUR + 1);
    fixture.fake.failNext('forecast');
    const second = await fixture.weather.read(fixture.ctx);
    expect(fixture.fake.forecastCalls).toHaveLength(2);
    expect(second?.stale).toBe(true);
    expect(second?.fetchedAt).toBe(first?.fetchedAt);
    expect(second?.days).toEqual(first?.days);
  });

  it('sem cache e com falha externa devolve nada', async () => {
    withCity();
    fixture.fake.failNext('forecast', 'timeout');
    await expect(fixture.weather.read(fixture.ctx)).resolves.toBeNull();
    expect(fixture.fake.forecastCalls).toHaveLength(1);
  });

  it('cada usuário tem o seu cache para as mesmas coordenadas', async () => {
    withCity();
    await fixture.weather.read(fixture.ctx);
    const other = syntheticUser('Outra pessoa');
    fixture.settings.patch(other, { weather: { city: SAO_PAULO } });
    await fixture.weather.read(other);
    expect(fixture.fake.forecastCalls).toHaveLength(2);
  });

  it('trocar de cidade usa outro cache e pede as coordenadas novas', async () => {
    withCity();
    await fixture.weather.read(fixture.ctx);
    withCity(LISBOA);
    await fixture.weather.read(fixture.ctx);
    expect(fixture.fake.forecastCalls.map((call) => [call.latitude, call.longitude])).toEqual([
      [-23.55, -46.63],
      [38.72, -9.14],
    ]);
  });
});

describe('clima: interruptor "Recursos online" desligado (2.13 e 6.7)', () => {
  it('sem cache e desligado devolve nada, sem nenhum pedido externo', async () => {
    withCity();
    fixture.settings.patch(fixture.ctx, { online: { enabled: false } });
    await expect(fixture.weather.read(fixture.ctx)).resolves.toBeNull();
    expect(fixture.fake.callCount()).toBe(0);
  });

  it('com cache e desligado devolve o cache marcado stale sem pedir de novo', async () => {
    withCity();
    await fixture.weather.read(fixture.ctx);
    expect(fixture.fake.forecastCalls).toHaveLength(1);
    fixture.settings.patch(fixture.ctx, { online: { enabled: false } });
    const offline = await fixture.weather.read(fixture.ctx);
    expect(offline?.stale).toBe(true);
    expect(offline?.current).toEqual({ temperatureC: 23.4, condition: 'rain' });
    expect(fixture.fake.forecastCalls).toHaveLength(1);
  });

  it('desligado recusa a busca de lugares antes do cliente', async () => {
    fixture.settings.patch(fixture.ctx, { online: { enabled: false } });
    await expect(fixture.weather.searchPlaces(fixture.ctx, 'Lisboa')).rejects.toBeInstanceOf(
      InvalidStateError,
    );
    expect(fixture.fake.geocodeCalls).toHaveLength(0);
  });
});

describe('clima: busca de cidade com fila e cache (2.13 e 6.3)', () => {
  it('devolve os lugares do cliente e registra o termo aparado', async () => {
    const places = await fixture.weather.searchPlaces(fixture.ctx, '  Lisboa  ');
    expect(places.items.map((place) => place.name)).toEqual(['São Paulo', 'Lisboa']);
    expect(fixture.fake.geocodeCalls).toEqual([{ name: 'Lisboa' }]);
  });

  it('recusa termo com menos de 2 ou mais de 80 caracteres antes do cliente', async () => {
    for (const term of ['', ' a ', 'a'.repeat(81), 'Lisboa\nPorto']) {
      await expect(fixture.weather.searchPlaces(fixture.ctx, term)).rejects.toBeInstanceOf(
        ValidationError,
      );
    }
    expect(fixture.fake.geocodeCalls).toHaveLength(0);
  });

  it('guarda a busca normalizada por 24 horas e não repete o pedido', async () => {
    await fixture.weather.searchPlaces(fixture.ctx, 'São Paulo');
    fixture.env.clock.advance(23 * HOUR);
    await fixture.weather.searchPlaces(fixture.ctx, '  são   paulo ');
    expect(fixture.fake.geocodeCalls).toHaveLength(1);
    fixture.env.clock.advance(2 * HOUR);
    await fixture.weather.searchPlaces(fixture.ctx, 'São Paulo');
    expect(fixture.fake.geocodeCalls).toHaveLength(2);
  });

  it('não guarda resultado de falha e propaga o erro externo', async () => {
    fixture.fake.failNext('geocode');
    await expect(fixture.weather.searchPlaces(fixture.ctx, 'Lisboa')).rejects.toBeInstanceOf(
      ExternalError,
    );
    fixture.env.clock.advance(1_000);
    await fixture.weather.searchPlaces(fixture.ctx, 'Lisboa');
    expect(fixture.fake.geocodeCalls).toHaveLength(2);
  });

  it('fila de 1 pedido por segundo por usuário', async () => {
    await fixture.weather.searchPlaces(fixture.ctx, 'Lisboa');
    await fixture.weather.searchPlaces(fixture.ctx, 'Porto');
    expect(fixture.fake.geocodeCalls.map((call) => call.name)).toEqual(['Lisboa', 'Porto']);
    expect(fixture.waits).toEqual([1_000]);
  });

  it('a fila de um usuário não segura o pedido de outro', async () => {
    await fixture.weather.searchPlaces(fixture.ctx, 'Lisboa');
    const other = syntheticUser('Outra pessoa');
    await fixture.weather.searchPlaces(other, 'Porto');
    expect(fixture.waits).toEqual([]);
  });

  it('pedidos simultâneos saem em série, um por segundo', async () => {
    await Promise.all([
      fixture.weather.searchPlaces(fixture.ctx, 'Lisboa'),
      fixture.weather.searchPlaces(fixture.ctx, 'Porto'),
      fixture.weather.searchPlaces(fixture.ctx, 'Roma'),
    ]);
    expect(fixture.fake.geocodeCalls.map((call) => call.name)).toEqual(['Lisboa', 'Porto', 'Roma']);
    expect(fixture.waits).toEqual([1_000, 1_000]);
  });

  it('o cache não passa pela fila nem espera', async () => {
    await fixture.weather.searchPlaces(fixture.ctx, 'Lisboa');
    await fixture.weather.searchPlaces(fixture.ctx, 'Lisboa');
    expect(fixture.fake.geocodeCalls).toHaveLength(1);
    expect(fixture.waits).toEqual([]);
  });

  it('guarda no máximo 50 buscas por usuário e despeja a mais antiga', async () => {
    for (let index = 0; index < 500; index += 1) {
      await fixture.weather.searchPlaces(fixture.ctx, `lugar ${index}`);
    }
    expect(fixture.fake.geocodeCalls).toHaveLength(500);
    await fixture.weather.searchPlaces(fixture.ctx, 'lugar 0');
    expect(fixture.fake.geocodeCalls).toHaveLength(501);
    await fixture.weather.searchPlaces(fixture.ctx, 'lugar 499');
    expect(fixture.fake.geocodeCalls).toHaveLength(501);
  });
});
