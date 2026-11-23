export const WORLD_SOURCE_ID = 'globe-world';
export const ARC_SOURCE_ID = 'globe-arcs';
export const MARKER_SOURCE_ID = 'globe-markers';
export const PIN_SOURCE_ID = 'globe-pin';
export const BACKGROUND_LAYER_ID = 'globe-background';
export const LAND_LAYER_ID = 'globe-land';
export const OUTLINE_LAYER_ID = 'globe-outline';
export const VISITED_LAYER_ID = 'globe-visited';
export const ARC_LAYER_ID = 'globe-arc-line';
export const MARKER_LAYER_ID = 'globe-marker';
export const PIN_LAYER_ID = 'globe-pin-marker';

export interface GlobePalette {
  readonly water: string;
  readonly land: string;
  readonly line: string;
  readonly visited: string;
  readonly arc: string;
  readonly marker: string;
}

export interface GlobePoint {
  readonly lat: number;
  readonly lon: number;
}

const EMPTY_COLLECTION = { type: 'FeatureCollection' as const, features: [] as unknown[] };

type StyleObject = Record<string, unknown>;

function emptySource(): StyleObject {
  return { type: 'geojson', data: EMPTY_COLLECTION };
}

export function visitedFilter(codes: readonly string[]): readonly unknown[] {
  return ['in', ['get', 'iso_a2'], ['literal', [...codes]]];
}

function travelSources(): StyleObject {
  return {
    [WORLD_SOURCE_ID]: emptySource(),
    [ARC_SOURCE_ID]: emptySource(),
    [MARKER_SOURCE_ID]: emptySource(),
    [PIN_SOURCE_ID]: emptySource(),
  };
}

function travelLayers(
  palette: GlobePalette,
  visitedCountryCodes: readonly string[],
): StyleObject[] {
  return [
    {
      id: VISITED_LAYER_ID,
      type: 'fill',
      source: WORLD_SOURCE_ID,
      filter: visitedFilter(visitedCountryCodes),
      paint: { 'fill-color': palette.visited, 'fill-opacity': 0.55 },
    },
    {
      id: OUTLINE_LAYER_ID,
      type: 'line',
      source: WORLD_SOURCE_ID,
      paint: { 'line-color': palette.line, 'line-width': 0.6 },
    },
    {
      id: ARC_LAYER_ID,
      type: 'line',
      source: ARC_SOURCE_ID,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': palette.arc, 'line-width': 1.5, 'line-dasharray': [2, 1.5] },
    },
    {
      id: MARKER_LAYER_ID,
      type: 'circle',
      source: MARKER_SOURCE_ID,
      paint: {
        'circle-color': palette.marker,
        'circle-radius': 5,
        'circle-stroke-color': palette.land,
        'circle-stroke-width': 1.5,
      },
    },
    {
      id: PIN_LAYER_ID,
      type: 'circle',
      source: PIN_SOURCE_ID,
      paint: {
        'circle-color': palette.arc,
        'circle-radius': 7,
        'circle-stroke-color': palette.land,
        'circle-stroke-width': 2,
      },
    },
  ];
}

export function offlineGlobeStyle(
  palette: GlobePalette,
  visitedCountryCodes: readonly string[] = [],
): StyleObject {
  return {
    version: 8,
    sources: travelSources(),
    layers: [
      {
        id: BACKGROUND_LAYER_ID,
        type: 'background',
        paint: { 'background-color': palette.water },
      },
      {
        id: LAND_LAYER_ID,
        type: 'fill',
        source: WORLD_SOURCE_ID,
        paint: { 'fill-color': palette.land },
      },
      ...travelLayers(palette, visitedCountryCodes),
    ],
  };
}

export function onlineGlobeStyle(
  base: StyleObject,
  palette: GlobePalette,
  visitedCountryCodes: readonly string[] = [],
): StyleObject {
  const baseSources = (base['sources'] ?? {}) as StyleObject;
  const baseLayers = (base['layers'] ?? []) as unknown[];
  return {
    ...base,
    version: 8,
    sources: { ...baseSources, ...travelSources() },
    layers: [...baseLayers, ...travelLayers(palette, visitedCountryCodes)],
  };
}

function absoluteMapUrl(value: unknown, origin: string): unknown {
  if (typeof value !== 'string') return value;
  if (!value.startsWith('/') || value.startsWith('//')) return value;
  return `${origin}${value}`;
}

export function absolutizeMapUrls(style: StyleObject, origin: string): StyleObject {
  if (origin === '') return style;
  return {
    ...style,
    ...('sprite' in style ? { sprite: absoluteMapUrl(style['sprite'], origin) } : {}),
    ...('glyphs' in style ? { glyphs: absoluteMapUrl(style['glyphs'], origin) } : {}),
  };
}

export function geodesicArcPoints(from: GlobePoint, to: GlobePoint, steps = 32): GlobePoint[] {
  const fromLat = (from.lat * Math.PI) / 180;
  const fromLon = (from.lon * Math.PI) / 180;
  const toLat = (to.lat * Math.PI) / 180;
  const toLon = (to.lon * Math.PI) / 180;
  const cosine = Math.min(
    1,
    Math.max(
      -1,
      Math.sin(fromLat) * Math.sin(toLat) +
        Math.cos(fromLat) * Math.cos(toLat) * Math.cos(toLon - fromLon),
    ),
  );
  const angle = Math.acos(cosine);
  const points: GlobePoint[] = [];
  for (let index = 0; index < steps; index += 1) {
    const fraction = index / (steps - 1);
    if (angle < 1e-9) {
      points.push({
        lat: from.lat + (to.lat - from.lat) * fraction,
        lon: from.lon + (to.lon - from.lon) * fraction,
      });
      continue;
    }
    const a = Math.sin((1 - fraction) * angle) / Math.sin(angle);
    const b = Math.sin(fraction * angle) / Math.sin(angle);
    const x = a * Math.cos(fromLat) * Math.cos(fromLon) + b * Math.cos(toLat) * Math.cos(toLon);
    const y = a * Math.cos(fromLat) * Math.sin(fromLon) + b * Math.cos(toLat) * Math.sin(toLon);
    const z = a * Math.sin(fromLat) + b * Math.sin(toLat);
    points.push({
      lat: (Math.atan2(z, Math.sqrt(x * x + y * y)) * 180) / Math.PI,
      lon: (Math.atan2(y, x) * 180) / Math.PI,
    });
  }
  return points;
}

function clampChannel(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value * 255)));
}

function linearToSrgb(value: number): number {
  return value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
}

const OKLCH = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?(?:\s*\/\s*[\d.]+%?)?\s*\)$/i;
const RGB_FN = 'rgb';

export function cssColorForMap(value: string): string {
  const trimmed = value.trim();
  const match = OKLCH.exec(trimmed);
  if (match === null) return trimmed;
  const lightness = Number(match[1]);
  const light = match[2] === '%' ? lightness / 100 : lightness;
  const chroma = Number(match[3]);
  const hue = (Number(match[4]) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const lPrime = light + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = light - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = light - 0.0894841775 * a - 1.291485548 * b;
  const l = lPrime ** 3;
  const m = mPrime ** 3;
  const s = sPrime ** 3;
  const red = linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const green = linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const blue = linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return `${RGB_FN}(${String(clampChannel(red))}, ${String(clampChannel(green))}, ${String(clampChannel(blue))})`;
}
