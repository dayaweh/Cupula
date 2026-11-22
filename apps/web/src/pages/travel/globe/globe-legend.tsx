import { useT } from '@cupula/i18n/react';
import { cn } from '@cupula/ui';

const ROWS = [
  { key: 'visited', dot: 'bg-area-mid', labelKey: 'travel.globe.legend.visited' },
  { key: 'wish', dot: 'bg-area-deep', labelKey: 'travel.globe.legend.wish' },
  { key: 'stop', dot: 'bg-ink-2', labelKey: 'travel.globe.legend.stop' },
] as const;

export function GlobeLegend() {
  const t = useT();
  return (
    <ul aria-label={t('travel.globe.legend.label')} className="flex flex-wrap gap-x-4 gap-y-1">
      {ROWS.map((row) => (
        <li key={row.key} className="flex items-center gap-1.5 text-sm text-ink-2">
          <span aria-hidden="true" className={cn('size-2.5 rounded-full', row.dot)} />
          {t(row.labelKey)}
        </li>
      ))}
    </ul>
  );
}
