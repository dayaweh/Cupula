import {
  LIMITS,
  type FinanceCategory,
  type FinanceCategoryChild,
  type FinanceCategoryKind,
} from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  IconButton,
  Input,
  Select,
  useToast,
} from '@cupula/ui';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { isApiError } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreateFinanceCategory,
  useDeleteFinanceCategory,
  useFinanceCategories,
  useUpdateFinanceCategory,
} from '../../api/finance-hooks.ts';
import { categoryOptions, categoriesOf } from './finance-categories.ts';
import { DEFAULT_FINANCE_COLOR } from './finance-colors.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';

/**
 * Gerenciador de categorias em diálogo (contrato da fase 5, seções 2.3 e 7.1).
 *
 * A árvore tem **dois níveis**: categoria e subcategoria, cada uma de receita ou de despesa.
 * Criar, renomear e apagar cabem aqui, sem sair da lista de contas. Apagar com lançamentos
 * exige escolher quem os recebe (sem lançamento órfão, 2.3) — a tela oferece o destino antes
 * de tentar; se o servidor recusar por uso, a mensagem pede a escolha em vez de sumir.
 */

type Node = FinanceCategoryChild | FinanceCategory;

type EditorState =
  | {
      readonly mode: 'create';
      readonly kind: FinanceCategoryKind;
      readonly parentId: string | null;
      readonly parentName: string | null;
    }
  | { readonly mode: 'edit'; readonly node: Node };

export interface CategoryManagerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export function CategoryManager({ open, onOpenChange }: CategoryManagerProps) {
  const t = useT();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-sm:mt-auto max-sm:max-h-[92vh] max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        <CategoryManagerBody />
      </DialogContent>
    </Dialog>
  );
}

