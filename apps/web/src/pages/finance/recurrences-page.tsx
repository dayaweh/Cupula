import type { FinanceAccount, FinanceCategory, FinanceRecurrence } from '@cupula/contracts';
import { formatCurrency, formatDate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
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
  EmptyState,
  PageHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Pause, Pencil, Play, Plus, Repeat, SkipForward, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useDeleteFinanceRecurrence,
  useFinanceAccounts,
  useFinanceCategories,
  useFinanceRecurrences,
  usePauseFinanceRecurrence,
  useResumeFinanceRecurrence,
  useSkipFinanceRecurrence,
} from '../../api/finance-hooks.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { dayInstant } from './finance-format.ts';
import { RecurrenceForm } from './recurrence-form.tsx';
import { SubscriptionPanel } from './subscription-panel.tsx';

/**
 * Recorrências e Assinaturas (contrato da fase 5, seções 2.5 e 7.1).
 *
 * A lista mostra o modelo do lançamento e a próxima ocorrência que o servidor já expandiu; a
 * tela não recalcula a série. Pausar, retomar, pular a próxima e apagar são escritas do
 * contrato (2.5), e apagar oferece desfazer pela atividade, como metas e hábitos (I8).
 *
 * A aba Assinaturas lê `GET /finance/subscriptions`; o custo mensal e o anual vêm prontos.
 */

function useAccountNames(accounts: readonly FinanceAccount[]): (id: string) => string {
  return useMemo(() => {
    const names = new Map(accounts.map((account) => [account.id, account.name]));
    return (id: string) => names.get(id) ?? '';
  }, [accounts]);
}

function useCategoryNames(categories: readonly FinanceCategory[]): (id: string | null) => string {
  return useMemo(() => {
    const names = new Map<string, string>();
    for (const category of categories) {
      names.set(category.id, category.name);
      for (const child of category.children) {
        names.set(child.id, child.name);
      }
    }
    return (id: string | null) => (id === null ? '' : (names.get(id) ?? ''));
  }, [categories]);
}

const KIND_KEY = {
  expense: 'finance.recurrences.form.kinds.expense',
  income: 'finance.recurrences.form.kinds.income',
  transfer: 'finance.recurrences.form.kinds.transfer',
  adjustment: 'finance.recurrences.form.kinds.adjustment',
} as const;

