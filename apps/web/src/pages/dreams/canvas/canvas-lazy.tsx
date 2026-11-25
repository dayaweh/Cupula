import type { DreamBoardDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';

export interface CanvasLazyProps {
  readonly board: DreamBoardDetail;
}

export function CanvasLazy({ board }: CanvasLazyProps) {
  const t = useT();
  return (
    <section aria-label={t('dreams.canvas.regionLabel')} className="grid gap-3">
      <p className="text-sm text-ink-3">
        {t('dreams.canvas.loading')} · <bdi>{board.name}</bdi>
      </p>
    </section>
  );
}
