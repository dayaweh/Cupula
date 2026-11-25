import type { DreamBoardDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';

export interface BoardMosaicProps {
  readonly board: DreamBoardDetail;
}

export function BoardMosaic({ board }: BoardMosaicProps) {
  const t = useT();
  return (
    <section aria-label={t('dreams.mosaic.regionLabel')} className="grid gap-3">
      <p className="text-sm text-ink-3">
        {t('dreams.mosaic.loading')} · <bdi>{board.name}</bdi>
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {board.dreams.map((dream) => (
          <li key={dream.id} className="rounded-md border border-line bg-surface p-3 text-ink">
            <bdi>{dream.title}</bdi>
          </li>
        ))}
      </ul>
    </section>
  );
}
