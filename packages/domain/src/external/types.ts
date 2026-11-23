import type { TravelMapSprite, TravelMapStyle, TravelPlaceSearchItem } from '@cupula/contracts';

export type TravelRateSourceName = 'awesomeapi' | 'frankfurter';

export interface TravelRatePoint {
  readonly day: string;
  readonly rateScaled: number;
  readonly source: TravelRateSourceName;
}

export interface TravelRateClient {
  daily(pair: string, days: number): Promise<TravelRatePoint[]>;
  on(pair: string, day: string): Promise<TravelRatePoint | null>;
}

export interface PlaceSearchClient {
  search(term: string): Promise<TravelPlaceSearchItem[]>;
}

export interface MapAsset {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

export type MapSpriteFile = 'json' | 'png';

export interface MapTileClient {
  style(name: TravelMapStyle): Promise<MapAsset>;
  tile(z: number, x: number, y: number): Promise<MapAsset>;
  glyphs(font: string, range: string): Promise<MapAsset>;
  sprite(name: TravelMapSprite, file: MapSpriteFile): Promise<MapAsset>;
}
