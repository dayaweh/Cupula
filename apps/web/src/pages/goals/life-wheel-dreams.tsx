import type { DreamCount, LifeArea } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Card } from '@cupula/ui';
import { Sparkles } from 'lucide-react';
import { Link } from 'react-router';

export interface LifeWheelDreamsProps {
  readonly areas: readonly LifeArea[];
  readonly counts: readonly DreamCount[];
}

export function LifeWheelDreams({ areas, counts }: LifeWheelDreamsProps) {
  const t = useT();
  if (areas.length === 0) return null;
  const byArea = new Map(counts.map((count) => [count.lifeAreaId, count]));

  return (
    <Card data-area="goals" role="region" aria-label={t('goals.wheel.dreams.title')}>
      <h2 className="mb-3 font-display text-lg leading-snug font-medium text-ink">
        {t('goals.wheel.dreams.title')}
      </h2>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {areas.map((area) => {
          const count = byArea.get(area.id);
          const total = (count?.active ?? 0) + (count?.realized ?? 0);
          const label = t('goals.wheel.dreams.count', { count: total });
          return (
            <li key={area.id} className="min-w-0">
              <Link
                to={`/sonhos/todos?area=${encodeURIComponent(area.id)}`}
                aria-label={t('goals.wheel.dreams.open', { name: area.name, count: label })}
                className="flex min-h-11 min-w-0 items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-2 text-md text-ink hover:border-line-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <Sparkles aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1 truncate">
                  <bdi>{area.name}</bdi>
                </span>{' '}
                <span className="shrink-0 text-sm text-ink-3 tabular-nums">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
