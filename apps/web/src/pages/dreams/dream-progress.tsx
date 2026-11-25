import type { DreamProgress as DreamProgressData } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Progress } from '@cupula/ui';

export interface DreamProgressProps {
  readonly progress: DreamProgressData;
}

export function DreamProgress({ progress }: DreamProgressProps) {
  const t = useT();
  return (
    <div className="grid gap-1">
      {progress.percent === null ? null : (
        <Progress
          value={progress.percent}
          size="sm"
          label={t('dreamLink.progress.label', { title: progress.title })}
        />
      )}
      <p className="text-sm text-ink-2">
        <bdi>{progress.label}</bdi>
      </p>
    </div>
  );
}
