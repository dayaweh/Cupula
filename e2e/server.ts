import './relogio-do-servidor.ts';
import { startServer } from '@cupula/server';
import { createFakeImageSearchClient } from '../packages/domain/src/test-support/dreams-fake-openverse.ts';
import { createFakeWeatherClient } from '../packages/domain/src/test-support/weather-fake.ts';
import { createFakeMapTileClient } from '../packages/domain/src/test-support/travel-fake-maps.ts';
import { createFakePlaceSearchClient } from '../packages/domain/src/test-support/travel-fake-places.ts';
import { createFakeTravelRateClient } from '../packages/domain/src/test-support/travel-fake-rates.ts';

const E2E_STYLE = {
  version: 8,
  name: 'Cúpula e2e',
  sources: {},
  layers: [
    {
      id: 'e2e-background',
      type: 'background',
      paint: { 'background-color': 'rgba(0, 0, 0, 0)' },
    },
  ],
};

if (process.env.CUPULA_E2E !== '1') {
  throw new Error('O servidor do e2e só sobe com CUPULA_E2E=1.');
}

const rates = createFakeTravelRateClient();
const places = createFakePlaceSearchClient();
const maps = createFakeMapTileClient({
  style: Buffer.from(JSON.stringify(E2E_STYLE)),
});
const openverse = createFakeImageSearchClient();
const weather = createFakeWeatherClient();

startServer({
  external: {
    rates: rates.client,
    places: places.client,
    maps: maps.client,
    images: openverse.client,
    weather: weather.client,
  },
});
