import { TRAVEL_MAP_SPRITES, travelMapSpriteSchema, travelMapStyleSchema } from '@cupula/contracts';
import type { TravelMapSprite, TravelMapStyle } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';
import type { MapSpriteFile } from './types.ts';

export const MAP_MAX_ZOOM = 14;
export const TILE_PATH = '/api/v1/map/tiles/{z}/{x}/{y}';
export const GLYPHS_PATH = '/api/v1/map/fonts/{fontstack}/{range}';
export const SPRITE_PATH = '/api/v1/map/sprite/basic';

const SPRITE_FILES: readonly MapSpriteFile[] = ['json', 'png'];
const FONT = /^[A-Za-z0-9 _,-]{1,64}$/u;
const RANGE = /^(\d{1,3})-(\d{1,3})$/u;
const MAX_GLYPH_RANGE_START = 512;
const GLYPH_RANGE_SIZE = 256;

export interface MapSpriteRequest {
  readonly sprite: TravelMapSprite;
  readonly file: MapSpriteFile;
}

export function assertMapStyleName(name: string): TravelMapStyle {
  const parsed = travelMapStyleSchema.safeParse(name);
  if (!parsed.success) {
    throw new ValidationError('Estilo do mapa inválido.');
  }
  return parsed.data;
}

export function assertMapSpriteName(name: string): TravelMapSprite {
  const parsed = travelMapSpriteSchema.safeParse(name);
  if (!parsed.success) {
    throw new ValidationError('Sprite do mapa inválido.');
  }
  return parsed.data;
}

export function assertMapSpriteFile(file: string): MapSpriteFile {
  if (!SPRITE_FILES.includes(file as MapSpriteFile)) {
    throw new ValidationError('Sprite do mapa inválido.');
  }
  return file as MapSpriteFile;
}

export function parseMapSpriteFile(name: string): MapSpriteRequest {
  for (const sprite of TRAVEL_MAP_SPRITES) {
    for (const file of SPRITE_FILES) {
      if (name === `${sprite}.${file}`) {
        return { sprite, file };
      }
    }
  }
  throw new ValidationError('Sprite do mapa inválido.');
}

export function assertMapTile(z: number, x: number, y: number): void {
  if (!Number.isInteger(z) || z < 0 || z > MAP_MAX_ZOOM) {
    throw new ValidationError('Zoom do mapa inválido.');
  }
  const size = 2 ** z;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= size || y >= size) {
    throw new ValidationError('Coordenada do tile inválida.');
  }
}

export function assertMapFont(font: string): void {
  if (!FONT.test(font)) {
    throw new ValidationError('Fonte do mapa inválida.');
  }
}

export function assertMapGlyphRange(range: string): void {
  const match = RANGE.exec(range);
  if (match === null) {
    throw new ValidationError('Faixa de glifos inválida.');
  }
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (
    start < 0 ||
    start > MAX_GLYPH_RANGE_START ||
    start % GLYPH_RANGE_SIZE !== 0 ||
    end !== start + GLYPH_RANGE_SIZE - 1
  ) {
    throw new ValidationError('Faixa de glifos inválida.');
  }
}
