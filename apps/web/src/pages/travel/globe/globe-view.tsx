import { useQuery } from '@tanstack/react-query';
import { useT } from '@cupula/i18n/react';
import { Button } from '@cupula/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getTravelMapStyle } from '../../../api/map.ts';
import {
  loadGlobeAdapter,
  prefersReducedMotion,
  watchReducedMotion,
  type GlobeAdapter,
  type GlobeAdapterFactory,
  type GlobeArc,
  type GlobeFocus,
  type GlobeMarker,
} from './globe-adapter.ts';
import {
  absolutizeMapUrls,
  cssColorForMap,
  offlineGlobeStyle,
  onlineGlobeStyle,
  type GlobePalette,
  type GlobePoint,
} from './globe-style.ts';

const PALETTE_TOKENS = {
  water: '--area-travel-soft',
  land: '--surface',
  line: '--area-travel-mid',
  visited: '--area-travel-mid',
  arc: '--area-travel-deep',
  marker: '--area-travel-deep',
} as const satisfies Record<keyof GlobePalette, string>;

function readToken(token: string): string {
  if (typeof window === 'undefined') return 'transparent';
  const value = window.getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return value.length === 0 ? 'transparent' : value;
}

export function resolveGlobePalette(): GlobePalette {
  return {
    water: cssColorForMap(readToken(PALETTE_TOKENS.water)),
    land: cssColorForMap(readToken(PALETTE_TOKENS.land)),
    line: cssColorForMap(readToken(PALETTE_TOKENS.line)),
    visited: cssColorForMap(readToken(PALETTE_TOKENS.visited)),
    arc: cssColorForMap(readToken(PALETTE_TOKENS.arc)),
    marker: cssColorForMap(readToken(PALETTE_TOKENS.marker)),
  };
}

export const GLOBE_STYLE_KEY = ['travel', 'globe-style'] as const;

const MAP_HEIGHT = 'h-[320px] sm:h-[420px]';

export interface GlobeViewProps {
  readonly online: boolean;
  readonly markers?: readonly GlobeMarker[];
  readonly arcs?: readonly GlobeArc[];
  readonly visitedCountryCodes?: readonly string[];
  readonly pin?: GlobePoint | null;
  readonly focus?: GlobeFocus | null;
  readonly palette?: GlobePalette;
  readonly adapterFactory?: GlobeAdapterFactory | undefined;
  readonly onPick?: (point: GlobePoint) => void;
  readonly onZoomChange?: (zoom: number) => void;
  readonly className?: string;
}

const STEP = 2;

function clampLat(lat: number): number {
  return Math.min(90, Math.max(-90, lat));
}

function clampLon(lon: number): number {
  return Math.min(180, Math.max(-180, lon));
}

