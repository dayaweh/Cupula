import {
  Map as MapLibreMap,
  setWorkerUrl,
  type FilterSpecification,
  type GeoJSONSource,
  type MapOptions,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import worldText from '../../../assets/world-110m.geojson?raw';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { GlobeAdapter, GlobeMarker, GlobeMountOptions } from './globe-adapter.ts';
import {
  arcFeatureCollection,
  markerFeatureCollection,
  pinFeatureCollection,
} from './globe-entities.ts';
import {
  ARC_SOURCE_ID,
  MARKER_SOURCE_ID,
  PIN_SOURCE_ID,
  VISITED_LAYER_ID,
  WORLD_SOURCE_ID,
  visitedFilter,
  type GlobePoint,
} from './globe-style.ts';

const SPIN_STEP = 0.06;
const SPIN_MAX_ZOOM = 2.5;
interface WorldOutlines {
  readonly type: 'FeatureCollection';
  readonly features: readonly unknown[];
}

function sourceOf(map: MapLibreMap, id: string): GeoJSONSource | null {
  const source = map.getSource(id);
  return source === undefined ? null : (source as GeoJSONSource);
}

export function createMapLibreAdapter(options: GlobeMountOptions): GlobeAdapter {
  setWorkerUrl(workerUrl);
  const map = new MapLibreMap({
    container: options.container,
    style: options.style as NonNullable<MapOptions['style']>,
    center: [0, 24],
    zoom: 1.2,
    minZoom: 0.4,
    maxZoom: 14,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
  });
  const pending: (() => void)[] = [];
  let ready = false;
  let disposed = false;
  let rotating = false;
  let frame: number | null = null;
  let markers: readonly GlobeMarker[] = options.markers;
  let arcs = options.arcs;
  let visited = options.visitedCountryCodes;
  let pin: GlobePoint | null = options.pin;
  const pickHandlers = new Set<(point: GlobePoint) => void>();
  const zoomHandlers = new Set<(zoom: number) => void>();

  const applyMarkers = () => {
    void sourceOf(map, MARKER_SOURCE_ID)?.setData(markerFeatureCollection(markers));
  };
  const applyArcs = () => {
    void sourceOf(map, ARC_SOURCE_ID)?.setData(arcFeatureCollection(arcs));
  };
  const applyVisited = () => {
    map.setFilter(VISITED_LAYER_ID, visitedFilter(visited) as unknown as FilterSpecification);
  };
  const applyPin = () => {
    void sourceOf(map, PIN_SOURCE_ID)?.setData(pinFeatureCollection(pin));
  };

  const run = (action: () => void) => {
    if (disposed) return;
    if (ready) action();
    else pending.push(action);
  };

  const stopSpin = () => {
    rotating = false;
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
  };

  const spin = () => {
    if (!rotating || disposed) return;
    if (map.getZoom() > SPIN_MAX_ZOOM) {
      stopSpin();
      return;
    }
    const center = map.getCenter();
    map.setCenter([center.lng + SPIN_STEP, center.lat]);
    frame = requestAnimationFrame(spin);
  };

  map.on('load', () => {
    if (disposed) return;
    ready = true;
    map.setProjection({ type: 'globe' });
    const world = JSON.parse(worldText) as WorldOutlines;
    void sourceOf(map, WORLD_SOURCE_ID)?.setData(world);
    for (const action of pending.splice(0)) action();
    for (const handler of zoomHandlers) handler(map.getZoom());
  });

  map.on('click', (event) => {
    const point = { lat: event.lngLat.lat, lon: event.lngLat.lng };
    for (const handler of pickHandlers) handler(point);
  });

  map.on('zoom', () => {
    if (map.getZoom() > SPIN_MAX_ZOOM) stopSpin();
    for (const handler of zoomHandlers) handler(map.getZoom());
  });

  for (const event of ['dragstart', 'zoomstart', 'rotatestart'] as const) {
    map.on(event, stopSpin);
  }

  return {
    flyTo(point, zoom) {
      stopSpin();
      run(() => {
        map.flyTo({ center: [point.lon, point.lat], zoom, duration: 1_400 });
      });
    },
    setMarkers(next) {
      markers = next;
      run(applyMarkers);
    },
    setArcs(next) {
      arcs = next;
      run(applyArcs);
    },
    setVisitedCountries(codes) {
      visited = codes;
      run(applyVisited);
    },
    setPin(point) {
      pin = point;
      run(applyPin);
    },
    setRotating(next) {
      if (next) {
        if (rotating) return;
        rotating = true;
        frame = requestAnimationFrame(spin);
      } else {
        stopSpin();
      }
    },
    onPick(handler) {
      pickHandlers.add(handler);
      return () => {
        pickHandlers.delete(handler);
      };
    },
    onZoom(handler) {
      zoomHandlers.add(handler);
      if (ready) handler(map.getZoom());
      return () => {
        zoomHandlers.delete(handler);
      };
    },
    destroy() {
      disposed = true;
      stopSpin();
      pickHandlers.clear();
      zoomHandlers.clear();
      map.remove();
    },
  };
}
