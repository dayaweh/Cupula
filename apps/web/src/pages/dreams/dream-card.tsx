import type { Dream } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Card } from '@cupula/ui';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  dreamFileSrc,
  DreamStatusBadge,
  formatDreamDayLong,
  horizonLabel,
} from './dream-format.tsx';
import { DreamProgress } from './dream-progress.tsx';
import { DreamSuggestion } from './dream-suggestion.tsx';

export interface DreamCardProps {
  readonly dream: Dream;
  readonly areaName?: string | null;
  readonly href?: string;
  readonly actions?: ReactNode;
  readonly className?: string;
}

export function DreamCard({ dream, areaName, href, actions, className }: DreamCardProps) {
  const t = useT();
  const photo = dream.realized?.photo ?? dream.image;
  const src = dreamFileSrc(photo?.thumbFileId ?? null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const meta = `${areaName ?? t('dreams.card.noArea')} · ${horizonLabel(dream.horizon, t)}`;
  const target = href ?? `/sonhos/sonho/${dream.id}`;
  const progress = dream.progress[0];

  return (
    <Card role="article" padding="none" className={`flex h-full flex-col ${className ?? ''}`}>
      {src === undefined || failedSrc === src ? null : (
        <span className="block overflow-hidden bg-surface-3">
          <img
            src={src}
            alt={t('dreams.detail.imageAlt', { title: dream.title })}
            className="h-36 w-full object-cover"
            onError={() => {
              setFailedSrc(src);
            }}
          />
        </span>
      )}
      <div className="grid min-w-0 grid-cols-1 gap-1.5 p-card">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <h2 className="min-w-0 font-display text-lg leading-snug font-medium text-ink [overflow-wrap:anywhere]">
            <Link to={target} className="underline-offset-4 hover:underline">
              <bdi>{dream.title}</bdi>
            </Link>
          </h2>
          <DreamStatusBadge status={dream.status} />
        </div>

        {dream.phrase === null ? null : (
          <p className="line-clamp-2 text-sm text-pretty text-ink-2">
            <bdi>{dream.phrase}</bdi>
          </p>
        )}

        <p className="text-sm text-ink-3">
          <bdi>{meta}</bdi>
        </p>

        {progress === undefined ? null : <DreamProgress progress={progress} />}

        <DreamSuggestion dream={dream} />

        {dream.realized === null ? null : (
          <p className="text-sm text-ink-2">
            {t('dreams.card.realizedOn', { day: formatDreamDayLong(dream.realized.day) })}
          </p>
        )}

        {actions === undefined ? null : (
          <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
    </Card>
  );
}
