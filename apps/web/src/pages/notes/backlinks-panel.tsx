import type { PageLink } from '@cupula/contracts';
import { formatRelativeDate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, CardHeader, CardTitle, EmptyState, Skeleton } from '@cupula/ui';
import { FileText, Link2 } from 'lucide-react';
import { Link } from 'react-router';
import { usePageBacklinks } from '../../api/notes-hooks.ts';
import { LoadError } from '../query-state.tsx';

/**
 * Painel de backlinks (contrato da fase 1, seções 2.5, 5.2, 7.2 e 9.5/E4).
 *
 * Lista as notas que mencionam esta com `[[título]]`, paginando por cursor. Vínculo ainda
 * não resolvido aparece como "pendente"; nota que menciona e está na lixeira ganha o selo.
 * Cada linha leva à nota de origem, que é onde a pessoa pode editar a menção.
 */

export interface BacklinksPanelProps {
  readonly pageId: string;
  readonly pageTitle: string;
}

function BacklinkRow({ link }: { link: PageLink }) {
  const t = useT();
  const title = link.title.trim() || t('notes.tree.untitled');
  return (
    <li>
      <Link
        to={`/anotacoes/${link.pageId}`}
        aria-label={`${t('notes.backlinks.open')}: ${title}`}
        className="flex min-h-row flex-wrap items-center gap-2 rounded-sm px-1 py-2 text-ink no-underline hover:bg-surface-2"
      >
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-[9px] bg-area-soft text-area-deep"
        >
          {link.icon ? (
            <span className="text-sm">
              <bdi>{link.icon}</bdi>
            </span>
          ) : (
            <FileText className="size-4" />
          )}
        </span>
        <span className="min-w-0 flex-1 truncate text-md">
          <bdi>{title}</bdi>
        </span>
        {link.pending ? (
          <Badge tone="warning" size="sm" title={t('notes.backlinks.pendingHint')}>
            {t('notes.backlinks.pending')}
          </Badge>
        ) : null}
        {link.deletedAt !== null ? (
          <Badge tone="neutral" size="sm">
            {t('notes.backlinks.trashed')}
          </Badge>
        ) : null}
        <time
          dateTime={new Date(link.updatedAt).toISOString()}
          className="shrink-0 text-xs text-ink-3"
        >
          {formatRelativeDate(link.updatedAt)}
        </time>
      </Link>
    </li>
  );
}

export function BacklinksPanel({ pageId, pageTitle }: BacklinksPanelProps) {
  const t = useT();
  const backlinks = usePageBacklinks(pageId);
  const items = backlinks.data?.pages.flatMap((page) => page.items) ?? [];
  const title = pageTitle.trim() || t('notes.tree.untitled');

  return (
    <Card
      padding="lg"
      role="region"
      aria-label={t('notes.backlinks.label')}
      className="max-lg:[&_a]:min-h-12 max-lg:[&_button]:min-h-12"
    >
      <CardHeader>
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
          <Link2 aria-hidden="true" className="size-4" />
        </span>
        <CardTitle>{t('notes.backlinks.title')}</CardTitle>
      </CardHeader>
      <p className="mb-4 text-sm text-ink-3">{t('notes.backlinks.description')}</p>

      {backlinks.isPending ? (
        <div role="status" aria-label={t('notes.backlinks.loading')} className="grid gap-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : backlinks.isError ? (
        <LoadError
          size="sm"
          title={t('notes.backlinks.errorTitle')}
          error={backlinks.error}
          onRetry={() => {
            void backlinks.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          size="sm"
          illustration={null}
          title={t('notes.backlinks.emptyTitle')}
          description={<bdi>{t('notes.backlinks.emptyDescription', { title })}</bdi>}
        />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((link) => (
            <BacklinkRow key={link.linkId} link={link} />
          ))}
        </ul>
      )}

      {backlinks.hasNextPage ? (
        <Button
          variant="secondary"
          size="sm"
          className="mt-3"
          loading={backlinks.isFetchingNextPage}
          onClick={() => {
            void backlinks.fetchNextPage();
          }}
        >
          {t('notes.backlinks.loadMore')}
        </Button>
      ) : null}
    </Card>
  );
}