export function GlobeView({
  online,
  markers = [],
  arcs = [],
  visitedCountryCodes = [],
  pin = null,
  focus = null,
  palette,
  adapterFactory,
  onPick,
  onZoomChange,
  className,
}: GlobeViewProps) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<GlobeAdapter | null>(null);
  const [adapter, setAdapter] = useState<GlobeAdapter | null>(null);
  const [failed, setFailed] = useState(false);
  const [rotating, setRotating] = useState(() => !prefersReducedMotion());
  const [cursor, setCursor] = useState<GlobePoint>({ lat: 0, lon: 0 });
  const [lastPick, setLastPick] = useState<GlobePoint | null>(null);
  const onPickRef = useRef(onPick);
  const onZoomRef = useRef(onZoomChange);
  const initialRef = useRef<{
    style: Record<string, unknown>;
    palette: GlobePalette;
    markers: readonly GlobeMarker[];
    arcs: readonly GlobeArc[];
    visitedCountryCodes: readonly string[];
    pin: GlobePoint | null;
  } | null>(null);

  useEffect(() => {
    onPickRef.current = onPick;
    onZoomRef.current = onZoomChange;
  }, [onPick, onZoomChange]);

  const resolvedPalette = useMemo(() => palette ?? resolveGlobePalette(), [palette]);
  const styleQuery = useQuery({
    queryKey: GLOBE_STYLE_KEY,
    queryFn: ({ signal }) => getTravelMapStyle(signal),
    enabled: online,
    staleTime: Infinity,
    retry: false,
  });

  const onlineStyle = online && styleQuery.data !== undefined ? styleQuery.data : null;
  const styleReady = !online || !styleQuery.isPending;
  const detailUnavailable = online && styleQuery.isError;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const style = useMemo(
    () =>
      onlineStyle === null
        ? offlineGlobeStyle(resolvedPalette, visitedCountryCodes)
        : onlineGlobeStyle(
            absolutizeMapUrls(onlineStyle, origin),
            resolvedPalette,
            visitedCountryCodes,
          ),
    [onlineStyle, resolvedPalette, visitedCountryCodes, origin],
  );
  const initialInputs = {
    style,
    palette: resolvedPalette,
    markers,
    arcs,
    visitedCountryCodes,
    pin,
  };
  useEffect(() => {
    initialRef.current = initialInputs;
  });

  useEffect(
    () =>
      watchReducedMotion((reduced) => {
        if (reduced) setRotating(false);
      }),
    [],
  );

  useEffect(() => {
    const container = containerRef.current;
    const inputs = initialRef.current;
    if (!container || !styleReady || inputs === null) return;
    let cancelled = false;
    const factory = adapterFactory ?? loadGlobeAdapter;
    const options = {
      container,
      online,
      ...inputs,
    };
    setFailed(false);
    void Promise.resolve(factory(options))
      .then((created) => {
        if (cancelled) {
          created.destroy();
          return;
        }
        adapterRef.current = created;
        setAdapter(created);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      const current = adapterRef.current;
      adapterRef.current = null;
      current?.destroy();
    };
  }, [styleReady, online, adapterFactory]);

  useEffect(() => {
    adapter?.setMarkers(markers);
  }, [adapter, markers]);

  useEffect(() => {
    adapter?.setArcs(arcs);
  }, [adapter, arcs]);

  useEffect(() => {
    adapter?.setVisitedCountries(visitedCountryCodes);
  }, [adapter, visitedCountryCodes]);

  useEffect(() => {
    adapter?.setPin(pin);
  }, [adapter, pin]);

  useEffect(() => {
    adapter?.setRotating(rotating);
  }, [adapter, rotating]);

  useEffect(() => {
    if (adapter !== null && focus !== null) adapter.flyTo(focus.point, focus.zoom);
  }, [adapter, focus]);

  useEffect(() => {
    if (adapter === null) return;
    const offPick = adapter.onPick((point) => {
      setCursor(point);
      onPickRef.current?.(point);
    });
    const offZoom = adapter.onZoom((zoom) => {
      onZoomRef.current?.(zoom);
    });
    return () => {
      offPick();
      offZoom();
    };
  }, [adapter]);

  const pick = (point: GlobePoint) => {
    setLastPick(point);
    onPickRef.current?.(point);
  };

  return (
    <div className={className}>
      <div className="relative overflow-hidden rounded-xl border border-line bg-area-soft">
        <div
          ref={containerRef}
          data-testid="globe-canvas"
          role="application"
          aria-label={t('travel.globe.map.label')}
          aria-describedby="globe-keyboard-hint"
          tabIndex={0}
          className={`${MAP_HEIGHT} w-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-action`}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault();
              setCursor((current) => ({ ...current, lon: clampLon(current.lon - STEP) }));
            } else if (event.key === 'ArrowRight') {
              event.preventDefault();
              setCursor((current) => ({ ...current, lon: clampLon(current.lon + STEP) }));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setCursor((current) => ({ ...current, lat: clampLat(current.lat + STEP) }));
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              setCursor((current) => ({ ...current, lat: clampLat(current.lat - STEP) }));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              pick(cursor);
            }
          }}
        />

        {failed ? (
          <p className="absolute inset-0 grid place-items-center bg-surface-2 p-card text-center text-sm text-ink-2">
            {t('travel.globe.map.failed')}
          </p>
        ) : null}

        <div className="absolute right-2 bottom-2 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            onClick={() => {
              setRotating((current) => !current);
            }}
          >
            {rotating ? t('travel.globe.map.spinStop') : t('travel.globe.map.spinStart')}
          </Button>
        </div>

        {online && !detailUnavailable ? (
          <p
            data-testid="globe-attribution"
            className="absolute bottom-1 left-2 text-[11px] text-ink-3"
          >
            ©{' '}
            <a
              href="https://openfreemap.org"
              target="_blank"
              rel="noreferrer noopener"
              className="underline underline-offset-2"
            >
              OpenFreeMap
            </a>{' '}
            ©{' '}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer noopener"
              className="underline underline-offset-2"
            >
              OpenStreetMap
            </a>
          </p>
        ) : null}
      </div>

      <p id="globe-keyboard-hint" className="mt-1.5 text-sm text-ink-3">
        {t('travel.globe.map.keyboardHint')}
      </p>
      <p role="status" aria-live="polite" className="text-sm text-ink-3">
        {lastPick === null
          ? ''
          : t('travel.globe.map.pinAnnounce', { lat: lastPick.lat, lon: lastPick.lon })}
      </p>
      {detailUnavailable ? (
        <p className="text-sm text-ink-2">{t('travel.globe.map.unavailable')}</p>
      ) : null}
      {!online ? <p className="text-sm text-ink-2">{t('travel.globe.map.offline')}</p> : null}
      {online && styleQuery.isPending ? (
        <p className="text-sm text-ink-3">{t('travel.globe.map.loading')}</p>
      ) : null}
    </div>
  );
}
