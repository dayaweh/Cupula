import type { DreamRef } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Sparkles } from 'lucide-react';
import { Link } from 'react-router';

export interface GoalDetailOriginProps {
  readonly dream: DreamRef | null | undefined;
}

export function GoalDetailOrigin({ dream }: GoalDetailOriginProps) {
  const t = useT();
  if (dream === null || dream === undefined) return null;
  return (
    <p data-area="dreams" className="flex flex-wrap items-center gap-1.5 text-sm text-ink-2">
      <Sparkles aria-hidden="true" className="size-4 shrink-0 text-area-deep" />
      {t('dreamLink.origin.label')}{' '}
      <Link
        to={`/sonhos/sonho/${dream.id}`}
        className="text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
      >
        <bdi>{dream.title}</bdi>
      </Link>
    </p>
  );
}
