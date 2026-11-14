import type { PageSummary } from '@cupula/contracts';
import { formatRelativeDate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Card,
  EmptyState,
  PageHeader,
  useToast,
} from '@cupula/ui';
import { FileText, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useEmptyTrash,
  usePurgePage,
  useRestorePage,
  useTrashPages,
} from '../../api/notes-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { NotesShell } from './notes-shell.tsx';

/**
 * Lixeira (contrato da fase 1, seções 2.9, 7.2, 7.3 e 9.5/E4).
 *
 * Lista o que está apagado, restaura, esvazia a lixeira e exclui uma nota de vez. Toda
 * exclusão definitiva pede confirmação e avisa que backups antigos ainda guardam cópia até
 * saírem da rotação de 14 dias (R10).
 */

function TrashRow({
  page,
  busy,
  onRestore,
  onPurge,
}: {
  page: PageSummary;
  busy: boolean;
  onRestore: (page: PageSummary) => void;
  onPurge: (page: PageSummary) => void;
}) {
  const t = useT();
  const title = page.title.trim() || t('notes.tree.untitled');
  return (
    <li className="flex min-h-row flex-wrap items-center gap-3 py-2">
      <span
        aria-hidden="true"
        className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-surface-3 text-sm text-ink-2"
      >
        {page.icon ? <bdi>{page.icon}</bdi> : <FileText className="size-4" />}
      </span>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <Link
          to={`/anotacoes/${page.id}`}
          aria-label={t('notes.trashPage.open', { title })}
          className="min-h-9 min-w-0 truncate rounded-sm text-md text-ink hover:text-ink-2 hover:underline max-lg:flex max-lg:items-center"
        >
          <bdi>{title}</bdi>
        </Link>
        {page.deletedAt !== null ? (
          <time dateTime={new Date(page.deletedAt).toISOString()} className="text-xs text-ink-3">
            {t('notes.trashPage.deletedAt', { when: formatRelativeDate(page.deletedAt) })}
          </time>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          aria-label={t('notes.trashPage.restoreOne', { title })}
          onClick={() => {
            onRestore(page);
          }}
        >
          {t('notes.trashPage.restore')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          className="text-danger-ink"
          aria-label={t('notes.trashPage.purgeOne', { title })}
          onClick={() => {
            onPurge(page);
          }}
        >
          {t('notes.trashPage.purge')}
        </Button>
      </div>
    </li>
  );
}

export function NotesTrashPage() {
  const t = useT();
  useDocumentTitle(t('notes.trashPage.title'));
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const trash = useTrashPages();
  const restore = useRestorePage();
  const purge = usePurgePage();
  const empty = useEmptyTrash();
  const [purgeTarget, setPurgeTarget] = useState<PageSummary | null>(null);
  const [emptyOpen, setEmptyOpen] = useState(false);

  const items = trash.data?.pages.flatMap((page) => page.items) ?? [];
  const busy = restore.isPending || purge.isPending || empty.isPending;

  const restorePage = (page: PageSummary) => {
    restore.mutate(page.id, {
      onSuccess: () => {
        toast({ tone: 'success', title: t('notes.trashPage.restored') });
      },
      onError: (error) => {
        notifyError(error, t('notes.trashPage.restoreFailed'));
      },
    });
  };

  const confirmPurge = () => {
    const target = purgeTarget;
    if (!target) return;
    purge.mutate(target.id, {
      onSuccess: () => {
        setPurgeTarget(null);
        toast({ title: t('notes.trashPage.purged') });
      },
      onError: (error) => {
        notifyError(error, t('notes.trashPage.purgeFailed'));
      },
    });
  };

  const confirmEmpty = () => {
    empty.mutate(undefined, {
      onSuccess: (result) => {
        setEmptyOpen(false);
        toast({
          tone: result.pages === 0 ? 'neutral' : 'success',
          title: t('notes.trashPage.emptied', { count: result.pages }),
        });
      },
      onError: (error) => {
        notifyError(error, t('notes.trashPage.purgeFailed'));
      },
    });
  };

  return (
    <NotesShell>
      <div className="grid gap-6 max-lg:[&_a]:min-h-12 max-lg:[&_button]:min-h-12">
        <PageHeader
          title={t('notes.trashPage.title')}
          description={t('notes.trashPage.description')}
          icon={<Trash2 aria-hidden="true" />}
          actions={
            <Button
              variant="danger"
              size="sm"
              disabled={busy || items.length === 0}
              onClick={() => {
                setEmptyOpen(true);
              }}
            >
              {t('notes.trashPage.empty')}
            </Button>
          }
        />

        <p className="rounded-md border border-warning-mid bg-warning-soft px-3 py-2 text-sm text-warning-ink">
          {t('notes.trashPage.warning')}
        </p>

        {trash.isPending ? (
          <LoadingRows label={t('notes.trashPage.loading')} rows={4} />
        ) : trash.isError ? (
          <LoadError
            title={t('notes.trashPage.errorTitle')}
            error={trash.error}
            onRetry={() => {
              void trash.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            size="lg"
            title={t('notes.trashPage.emptyTitle')}
            description={t('notes.trashPage.emptyDescription')}
            action={
              <Button asChild variant="secondary">
                <Link to="/anotacoes">{t('notes.page.back')}</Link>
              </Button>
            }
          />
        ) : (
          <Card padding="lg">
            <ul className="divide-y divide-line">
              {items.map((page) => (
                <TrashRow
                  key={page.id}
                  page={page}
                  busy={busy}
                  onRestore={restorePage}
                  onPurge={setPurgeTarget}
                />
              ))}
            </ul>
            {trash.hasNextPage ? (
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                loading={trash.isFetchingNextPage}
                onClick={() => {
                  void trash.fetchNextPage();
                }}
              >
                {t('notes.trashPage.loadMore')}
              </Button>
            ) : null}
          </Card>
        )}
      </div>

      <AlertDialog
        open={purgeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPurgeTarget(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>
            <bdi>
              {t('notes.trashPage.purgeTitle', {
                title: purgeTarget?.title.trim() || t('notes.tree.untitled'),
              })}
            </bdi>
          </AlertDialogTitle>
          <AlertDialogDescription>{t('notes.trashPage.purgeDescription')}</AlertDialogDescription>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={purge.isPending} onClick={confirmPurge}>
                {t('notes.trashPage.purgeConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={emptyOpen} onOpenChange={setEmptyOpen}>
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('notes.trashPage.emptyConfirmTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('notes.trashPage.emptyConfirmDescription')}
          </AlertDialogDescription>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={empty.isPending} onClick={confirmEmpty}>
                {t('notes.trashPage.emptyConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </NotesShell>
  );
}
