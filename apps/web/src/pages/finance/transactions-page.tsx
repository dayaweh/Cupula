import type { FinanceStatus, FinanceTransaction, FinanceTransactionKind } from '@cupula/contracts';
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
  Field,
  Input,
  Kbd,
  PageHeader,
  Select,
  useToast,
} from '@cupula/ui';
import { ArrowDownRight, ArrowUpRight, Plus, Scale } from 'lucide-react';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useClearFinanceTransaction,
  useDeleteFinanceTransaction,
  useFinanceAccounts,
  useFinanceCategories,
  useFinanceTransactions,
} from '../../api/finance-hooks.ts';
import type { FinanceTransactionFilters } from '../../api/finance.ts';
import { useTags } from '../../api/hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { categoryLabels, categoryOptions, type CategoryOption } from './finance-categories.ts';
import { firstDayOfMonth, lastDayOfMonth, monthOf, todayDay } from './finance-format.ts';
import { statusLabel, transactionKindLabel } from './finance-labels.ts';
import { filterTotals } from './finance-totals.ts';
import { undoFinanceTransactionDeletion } from './finance-undo.ts';
import { TransactionForm } from './transaction-form.tsx';
import { TransactionRow } from './transaction-row.tsx';
import { TransactionScopeDialog } from './transaction-scope-dialog.tsx';

/**
 * Lista de lançamentos (contrato da fase 5, seções 2.3, 2.4, 7.1 e 7.2).
 *
 * Filtros por período, conta, categoria, tag, situação, tipo e busca; página por cursor com
 * "carregar mais"; totais de receita, despesa e saldo do que está carregado (a rota não devolve
 * agregado, e a tela avisa quando ainda há páginas). Cada linha tem valor com sinal **e** ícone
 * e o tipo escrito, previsto com "Confirmar", parcela `3/10` e fatura do cartão.
 *
 * O lançamento rápido abre pela tecla `N` ou pelo botão; parcela edita e apaga com escopo
 * "só esta" ou "esta e as próximas", e toda exclusão oferece desfazer no aviso padrão (I8).
 */

type EditorState =
  { readonly mode: 'create' } | { readonly mode: 'edit'; readonly transaction: FinanceTransaction };

interface FiltersState {
  readonly from: string;
  readonly to: string;
  readonly accountId: string;
  readonly categoryId: string;
  readonly tagId: string;
  readonly status: FinanceStatus | '';
  readonly kind: FinanceTransactionKind | '';
  readonly q: string;
}

const SEARCH_DEBOUNCE_MS = 250;

function initialFilters(): FiltersState {
  const month = monthOf(todayDay());
  return {
    from: firstDayOfMonth(month),
    to: lastDayOfMonth(month),
    accountId: '',
    categoryId: '',
    tagId: '',
    status: '',
    kind: '',
    q: '',
  };
}

function toQuery(filters: FiltersState): FinanceTransactionFilters {
  const q = filters.q.trim();
  return {
    from: filters.from,
    to: filters.to,
    ...(filters.accountId === '' ? {} : { accountId: filters.accountId }),
    ...(filters.categoryId === '' ? {} : { categoryId: filters.categoryId }),
    ...(filters.tagId === '' ? {} : { tagId: filters.tagId }),
    ...(filters.status === '' ? {} : { status: filters.status }),
    ...(filters.kind === '' ? {} : { kind: filters.kind }),
    ...(q === '' ? {} : { q }),
  };
}

const isStatus = (value: string): value is FinanceStatus | '' =>
  value === '' || value === 'cleared' || value === 'planned';

const isKind = (value: string): value is FinanceTransactionKind | '' =>
  value === '' ||
  value === 'income' ||
  value === 'expense' ||
  value === 'transfer' ||
  value === 'adjustment';

