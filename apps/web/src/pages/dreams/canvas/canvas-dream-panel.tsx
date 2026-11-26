import type { Dream } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { IconButton } from '@cupula/ui';
import { ExternalLink, X } from 'lucide-react';
import { Link } from 'react-router';
import { DreamStatusBadge, dreamFileSrc, horizonLabel } from '../dream-format.tsx';
import { DreamSuggestion } from '../dream-suggestion.tsx';

export interface CanvasDreamPanelProps {
  readonly dream: Dream;
  readonly onClose: () => void;
}

export function CanvasDreamPanel({ dream, onClose }: CanvasDreamPanelProps) {
  const t = useT();
  const src = dreamFileSrc(dream.image?.thumbFileId ?? null);
  return (
    <aside
      aria-label={t('dreamCanvas.panelLabel')}
      className="grid max-h-full w-full gap-3 overflow-y-auto rounded-lg border border-line bg-surface p-4 text-ink shadow-3 motion-reduce:transition-none sm:w-80"
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 font-display text-lg leading-snug font-medium text-ink">
          <bdi>{dream.title}</bdi>
        </h2>
        <IconButton label={t('dreamCanvas.closePanel')} size="sm" variant="ghost" onClick={onClose}>
          <X aria-hidden="true" />
        </IconButton>
      </div>
      {src === undefined ? null : (
        <img src={src} alt="" className="aspect-[4/3] w-full rounded-md border border-line" />
      )}
      {dream.phrase === null ? null : (
        <p className="font-display text-md italic text-ink-2">
          <bdi>{dream.phrase}</bdi>
        </p>
      )}
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div className="grid gap-0.5">
          <dt className="text-ink-3">Horizonte</dt>
          <dd className="text-ink">{horizonLabel(dream.horizon, t)}</dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-ink-3">Status</dt>
          <dd>
            <DreamStatusBadge status={dream.status} />
          </dd>
        </div>
      </dl>
      <DreamSuggestion dream={dream} />
      <Link
        to={`/sonhos/sonho/${dream.id}`}
        className="inline-flex items-center gap-1 text-sm underline-offset-4 hover:underline"
      >
        <ExternalLink aria-hidden="true" className="size-4" />
        {t('dreamCanvas.openDream')}
      </Link>
    </aside>
  );
}
