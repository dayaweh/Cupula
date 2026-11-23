import { describe, expect, it } from 'vitest';
import {
  ARC_SOURCE_ID,
  MARKER_SOURCE_ID,
  PIN_SOURCE_ID,
  VISITED_LAYER_ID,
  WORLD_SOURCE_ID,
  absolutizeMapUrls,
  cssColorForMap,
  geodesicArcPoints,
  offlineGlobeStyle,
  onlineGlobeStyle,
  type GlobePalette,
} from './globe-style.ts';

const palette: GlobePalette = {
  water: 'var(--area-travel-soft)',
  land: 'var(--surface)',
  line: 'var(--area-travel-mid)',
  visited: 'var(--area-travel-mid)',
  arc: 'var(--area-travel-deep)',
  marker: 'var(--area-travel-deep)',
};

function sources(style: Record<string, unknown>): Record<string, unknown> {
  return style['sources'] as Record<string, unknown>;
}

function layers(style: Record<string, unknown>): readonly Record<string, unknown>[] {
  return style['layers'] as readonly Record<string, unknown>[];
}

describe('estilo do globo', () => {
  it('sem rede tem só os contornos, sem tiles nem host externo', () => {
    const style = offlineGlobeStyle(palette);
    expect(Object.keys(sources(style))).toEqual(
      expect.arrayContaining([WORLD_SOURCE_ID, ARC_SOURCE_ID, MARKER_SOURCE_ID, PIN_SOURCE_ID]),
    );
    expect(JSON.stringify(style)).not.toMatch(/https?:\/\//);
    expect(JSON.stringify(style)).not.toContain('openfreemap');
    const fills = layers(style).filter((layer) => layer['type'] === 'fill');
    expect(fills.map((layer) => layer['id'])).toContain(VISITED_LAYER_ID);
  });

  it('com rede parte do estilo do repasse e acrescenta as camadas do app', () => {
    const base = {
      version: 8,
      sources: { openfreemap: { type: 'vector', tiles: ['/api/v1/map/tiles/{z}/{x}/{y}'] } },
      layers: [{ id: 'background', type: 'background', paint: {} }],
    };
    const style = onlineGlobeStyle(base, palette, ['PT']);
    expect(sources(style)['openfreemap']).toBeDefined();
    expect(Object.keys(sources(style))).toContain(WORLD_SOURCE_ID);
    expect(layers(style).map((layer) => layer['id'])).toContain('background');
    expect(JSON.stringify(style)).not.toMatch(/https?:\/\//);
    const visited = layers(style).find((layer) => layer['id'] === VISITED_LAYER_ID);
    expect(visited?.['filter']).toEqual(['in', ['get', 'iso_a2'], ['literal', ['PT']]]);
  });

  it('deixa sprite e glifos absolutos com a origem do próprio app', () => {
    const base = {
      version: 8,
      sprite: '/api/v1/map/sprite/basic',
      glyphs: '/api/v1/map/fonts/{fontstack}/{range}',
      sources: {},
      layers: [],
    };
    const style = absolutizeMapUrls(base, 'http://cupula.localhost:4450');
    expect(style['sprite']).toBe('http://cupula.localhost:4450/api/v1/map/sprite/basic');
    expect(style['glyphs']).toBe(
      'http://cupula.localhost:4450/api/v1/map/fonts/{fontstack}/{range}',
    );
    expect(absolutizeMapUrls(base, '')).toEqual(base);
    expect(
      absolutizeMapUrls(
        { sprite: 'https://evil.example/sprite', glyphs: '//evil.example/glyphs' },
        'http://cupula.localhost:4450',
      ),
    ).toEqual({ sprite: 'https://evil.example/sprite', glyphs: '//evil.example/glyphs' });
  });

  it('pinta só os países visitados pelo código ISO alfa-2', () => {
    const style = offlineGlobeStyle(palette, ['PT', 'BR']);
    const visited = layers(style).find((layer) => layer['id'] === VISITED_LAYER_ID);
    expect(visited?.['filter']).toEqual(['in', ['get', 'iso_a2'], ['literal', ['PT', 'BR']]]);
  });

  it('interpola o arco geodésico entre duas paradas', () => {
    const points = geodesicArcPoints(
      { lat: 38.7223, lon: -9.1393 },
      { lat: 41.1579, lon: -8.6291 },
      3,
    );
    expect(points).toHaveLength(3);
    expect(points[0]?.lat).toBeCloseTo(38.7223, 6);
    expect(points[0]?.lon).toBeCloseTo(-9.1393, 6);
    expect(points[2]?.lat).toBeCloseTo(41.1579, 6);
    expect(points[2]?.lon).toBeCloseTo(-8.6291, 6);
    expect(points[1]?.lat).toBeCloseTo(39.94, 1);
    expect(points[1]?.lon).toBeCloseTo(-8.88, 1);
  });

  it('entrega ao mapa uma cor que ele entende a partir do token oklch', () => {
    const color = (fn: string, value: string) => `${fn}(${value})`;
    const rgbFn = (channels: string) => ['rgb', channels].join('');
    expect(cssColorForMap(color('oklch', '100% 0 0'))).toBe(rgbFn('(255, 255, 255)'));
    expect(cssColorForMap(color('oklch', '0% 0 0'))).toBe(rgbFn('(0, 0, 0)'));
    const mid = cssColorForMap(color('oklch', '50% 0.1 200'));
    expect(mid).toMatch(/^rgba?\(\d{1,3}, \d{1,3}, \d{1,3}\)$/);
    expect(cssColorForMap(rgbFn('(1, 2, 3)'))).toBe(rgbFn('(1, 2, 3)'));
  });
});