export function FinanceTransactionsPage() {
  const t = useT();
  useDocumentTitle(t('finance.transactions.page.title'));
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();

  const [filters, setFilters] = useState<FiltersState>(initialFilters);
  const [searchText, setSearchText] = useState('');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [deleting, setDeleting] = useState<FinanceTransaction | null>(null);
  const [scopeTarget, setScopeTarget] = useState<FinanceTransaction | null>(null);

  const accounts = useFinanceAccounts(true);
  const categories = useFinanceCategories();
  const tags = useTags();
  const transactions = useFinanceTransactions(toQuery(filters));
  const clear = useClearFinanceTransaction();
  const remove = useDeleteFinanceTransaction();

  // A busca espera a digitação parar; os outros filtros aplicam na hora.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) => (current.q === searchText ? current : { ...current, q: searchText }));
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [searchText]);

  const anyDialogOpen = editor !== null || deleting !== null || scopeTarget !== null;

  // Atalho `N`: "Novo lançamento" na tela, sem atrapalhar quem digita num campo (7.2).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'n') return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (anyDialogOpen) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      event.preventDefault();
      setEditor({ mode: 'create' });
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [anyDialogOpen]);

  const items = (transactions.data?.pages ?? []).flatMap((page) => page.items);
  const totals = filterTotals(items);
  const accountNames = new Map(
    (accounts.data?.items ?? []).map((account) => [account.id, account.name]),
  );
  const categoryNames = categoryLabels(categories.data?.items ?? []);
  const tagNames = new Map((tags.data?.items ?? []).map((tag) => [tag.id, tag.name]));
  const categoryChoices: CategoryOption[] = [
    ...categoryOptions(categories.data?.items ?? [], 'expense'),
    ...categoryOptions(categories.data?.items ?? [], 'income'),
  ];

  const editorKey =
    editor === null ? 'fechado' : editor.mode === 'create' ? 'novo' : editor.transaction.id;

  const patchFilters = (next: Partial<FiltersState>) => {
    setFilters((current) => ({ ...current, ...next }));
  };

  const clearFilters = () => {
    setSearchText('');
    setFilters((current) => ({
      ...initialFilters(),
      from: current.from,
      to: current.to,
    }));
  };

  const undoDelete = (target: FinanceTransaction) => {
    void (async () => {
      try {
        const restored = await undoFinanceTransactionDeletion(target.id, target.installmentGroupId);
        if (!restored) {
          toast({ tone: 'danger', title: t('finance.transactions.remove.undoFailed') });
          return;
        }
        await client.invalidateQueries();
        toast({ tone: 'success', title: t('finance.transactions.remove.undone') });
      } catch (error) {
        notifyError(error, t('finance.transactions.remove.undoFailed'));
      }
    })();
  };

  const runDelete = (target: FinanceTransaction, scope: 'one' | 'following') => {
    remove.mutate(
      { id: target.id, scope },
      {
        onSuccess: () => {
          setDeleting(null);
          setScopeTarget(null);
          toast({
            tone: 'neutral',
            title: t('finance.transactions.remove.removed'),
            action: {
              label: t('finance.transactions.remove.undo'),
              altText: t('finance.transactions.remove.undoAlt', {
                description: target.description,
              }),
              onClick: () => {
                undoDelete(target);
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('finance.transactions.remove.removeFailed'));
        },
      },
    );
  };

  const requestDelete = (target: FinanceTransaction) => {
    if (target.installmentGroupId === null) {
      setDeleting(target);
      return;
    }
    setScopeTarget(target);
  };

  const confirmClear = (target: FinanceTransaction) => {
    clear.mutate(
      { id: target.id },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('finance.transactions.list.confirmed') });
        },
        onError: (error) => {
          notifyError(error, t('finance.transactions.list.confirmFailed'));
        },
      },
    );
  };

  const onSubmitFilters = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
  };

  const orderedAccounts = [...(accounts.data?.items ?? [])].sort(
    (left, right) => left.position - right.position,
  );

  return (
    <div data-area="finance" className="grid gap-8">
      <PageHeader
        title={t('finance.transactions.page.title')}
        description={t('finance.transactions.page.description')}
        icon={<ArrowUpRight aria-hidden="true" />}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <span className="hidden items-center gap-1.5 text-sm text-ink-3 sm:flex">
              <Kbd>N</Kbd>
              {t('finance.transactions.page.shortcut')}
            </span>
            <Button
              className="max-sm:min-h-11"
              iconStart={<Plus aria-hidden="true" />}
              onClick={() => {
                setEditor({ mode: 'create' });
              }}
            >
              {t('finance.transactions.page.newTransaction')}
            </Button>
          </div>
        }
      />

      <Card variant="inset" padding="md" className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-medium text-ink">
            {t('finance.transactions.filters.title')}
          </h2>
          <Button size="sm" variant="ghost" onClick={clearFilters}>
            {t('finance.transactions.filters.clear')}
          </Button>
        </div>
        <form
          role="search"
          aria-label={t('finance.transactions.filters.title')}
          onSubmit={onSubmitFilters}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <Field label={t('finance.transactions.filters.from')}>
            <Input
              type="date"
              value={filters.from}
              onChange={(event) => {
                patchFilters({ from: event.target.value });
              }}
            />
          </Field>
          <Field label={t('finance.transactions.filters.to')}>
            <Input
              type="date"
              value={filters.to}
              onChange={(event) => {
                patchFilters({ to: event.target.value });
              }}
            />
          </Field>
          <Field label={t('finance.transactions.filters.account')}>
            <Select
              value={filters.accountId}
              disabled={accounts.isPending}
              onChange={(event) => {
                patchFilters({ accountId: event.target.value });
              }}
            >
              <option value="">{t('finance.transactions.filters.allAccounts')}</option>
              {orderedAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('finance.transactions.filters.category')}>
            <Select
              value={filters.categoryId}
              disabled={categories.isPending}
              onChange={(event) => {
                patchFilters({ categoryId: event.target.value });
              }}
            >
              <option value="">{t('finance.transactions.filters.allCategories')}</option>
              {categoryChoices.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.parentName === null
                    ? option.name
                    : `${option.parentName} › ${option.name}`}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('finance.transactions.filters.tag')}>
            <Select
              value={filters.tagId}
              disabled={tags.isPending}
              onChange={(event) => {
                patchFilters({ tagId: event.target.value });
              }}
            >
              <option value="">{t('finance.transactions.filters.allTags')}</option>
              {(tags.data?.items ?? []).map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('finance.transactions.filters.status')}>
            <Select
              value={filters.status}
              onChange={(event) => {
                const value = event.target.value;
                if (isStatus(value)) patchFilters({ status: value });
              }}
            >
              <option value="">{t('finance.transactions.filters.allStatuses')}</option>
              <option value="cleared">{statusLabel('cleared', t)}</option>
              <option value="planned">{statusLabel('planned', t)}</option>
            </Select>
          </Field>
          <Field label={t('finance.transactions.filters.kind')}>
            <Select
              value={filters.kind}
              onChange={(event) => {
                const value = event.target.value;
                if (isKind(value)) patchFilters({ kind: value });
              }}
            >
              <option value="">{t('finance.transactions.filters.allKinds')}</option>
              {(['income', 'expense', 'transfer', 'adjustment'] as const).map((kind) => (
                <option key={kind} value={kind}>
                  {transactionKindLabel(kind, t)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('finance.transactions.filters.search')}>
            <Input
              type="search"
              value={searchText}
              dir="auto"
              placeholder={t('finance.transactions.filters.searchPlaceholder')}
              onChange={(event) => {
                setSearchText(event.target.value);
              }}
            />
          </Field>
        </form>
      </Card>

      {transactions.isPending ? (
        <LoadingRows label={t('finance.transactions.page.loading')} rows={4} />
      ) : transactions.isError ? (
        <LoadError
          title={t('finance.transactions.page.errorTitle')}
          error={transactions.error}
          onRetry={() => {
            void transactions.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title={t('finance.transactions.page.emptyTitle')}
          description={t('finance.transactions.page.emptyDescription')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                className="max-sm:min-h-11"
                iconStart={<Plus aria-hidden="true" />}
                onClick={() => {
                  setEditor({ mode: 'create' });
                }}
              >
                {t('finance.transactions.page.emptyAction')}
              </Button>
              <Button variant="secondary" onClick={clearFilters}>
                {t('finance.transactions.filters.clear')}
              </Button>
            </div>
          }
        />
      ) : (
        <>
          <section aria-labelledby="lancamentos-totais" className="grid gap-3">
            <h2
              id="lancamentos-totais"
              className="font-display text-xl leading-snug font-medium text-ink"
            >
              {t('finance.transactions.totals.title')}
            </h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <Card padding="md" className="grid gap-1">
                <p className="flex items-center gap-1.5 text-sm text-ink-3">
                  <ArrowUpRight aria-hidden="true" className="size-4 text-success-ink" />
                  {t('finance.transactions.totals.income')}
                </p>
                <p className="text-lg font-medium text-success-ink tabular-nums">
                  {formatCurrency(totals.incomeCents)}
                </p>
              </Card>
              <Card padding="md" className="grid gap-1">
                <p className="flex items-center gap-1.5 text-sm text-ink-3">
                  <ArrowDownRight aria-hidden="true" className="size-4 text-danger-ink" />
                  {t('finance.transactions.totals.expense')}
                </p>
                <p className="text-lg font-medium text-danger-ink tabular-nums">
                  {formatCurrency(totals.expenseCents)}
                </p>
              </Card>
              <Card padding="md" className="grid gap-1">
                <p className="flex items-center gap-1.5 text-sm text-ink-3">
                  <Scale aria-hidden="true" className="size-4" />
                  {t('finance.transactions.totals.balance')}
                </p>
                <p className="text-lg font-medium text-ink tabular-nums">
                  {formatCurrency(totals.balanceCents)}
                </p>
              </Card>
            </div>
            <p className="text-sm text-ink-3">
              {t(
                transactions.hasNextPage
                  ? 'finance.transactions.totals.loadedOnlyMore'
                  : 'finance.transactions.totals.loadedOnly',
                { count: items.length },
              )}
            </p>
          </section>

          <ul className="grid min-w-0 gap-3" aria-label={t('finance.transactions.list.label')}>
            {items.map((item) => (
              <li key={item.id} className="min-w-0">
                <TransactionRow
                  transaction={item}
                  accountName={accountNames.get(item.accountId) ?? null}
                  transferAccountName={
                    item.transferAccountId === null
                      ? null
                      : (accountNames.get(item.transferAccountId) ?? null)
                  }
                  categoryName={
                    item.categoryId === null ? null : (categoryNames.get(item.categoryId) ?? null)
                  }
                  tagNames={item.tagIds
                    .map((id) => tagNames.get(id) ?? null)
                    .filter((name): name is string => name !== null)}
                  clearing={clear.isPending && clear.variables.id === item.id}
                  onClear={() => {
                    confirmClear(item);
                  }}
                  onEdit={() => {
                    setEditor({ mode: 'edit', transaction: item });
                  }}
                  onDelete={() => {
                    requestDelete(item);
                  }}
                />
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-center gap-3">
            {transactions.hasNextPage ? (
              <Button
                variant="secondary"
                className="max-sm:min-h-11"
                loading={transactions.isFetchingNextPage}
                onClick={() => {
                  void transactions.fetchNextPage();
                }}
              >
                {transactions.isFetchingNextPage
                  ? t('finance.transactions.list.loadingMore')
                  : t('finance.transactions.list.loadMore')}
              </Button>
            ) : (
              <p className="text-sm text-ink-3">{t('finance.transactions.list.end')}</p>
            )}
          </div>
        </>
      )}

      <TransactionForm
        key={editorKey}
        open={editor !== null}
        transaction={editor !== null && editor.mode === 'edit' ? editor.transaction : null}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
      />

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('finance.transactions.remove.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>
              {t('finance.transactions.remove.description', {
                description: deleting?.description ?? '',
              })}
            </bdi>
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                variant="danger"
                loading={remove.isPending}
                onClick={() => {
                  if (deleting !== null) runDelete(deleting, 'one');
                }}
              >
                {t('finance.transactions.remove.confirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <TransactionScopeDialog
        open={scopeTarget !== null}
        description={t('finance.transactions.scope.deleteDescription', {
          description: scopeTarget?.description ?? '',
        })}
        onOpenChange={(open) => {
          if (!open) setScopeTarget(null);
        }}
        onChoose={(scope) => {
          if (scopeTarget !== null) runDelete(scopeTarget, scope);
        }}
      />
    </div>
  );
}
