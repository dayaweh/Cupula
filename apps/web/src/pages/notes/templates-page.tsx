import type { NoteTemplateSummary } from '@cupula/contracts';
import { createEmptyNoteDoc } from '@cupula/editor';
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
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Textarea,
  useToast,
} from '@cupula/ui';
import { LayoutTemplate, Plus, Sparkles } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { useNavigate } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreateNoteTemplate,
  useCreatePage,
  useDeleteNoteTemplate,
  useNoteTemplates,
  useUpdateNoteTemplate,
} from '../../api/notes-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { NotesShell } from './notes-shell.tsx';

/**
 * Galeria de modelos (contrato da fase 1, seções 2.12, 5.4, 7.2 e 9.5/E4).
 *
 * Embutidos vêm em código e são somente leitura; modelos próprios podem ser criados,
 * editados e excluídos. "Usar modelo" cria a nota com `templateRef` e abre o editor. O
 * formulário mexe só nos metadados; o documento do modelo novo nasce vazio.
 */

interface TemplateCardProps {
  readonly template: NoteTemplateSummary;
  readonly busy: boolean;
  readonly onUse: (template: NoteTemplateSummary) => void;
  readonly onEdit?: (template: NoteTemplateSummary) => void;
  readonly onDelete?: (template: NoteTemplateSummary) => void;
}

