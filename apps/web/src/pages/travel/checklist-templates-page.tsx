import type { TravelChecklistTemplate } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  IconButton,
  Input,
  Textarea,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import {
  travelKeys,
  useCreateTravelChecklistTemplate,
  useRemoveTravelChecklistTemplate,
  useTravelChecklistTemplates,
  useUpdateTravelChecklistTemplate,
} from '../../api/travel-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { TravelNav } from './travel-page.tsx';

async function undoTemplateDelete(templateId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'travel_checklist_template' &&
      item.entityId === templateId &&
      item.action === 'delete' &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

interface TemplateDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly template?: TravelChecklistTemplate;
}

function TemplateDialog({ open, onOpenChange, template }: TemplateDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateTravelChecklistTemplate();
  const update = useUpdateTravelChecklistTemplate();
  const [name, setName] = useState(template?.name ?? '');
  const [itemsText, setItemsText] = useState(
    (template?.items ?? []).map((item) => item.title).join('\n'),
  );
  const [error, setError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;

  const submit = () => {
    if (pending) return;
    const items = itemsText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .map((title) => ({ title }));
    if (items.length === 0) {
      setError(t('travel.templates.itemRequired'));
      return;
    }
    setError(null);
    if (template === undefined) {
      create.mutate(
        { name, items },
        {
          onSuccess: (saved) => {
            toast({
              tone: 'success',
              title: t('travel.templates.created'),
              description: saved.name,
            });
            onOpenChange(false);
          },
          onError: (failure) => {
            notifyError(failure, t('travel.templates.saveFailed'));
          },
        },
      );
      return;
    }
    update.mutate(
      { id: template.id, input: { baseRevision: template.revision, name, items } },
      {
        onSuccess: (saved) => {
          toast({ tone: 'success', title: t('travel.templates.saved'), description: saved.name });
          onOpenChange(false);
        },
        onError: (failure) => {
          notifyError(failure, t('travel.templates.saveFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="md">
        <DialogHeader>
          <DialogTitle>
            {template === undefined
              ? t('travel.templates.createTitle')
              : t('travel.templates.editTitle')}
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t('travel.templates.name')} required>
            <Input
              value={name}
              maxLength={120}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <Field
            label={t('travel.templates.items')}
            help={t('travel.templates.itemsHelp')}
            error={error ?? undefined}
            required
          >
            <Textarea
              value={itemsText}
              rows={8}
              onChange={(event) => {
                setItemsText(event.target.value);
              }}
            />
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="max-sm:min-h-11" loading={pending}>
              {template === undefined
                ? t('travel.templates.create')
                : t('travel.templates.submitSave')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface TemplateCardProps {
  readonly template: TravelChecklistTemplate;
  readonly index: number;
  readonly count: number;
  readonly onMove: (template: TravelChecklistTemplate, offset: -1 | 1) => void;
}

function TemplateCard({ template, index, count, onMove }: TemplateCardProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const remove = useRemoveTravelChecklistTemplate();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = () => {
    remove.mutate(template.id, {
      onSuccess: () => {
        setDeleting(false);
        toast({
          tone: 'neutral',
          title: t('travel.templates.deleted'),
          description: template.name,
          action: {
            label: t('travel.templates.undo'),
            altText: t('travel.templates.undoAlt', { name: template.name }),
            onClick: () => {
              void (async () => {
                try {
                  const undone = await undoTemplateDelete(template.id);
                  if (!undone) {
                    toast({ tone: 'danger', title: t('travel.templates.undoFailed') });
                    return;
                  }
                  await client.invalidateQueries({ queryKey: travelKeys.checklistTemplates });
                  toast({ tone: 'success', title: t('travel.templates.undone') });
                } catch (error) {
                  notifyError(error, t('travel.templates.undoFailed'));
                }
              })();
            },
          },
        });
      },
      onError: (error) => {
        notifyError(error, t('travel.templates.deleteFailed'));
      },
    });
  };

  return (
    <section
      aria-label={template.name}
      className="grid gap-2 rounded-xl border border-line bg-surface p-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="grid min-w-0 flex-1 gap-1">
          <h2 className="font-display text-lg leading-snug font-medium text-ink">
            <bdi>{template.name}</bdi>
          </h2>
          <p className="text-sm text-ink-3">
            {t('travel.templates.itemCount', { count: template.items.length })}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              label={t('travel.checklist.itemMenu', { title: template.name })}
              className="max-sm:min-h-11 max-sm:min-w-11"
            >
              <MoreHorizontal aria-hidden="true" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => {
                setEditing(true);
              }}
            >
              <Pencil aria-hidden="true" />
              {t('travel.templates.edit', { name: template.name })}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={index === 0}
              onSelect={() => {
                onMove(template, -1);
              }}
            >
              <ArrowUp aria-hidden="true" />
              {t('travel.templates.moveUp', { name: template.name })}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={index === count - 1}
              onSelect={() => {
                onMove(template, 1);
              }}
            >
              <ArrowDown aria-hidden="true" />
              {t('travel.templates.moveDown', { name: template.name })}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              tone="danger"
              onSelect={() => {
                setDeleting(true);
              }}
            >
              <Trash2 aria-hidden="true" />
              {t('travel.templates.delete', { name: template.name })}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <ol className="grid gap-1">
        {template.items.map((item) => (
          <li key={item.id} className="text-md text-ink-2">
            <bdi>{item.title}</bdi>
          </li>
        ))}
      </ol>

      {editing ? <TemplateDialog open onOpenChange={setEditing} template={template} /> : null}

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('travel.templates.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{t('travel.templates.deleteDescription', { name: template.name })}</bdi>
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('travel.templates.delete', { name: template.name })}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export function ChecklistTemplatesPage() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const templates = useTravelChecklistTemplates();
  const update = useUpdateTravelChecklistTemplate();
  const [creating, setCreating] = useState(false);
  const items = templates.data?.items ?? [];

  const move = (template: TravelChecklistTemplate, offset: -1 | 1) => {
    const index = items.findIndex((item) => item.id === template.id);
    const target = items[index + offset];
    if (target === undefined) return;
    update.mutate(
      {
        id: template.id,
        input: { baseRevision: template.revision, position: target.position },
      },
      {
        onError: (error) => {
          notifyError(error, t('travel.templates.moveFailed'));
        },
      },
    );
    update.mutate(
      {
        id: target.id,
        input: { baseRevision: target.revision, position: template.position },
      },
      {
        onError: (error) => {
          notifyError(error, t('travel.templates.moveFailed'));
        },
      },
    );
    toast({ tone: 'neutral', title: t('travel.templates.moved'), description: template.name });
  };

  return (
    <div data-area="travel" className="grid gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <div className="grid gap-1.5">
          <h1 className="font-display text-3xl font-normal text-ink sm:text-4xl">
            {t('travel.templates.title')}
          </h1>
          <p className="text-base text-ink-2">{t('travel.templates.description')}</p>
        </div>
        <Button
          iconStart={<Plus aria-hidden="true" />}
          className="max-sm:min-h-11"
          onClick={() => {
            setCreating(true);
          }}
        >
          {t('travel.templates.create')}
        </Button>
      </div>

      <TravelNav active="templates" />

      <section aria-label={t('travel.templates.title')} className="grid gap-4">
        {templates.isPending ? (
          <LoadingRows label={t('travel.templates.loading')} rows={3} />
        ) : templates.isError ? (
          <LoadError
            title={t('travel.templates.errorTitle')}
            error={templates.error}
            onRetry={() => {
              void templates.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            size="sm"
            title={t('travel.templates.empty')}
            description={t('travel.templates.emptyDescription')}
          />
        ) : (
          items.map((template, index) => (
            <TemplateCard
              key={template.id}
              template={template}
              index={index}
              count={items.length}
              onMove={move}
            />
          ))
        )}
      </section>

      {creating ? <TemplateDialog open onOpenChange={setCreating} /> : null}
    </div>
  );
}
