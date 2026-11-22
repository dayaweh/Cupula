import { LIMITS } from '@cupula/contracts';
import { EXTERNAL_HOSTS, fetchBytes } from './http.ts';
import {
  assertMapFont,
  assertMapGlyphRange,
  assertMapSpriteName,
  assertMapStyleName,
  assertMapTile,
} from './map-rules.ts';
import type { MapAsset, MapTileClient } from './types.ts';

const HOST = EXTERNAL_HOSTS.openfreemap;

export interface OpenFreeMapDeps {
  readonly fetch?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
}

export function createOpenFreeMapTileClient(deps: OpenFreeMapDeps = {}): MapTileClient {
  const http = { fetch: deps.fetch, timeoutMs: deps.timeoutMs };

  return {
    async style(name) {
      const style = assertMapStyleName(name);
      const asset = await fetchBytes(http, {
        host: HOST,
        path: `/styles/${style}`,
        accept: 'application/json',
        maxBytes: LIMITS.travelStyleMaxBytes,
      });
      return { bytes: asset.bytes, contentType: 'application/json' };
    },

    async tile(z, x, y) {
      assertMapTile(z, x, y);
      const asset = await fetchBytes(http, {
        host: HOST,
        path: `/planet/${z}/${x}/${y}.pbf`,
        accept: 'application/x-protobuf',
        maxBytes: LIMITS.travelTileMaxBytes,
      });
      return { bytes: asset.bytes, contentType: 'application/vnd.mapbox-vector-tile' };
    },

    async glyphs(font, range) {
      assertMapFont(font);
      assertMapGlyphRange(range);
      const asset = await fetchBytes(http, {
        host: HOST,
        path: `/fonts/${encodeURIComponent(font)}/${range}.pbf`,
        accept: 'application/x-protobuf',
        maxBytes: LIMITS.travelTileMaxBytes,
      });
      return { bytes: asset.bytes, contentType: 'application/x-protobuf' };
    },

    async sprite(name): Promise<MapAsset> {
      const sprite = assertMapSpriteName(name);
      const file = sprite === 'basic@2x' ? 'sprite@2x.png' : 'sprite.png';
      const asset = await fetchBytes(http, {
        host: HOST,
        path: `/styles/liberty/${file}`,
        accept: 'image/png',
        maxBytes: LIMITS.travelStyleMaxBytes,
      });
      return { bytes: asset.bytes, contentType: 'image/png' };
    },
  };
}
