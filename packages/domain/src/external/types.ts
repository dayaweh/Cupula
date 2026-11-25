import type { TravelMapSprite, TravelMapStyle, TravelPlaceSearchItem } from '@cupula/contracts';

export interface ImageSearchItem {
  readonly id: string;
  readonly title: string;
  readonly creator: string | null;
  readonly creatorUrl: string | null;
  readonly license: string;
  readonly licenseVersion: string | null;
  readonly licenseUrl: string | null;
  readonly landingUrl: string | null;
  readonly width: number;
  readonly height: number;
  readonly filetype: string | null;
  readonly mature: boolean;
}

export interface ImageSearchPage {
  readonly items: readonly ImageSearchItem[];
  readonly page: number;
  readonly hasMore: boolean;
}

export interface ImageAsset {
  readonly bytes: Uint8Array;
  readonly fullSize: boolean;
}

export interface ImageThumbOptions {
  readonly fullSize?: boolean | undefined;
}

export interface ImageSearchClient {
  search(term: string, page: number): Promise<ImageSearchPage>;
  thumb(id: string, options?: ImageThumbOptions): Promise<ImageAsset>;
}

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
