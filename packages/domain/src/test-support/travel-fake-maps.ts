import type { TravelMapSprite } from '@cupula/contracts';
import { ExternalError } from '../external/http.ts';
import type { MapAsset, MapSpriteFile, MapTileClient } from '../external/types.ts';

export type FakeMapCall =
  | { readonly method: 'style'; readonly name: string }
  | { readonly method: 'tile'; readonly z: number; readonly x: number; readonly y: number }
  | { readonly method: 'glyphs'; readonly font: string; readonly range: string }
  | { readonly method: 'sprite'; readonly name: TravelMapSprite; readonly file: MapSpriteFile };

export const FAKE_MAP_STYLE = {
  version: 8,
  name: 'Fake Liberty',
  sprite: 'https://tiles.openfreemap.org/styles/liberty/sprite',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  metadata: { name: 'Fake', icon: 'https://tiles.openfreemap.org/icon.png' },
  sources: {
    openmaptiles: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
      minzoom: 0,
      maxzoom: 14,
      attribution: '© OpenFreeMap © OpenStreetMap',
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': '#f8f4f0' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'water',
      paint: { 'fill-color': '#a8d8d0' },
    },
  ],
} as const;

function bytesOf(value: Uint8Array | readonly number[]): Uint8Array {
  return value instanceof Uint8Array ? value : new Uint8Array(value);
}

export interface FakeMapTileClientOptions {
  readonly style?: Uint8Array | undefined;
  readonly tile?: Uint8Array | undefined;
  readonly glyphs?: Uint8Array | undefined;
  readonly sprite?: Uint8Array | undefined;
  readonly spriteJson?: Uint8Array | undefined;
  readonly fail?: 'network' | 'timeout' | undefined;
}

export interface FakeMapTileClient {
  readonly client: MapTileClient;
  readonly calls: FakeMapCall[];
  readonly callCount: () => number;
  readonly reset: () => void;
}

export function createFakeMapTileClient(options: FakeMapTileClientOptions = {}): FakeMapTileClient {
  const calls: FakeMapCall[] = [];
  const styleBytes = bytesOf(options.style ?? Buffer.from(JSON.stringify(FAKE_MAP_STYLE)));
  const tileBytes = bytesOf(options.tile ?? [1, 2, 3]);
  const glyphBytes = bytesOf(options.glyphs ?? [4, 5, 6]);
  const spriteBytes = bytesOf(
    options.sprite ??
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        'base64',
      ),
  );
  const spriteJsonBytes = bytesOf(options.spriteJson ?? Buffer.from('{}'));

  function failure(): Promise<never> | null {
    return options.fail === undefined ? null : Promise.reject(new ExternalError(options.fail));
  }

  function asset(bytes: Uint8Array, contentType: string): Promise<MapAsset> {
    return Promise.resolve({ bytes, contentType });
  }

  const client: MapTileClient = {
    style(name) {
      calls.push({ method: 'style', name });
      return failure() ?? asset(styleBytes, 'application/json');
    },
    tile(z, x, y) {
      calls.push({ method: 'tile', z, x, y });
      return failure() ?? asset(tileBytes, 'application/vnd.mapbox-vector-tile');
    },
    glyphs(font, range) {
      calls.push({ method: 'glyphs', font, range });
      return failure() ?? asset(glyphBytes, 'application/x-protobuf');
    },
    sprite(name, file) {
      calls.push({ method: 'sprite', name, file });
      return (
        failure() ??
        (file === 'json'
          ? asset(spriteJsonBytes, 'application/json')
          : asset(spriteBytes, 'image/png'))
      );
    },
  };

  return {
    client,
    calls,
    callCount: () => calls.length,
    reset: () => {
      calls.length = 0;
    },
  };
}
