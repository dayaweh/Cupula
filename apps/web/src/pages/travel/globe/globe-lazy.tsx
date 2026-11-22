import { useT } from '@cupula/i18n/react';
import { Suspense, lazy } from 'react';
import type { GlobeViewProps } from './globe-view.tsx';

const LazyGlobe = lazy(async () => {
  const module = await import('./globe-view.tsx');
  return { default: module.GlobeView };
});

export function GlobeLazy(props: GlobeViewProps) {
  const t = useT();
  return (
    <Suspense
      fallback={
        <p role="status" className="text-sm text-ink-3">
          {t('travel.globe.map.loading')}
        </p>
      }
    >
      <LazyGlobe {...props} />
    </Suspense>
  );
}
