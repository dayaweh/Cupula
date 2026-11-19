import type { MessageKey } from '@cupula/i18n';
import { formatBytes, formatDateTime } from '@cupula/i18n';
import type { PageVersionRestoreResult, PageVersionSummary } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { NoteEditor } from '@cupula/editor';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  Skeleton,
  useToast,
} from '@cupula/ui';
import { History, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreatePageVersion,
  usePageVersion,
  usePageVersions,
  useRestorePageVersion,
} from '../../api/notes-hooks.ts';
import { LoadError } from '../query-state.tsx';

/**
 * Painel de versões (contrato da fase 1, seções 2.6, 5.2, 7.2 e 9.5/E4).
 *
 * Lista os retratos da nota com paginação, mostra a prévia do documento selecionado e
 * "Salvar versão agora" cria uma manual. Restaurar sempre pede confirmação; a gravação da
 * versão `pre_restore` é do servidor, então a operação é reversível. Versão `partial` avisa
 * que os dados do banco de dados não vieram no retrato.
 */

const KIND_LABELS = {
  auto: 'notes.versions.kinds.auto',
  manual: 'notes.versions.kinds.manual',
  pre_restore: 'notes.versions.kinds.pre_restore',
} as const satisfies Record<PageVersionSummary['kind'], MessageKey>;

const NOOP_SAVE = () => undefined;
const NOOP_UPLOAD = () => undefined;

export interface VersionPanelProps {
  readonly pageId: string;
  /**
   * Faz o flush do autosave antes de restaurar e devolve a `baseRevision` que o servidor
   * aceita. `null` quer dizer que a edição pendente não foi salva: a restauração não roda.
   */
  readonly onBeforeRestore: () => Promise<number | null>;
  /** Depois de restaurar, adota o documento devolvido (sem deixar o autosave sobrescrever). */
  readonly onRestored: (page: PageVersionRestoreResult) => void;
  /**
   * Nota de cúpula com `viewer` (fase 6, 7.5): o histórico abre em leitura, sem "salvar versão
   * agora" nem "restaurar". A prévia da versão já é somente leitura.
   */
  readonly readOnly?: boolean | undefined;
}

