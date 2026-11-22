import type { Ctx } from '../ctx.ts';
import { InvalidStateError } from '../errors.ts';
import { ExternalError } from '../external/http.ts';
import {
  GLYPHS_PATH,
  SPRITE_PATH,
  TILE_PATH,
  assertMapFont,
  assertMapGlyphRange,
  assertMapSpriteName,
  assertMapStyleName,
  assertMapTile,
} from '../external/map-rules.ts';
import type { MapAsset, MapTileClient } from '../external/types.ts';
import type { MapCache } from './map-cache.ts';

const DEFAULT_STYLE = 'liberty';
const OFFLINE_MESSAGE = 'Recursos online desligados nos Ajustes.';
const ABSOLUTE_URL = /(?:https?:)?\/\//u;
const BACKSLASH = /\\/gu;
const MAX_DEPTH = 20;

export interface MapProxyDeps {
  readonly client: MapTileClient;
  readonly cache: MapCache;
  readonly online: (ctx: Ctx) => boolean;
}

export interface MapProxyService {
  style(_ctx: Ctx, name?: string): Promise<MapAsset>;
  tile(_ctx: Ctx, z: number, x: number, y: number): Promise<MapAsset>;
  glyphs(_ctx: Ctx, font: string, range: string): Promise<MapAsset>;
  sprite(_ctx: Ctx, name: string): Promise<MapAsset>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitize(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) {
    return undefined;
  }
  if (typeof value === 'string') {
    return ABSOLUTE_URL.test(value.replace(BACKSLASH, '/')) ? undefined : value;
  }
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const item of value) {
      const clean = sanitize(item, depth + 1);
      if (clean !== undefined) {
        items.push(clean);
      }
    }
    return items;
  }
  if (isRecord(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'url') {
        continue;
      }
      const clean = sanitize(item, depth + 1);
      if (clean !== undefined) {
        result[key] = clean;
      }
    }
    return result;
  }
  return value;
}

function rewriteSources(value: unknown): Record<string, unknown> {
  const sources: Record<string, unknown> = {};
  if (!isRecord(value)) {
    return sources;
  }
  for (const [name, source] of Object.entries(value)) {
    if (!isRecord(source)) {
      continue;
    }
    sources[name] = {
      ...source,
      type: source['type'] === 'raster' ? 'raster' : 'vector',
      tiles: [TILE_PATH],
    };
  }
  return sources;
}

export function rewriteMapStyle(bytes: Uint8Array): Buffer {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    throw new ExternalError('network');
  }
  const clean = sanitize(parsed, 0);
  if (!isRecord(clean)) {
    throw new ExternalError('network');
  }
  const style: Record<string, unknown> = {
    ...clean,
    sources: rewriteSources(clean['sources']),
    glyphs: GLYPHS_PATH,
    sprite: SPRITE_PATH,
  };
  if (typeof style['version'] !== 'number') {
    style['version'] = 8;
  }
  return Buffer.from(JSON.stringify(style));
}

export function createMapProxyService(deps: MapProxyDeps): MapProxyService {
  function assertOnline(ctx: Ctx): void {
    if (!deps.online(ctx)) {
      throw new InvalidStateError(OFFLINE_MESSAGE);
    }
  }

  async function cached(key: string, load: () => Promise<MapAsset>): Promise<MapAsset> {
    const hit = await deps.cache.read(key);
    if (hit !== null) {
      return hit;
    }
    const asset = await load();
    await deps.cache.write(key, asset);
    return asset;
  }

  return {
    async style(ctx, name = DEFAULT_STYLE) {
      assertOnline(ctx);
      const style = assertMapStyleName(name);
      return cached(`style:${style}`, async () => {
        const asset = await deps.client.style(style);
        return { bytes: rewriteMapStyle(asset.bytes), contentType: 'application/json' };
      });
    },

    async tile(ctx, z, x, y) {
      assertOnline(ctx);
      assertMapTile(z, x, y);
      return cached(`tile:${z}/${x}/${y}`, async () => {
        const asset = await deps.client.tile(z, x, y);
        return { bytes: asset.bytes, contentType: 'application/vnd.mapbox-vector-tile' };
      });
    },

    async glyphs(ctx, font, range) {
      assertOnline(ctx);
      assertMapFont(font);
      assertMapGlyphRange(range);
      return cached(`glyph:${font}/${range}`, async () => {
        const asset = await deps.client.glyphs(font, range);
        return { bytes: asset.bytes, contentType: 'application/x-protobuf' };
      });
    },

    async sprite(ctx, name) {
      assertOnline(ctx);
      const sprite = assertMapSpriteName(name);
      return cached(`sprite:${sprite}`, async () => {
        const asset = await deps.client.sprite(sprite);
        return { bytes: asset.bytes, contentType: 'image/png' };
      });
    },
  };
}
