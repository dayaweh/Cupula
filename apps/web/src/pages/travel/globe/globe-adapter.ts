import type { GlobePalette, GlobePoint } from './globe-style.ts';

export type GlobeMarkerKind = 'stop' | 'wish' | 'visited' | 'place' | 'reservation';

export interface GlobeMarker {
  readonly id: string;
  readonly kind: GlobeMarkerKind;
  readonly label: string;
  readonly lat: number;
  readonly lon: number;
}

export interface GlobeArc {
  readonly id: string;
  readonly from: GlobePoint;
  readonly to: GlobePoint;
}

export interface GlobeFocus {
  readonly point: GlobePoint;
  readonly zoom: number;
  readonly nonce: number;
}

export interface GlobeMountOptions {
  readonly container: HTMLElement;
  readonly online: boolean;
  readonly style: Record<string, unknown>;
  readonly palette: GlobePalette;
  readonly markers: readonly GlobeMarker[];
  readonly arcs: readonly GlobeArc[];
  readonly visitedCountryCodes: readonly string[];
  readonly pin: GlobePoint | null;
}

export interface GlobeAdapter {
  flyTo(point: GlobePoint, zoom: number): void;
  setMarkers(markers: readonly GlobeMarker[]): void;
  setArcs(arcs: readonly GlobeArc[]): void;
  setVisitedCountries(codes: readonly string[]): void;
  setPin(point: GlobePoint | null): void;
  setRotating(rotating: boolean): void;
  onPick(handler: (point: GlobePoint) => void): () => void;
  onZoom(handler: (zoom: number) => void): () => void;
  destroy(): void;
}

export type GlobeAdapterFactory = (
  options: GlobeMountOptions,
) => Promise<GlobeAdapter> | GlobeAdapter;

export async function loadGlobeAdapter(options: GlobeMountOptions): Promise<GlobeAdapter> {
  const module = await import('./globe-maplibre.ts');
  return module.createMapLibreAdapter(options);
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function watchReducedMotion(handler: (reduced: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => undefined;
  }
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  const listener = (event: MediaQueryListEvent) => {
    handler(event.matches);
  };
  query.addEventListener('change', listener);
  return () => {
    query.removeEventListener('change', listener);
  };
}