/** Desfazer a exclusão pela atividade, como metas e hábitos (I8). */
async function undoRecurrenceDeletion(id: string): Promise<boolean> {
  const page = await listActivity(undefined, 30);
  const entry = page.items.find(
    (item) =>
      item.action === 'delete' &&
      item.entityType === 'finance_recurrence' &&
      item.entityId === id &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

interface RecurrenceRowProps {
  readonly recurrence: FinanceRecurrence;
  readonly accountName: string;
  readonly categoryName: string;
  readonly onEdit: (recurrence: FinanceRecurrence) => void;
  readonly onDelete: (recurrence: FinanceRecurrence) => void;
}

function RecurrenceRow({
  recurrence,
  accountName,
  categoryName,
  onEdit,
  onDelete,
}: RecurrenceRowProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const pause = usePauseFinanceRecurrence();
  const resume = useResumeFinanceRecurrence();
  const skip = useSkipFinanceRecurrence();
  const next = recurrence.nextOccurrences[0] ?? null;

  const togglePause = () => {
    const mutation = recurrence.paused ? resume : pause;
    mutation.mutate(recurrence.id, {
      onSuccess: () => {
        toast({
          tone: 'success',
          title: recurrence.paused
            ? t('finance.recurrences.toast.resumed')
            : t('finance.recurrences.toast.paused'),
        });
      },
      onError: (error) => {
        notifyError(
          error,
          recurrence.paused
            ? t('finance.recurrences.toast.resumeFailed')
            : t('finance.recurrences.toast.pauseFailed'),
        );
      },
    });
  };

  const skipNext = () => {
    if (next === null) return;
    skip.mutate(
      { id: recurrence.id, input: { day: next } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('finance.recurrences.toast.skipped') });
        },
        onError: (error) => {
          notifyError(error, t('finance.recurrences.toast.skipFailed'));
        },
      },
    );
  };

  return (
    <Card padding="md" className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="grid min-w-0 gap-1">
          <p className="min-w-0 text-md font-medium text-ink">
            <bdi>{recurrence.description}</bdi>
          </p>
          <p className="text-xs break-words text-ink-3">
            <bdi>{t(KIND_KEY[recurrence.kind])}</bdi>
            {accountName.length === 0 ? null : (
              <>
                {' · '}
                <bdi>{accountName}</bdi>
              </>
            )}
            {categoryName.length === 0 ? null : (
              <>
                {' · '}
                <bdi>{categoryName}</bdi>
              </>
            )}
          </p>
          <p className="text-xs text-ink-3">
            {next === null
              ? t('finance.recurrences.none')
              : t('finance.recurrences.nextOn', { date: formatDate(dayInstant(next)) })}
          </p>
        </div>

        <div className="grid justify-items-end gap-1.5">
          <p className="text-md font-medium text-ink tabular-nums">
            {formatCurrency(recurrence.amountCents)}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {recurrence.paused ? (
              <Badge tone="warning" size="sm">
                {t('finance.recurrences.state.paused')}
              </Badge>
            ) : (
              <Badge tone="success" size="sm">
                {t('finance.recurrences.state.active')}
              </Badge>
            )}
            {recurrence.isSubscription ? (
              <Badge tone="outline" size="sm">
                {t('finance.recurrences.subscriptionBadge')}
              </Badge>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          className="max-sm:min-h-11"
          iconStart={<Pencil aria-hidden="true" />}
          aria-label={t('finance.recurrences.actions.edit', {
            description: recurrence.description,
          })}
          onClick={() => {
            onEdit(recurrence);
          }}
        >
          {t('finance.recurrences.edit')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="max-sm:min-h-11"
          loading={pause.isPending || resume.isPending}
          iconStart={recurrence.paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
          aria-label={t(
            recurrence.paused
              ? 'finance.recurrences.actions.resume'
              : 'finance.recurrences.actions.pause',
            { description: recurrence.description },
          )}
          onClick={togglePause}
        >
          {recurrence.paused ? t('finance.recurrences.resume') : t('finance.recurrences.pause')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="max-sm:min-h-11"
          loading={skip.isPending}
          disabled={next === null}
          iconStart={<SkipForward aria-hidden="true" />}
          aria-label={t('finance.recurrences.actions.skip', {
            description: recurrence.description,
          })}
          onClick={skipNext}
        >
          {t('finance.recurrences.skip')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-danger-ink max-sm:min-h-11"
          iconStart={<Trash2 aria-hidden="true" />}
          aria-label={t('finance.recurrences.actions.remove', {
            description: recurrence.description,
          })}
          onClick={() => {
            onDelete(recurrence);
          }}
        >
          {t('finance.recurrences.removeAction')}
        </Button>
      </div>
    </Card>
  );
}

function RecurrencesList() {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const [params, setParams] = useSearchParams();
  const query = useFinanceRecurrences();
  const accountsQuery = useFinanceAccounts();
  const categoriesQuery = useFinanceCategories();
  const accounts = accountsQuery.data?.items ?? [];
  const categories = categoriesQuery.data?.items ?? [];
  const accountName = useAccountNames(accounts);
  const categoryName = useCategoryNames(categories);
  const remove = useDeleteFinanceRecurrence();

  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<FinanceRecurrence | null>(null);

  const requestedId = params.get('recorrencia');
  const requested =
    requestedId === null
      ? null
      : ((query.data?.items ?? []).find((item) => item.id === requestedId) ?? null);
  const editing = creating ? null : requested;
  const formOpen = creating || editing !== null;

  const closeForm = (open: boolean) => {
    if (open) return;
    setCreating(false);
    if (params.has('recorrencia')) {
      const next = new URLSearchParams(params);
      next.delete('recorrencia');
      setParams(next, { replace: true });
    }
  };

  if (query.isPending) {
    return <LoadingRows label={t('finance.recurrences.loading')} rows={4} />;
  }

  if (query.isError) {
    return (
      <LoadError
        title={t('finance.recurrences.loadFailed')}
        error={query.error}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }

  const items = query.data.items;

  const undo = (id: string) => {
    void (async () => {
      try {
        const restored = await undoRecurrenceDeletion(id);
        if (!restored) {
          toast({ tone: 'danger', title: t('finance.recurrences.toast.undoFailed') });
          return;
        }
        await client.invalidateQueries();
      } catch (error) {
        notifyError(error, t('finance.recurrences.toast.undoFailed'));
      }
    })();
  };

  const confirmDelete = () => {
    if (deleting === null) return;
    const item = deleting;
    remove.mutate(item.id, {
      onSuccess: () => {
        setDeleting(null);
        toast({
          tone: 'neutral',
          title: t('finance.recurrences.toast.removed'),
          action: {
            label: t('finance.recurrences.toast.undo'),
            altText: t('finance.recurrences.toast.undoDescription'),
            onClick: () => {
              undo(item.id);
            },
          },
        });
      },
      onError: (error) => {
        notifyError(error, t('finance.recurrences.toast.removeFailed'));
      },
    });
  };

  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-2">
          {t('finance.recurrences.count', { count: items.length })}
        </p>
        <Button
          className="max-sm:min-h-11"
          iconStart={<Plus aria-hidden="true" />}
          onClick={() => {
            setCreating(true);
          }}
        >
          {t('finance.recurrences.new')}
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('finance.recurrences.empty.title')}
          description={t('finance.recurrences.empty.description')}
        />
      ) : (
        <ul aria-label={t('finance.recurrences.listLabel')} className="grid min-w-0 gap-2">
          {items.map((recurrence) => (
            <li key={recurrence.id} className="min-w-0">
              <RecurrenceRow
                recurrence={recurrence}
                accountName={accountName(recurrence.accountId)}
                categoryName={categoryName(recurrence.categoryId)}
                onEdit={(item) => {
                  setCreating(false);
                  const next = new URLSearchParams(params);
                  next.set('recorrencia', item.id);
                  setParams(next, { replace: true });
                }}
                onDelete={setDeleting}
              />
            </li>
          ))}
        </ul>
      )}

      <RecurrenceForm
        open={formOpen}
        recurrence={editing}
        accounts={accounts}
        categories={categories}
        onOpenChange={closeForm}
      />

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('finance.recurrences.remove.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>
              {t('finance.recurrences.remove.description', {
                description: deleting?.description ?? '',
              })}
            </bdi>
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
                {t('finance.recurrences.remove.confirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function FinanceRecurrencesPage() {
  const t = useT();
  useDocumentTitle(t('finance.recurrences.title'));
  const [tab, setTab] = useState('recurrences');

  return (
    <div data-area="finance" className="grid min-w-0 gap-6">
      <PageHeader
        title={t('finance.recurrences.title')}
        description={t('finance.recurrences.description')}
        icon={<Repeat aria-hidden="true" />}
      />

      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value);
        }}
      >
        <TabsList aria-label={t('finance.recurrences.tabsLabel')}>
          <TabsTrigger value="recurrences" className="max-sm:min-h-11">
            {t('finance.recurrences.tabs.recurrences')}
          </TabsTrigger>
          <TabsTrigger value="subscriptions" className="max-sm:min-h-11">
            {t('finance.recurrences.tabs.subscriptions')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="recurrences">
          <RecurrencesList />
        </TabsContent>
        <TabsContent value="subscriptions">
          <SubscriptionPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