function TemplateCard({ template, busy, onUse, onEdit, onDelete }: TemplateCardProps) {
  const t = useT();
  return (
    <Card
      padding="lg"
      className="grid content-start gap-3"
      role="listitem"
      aria-label={template.name}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-area-soft text-lg text-area-deep"
        >
          {template.icon ?? <LayoutTemplate className="size-4" />}
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 truncate font-display text-lg font-medium text-ink">
              {template.name}
            </h3>
            <Badge tone={template.builtin ? 'neutral' : 'area'} size="sm">
              {template.builtin ? t('notes.templates.builtinBadge') : t('notes.templates.ownBadge')}
            </Badge>
          </div>
          <p className="text-sm text-pretty text-ink-3">
            {template.description.trim() || t('notes.templates.noDescription')}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={busy}
          onClick={() => {
            onUse(template);
          }}
        >
          {t('notes.templates.use')}
        </Button>
        {onEdit ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => {
              onEdit(template);
            }}
          >
            {t('notes.templates.edit')}
          </Button>
        ) : null}
        {onDelete ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-danger-ink"
            disabled={busy}
            onClick={() => {
              onDelete(template);
            }}
          >
            {t('notes.templates.delete')}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

export function NotesTemplatesPage() {
  const t = useT();
  useDocumentTitle(t('notes.templates.title'));
  const navigate = useNavigate();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const templates = useNoteTemplates();
  const createPage = useCreatePage();
  const createTemplate = useCreateNoteTemplate();
  const updateTemplate = useUpdateNoteTemplate();
  const deleteTemplate = useDeleteNoteTemplate();

  const [formOpen, setFormOpen] = useState(false);
  const [editingRef, setEditingRef] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('');
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [deleteTarget, setDeleteTarget] = useState<NoteTemplateSummary | null>(null);

  const items = templates.data?.items ?? [];
  const builtin = items.filter((template) => template.builtin);
  const own = items.filter((template) => !template.builtin);
  const busy = createTemplate.isPending || updateTemplate.isPending || deleteTemplate.isPending;

  const openCreate = () => {
    setEditingRef(null);
    setName('');
    setDescription('');
    setIcon('');
    setNameError(undefined);
    setFormOpen(true);
  };

  const openEdit = (template: NoteTemplateSummary) => {
    setEditingRef(template.ref);
    setName(template.name);
    setDescription(template.description);
    setIcon(template.icon ?? '');
    setNameError(undefined);
    setFormOpen(true);
  };

  const useTemplate = (template: NoteTemplateSummary) => {
    createPage.mutate(
      { title: template.name, templateRef: template.ref },
      {
        onSuccess: (page) => {
          toast({ tone: 'success', title: t('notes.templates.used') });
          void navigate(`/anotacoes/${page.id}`);
        },
        onError: (error) => {
          notifyError(error, t('notes.templates.useFailed'));
        },
      },
    );
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = name.trim();
    if (clean.length === 0) {
      setNameError(t('notes.templates.nameRequired'));
      return;
    }
    setNameError(undefined);
    const iconValue = icon.trim();

    if (editingRef === null) {
      createTemplate.mutate(
        {
          name: clean,
          description: description.trim(),
          ...(iconValue.length > 0 ? { icon: iconValue } : {}),
          doc: createEmptyNoteDoc(),
        },
        {
          onSuccess: () => {
            setFormOpen(false);
            toast({ tone: 'success', title: t('notes.templates.created') });
          },
          onError: (error) => {
            notifyError(error, t('notes.templates.saveFailed'));
          },
        },
      );
      return;
    }

    updateTemplate.mutate(
      {
        ref: editingRef,
        input: {
          name: clean,
          description: description.trim(),
          icon: iconValue.length > 0 ? iconValue : null,
        },
      },
      {
        onSuccess: () => {
          setFormOpen(false);
          toast({ tone: 'success', title: t('notes.templates.updated') });
        },
        onError: (error) => {
          notifyError(error, t('notes.templates.saveFailed'));
        },
      },
    );
  };

  const confirmDelete = () => {
    const target = deleteTarget;
    if (!target) return;
    deleteTemplate.mutate(target.ref, {
      onSuccess: () => {
        setDeleteTarget(null);
        toast({ title: t('notes.templates.deleted') });
      },
      onError: (error) => {
        notifyError(error, t('notes.templates.deleteFailed'));
      },
    });
  };

  return (
    <NotesShell>
      <div className="grid gap-6">
        <PageHeader
          title={t('notes.templates.title')}
          description={t('notes.templates.description')}
          icon={<LayoutTemplate aria-hidden="true" />}
          actions={
            <Button
              size="sm"
              iconStart={<Plus aria-hidden="true" />}
              disabled={busy}
              onClick={openCreate}
            >
              {t('notes.templates.new')}
            </Button>
          }
        />

        {templates.isPending ? (
          <LoadingRows label={t('notes.templates.loading')} rows={4} />
        ) : templates.isError ? (
          <LoadError
            title={t('notes.templates.errorTitle')}
            error={templates.error}
            onRetry={() => {
              void templates.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            size="lg"
            title={t('notes.templates.ownEmptyTitle')}
            description={t('notes.templates.ownEmptyDescription')}
            action={
              <Button iconStart={<Plus aria-hidden="true" />} onClick={openCreate}>
                {t('notes.templates.new')}
              </Button>
            }
          />
        ) : (
          <>
            {builtin.length > 0 ? (
              <section aria-labelledby="modelos-embutidos" className="grid gap-3">
                <h2
                  id="modelos-embutidos"
                  className="flex items-center gap-2 font-display text-2xl font-medium text-ink"
                >
                  <Sparkles aria-hidden="true" className="size-5 text-area-deep" />
                  {t('notes.templates.builtinTitle')}
                </h2>
                <ul className="grid gap-3 sm:grid-cols-2" role="list">
                  {builtin.map((template) => (
                    <TemplateCard
                      key={template.ref}
                      template={template}
                      busy={busy || createPage.isPending}
                      onUse={useTemplate}
                    />
                  ))}
                </ul>
              </section>
            ) : null}

            <section aria-labelledby="modelos-proprios" className="grid gap-3">
              <h2 id="modelos-proprios" className="font-display text-2xl font-medium text-ink">
                {t('notes.templates.ownTitle')}
              </h2>
              {own.length === 0 ? (
                <EmptyState
                  size="sm"
                  illustration={null}
                  title={t('notes.templates.ownEmptyTitle')}
                  description={t('notes.templates.ownEmptyDescription')}
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      iconStart={<Plus aria-hidden="true" />}
                      onClick={openCreate}
                    >
                      {t('notes.templates.new')}
                    </Button>
                  }
                />
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2" role="list">
                  {own.map((template) => (
                    <TemplateCard
                      key={template.ref}
                      template={template}
                      busy={busy || createPage.isPending}
                      onUse={useTemplate}
                      onEdit={openEdit}
                      onDelete={setDeleteTarget}
                    />
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent closeLabel={t('common.close')}>
          <DialogHeader>
            <DialogTitle>
              {editingRef === null
                ? t('notes.templates.formCreateTitle')
                : t('notes.templates.formEditTitle')}
            </DialogTitle>
          </DialogHeader>
          <form noValidate onSubmit={submit} className="grid gap-4">
            <Field label={t('notes.templates.name')} error={nameError}>
              <Input
                autoFocus
                value={name}
                maxLength={120}
                placeholder={t('notes.templates.namePlaceholder')}
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            </Field>
            <Field label={t('notes.templates.descriptionField')}>
              <Textarea
                rows={3}
                value={description}
                maxLength={300}
                placeholder={t('notes.templates.descriptionPlaceholder')}
                onChange={(event) => {
                  setDescription(event.target.value);
                }}
              />
            </Field>
            <Field label={t('notes.templates.icon')} hint={t('common.optional')}>
              <Input
                value={icon}
                maxLength={64}
                placeholder={t('notes.templates.iconPlaceholder')}
                onChange={(event) => {
                  setIcon(event.target.value);
                }}
              />
            </Field>
            <DialogFooter>
              <Button
                variant="secondary"
                onClick={() => {
                  setFormOpen(false);
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" loading={createTemplate.isPending || updateTemplate.isPending}>
                {t('notes.templates.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>
            {t('notes.templates.deleteTitle', { name: deleteTarget?.name ?? '' })}
          </AlertDialogTitle>
          <AlertDialogDescription>{t('notes.templates.deleteDescription')}</AlertDialogDescription>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={deleteTemplate.isPending} onClick={confirmDelete}>
                {t('notes.templates.deleteConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </NotesShell>
  );
}
