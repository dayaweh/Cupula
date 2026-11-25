import { useT } from '@cupula/i18n/react';
import { Link, Navigate } from 'react-router';
import { useDreamBoards } from '../../api/dream-board-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { DreamBoardPage, DreamBoardsPage } from './dream-boards-page.tsx';
import { DreamDetailPage } from './dream-detail.tsx';
import { DreamLibraryPage } from './dream-library.tsx';
import { DreamRealizedPage } from './dream-realized.tsx';

export { DreamBoardPage, DreamBoardsPage, DreamDetailPage, DreamLibraryPage, DreamRealizedPage };

export function DreamsIndexPage() {
  const t = useT();
  const boards = useDreamBoards();

  if (boards.isPending) {
    return (
      <div data-area="dreams" className="grid gap-4">
        <LoadingRows label={t('dreams.boards.loading')} rows={3} />
      </div>
    );
  }

  if (boards.isError) {
    return (
      <div data-area="dreams" className="grid gap-4">
        <LoadError
          title={t('dreams.boards.errorTitle')}
          error={boards.error}
          onRetry={() => {
            void boards.refetch();
          }}
        />
        <p>
          <Link to="/sonhos/quadros">{t('dreams.board.backToBoards')}</Link>
        </p>
      </div>
    );
  }

  const items = boards.data.items;
  const main =
    items.find((board) => board.cupolaId === null && board.isMain) ??
    items.find((board) => board.cupolaId === null) ??
    items[0];

  if (main === undefined) {
    return (
      <div data-area="dreams" className="grid gap-4">
        <p className="text-sm text-ink-2">{t('dreams.boards.emptyDescription')}</p>
        <Link to="/sonhos/quadros">{t('dreams.board.backToBoards')}</Link>
      </div>
    );
  }

  return <Navigate to={`/sonhos/quadros/${main.id}`} replace />;
}
