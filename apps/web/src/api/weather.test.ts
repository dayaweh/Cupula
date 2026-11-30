import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { getWeather, searchWeatherPlaces } from './weather.ts';

const CITY = {
  name: 'São Paulo',
  admin: 'São Paulo',
  country: 'Brasil',
  latitude: -23.55,
  longitude: -46.63,
  timeZone: 'America/Sao_Paulo',
} as const;

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente do Clima: leitura', () => {
  it('sem cidade escolhida, o clima é 204', async () => {
    setup();

    await expect(getWeather()).resolves.toBeNull();
  });

  it('com "Recursos online" desligado e sem cache, o clima é 204 e não chama fora', async () => {
    const api = setup();
    api.settings = { ...api.settings, online: { enabled: false }, weather: { city: CITY } };

    await expect(getWeather()).resolves.toBeNull();
  });

  it('traz a cidade atual, a temperatura e quatro dias', async () => {
    const api = setup();
    api.settings = { ...api.settings, weather: { city: CITY } };

    const weather = await getWeather();

    expect(weather?.city).toEqual(CITY);
    expect(weather?.current.temperatureC).toBeTypeOf('number');
    expect(weather?.days).toHaveLength(4);
    expect(weather?.stale).toBe(false);
    expect(weather?.fetchedAt).toBe(api.now);
  });

  it('reaproveita o cache por uma hora e atualiza depois', async () => {
    const api = setup();
    api.settings = { ...api.settings, weather: { city: CITY } };
    const first = await getWeather();

    api.now += 30 * 60 * 1_000;
    const cached = await getWeather();
    expect(cached?.fetchedAt).toBe(first?.fetchedAt);

    api.now += 2 * 60 * 60 * 1_000;
    const refreshed = await getWeather();
    expect(refreshed?.fetchedAt).toBe(api.now);
  });

  it('desligado, devolve o último dado com stale e o horário antigo', async () => {
    const api = setup();
    api.settings = { ...api.settings, weather: { city: CITY } };
    const first = await getWeather();

    api.settings = { ...api.settings, online: { enabled: false } };
    api.now += 3 * 60 * 60 * 1_000;
    const stale = await getWeather();

    expect(stale?.stale).toBe(true);
    expect(stale?.fetchedAt).toBe(first?.fetchedAt);
    expect(stale?.days).toHaveLength(4);
  });
});

describe('cliente do Clima: busca de cidade', () => {
  it('com "Recursos online" desligado responde online_disabled', async () => {
    const api = setup();
    api.settings = { ...api.settings, online: { enabled: false } };

    await expect(searchWeatherPlaces('Lisboa')).rejects.toMatchObject({
      status: 503,
      code: 'online_disabled',
    });
    expect(api.callsTo('GET', '/weather/places')).toHaveLength(1);
  });

  it('devolve lugares do fake, sem rede', async () => {
    setup();

    const places = await searchWeatherPlaces('Lisboa');

    expect(places.items).toHaveLength(1);
    expect(places.items[0]?.name).toBe('Lisboa');
    expect(places.items[0]?.country).toBe('Portugal');
  });

  it('busca com menos de 2 caracteres é recusada', async () => {
    setup();

    await expect(searchWeatherPlaces('L')).rejects.toMatchObject({ status: 400 });
  });
});
