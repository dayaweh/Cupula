import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  LIMITS,
  okSchema,
  travelPhotoListSchema,
  travelPhotoOrderInputSchema,
  travelPhotoParamsSchema,
  travelPhotoSchema,
  travelPhotoUpdateInputSchema,
  travelPlaceCreateInputSchema,
  travelPlaceListQuerySchema,
  travelPlaceListSchema,
  travelPlaceParamsSchema,
  travelPlaceSchema,
  travelPlaceSearchQuerySchema,
  travelPlaceTimelineSchema,
  travelPlaceTripInputSchema,
  travelPlaceUpdateInputSchema,
  travelPlaceVisitInputSchema,
  travelTripDetailSchema,
} from '@cupula/contracts';
import { PayloadTooLargeError, ValidationError } from '@cupula/domain';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const tags = ['travel'];
const FILE_FIELD = 'file';
const travelTripParams = z.strictObject({ id: z.uuid() });

const placeList = createRoute({
  method: 'get',
  path: '/api/v1/travel/places',
  tags,
  summary: '"Quero conhecer" e "Por onde andei"',
  request: { query: travelPlaceListQuerySchema },
  responses: { 200: jsonContent(travelPlaceListSchema, 'Lugares.'), default: errorResponse },
});

const placeTimeline = createRoute({
  method: 'get',
  path: '/api/v1/travel/places/timeline',
  tags,
  summary: 'Linha do tempo e contagem de países e cidades visitados',
  responses: {
    200: jsonContent(travelPlaceTimelineSchema, 'Linha do tempo.'),
    default: errorResponse,
  },
});

const placeSearchQuery = travelPlaceSearchQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(8).default(8),
});

const placeSearch = createRoute({
  method: 'get',
  path: '/api/v1/travel/places/search',
  tags,
  summary: 'Autocomplete de lugar pelos lugares do próprio dono (sem rede)',
  request: { query: placeSearchQuery },
  responses: {
    200: jsonContent(
      z.object({ items: z.array(travelPlaceSchema).max(8) }),
      'Lugares encontrados.',
    ),
    default: errorResponse,
  },
});

const placeCreate = createRoute({
  method: 'post',
  path: '/api/v1/travel/places',
  tags,
  summary: 'Cria o lugar desejado ou visitado',
  request: { body: jsonBody(travelPlaceCreateInputSchema) },
  responses: { 201: jsonContent(travelPlaceSchema, 'Lugar criado.'), default: errorResponse },
});

const placeUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/travel/places/{id}',
  tags,
  summary: 'Edita o lugar com revisão otimista',
  request: { params: travelPlaceParamsSchema, body: jsonBody(travelPlaceUpdateInputSchema) },
  responses: { 200: jsonContent(travelPlaceSchema, 'Lugar alterado.'), default: errorResponse },
});

const placeDelete = createRoute({
  method: 'delete',
  path: '/api/v1/travel/places/{id}',
  tags,
  summary: 'Apaga o lugar com desfazer',
  request: { params: travelPlaceParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Lugar apagado.'), default: errorResponse },
});

const placeVisit = createRoute({
  method: 'post',
  path: '/api/v1/travel/places/{id}/visit',
  tags,
  summary: 'Marca o lugar como visitado',
  request: { params: travelPlaceParamsSchema, body: jsonBody(travelPlaceVisitInputSchema) },
  responses: { 200: jsonContent(travelPlaceSchema, 'Lugar visitado.'), default: errorResponse },
});

const placeWish = createRoute({
  method: 'post',
  path: '/api/v1/travel/places/{id}/wish',
  tags,
  summary: 'Volta o lugar para "Quero conhecer"',
  request: { params: travelPlaceParamsSchema },
  responses: { 200: jsonContent(travelPlaceSchema, 'Lugar desejado.'), default: errorResponse },
});

const placeTrip = createRoute({
  method: 'post',
  path: '/api/v1/travel/places/{id}/trip',
  tags,
  summary: 'Cria a viagem sonho a partir do lugar',
  request: { params: travelPlaceParamsSchema, body: jsonBody(travelPlaceTripInputSchema) },
  responses: {
    201: jsonContent(travelTripDetailSchema, 'Viagem criada.'),
    default: errorResponse,
  },
});

const photoList = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}/photos',
  tags,
  summary: 'Galeria da viagem',
  request: { params: travelTripParams },
  responses: { 200: jsonContent(travelPhotoListSchema, 'Fotos.'), default: errorResponse },
});

