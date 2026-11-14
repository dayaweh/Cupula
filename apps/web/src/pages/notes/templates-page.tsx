import type { NoteTemplateSummary } from '@cupula/contracts';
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
  useToast,
} from '@cupula/ui';
import { LayoutTemplate, Plus, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreateNoteTemplate,
  useCreatePage,
  useDeleteNoteTemplate,
  useNoteTemplates,
} from '../../api/notes-hooks.ts';
import { getNoteTemplate } from '../../api/notes.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { NotesShell } from './notes-shell.tsx';
import { TemplateEditorDialog } from './template-editor.tsx';

/**
 * Galeria de modelos (contrato da fase 1, seções 2.12, 5.4, 7.1, 7.2 e 9.5/E4).
 *
 * Embutidos vêm em código e são somente leitura: a ação em destaque é "Duplicar", que cria um
 * modelo próprio com o mesmo documento. Modelos próprios usam e editam o documento no editor
 * de blocos (`TemplateEditorDialog`). "Usar modelo" cria a nota com `templateRef`.
 */

interface TemplateCardProps {
  readonly template: NoteTemplateSummary;
  readonly busy: boolean;
  readonly onUse: (template: NoteTemplateSummary) => void;
  readonly onDuplicate: (template: NoteTemplateSummary) => void;
  readonly onEdit?: (template: NoteTemplateSummary) => void;
  readonly onDelete?: (template: NoteTemplateSummary) => void;
}

function TemplateCard({ template, busy, onUse, onDuplicate, onEdit, onDelete }: TemplateCardProps) {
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
          {template.icon ? <bdi>{template.icon}</bdi> : <LayoutTemplate className="size-4" />}
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 overflow-hidden">
            <h3 className="min-w-0 max-w-full truncate font-display text-lg font-medium text-ink">
              <bdi>{template.name}</bdi>
            </h3>
            <Badge tone={template.builtin ? 'neutral' : 'area'} size="sm">
              {template.builtin ? t('notes.templates.builtinBadge') : t('notes.templates.ownBadge')}
            </Badge>
          </div>
          <p className="text-sm text-pretty text-ink-3">
            <bdi>{template.description.trim() || t('notes.templates.noDescription')}</bdi>
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {template.builtin ? null : (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              onUse(template);
            }}
          >
            {t('notes.templates.use')}
          </Button>
        )}
        <Button
          variant={template.builtin ? 'primary' : 'secondary'}
          size="sm"
          disabled={busy}
          onClick={() => {
            onDuplicate(template);
          }}
        >
          {t('notes.templates.duplicate')}
        </Button>
        {template.builtin ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => {
              onUse(template);
            }}
          >
            {t('notes.templates.use')}
          </Button>
        ) : null}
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
  const deleteTemplate = useDeleteNoteTemplate();

  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [formTemplate, setFormTemplate] = useState<NoteTemplateSummary | null>(null);
  const [duplicatingRef, setDuplicatingRef] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NoteTemplateSummary | null>(null);

  const items = templates.data?.items ?? [];
  const builtin = items.filter((template) => template.builtin);
  const own = items.filter((template) => !template.builtin);
  const busy = createTemplate.isPending || deleteTemplate.isPending || duplicatingRef !== null;

  const openCreate = () => {
    setFormTemplate(null);
    setFormMode('create');
  };

  const openEdit = (template: NoteTemplateSummary) => {
    setFormTemplate(template);
    setFormMode('edit');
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

  /** Duplicar busca o documento do modelo e cria um próprio com o mesmo conteúdo. */
  const duplicate = (template: NoteTemplateSummary) => {
    if (duplicatingRef !== null) return;
    setDuplicatingRef(template.ref);

    void getNoteTemplate(template.ref)
      .then((detail) => {
        createTemplate.mutate(
          {
            name: t('notes.templates.copyName', { name: template.name }).slice(0, 120),
            description: detail.description,
            ...(detail.icon !== null ? { icon: detail.icon } : {}),
            doc: detail.doc,
          },
          {
            onSuccess: () => {
              toast({ tone: 'success', title: t('notes.templates.duplicated') });
            },
            onError: (error) => {
              notifyError(error, t('notes.templates.duplicateFailed'));
            },
            onSettled: () => {
              setDuplicatingRef(null);
            },
          },
        );
      })
      .catch((error: unknown) => {
        setDuplicatingRef(null);
        notifyError(error, t('notes.templates.duplicateFailed'));
      });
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
      <div className="grid min-w-0 gap-6 max-lg:[&_a]:min-h-12 max-lg:[&_button]:min-h-12">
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
                <p className="text-sm text-ink-3">{t('notes.templates.builtinHint')}</p>
                <ul className="grid min-w-0 gap-3 sm:grid-cols-2" role="list">
                  {builtin.map((template) => (
                    <TemplateCard
                      key={template.ref}
                      template={template}
                      busy={busy || createPage.isPending}
                      onUse={useTemplate}
                      onDuplicate={duplicate}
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
                <ul className="grid min-w-0 gap-3 sm:grid-cols-2" role="list">
                  {own.map((template) => (
                    <TemplateCard
                      key={template.ref}
                      template={template}
                      busy={busy || createPage.isPending}
                      onUse={useTemplate}
                      onDuplicate={duplicate}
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

      <TemplateEditorDialog
        open={formMode !== null}
        template={formMode === 'edit' ? formTemplate : null}
        onOpenChange={(open) => {
          if (!open) {
            setFormMode(null);
            setFormTemplate(null);
          }
        }}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>
            <bdi>{t('notes.templates.deleteTitle', { name: deleteTarget?.name ?? '' })}</bdi>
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