function CategoryManagerBody() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const categories = useFinanceCategories();
  const create = useCreateFinanceCategory();
  const update = useUpdateFinanceCategory();
  const remove = useDeleteFinanceCategory();

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Node | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const items = categories.data?.items ?? [];
  const busy = create.isPending || update.isPending || remove.isPending;

  const openCreate = (kind: FinanceCategoryKind, parent: FinanceCategory | null) => {
    setDeleting(null);
    setName('');
    setNameError(null);
    setEditor({
      mode: 'create',
      kind,
      parentId: parent === null ? null : parent.id,
      parentName: parent === null ? null : parent.name,
    });
  };

  const openEdit = (node: Node) => {
    setDeleting(null);
    setName(node.name);
    setNameError(null);
    setEditor({ mode: 'edit', node });
  };

  const openDelete = (node: Node) => {
    setEditor(null);
    setDeleteError(null);
    setMoveTo('');
    setDeleting(node);
  };

  const save = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editor === null || busy) return;
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setNameError(t('finance.accounts.categories.form.nameRequired'));
      return;
    }

    if (editor.mode === 'edit') {
      update.mutate(
        { id: editor.node.id, input: { name: trimmed } },
        {
          onSuccess: () => {
            toast({ tone: 'success', title: t('finance.accounts.categories.form.saved') });
            setEditor(null);
          },
          onError: (error) => {
            notifyError(error, t('finance.accounts.categories.form.failed'));
          },
        },
      );
      return;
    }

    create.mutate(
      {
        name: trimmed,
        kind: editor.kind,
        parentId: editor.parentId,
        color: DEFAULT_FINANCE_COLOR,
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('finance.accounts.categories.form.created') });
          setEditor(null);
        },
        onError: (error) => {
          notifyError(error, t('finance.accounts.categories.form.failed'));
        },
      },
    );
  };

  const confirmDelete = () => {
    if (deleting === null || remove.isPending) return;
    setDeleteError(null);
    remove.mutate(
      { id: deleting.id, ...(moveTo.length === 0 ? {} : { moveTo }) },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('finance.accounts.categories.remove.removed') });
          setDeleting(null);
        },
        onError: (error) => {
          if (isApiError(error) && error.status === 409) {
            setDeleteError(t('finance.accounts.categories.remove.required'));
            return;
          }
          notifyError(error, t('finance.accounts.categories.remove.failed'));
        },
      },
    );
  };

  const renderNode = (node: Node, root: FinanceCategory | null) => (
    <li key={node.id} className="min-w-0">
      <div className="flex min-w-0 items-center gap-1">
        <span className="min-w-0 flex-1 text-md break-words text-ink">
          <bdi>{node.name}</bdi>
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {root === null ? null : (
            <IconButton
              label={t('finance.accounts.categories.addChild', { name: node.name })}
              size="sm"
              className="max-sm:min-h-11 max-sm:min-w-11"
              disabled={busy}
              onClick={() => {
                openCreate(root.kind, root);
              }}
            >
              <Plus aria-hidden="true" />
            </IconButton>
          )}
          <IconButton
            label={t('finance.accounts.categories.editLabel', { name: node.name })}
            size="sm"
            className="max-sm:min-h-11 max-sm:min-w-11"
            disabled={busy}
            onClick={() => {
              openEdit(node);
            }}
          >
            <Pencil aria-hidden="true" />
          </IconButton>
          <IconButton
            label={t('finance.accounts.categories.deleteLabel', { name: node.name })}
            size="sm"
            className="text-danger-ink max-sm:min-h-11 max-sm:min-w-11"
            disabled={busy}
            onClick={() => {
              openDelete(node);
            }}
          >
            <Trash2 aria-hidden="true" />
          </IconButton>
        </div>
      </div>
      {root !== null && root.children.length > 0 ? (
        <ul className="mt-1 ml-4 grid gap-1 border-l border-line pl-3">
          {root.children.map((child) => renderNode(child, null))}
        </ul>
      ) : null}
    </li>
  );

  const renderSection = (kind: FinanceCategoryKind) => {
    const roots = categoriesOf(items, kind);
    const titleKey =
      kind === 'income'
        ? 'finance.accounts.categories.incomeTitle'
        : 'finance.accounts.categories.expenseTitle';
    const addKey =
      kind === 'income'
        ? 'finance.accounts.categories.addIncome'
        : 'finance.accounts.categories.addExpense';
    const emptyKey =
      kind === 'income'
        ? 'finance.accounts.categories.emptyIncome'
        : 'finance.accounts.categories.emptyExpense';

    return (
      <section aria-labelledby={`categorias-${kind}`} className="grid min-w-0 gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`categorias-${kind}`} className="font-display text-lg font-medium text-ink">
            {t(titleKey)}
          </h3>
          <Button
            size="sm"
            variant="secondary"
            iconStart={<Plus aria-hidden="true" />}
            disabled={busy}
            onClick={() => {
              openCreate(kind, null);
            }}
          >
            {t(addKey)}
          </Button>
        </div>
        {roots.length === 0 ? (
          <p className="text-sm text-ink-3">{t(emptyKey)}</p>
        ) : (
          <ul className="grid gap-1.5">{roots.map((root) => renderNode(root, root))}</ul>
        )}
      </section>
    );
  };

  return (
    <div className="grid min-w-0 gap-4">
      <DialogHeader>
        <DialogTitle>{t('finance.accounts.categories.title')}</DialogTitle>
        <DialogDescription>{t('finance.accounts.categories.description')}</DialogDescription>
      </DialogHeader>

      {editor === null ? null : (
        <form
          noValidate
          onSubmit={save}
          aria-labelledby="categoria-editor"
          className="grid gap-3 rounded-lg border border-line-strong bg-surface-2 p-3"
        >
          <h3 id="categoria-editor" className="text-md font-medium text-ink">
            {editor.mode === 'create'
              ? t('finance.accounts.categories.form.createTitle')
              : t('finance.accounts.categories.form.editTitle')}
          </h3>
          {editor.mode === 'create' && editor.parentName !== null ? (
            <p className="text-sm text-ink-2">
              <bdi>
                {t('finance.accounts.categories.form.parentOf', { name: editor.parentName })}
              </bdi>
            </p>
          ) : null}
          <Field
            label={t('finance.accounts.categories.form.name')}
            error={nameError ?? undefined}
            required
          >
            <Input
              autoFocus
              value={name}
              maxLength={LIMITS.financeCategoryName}
              dir="auto"
              placeholder={t('finance.accounts.categories.form.namePlaceholder')}
              disabled={busy}
              onChange={(event) => {
                setName(event.target.value);
                setNameError(null);
              }}
            />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setEditor(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button size="sm" type="submit" loading={create.isPending || update.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      )}

      {deleting === null ? null : (
        <section
          role="alertdialog"
          aria-label={t('finance.accounts.categories.remove.title', { name: deleting.name })}
          className="grid gap-3 rounded-lg border border-danger-mid bg-danger-soft p-3"
        >
          <div className="grid gap-1">
            <h3 className="text-md font-semibold text-danger-ink">
              <bdi>{t('finance.accounts.categories.remove.title', { name: deleting.name })}</bdi>
            </h3>
            <p className="text-sm text-ink-2">
              {t('finance.accounts.categories.remove.description')}
            </p>
          </div>
          <Field
            label={t('finance.accounts.categories.remove.moveTo')}
            help={t('finance.accounts.categories.remove.moveHint')}
            error={deleteError ?? undefined}
          >
            <Select
              value={moveTo}
              disabled={remove.isPending}
              onChange={(event) => {
                setMoveTo(event.target.value);
                setDeleteError(null);
              }}
            >
              <option value="">{t('finance.accounts.categories.remove.keepEmpty')}</option>
              {categoryOptions(items, deleting.kind, deleting.id).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.parentName === null
                    ? option.name
                    : `${option.parentName} › ${option.name}`}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={remove.isPending}
              onClick={() => {
                setDeleting(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button size="sm" variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('finance.accounts.categories.remove.confirm')}
            </Button>
          </div>
        </section>
      )}

      <div className="grid max-h-[60vh] gap-5 overflow-y-auto pr-1">
        {categories.isPending ? (
          <LoadingRows label={t('finance.accounts.categories.loading')} rows={4} />
        ) : categories.isError ? (
          <LoadError
            title={t('finance.accounts.categories.errorTitle')}
            error={categories.error}
            onRetry={() => {
              void categories.refetch();
            }}
          />
        ) : (
          <div className="grid gap-5">
            {renderSection('expense')}
            {renderSection('income')}
          </div>
        )}
      </div>
    </div>
  );
}
