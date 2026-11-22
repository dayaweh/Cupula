import type { PersonDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Card } from '@cupula/ui';
import { NotebookPen } from 'lucide-react';
import { Link } from 'react-router';
import { usePersonNotes } from '../../api/people-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { formatTimestampDay } from './person-detail-format.ts';

export interface PersonDetailNotesProps {
  readonly person: PersonDetail;
}

export function PersonDetailNotes({ person }: PersonDetailNotesProps) {
  const t = useT();
  const notes = usePersonNotes(person.id);
  const items = (notes.data?.pages ?? []).flatMap((page) => page.items);

  return (
    <div role="region" aria-label={t('people.notes.label')} className="grid min-w-0 gap-4">
      <Card padding="md" className="grid content-start gap-2">
        <h2 className="font-display text-lg font-medium text-ink">
          {t('people.notes.linkedTitle')}
        </h2>
        {person.page === null ? (
          <p className="text-sm text-ink-3">{t('people.overview.noteEmpty')}</p>
        ) : (
          <p className="flex min-w-0 flex-wrap items-center gap-2 text-md text-ink">
            <NotebookPen aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
            <Link to={`/anotacoes/${person.page.id}`} className="text-action-ink hover:underline">
              <bdi>{person.page.title}</bdi>
            </Link>
            {person.page.deletedAt === null ? null : (
              <span className="text-sm text-danger-ink">{t('people.overview.noteInTrash')}</span>
            )}
          </p>
        )}
      </Card>

      <Card padding="md" className="grid content-start gap-3">
        <h2 className="font-display text-lg font-medium text-ink">
          {t('people.notes.mentionsTitle')}
        </h2>
        {notes.isPending ? (
          <LoadingRows label={t('people.notes.loading')} rows={2} />
        ) : notes.isError ? (
          <LoadError
            title={t('people.notes.errorTitle')}
            error={notes.error}
            size="sm"
            onRetry={() => {
              void notes.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <p className="text-sm text-ink-3">{t('people.notes.empty')}</p>
        ) : (
          <>
            <ul className="grid gap-2">
              {items.map((item) => (
                <li key={item.linkId} className="grid min-w-0 gap-0.5">
                  <Link
                    to={`/anotacoes/${item.pageId}`}
                    className="text-sm font-medium text-action-ink hover:underline"
                    aria-label={t('people.notes.openNote', { title: item.title })}
                  >
                    <bdi>{item.title}</bdi>
                  </Link>
                  <span className="text-xs text-ink-3">
                    {t('people.notes.updated', { day: formatTimestampDay(item.updatedAt) })}
                  </span>
                </li>
              ))}
            </ul>
            {notes.hasNextPage ? (
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={notes.isFetchingNextPage}
                  onClick={() => {
                    void notes.fetchNextPage();
                  }}
                >
                  {t('people.interactions.loadMore')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}
