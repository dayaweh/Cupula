import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import { ExternalError, InvalidStateError } from '@cupula/domain';
import { weatherPlaceSchema, weatherSchema } from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { HttpError } from '../errors.ts';
import { errorResponse, jsonContent } from '../http.ts';

const tags = ['weather'];

const ONLINE_DISABLED_MESSAGE = 'Os recursos online estão desligados.';
const EXTERNAL_UNAVAILABLE_MESSAGE = 'Não foi possível consultar o serviço externo.';

const weatherPlacesQuerySchema = z.strictObject({
  q: z.string().trim().min(2, 'Digite de 2 a 80 caracteres.').max(80),
});

const weatherPlaces = createRoute({
  method: 'get',
  path: '/api/v1/weather/places',
  tags,
  summary: 'Busca de cidade no Open-Meteo, só com "Recursos online" ligado',
  request: { query: weatherPlacesQuerySchema },
  responses: {
    200: jsonContent(z.object({ items: z.array(weatherPlaceSchema) }), 'Lugares encontrados.'),
    default: errorResponse,
  },
});

const weatherRead = createRoute({
  method: 'get',
  path: '/api/v1/weather',
  tags,
  summary: 'Previsão da cidade escolhida, com cache de uma hora, ou 204 sem dado',
  responses: {
    200: jsonContent(weatherSchema, 'Clima.'),
    204: { description: 'Sem dado de clima.' },
    default: errorResponse,
  },
});

function translate(error: unknown): unknown {
  if (error instanceof InvalidStateError) {
    return new HttpError(503, 'online_disabled', ONLINE_DISABLED_MESSAGE);
  }
  if (error instanceof ExternalError) {
    return new HttpError(502, 'external_unavailable', EXTERNAL_UNAVAILABLE_MESSAGE);
  }
  return error;
}

export function registerWeatherRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(weatherPlaces, async (c) => {
    try {
      const items = await vault.services.weather.searchPlaces(
        ctxOf(c, vault),
        c.req.valid('query').q,
      );
      return c.json(items, 200);
    } catch (error) {
      throw translate(error);
    }
  });
  app.openapi(weatherRead, async (c) => {
    const weather = await vault.services.weather.read(ctxOf(c, vault));
    return weather === null ? c.body(null, 204) : c.json(weather, 200);
  });
}
