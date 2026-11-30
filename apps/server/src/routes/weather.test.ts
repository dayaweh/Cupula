import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCupula, silentLogger } from '@cupula/domain';
import type { Vault } from '@cupula/domain';
import {
  TEST_KDF,
  cleanup as cleanupDomain,
  createClock,
  tempDir,
} from '../../../../packages/domain/src/test-helpers.ts';
import type { TestClock } from '../../../../packages/domain/src/test-helpers.ts';
import {
  createFakeWeatherClient,
  type FakeWeatherClient,
} from '../../../../packages/domain/src/test-support/weather-fake.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import { API, PASSWORD, PORT, call, readError, readItems, readJson } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface WeatherHarness {
  readonly vault: Vault;
  readonly clock: TestClock;
  readonly app: App;
  readonly cookie: string;
  readonly weather: FakeWeatherClient;
  close(): void;
}

let harness: WeatherHarness | undefined;

function current(): WeatherHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<WeatherHarness> {
  const dataDir = tempDir();
  const clock = createClock();
  const weather = createFakeWeatherClient();
  const vault = createCupula({
    dataDir,
    now: clock.now,
    testKdf: TEST_KDF,
    logger: silentLogger,
    external: { weather: weather.client },
  });
  const grant = await vault.setup(PASSWORD);
  const app = createApp({
    vault,
    port: PORT,
    logger: silentLogger,
    version: '9.9.9',
    webDist: path.join(dataDir, 'sem-front'),
  });
  return {
    vault,
    clock,
    app,
    cookie: `${SESSION_COOKIE}=${grant.token}`,
    weather,
    close() {
      vault.close();
      cleanupDomain();
    },
  };
}

afterEach(() => {
  harness?.close();
  harness = undefined;
});

const SAO_PAULO = {
  name: 'São Paulo',
  admin: 'São Paulo',
  country: 'Brasil',
  latitude: -23.5505,
  longitude: -46.6333,
  timeZone: 'America/Sao_Paulo',
};

async function patchSettings(json: Record<string, unknown>): Promise<void> {
  const response = await call(current().app, `${API}/settings`, {
    method: 'PATCH',
    cookie: current().cookie,
    json,
  });
  expect(response.status).toBe(200);
}

async function chooseCity(): Promise<void> {
  await patchSettings({ weather: { city: SAO_PAULO } });
}

async function weather(): Promise<Response> {
  return call(current().app, `${API}/weather`, { cookie: current().cookie });
}

describe('clima: busca de cidade', () => {
  it('repassa o termo ao cliente e devolve os lugares', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/weather/places?q=São Paulo`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    const items = await readItems(response);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ name: 'São Paulo', timeZone: 'America/Sao_Paulo' });
    expect(current().weather.geocodeCalls).toEqual([{ name: 'São Paulo' }]);
  });

  it('termo curto responde 400 e falha externa responde 502', async () => {
    harness = await openHarness();
    const short = await call(current().app, `${API}/weather/places?q=a`, {
      cookie: current().cookie,
    });
    expect(short.status).toBe(400);

    current().weather.failNext('geocode', 'timeout');
    const failed = await call(current().app, `${API}/weather/places?q=Lisboa`, {
      cookie: current().cookie,
    });
    expect(failed.status).toBe(502);
    expect((await readError(failed)).code).toBe('external_unavailable');
  });

  it('com "Recursos online" desligado responde 503 e não chama fora', async () => {
    harness = await openHarness();
    await patchSettings({ online: { enabled: false } });
    const response = await call(current().app, `${API}/weather/places?q=Lisboa`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(503);
    expect((await readError(response)).code).toBe('online_disabled');
    expect(current().weather.geocodeCalls).toEqual([]);
  });
});

describe('clima: previsão', () => {
  it('sem cidade escolhida responde 204', async () => {
    harness = await openHarness();
    const response = await weather();
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });

  it('pede as coordenadas arredondadas e traduz os códigos WMO', async () => {
    harness = await openHarness();
    await chooseCity();
    const response = await weather();
    expect(response.status).toBe(200);
    const forecast = await readJson(response);
    expect(forecast).toMatchObject({
      city: SAO_PAULO,
      current: { temperatureC: 23.4, condition: 'rain' },
      stale: false,
      fetchedAt: current().clock.now(),
    });
    expect(forecast.days).toEqual([
      { day: '2026-11-30', condition: 'cloudy', minC: 18.3, maxC: 27.1 },
      { day: '2026-12-01', condition: 'rain', minC: 17.9, maxC: 24.8 },
      { day: '2026-12-02', condition: 'clear', minC: 19.4, maxC: 30.2 },
      { day: '2026-12-03', condition: 'thunderstorm', minC: 18.1, maxC: 26.5 },
    ]);
    expect(current().weather.forecastCalls).toEqual([
      { latitude: -23.55, longitude: -46.63, timeZone: 'America/Sao_Paulo' },
    ]);
  });

  it('cache de uma hora evita nova chamada; falha depois devolve stale', async () => {
    harness = await openHarness();
    await patchSettings({ autoLockMinutes: 1_440 });
    await chooseCity();
    const first = await readJson(await weather());
    await readJson(await weather());
    expect(current().weather.forecastCalls).toHaveLength(1);

    current().clock.advance(2 * 60 * 60 * 1_000);
    current().weather.failNext('forecast', 'network');
    const stale = await weather();
    expect(stale.status).toBe(200);
    expect(await readJson(stale)).toMatchObject({
      stale: true,
      fetchedAt: first.fetchedAt,
      current: { temperatureC: 23.4, condition: 'rain' },
    });
    expect(current().weather.forecastCalls).toHaveLength(2);
  });

  it('sem rede e sem dados, ou desligado, responde 204 sem chamar fora', async () => {
    harness = await openHarness();
    await chooseCity();
    await patchSettings({ online: { enabled: false } });
    const noCache = await weather();
    expect(noCache.status).toBe(204);
    expect(current().weather.callCount()).toBe(0);
  });

  it('desligado com cache devolve o último dado marcado como stale', async () => {
    harness = await openHarness();
    await patchSettings({ autoLockMinutes: 1_440 });
    await chooseCity();
    const online = await readJson(await weather());
    await patchSettings({ online: { enabled: false } });
    current().clock.advance(3 * 60 * 60 * 1_000);
    const cached = await weather();
    expect(cached.status).toBe(200);
    expect(await readJson(cached)).toMatchObject({
      stale: true,
      fetchedAt: online.fetchedAt,
    });
    expect(current().weather.forecastCalls).toHaveLength(1);
  });
});