const photoUpload = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/photos',
  tags,
  summary: 'Envia uma foto cifrada (multipart, campo `file`), até 10 MiB',
  request: {
    params: travelTripParams,
    body: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            required: [FILE_FIELD],
            properties: { [FILE_FIELD]: { type: 'string', format: 'binary' } },
          },
        },
      },
    },
  },
  responses: { 201: jsonContent(travelPhotoSchema, 'Foto enviada.'), default: errorResponse },
});

const photoOrder = createRoute({
  method: 'put',
  path: '/api/v1/travel/trips/{id}/photos/order',
  tags,
  summary: 'Reordena a galeria',
  request: { params: travelTripParams, body: jsonBody(travelPhotoOrderInputSchema) },
  responses: { 200: jsonContent(okSchema, 'Ordem gravada.'), default: errorResponse },
});

const photoUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/travel/trips/{id}/photos/{photoId}',
  tags,
  summary: 'Edita legenda e dia da foto',
  request: { params: travelPhotoParamsSchema, body: jsonBody(travelPhotoUpdateInputSchema) },
  responses: { 200: jsonContent(travelPhotoSchema, 'Foto alterada.'), default: errorResponse },
});

const photoDelete = createRoute({
  method: 'delete',
  path: '/api/v1/travel/trips/{id}/photos/{photoId}',
  tags,
  summary: 'Apaga a foto com desfazer e limpa a capa',
  request: { params: travelPhotoParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Foto apagada.'), default: errorResponse },
});

export function registerTravelPlaceRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(placeList, (c) => {
    const query = c.req.valid('query');
    if (query.kind === 'wish') {
      return c.json(vault.services.travelPlaces.wishlist(ctxOf(c, vault), query), 200);
    }
    if (query.kind === 'visited') {
      return c.json(vault.services.travelPlaces.visited(ctxOf(c, vault), query), 200);
    }
    const ctx = ctxOf(c, vault);
    const visited = vault.services.travelPlaces.visited(ctx, query).items;
    const wish = vault.services.travelPlaces.wishlist(ctx, query).items;
    return c.json({ items: [...visited, ...wish], nextCursor: null }, 200);
  });
  app.openapi(placeTimeline, (c) =>
    c.json(vault.services.travelPlaces.timeline(ctxOf(c, vault)), 200),
  );
  app.openapi(placeSearch, (c) => {
    const { q, limit } = c.req.valid('query');
    return c.json(vault.services.travelPlaces.search(ctxOf(c, vault), q, limit), 200);
  });
  app.openapi(placeCreate, (c) =>
    c.json(vault.services.travelPlaces.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(placeUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    return c.json(
      vault.services.travelPlaces.update(
        ctxOf(c, vault),
        c.req.valid('param').id,
        baseRevision,
        patch,
      ),
      200,
    );
  });
  app.openapi(placeDelete, (c) => {
    vault.services.travelPlaces.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
  app.openapi(placeVisit, (c) =>
    c.json(
      vault.services.travelPlaces.visit(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(placeWish, (c) =>
    c.json(vault.services.travelPlaces.wish(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(placeTrip, (c) =>
    c.json(
      vault.services.travelPlaces.createTripFromPlace(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      201,
    ),
  );

  app.openapi(photoList, (c) =>
    c.json(vault.services.travelPhotos.list(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(photoUpload, async (c) => {
    const ctx = ctxOf(c, vault);
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      throw new ValidationError('Não foi possível ler o envio. Use multipart/form-data.');
    }
    const uploads = form.getAll(FILE_FIELD);
    const [file] = uploads;
    if (uploads.length !== 1 || !(file instanceof File)) {
      throw new ValidationError('Envie exatamente um arquivo no campo "file".');
    }
    if (file.size > LIMITS.travelPhotoUploadMaxBytes) {
      throw new PayloadTooLargeError('A foto passa do limite de 10 MiB.');
    }
    return c.json(
      await vault.services.travelPhotos.upload(
        ctx,
        c.req.valid('param').id,
        new Uint8Array(await file.arrayBuffer()),
        file.name,
      ),
      201,
    );
  });
  app.openapi(photoOrder, (c) => {
    vault.services.travelPhotos.reorder(
      ctxOf(c, vault),
      c.req.valid('param').id,
      c.req.valid('json').ids,
    );
    return c.json(OK, 200);
  });
  app.openapi(photoUpdate, (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    const { id, photoId } = c.req.valid('param');
    return c.json(
      vault.services.travelPhotos.update(ctxOf(c, vault), id, photoId, baseRevision, patch),
      200,
    );
  });
  app.openapi(photoDelete, (c) => {
    const { id, photoId } = c.req.valid('param');
    vault.services.travelPhotos.remove(ctxOf(c, vault), id, photoId);
    return c.json(OK, 200);
  });
}