export function VersionPanel({
  pageId,
  onBeforeRestore,
  onRestored,
  readOnly = false,
}: VersionPanelProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const versions = usePageVersions(pageId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const preview = usePageVersion(pageId, selectedId);
  const create = useCreatePageVersion();
  const restore = useRestorePageVersion();
  const [restoreTarget, setRestoreTarget] = useState<PageVersionSummary | null>(null);
  const [preparing, setPreparing] = useState(false);
  const previewTitleId = useId();

  const items = versions.data?.pages.flatMap((page) => page.items) ?? [];

  const saveNow = () => {
    create.mutate(
      { pageId },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('notes.versions.saved') });
        },
        onError: (error) => {
          notifyError(error, t('notes.versions.saveFailed'));
        },
      },
    );
  };

  const confirmRestore = () => {
    const target = restoreTarget;
    if (!target || preparing || restore.isPending) return;

    void (async () => {
      setPreparing(true);
      // O autosave pode ter uma edição no debounce; restaurar por cima dela daria 409
      // contra a própria restauração. Flush primeiro e usa a revisão que o servidor aceita.
      let baseRevision: number | null = null;
      try {
        baseRevision = await onBeforeRestore();
      } finally {
        setPreparing(false);
      }
      if (baseRevision === null) {
        toast({ tone: 'danger', title: t('notes.versions.restoreUnsaved') });
        return;
      }

      restore.mutate(
        { pageId, versionId: target.id, input: { baseRevision } },
        {
          onSuccess: (result) => {
            setRestoreTarget(null);
            setSelectedId(null);
            onRestored(result);
            toast({
              tone: result.partial ? 'warning' : 'success',
              title: result.partial
                ? t('notes.versions.restoredPartial')
                : t('notes.versions.restored'),
            });
          },
          onError: (error) => {
            notifyError(error, t('notes.versions.restoreFailed'));
          },
        },
      );
    })();
  };

  return (
    <Card
      padding="lg"
      role="region"
      aria-label={t('notes.versions.label')}
      className="max-lg:[&_button]:min-h-12"
    >
      <CardHeader>
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
          <History aria-hidden="true" className="size-4" />
        </span>
        <CardTitle>{t('notes.versions.title')}</CardTitle>
        {readOnly ? null : (
          <Button size="sm" variant="secondary" loading={create.isPending} onClick={saveNow}>
            {t('notes.versions.saveNow')}
          </Button>
        )}
      </CardHeader>
      <p className="mb-4 text-sm text-ink-3">{t('notes.versions.description')}</p>

      {versions.isPending ? (
        <div role="status" aria-label={t('notes.versions.loading')} className="grid gap-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      ) : versions.isError ? (
        <LoadError
          size="sm"
          title={t('notes.versions.errorTitle')}
          error={versions.error}
          onRetry={() => {
            void versions.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          size="sm"
          illustration={null}
          title={t('notes.versions.emptyTitle')}
          description={t('notes.versions.emptyDescription')}
        />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((version) => {
            const selected = version.id === selectedId;
            const date = formatDateTime(version.createdAt);
            return (
              <li key={version.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setSelectedId(version.id);
                  }}
                  className="flex w-full min-w-0 flex-wrap items-center gap-3 rounded-sm px-1 py-2 text-left text-ink hover:bg-surface-2 aria-pressed:bg-surface-2 max-lg:min-h-12"
                >
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <Badge tone={version.kind === 'manual' ? 'area' : 'neutral'} size="sm">
                        {t(KIND_LABELS[version.kind])}
                      </Badge>
                      {version.label ? (
                        <span className="min-w-0 truncate text-md">
                          <bdi>{version.label}</bdi>
                        </span>
                      ) : null}
                    </span>
                    <span className="text-xs text-ink-3">
                      {date} · {formatBytes(version.size)}
                    </span>
                  </span>
                  {version.partial ? (
                    <Badge tone="warning" size="sm">
                      {t('notes.versions.partial')}
                    </Badge>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {versions.hasNextPage ? (
        <Button
          variant="secondary"
          size="sm"
          className="mt-3"
          loading={versions.isFetchingNextPage}
          onClick={() => {
            void versions.fetchNextPage();
          }}
        >
          {t('notes.versions.loadMore')}
        </Button>
      ) : null}

      <div className="mt-5 border-t border-line pt-4">
        <h4 id={previewTitleId} className="font-display text-lg font-medium text-ink">
          {t('notes.versions.previewTitle')}
        </h4>
        {selectedId === null ? (
          <p className="mt-1 text-sm text-ink-3">{t('notes.versions.previewChoose')}</p>
        ) : preview.isPending ? (
          <div role="status" aria-label={t('notes.versions.previewLoading')} className="mt-3">
            <Skeleton className="h-24 w-full" shape="block" />
          </div>
        ) : preview.isError ? (
          <div role="alert" className="mt-2 grid justify-items-start gap-2 text-sm text-ink-2">
            <p>{t('notes.versions.previewError')}</p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void preview.refetch();
              }}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <div className="mt-3 grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-ink-3">
                {t('notes.versions.previewLabel', {
                  date: formatDateTime(preview.data.createdAt),
                })}
              </span>
              {readOnly ? null : (
                <Button
                  size="sm"
                  iconStart={<RotateCcw aria-hidden="true" />}
                  onClick={() => {
                    setRestoreTarget(preview.data);
                  }}
                >
                  {t('notes.versions.restore')}
                </Button>
              )}
            </div>
            {preview.data.partial ? (
              <p className="rounded-md border border-warning-mid bg-warning-soft px-3 py-2 text-sm text-warning-ink">
                {t('notes.versions.partialHint')}
              </p>
            ) : null}
            <div className="max-h-80 overflow-x-auto overflow-y-auto rounded-md border border-line bg-surface-2 p-3">
              <NoteEditor
                doc={preview.data.doc}
                revision={preview.data.revision}
                readOnly
                labelledBy={previewTitleId}
                onSave={NOOP_SAVE}
                onUpload={NOOP_UPLOAD}
              />
            </div>
          </div>
        )}
      </div>

      <AlertDialog
        open={restoreTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRestoreTarget(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>
            {t('notes.versions.restoreTitle', {
              date: restoreTarget ? formatDateTime(restoreTarget.createdAt) : '',
            })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('notes.versions.restoreDescription')}
            {restoreTarget?.partial ? ` ${t('notes.versions.partialHint')}` : ''}
          </AlertDialogDescription>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button loading={restore.isPending || preparing} onClick={confirmRestore}>
                {t('notes.versions.restoreConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
