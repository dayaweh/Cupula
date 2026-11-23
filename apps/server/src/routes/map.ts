import { readFileSync } from 'node:fs';
import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  TRAVEL_MAP_STYLES,
  travelGeocodeQuerySchema,
  travelPlaceSearchSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonContent } from '../http.ts';

const tags = ['travel'];
const WORLD_ASSET = new URL('./assets/world-110m.geojson', import.meta.url);
const worldBytes = readFileSync(WORLD_ASSET);

const styleQuery = z.strictObject({ style: z.enum(TRAVEL_MAP_STYLES).optional() });
const tileParams = z.strictObject({
  z: z.coerce.number().int(),
  x: z.coerce.number().int(),
  y: z.coerce.number().int(),
});
const fontParams = z.strictObject({ fontstack: z.string(), range: z.string() });
const spriteParams = z.strictObject({ name: z.string() });

const styleRoute = createRoute({
  method: 'get',
  path: '/api/v1/map/style.json',
  tags,
  summary: 'Estilo do mapa reescrito para o próprio app',
  request: { query: styleQuery },
  responses: {
    200: {
      description: 'Estilo JSON.',
      content: { 'application/json': { schema: z.record(z.string(), z.unknown()) } },
    },
    default: errorResponse,
  },
});

const tileRoute = createRoute({
  method: 'get',
  path: '/api/v1/map/tiles/{z}/{x}/{y}',
  tags,
  summary: 'Tile vetorial do OpenFreeMap por repasse',
  request: { params: tileParams },
  responses: {
    200: {
      description: 'Tile vetorial.',
      content: {
        'application/vnd.mapbox-vector-tile': { schema: { type: 'string', format: 'binary' } },
      },
    },
    default: errorResponse,
  },
});

const glyphRoute = createRoute({
  method: 'get',
  path: '/api/v1/map/fonts/{fontstack}/{range}',
  tags,
  summary: 'Glifos por repasse',
  request: { params: fontParams },
  responses: {
    200: {
      description: 'Glifos.',
      content: { 'application/x-protobuf': { schema: { type: 'string', format: 'binary' } } },
    },
    default: errorResponse,
  },
});

const spriteRoute = createRoute({
  method: 'get',
  path: '/api/v1/map/sprite/{name}',
  tags,
  summary: 'Sprites por repasse',
  request: { params: spriteParams },
  responses: {
    200: {
      description: 'Sprite ou índice.',
      content: {
        'image/png': { schema: { type: 'string', format: 'binary' } },
        'application/json': { schema: z.record(z.string(), z.unknown()) },
      },
    },
    default: errorResponse,
  },
});

const geocode = createRoute({
  method: 'get',
  path: '/api/v1/travel/geocode',
  tags,
  summary: 'Busca de lugar no Nominatim, por Enter e 1 pedido por segundo',
  request: { query: travelGeocodeQuerySchema },
  responses: {
    200: jsonContent(travelPlaceSearchSchema, 'Lugares encontrados.'),
    default: errorResponse,
  },
});

const world = createRoute({
  method: 'get',
  path: '/api/v1/travel/world',
  tags,
  summary: 'Contornos dos países embutidos, sem rede',
  responses: {
    200: {
      description: 'GeoJSON.',
      content: { 'application/geo+json': { schema: { type: 'string', format: 'binary' } } },
    },
    default: errorResponse,
  },
});

const ASSET_CSP = "sandbox; default-src 'none'; frame-ancestors 'none'";

function assetResponse(bytes: Uint8Array, contentType: string, sandboxed: boolean): Response {
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Content-Length': String(bytes.byteLength),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (sandboxed) {
    headers['Content-Security-Policy'] = ASSET_CSP;
  }
  return new Response(bytes as never, { status: 200, headers });
}

export function registerMapRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(styleRoute, async (c) => {
    const asset = await vault.services.mapProxy.style(ctxOf(c, vault), c.req.valid('query').style);
    return assetResponse(asset.bytes, 'application/json', false) as never;
  });
  app.openapi(tileRoute, async (c) => {
    const { z: zoom, x, y } = c.req.valid('param');
    const asset = await vault.services.mapProxy.tile(ctxOf(c, vault), zoom, x, y);
    return assetResponse(asset.bytes, 'application/vnd.mapbox-vector-tile', true);
  });
  app.openapi(glyphRoute, async (c) => {
    const { fontstack, range } = c.req.valid('param');
    const asset = await vault.services.mapProxy.glyphs(ctxOf(c, vault), fontstack, range);
    return assetResponse(asset.bytes, 'application/x-protobuf', true);
  });
  app.openapi(spriteRoute, async (c) => {
    const asset = await vault.services.mapProxy.sprite(ctxOf(c, vault), c.req.valid('param').name);
    return assetResponse(asset.bytes, asset.contentType, true);
  });
  app.openapi(geocode, async (c) =>
    c.json(
      await vault.services.travelGeocoding.search(ctxOf(c, vault), c.req.valid('query').q),
      200,
    ),
  );
  app.openapi(
    world,
    () => assetResponse(worldBytes, 'application/geo+json; charset=utf-8', false) as never,
  );
}
