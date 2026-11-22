import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUTPUT = path.join(ROOT, 'apps/web/src/assets/world-110m.geojson');
const PRECISION = 3;

function decodeTopology(topology) {
  const transform = topology.transform ?? null;
  const arcs = topology.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      if (transform === null) return [dx, dy];
      x += dx;
      y += dy;
      return [
        x * transform.scale[0] + transform.translate[0],
        y * transform.scale[1] + transform.translate[1],
      ];
    });
  });

  const ringOf = (indexes) => {
    const ring = [];
    for (const index of indexes) {
      const source = index < 0 ? arcs[~index].slice().reverse() : arcs[index];
      for (const point of source) {
        const last = ring.at(-1);
        if (last !== undefined && last[0] === point[0] && last[1] === point[1]) continue;
        ring.push(point);
      }
    }
    return ring;
  };

  const geometryOf = (geometry) => {
    if (geometry === null) return null;
    if (geometry.type === 'Polygon') {
      return { type: 'Polygon', coordinates: geometry.arcs.map(ringOf) };
    }
    if (geometry.type === 'MultiPolygon') {
      return {
        type: 'MultiPolygon',
        coordinates: geometry.arcs.map((polygon) => polygon.map(ringOf)),
      };
    }
    if (geometry.type === 'GeometryCollection') {
      return {
        type: 'GeometryCollection',
        geometries: geometry.geometries.map(geometryOf).filter((item) => item !== null),
      };
    }
    return null;
  };

  const features = [];
  const objects = topology.objects ?? {};
  for (const object of Object.values(objects)) {
    const list = object.type === 'GeometryCollection' ? object.geometries : [object];
    for (const entry of list) {
      const geometry = geometryOf(entry);
      if (geometry === null) continue;
      features.push({ type: 'Feature', properties: entry.properties ?? {}, geometry });
    }
  }
  return features;
}

function readFeatures(source) {
  const parsed = JSON.parse(readFileSync(source, 'utf8'));
  if (parsed.type === 'Topology') return decodeTopology(parsed);
  if (parsed.type === 'FeatureCollection') return parsed.features ?? [];
  return [];
}

function isoCode(properties) {
  const keys = ['iso_a2', 'ISO_A2', 'iso_a2_eh', 'ISO_A2_EH', 'ISO3166-1-Alpha-2'];
  for (const key of keys) {
    const value = properties[key];
    if (typeof value !== 'string') continue;
    const code = value.trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code)) return code;
  }
  return null;
}

function roundCoordinate(coordinate) {
  return [
    Math.round(coordinate[0] * 10 ** PRECISION) / 10 ** PRECISION,
    Math.round(coordinate[1] * 10 ** PRECISION) / 10 ** PRECISION,
  ];
}

function roundGeometry(geometry) {
  if (geometry.type === 'Polygon') {
    return {
      type: 'Polygon',
      coordinates: geometry.coordinates.map((ring) => ring.map(roundCoordinate)),
    };
  }
  return {
    type: 'MultiPolygon',
    coordinates: geometry.coordinates.map((polygon) =>
      polygon.map((ring) => ring.map(roundCoordinate)),
    ),
  };
}

function build(features) {
  const countries = [];
  for (const feature of features) {
    const geometry = feature?.geometry;
    if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') continue;
    const code = isoCode(feature.properties ?? {});
    if (code === null) continue;
    const name =
      feature.properties['NAME'] ??
      feature.properties['name'] ??
      feature.properties['ADMIN'] ??
      code;
    countries.push({
      type: 'Feature',
      properties: { name: String(name), iso_a2: code },
      geometry: roundGeometry(geometry),
    });
  }
  countries.sort((left, right) => left.properties.iso_a2.localeCompare(right.properties.iso_a2));
  return { type: 'FeatureCollection', features: countries };
}

const source = process.argv[2];
if (source === undefined) {
  console.error(
    'Uso: node scripts/build-world-outlines.mjs <natural-earth-110m.geojson|world-atlas-110m.json> [saida]',
  );
  process.exit(1);
}

const output = process.argv[3] ?? DEFAULT_OUTPUT;
const collection = build(readFeatures(source));
writeFileSync(output, `${JSON.stringify(collection)}\n`, 'utf8');
process.stdout.write(
  `${String(collection.features.length)} países em ${path.relative(ROOT, output)}\n`,
);
