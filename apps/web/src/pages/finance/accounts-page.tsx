import type { FinanceAccount } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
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
import { ChartNoAxesCombined, Plus, Tags } from 'lucide-react';
import { useState } from 'react';
import { isApiError } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useArchiveFinanceAccount,
  useDeleteFinanceAccount,
  useFinanceAccounts,
  useFinanceOverview,
  useReorderFinanceAccounts,
  useUnarchiveFinanceAccount,
} from '../../api/finance-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { AccountAdjust } from './account-adjust.tsx';
import { AccountForm } from './account-form.tsx';
import { AccountRow } from './account-row.tsx';
import { CategoryManager } from './category-manager.tsx';
import { accountKindLabel } from './finance-labels.ts';

/**
 * Contas e cartões (contrato da fase 5, seções 2.2, 2.4 e 7.1).
 *
 * Patrimônio líquido no topo, contas agrupadas por tipo e os cartões com dívida e disponível.
 * O saldo vem do servidor e é `SUM` indexado na leitura (6.4): a tela nunca recalcula, e o
 * patrimônio é o da visão geral — a tela não soma contas por conta própria (REV-5-12).
 * Arquivar
 * pede confirmação e avisa quando a conta ainda tem saldo; apagar é recusado pelo domínio
 * quando há lançamentos, e a tela oferece arquivar em vez de insistir (2.2).
 *
 * Reordenar usa subir e descer, então o teclado não depende de arrastar. As categorias abrem
 * no mesmo lugar, num diálogo com a árvore de dois níveis (2.3).
 */

type EditorState =
  { readonly mode: 'create' } | { readonly mode: 'edit'; readonly account: FinanceAccount };

const GROUPED_KINDS = ['checking', 'savings', 'cash', 'investment'] as const;

const byPosition = (left: FinanceAccount, right: FinanceAccount): number =>
  left.position - right.position || left.createdAt - right.createdAt;

export function FinanceAccountsPage() {
  const t = useT();
  useDocumentTitle(t('finance.accounts.page.title'));
  const { toast } = useToast();
  const notifyError = useErrorToast();

  const accounts = useFinanceAccounts(true);
  const overview = useFinanceOverview();
  const archive = useArchiveFinanceAccount();
  const unarchive = useUnarchiveFinanceAccount();
  const reorder = useReorderFinanceAccounts();
  const remove = useDeleteFinanceAccount();

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [adjusting, setAdjusting] = useState<FinanceAccount | null>(null);
  const [archiving, setArchiving] = useState<FinanceAccount | null>(null);
  const [deleting, setDeleting] = useState<FinanceAccount | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);

  const all = [...(accounts.data?.items ?? [])].sort(byPosition);
  const active = all.filter((account) => account.archivedAt === null);
  const archived = all.filter((account) => account.archivedAt !== null);
  // Patrimônio é regra do servidor (2.2 e 2.8): a tela mostra o número da visão geral em vez
  // de somar os saldos da lista (REV-5-12), que divergiria assim que a regra de arquivamento
  // ou de cartão mudasse.
  const netWorthCents = overview.data?.netWorthCents ?? null;
  const cards = active.filter((account) => account.kind === 'credit_card');
  const pending = reorder.isPending || archive.isPending || unarchive.isPending || remove.isPending;

  const editorKey =
    editor === null ? 'fechado' : editor.mode === 'create' ? 'nova' : editor.account.id;

  const move = (account: FinanceAccount, offset: -1 | 1, list: readonly FinanceAccount[]) => {
    const index = list.findIndex((item) => item.id === account.id);
    const neighbour = index === -1 ? undefined : list[index + offset];
    if (neighbour === undefined) return;
    const order = all.map((item) => item.id);
    const from = order.indexOf(account.id);
    const to = order.indexOf(neighbour.id);
    if (from === -1 || to === -1) return;
    const moved = order[from];
    const swapped = order[to];
    if (moved === undefined || swapped === undefined) return;
    order[from] = swapped;
    order[to] = moved;
    reorder.mutate(order, {
      onSuccess: () => {
        toast({ tone: 'success', title: t('finance.accounts.toast.moved') });
      },
      onError: (error) => {
        notifyError(error, t('finance.accounts.toast.moveFailed'));
      },
    });
  };

  const confirmArchive = () => {
    if (archiving === null) return;
    const target = archiving;
    archive.mutate(target.id, {
      onSuccess: () => {
        setArchiving(null);
        toast({ tone: 'success', title: t('finance.accounts.toast.archived') });
      },
      onError: (error) => {
        notifyError(error, t('finance.accounts.toast.archiveFailed'));
      },
    });
  };

  const unarchiveAccount = (account: FinanceAccount) => {
    unarchive.mutate(account.id, {
      onSuccess: () => {
        toast({ tone: 'success', title: t('finance.accounts.toast.unarchived') });
      },
      onError: (error) => {
        notifyError(error, t('finance.accounts.toast.unarchiveFailed'));
      },
    });
  };

  const confirmDelete = () => {
    if (deleting === null) return;
    const target = deleting;
    remove.mutate(target.id, {
      onSuccess: () => {
        setDeleting(null);
        toast({ tone: 'success', title: t('finance.accounts.toast.removed') });
      },
      onError: (error) => {
        if (isApiError(error) && error.status === 409) {
          setDeleteError(t('finance.accounts.remove.inUse'));
          return;
        }
        notifyError(error, t('finance.accounts.toast.removeFailed'));
      },
    });
  };

  const archiveInstead = () => {
    if (deleting === null) return;
    const target = deleting;
    archive.mutate(target.id, {
      onSuccess: () => {
        setDeleting(null);
        setDeleteError(null);
        toast({ tone: 'success', title: t('finance.accounts.toast.archived') });
      },
      onError: (error) => {
        notifyError(error, t('finance.accounts.toast.archiveFailed'));
      },
    });
  };

  const openCreate = () => {
    setEditor({ mode: 'create' });
  };

  const renderGroup = (list: readonly FinanceAccount[]) => (
    <ul className="grid min-w-0 gap-3">
      {list.map((account, index) => (
        <li key={account.id} className="min-w-0">
          <AccountRow
            account={account}
            canMoveUp={index > 0}
            canMoveDown={index < list.length - 1}
            pending={pending}
            onMove={(offset) => {
              move(account, offset, list);
            }}
            onEdit={() => {
              setEditor({ mode: 'edit', account });
            }}
            onAdjust={() => {
              setAdjusting(account);
            }}
            onArchive={() => {
              setArchiving(account);
            }}
            onUnarchive={() => {
              unarchiveAccount(account);
            }}
            onDelete={() => {
              setDeleteError(null);
              setDeleting(account);
            }}
          />
        </li>
      ))}
    </ul>
  );

  return (
    <div data-area="finance" className="grid gap-8">
      <PageHeader
        title={t('finance.accounts.page.title')}
        description={t('finance.accounts.page.description')}
        icon={<ChartNoAxesCombined aria-hidden="true" />}
        actions={
          <>
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              iconStart={<Tags aria-hidden="true" />}
              onClick={() => {
                setCategoriesOpen(true);
              }}
            >
              {t('finance.accounts.page.categories')}
            </Button>
            <Button
              className="max-sm:min-h-11"
              iconStart={<Plus aria-hidden="true" />}
              onClick={openCreate}
            >
              {t('finance.accounts.page.newAccount')}
            </Button>
          </>
        }
      />

      {accounts.isPending ? (
        <LoadingRows label={t('finance.accounts.page.loading')} rows={3} />
      ) : accounts.isError ? (
        <LoadError
          title={t('finance.accounts.page.errorTitle')}
          error={accounts.error}
          onRetry={() => {
            void accounts.refetch();
          }}
        />
      ) : all.length === 0 ? (
        <EmptyState
          title={t('finance.accounts.page.emptyTitle')}
          description={t('finance.accounts.page.emptyDescription')}
          action={
            <Button
              className="max-sm:min-h-11"
              iconStart={<Plus aria-hidden="true" />}
              onClick={openCreate}
            >
              {t('finance.accounts.page.emptyAction')}
            </Button>
          }
        />
      ) : (
        <>
          <Card padding="md" className="grid gap-1 justify-items-start">
            <p className="text-sm text-ink-3">{t('finance.accounts.netWorth')}</p>
            <p className="font-display text-3xl font-normal text-ink tabular-nums">
              {netWorthCents === null ? '—' : formatCurrency(netWorthCents)}
            </p>
            <p className="max-w-[60ch] text-sm text-ink-3">{t('finance.accounts.netWorthHint')}</p>
          </Card>

          {GROUPED_KINDS.map((kind) => {
            const list = active.filter((account) => account.kind === kind);
            if (list.length === 0) return null;
            return (
              <section key={kind} aria-labelledby={`contas-${kind}`} className="grid gap-3">
                <h2
                  id={`contas-${kind}`}
                  className="font-display text-xl leading-snug font-medium text-ink"
                >
                  {accountKindLabel(kind, t)}
                </h2>
                {renderGroup(list)}
              </section>
            );
          })}

          {cards.length === 0 ? null : (
            <section aria-labelledby="contas-cartoes" className="grid gap-3">
              <h2
                id="contas-cartoes"
                className="font-display text-xl leading-snug font-medium text-ink"
              >
                {accountKindLabel('credit_card', t)}
              </h2>
              {renderGroup(cards)}
            </section>
          )}

          {archived.length === 0 ? null : (
            <section aria-labelledby="contas-arquivadas" className="grid gap-3">
              <div className="grid gap-0.5">
                <h2
                  id="contas-arquivadas"
                  className="font-display text-xl leading-snug font-medium text-ink"
                >
                  {t('finance.accounts.archivedTitle')}
                </h2>
                <p className="text-sm text-ink-3">
                  {t('finance.accounts.archivedSummary', { count: archived.length })}
                </p>
              </div>
              {renderGroup(archived)}
            </section>
          )}
        </>
      )}

      <AccountForm
        key={editorKey}
        open={editor !== null}
        account={editor !== null && editor.mode === 'edit' ? editor.account : null}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
      />

      <AccountAdjust
        open={adjusting !== null}
        account={adjusting}
        onOpenChange={(open) => {
          if (!open) setAdjusting(null);
        }}
      />

      <CategoryManager
        open={categoriesOpen}
        onOpenChange={(open) => {
          setCategoriesOpen(open);
        }}
      />

      <AlertDialog
        open={archiving !== null}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('finance.accounts.archive.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{t('finance.accounts.archive.description', { name: archiving?.name ?? '' })}</bdi>
          </AlertDialogDescription>
          {archiving !== null && archiving.balanceCents !== 0 ? (
            <p className="text-sm font-medium text-warning-ink">
              {t('finance.accounts.archive.withBalance', {
                value: formatCurrency(archiving.balanceCents),
              })}
            </p>
          ) : null}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button loading={archive.isPending} onClick={confirmArchive}>
                {t('finance.accounts.archive.confirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleting(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('finance.accounts.remove.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{t('finance.accounts.remove.description', { name: deleting?.name ?? '' })}</bdi>
          </AlertDialogDescription>
          {deleteError === null ? null : (
            <div
              role="alert"
              className="grid gap-2 rounded-md border border-warning-mid bg-warning-soft p-2.5"
            >
              <p className="text-sm font-medium text-warning-ink">{deleteError}</p>
              <Button
                size="sm"
                variant="secondary"
                loading={archive.isPending}
                onClick={archiveInstead}
              >
                {t('finance.accounts.remove.archiveInstead')}
              </Button>
            </div>
          )}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('finance.accounts.remove.confirm')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
