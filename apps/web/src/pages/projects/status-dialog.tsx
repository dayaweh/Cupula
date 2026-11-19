import type { ProjectStatus, ProjectStatusKind } from '@cupula/contracts';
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
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  cn,
  useToast,
} from '@cupula/ui';
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreateProjectStatus,
  useDeleteProjectStatus,
  useProjectStatuses,
  useReorderProjectStatuses,
  useUpdateProjectStatus,
} from '../../api/projects-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import {
  AREA_BY_PALETTE,
  KIND_OPTIONS,
  PROJECT_PALETTE_OPTIONS,
  kindLabel,
  paletteLabel,
} from './project-format.ts';

/**
 * Editor de status da cúpula (contrato da fase 6, seções 2.3 e 7.8).
 *
 * O **tipo é fixo** e nunca entra no `PATCH`: nome, cor e ordem são editáveis; para outro
 * tipo, cria-se um status e movem-se os projetos. Apagar sempre pergunta para onde vão os
 * projetos (`moveTo`), porque o status é da cúpula inteira; o último status é recusado.
 * Reordenar usa subir/descer para o teclado não depender de arrastar, e a ordem inteira vai
 * numa escrita só (REV-0-06).
 */

export interface StatusEditorDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly cupolaId?: string | undefined;
}

const DEFAULT_CREATE_KIND: ProjectStatusKind = 'active';

export function StatusEditorDialog({ open, onOpenChange, cupolaId }: StatusEditorDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const statuses = useProjectStatuses(cupolaId);
  const create = useCreateProjectStatus();
  const update = useUpdateProjectStatus();
  const reorder = useReorderProjectStatuses();
  const remove = useDeleteProjectStatus();

  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [deleting, setDeleting] = useState<ProjectStatus | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<ProjectStatusKind>(DEFAULT_CREATE_KIND);
  const [newPalette, setNewPalette] = useState<ProjectStatus['palette']>('amber');
  const [announcement, setAnnouncement] = useState('');

  const items = statuses.data?.items ?? [];
  const others = items.filter((item) => item.id !== deleting?.id);

  const startRename = (status: ProjectStatus) => {
    setEditing(status.id);
    setDraft(status.name);
  };

  const saveRename = (status: ProjectStatus) => {
    const name = draft.trim();
    if (name.length === 0 || name === status.name) {
      setEditing(null);
      return;
    }
    update.mutate(
      {
        id: status.id,
        ...(cupolaId === undefined ? {} : { cupolaId }),
        input: { baseRevision: status.revision, name },
      },
      {
        onSuccess: () => {
          setEditing(null);
          setAnnouncement(t('projetos.statuses.renamed'));
          toast({ tone: 'success', title: t('projetos.statuses.renamed') });
        },
        onError: (error) => {
          notifyError(error, t('projetos.statuses.saveFailed'));
        },
      },
    );
  };

  const recolor = (status: ProjectStatus, palette: ProjectStatus['palette']) => {
    if (palette === status.palette) return;
    update.mutate(
      {
        id: status.id,
        ...(cupolaId === undefined ? {} : { cupolaId }),
        input: { baseRevision: status.revision, palette },
      },
      {
        onSuccess: () => {
          setAnnouncement(t('projetos.statuses.recolored'));
          toast({ tone: 'success', title: t('projetos.statuses.recolored') });
        },
        onError: (error) => {
          notifyError(error, t('projetos.statuses.saveFailed'));
        },
      },
    );
  };

  const move = (status: ProjectStatus, offset: -1 | 1) => {
    const index = items.findIndex((item) => item.id === status.id);
    const neighbour = items[index + offset];
    if (index < 0 || neighbour === undefined) return;
    const ids = items.map((item) => item.id);
    const [moved, swapped] = [ids[index], ids[index + offset]];
    if (moved === undefined || swapped === undefined) return;
    ids[index] = swapped;
    ids[index + offset] = moved;
    reorder.mutate(
      { orderedIds: ids, ...(cupolaId === undefined ? {} : { cupolaId }) },
      {
        onSuccess: () => {
          setAnnouncement(t('projetos.statuses.reordered'));
          toast({ tone: 'success', title: t('projetos.statuses.reordered') });
        },
        onError: (error) => {
          notifyError(error, t('projetos.statuses.orderFailed'));
        },
      },
    );
  };

  const openDelete = (status: ProjectStatus) => {
    setDeleteError(null);
    setMoveTo(others[0]?.id ?? '');
    setDeleting(status);
  };

  const confirmDelete = () => {
    if (deleting === null) return;
    if (items.length <= 1) {
      setDeleteError(t('projetos.statuses.lastOne'));
      return;
    }
    if (moveTo === '') {
      setDeleteError(t('projetos.statuses.moveTo'));
      return;
    }
    remove.mutate(
      { id: deleting.id, moveTo },
      {
        onSuccess: () => {
          setDeleting(null);
          setDeleteError(null);
          setAnnouncement(t('projetos.statuses.removed'));
          toast({ tone: 'success', title: t('projetos.statuses.removed') });
        },
        onError: (error) => {
          setDeleteError(
            error instanceof Error && error.message.length > 0
              ? error.message
              : t('projetos.statuses.removeFailed'),
          );
        },
      },
    );
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent size="lg" closeLabel={t('projetos.statuses.cancel')}>
          <DialogHeader>
            <DialogTitle>{t('projetos.statuses.title')}</DialogTitle>
            <DialogDescription>{t('projetos.statuses.description')}</DialogDescription>
          </DialogHeader>

          <p role="status" aria-live="polite" className="sr-only">
            {announcement}
          </p>

          {statuses.isPending ? (
            <LoadingRows label={t('projetos.statuses.loading')} rows={3} />
          ) : statuses.isError ? (
            <LoadError
              title={t('projetos.statuses.errorTitle')}
              error={statuses.error}
              onRetry={() => {
                void statuses.refetch();
              }}
              size="sm"
            />
          ) : items.length === 0 ? (
            <p className="text-sm text-ink-2">{t('projetos.statuses.empty')}</p>
          ) : (
            <div role="region" aria-label={t('projetos.statuses.listLabel')} className="grid gap-3">
              <ul className="grid gap-2">
                {items.map((status, index) => (
                  <li
                    key={status.id}
                    className="grid gap-2 rounded-md border border-line bg-surface-2 p-2.5"
                  >
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2">
                      <div className="grid min-w-0 flex-1 gap-1">
                        {editing === status.id ? (
                          <form
                            className="flex flex-wrap items-end gap-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              saveRename(status);
                            }}
                          >
                            <Field
                              label={t('projetos.statuses.renameLabel', { name: status.name })}
                            >
                              <Input
                                value={draft}
                                autoFocus
                                maxLength={40}
                                onChange={(event) => {
                                  setDraft(event.target.value);
                                }}
                              />
                            </Field>
                            <Button
                              type="submit"
                              size="sm"
                              loading={update.isPending}
                              className="max-sm:min-h-11"
                            >
                              {t('projetos.statuses.saveRename')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="max-sm:min-h-11"
                              onClick={() => {
                                setEditing(null);
                              }}
                            >
                              {t('projetos.statuses.cancel')}
                            </Button>
                          </form>
                        ) : (
                          <p className="min-w-0 text-md text-ink">
                            <bdi>
                              {t('projetos.statuses.fixedKind', {
                                name: status.name,
                                kind: kindLabel(t, status.kind),
                              })}
                            </bdi>
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="max-sm:min-h-11"
                          iconStart={<Pencil aria-hidden="true" />}
                          onClick={() => {
                            startRename(status);
                          }}
                        >
                          {t('projetos.statuses.rename', { name: status.name })}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="max-sm:min-h-11"
                          disabled={index === 0 || reorder.isPending}
                          iconStart={<ArrowUp aria-hidden="true" />}
                          onClick={() => {
                            move(status, -1);
                          }}
                        >
                          {t('projetos.statuses.up', { name: status.name })}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="max-sm:min-h-11"
                          disabled={index === items.length - 1 || reorder.isPending}
                          iconStart={<ArrowDown aria-hidden="true" />}
                          onClick={() => {
                            move(status, 1);
                          }}
                        >
                          {t('projetos.statuses.down', { name: status.name })}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="max-sm:min-h-11"
                          disabled={items.length <= 1}
                          iconStart={<Trash2 aria-hidden="true" />}
                          onClick={() => {
                            openDelete(status);
                          }}
                        >
                          {t('projetos.statuses.remove', { name: status.name })}
                        </Button>
                      </div>
                    </div>

                    {editing === status.id ? null : (
                      <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-ink-2">
                        <span
                          aria-hidden="true"
                          data-area={AREA_BY_PALETTE[status.palette]}
                          className={cn('size-3 shrink-0 rounded-full bg-area-mid')}
                        />
                        {t('projetos.statuses.colorOf', { name: status.name })}
                        <Select
                          size="sm"
                          className="w-40"
                          value={status.palette}
                          onChange={(event) => {
                            recolor(status, event.target.value as ProjectStatus['palette']);
                          }}
                        >
                          {PROJECT_PALETTE_OPTIONS.map((palette) => (
                            <option key={palette} value={palette}>
                              {paletteLabel(t, palette)}
                            </option>
                          ))}
                        </Select>
                      </label>
                    )}
                  </li>
                ))}
              </ul>

              <form
                aria-label={t('projetos.statuses.createTitle')}
                className="grid gap-3 rounded-md border border-line p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] sm:items-end"
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = newName.trim();
                  if (name.length === 0) return;
                  create.mutate(
                    {
                      ...(cupolaId === undefined ? {} : { cupolaId }),
                      name,
                      kind: newKind,
                      palette: newPalette,
                    },
                    {
                      onSuccess: () => {
                        setNewName('');
                        setAnnouncement(t('projetos.statuses.created'));
                        toast({ tone: 'success', title: t('projetos.statuses.created') });
                      },
                      onError: (error) => {
                        notifyError(error, t('projetos.statuses.saveFailed'));
                      },
                    },
                  );
                }}
              >
                <Field label={t('projetos.statuses.newName')}>
                  <Input
                    value={newName}
                    maxLength={40}
                    onChange={(event) => {
                      setNewName(event.target.value);
                    }}
                  />
                </Field>
                <Field label={t('projetos.statuses.newKind')}>
                  <Select
                    value={newKind}
                    onChange={(event) => {
                      setNewKind(event.target.value as ProjectStatusKind);
                    }}
                  >
                    {KIND_OPTIONS.map((kind) => (
                      <option key={kind} value={kind}>
                        {kindLabel(t, kind)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('projetos.statuses.newPalette')}>
                  <Select
                    value={newPalette}
                    onChange={(event) => {
                      setNewPalette(event.target.value as ProjectStatus['palette']);
                    }}
                  >
                    {PROJECT_PALETTE_OPTIONS.map((palette) => (
                      <option key={palette} value={palette}>
                        {paletteLabel(t, palette)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button type="submit" loading={create.isPending} className="max-sm:min-h-11">
                  {t('projetos.statuses.createSave')}
                </Button>
              </form>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next) {
            setDeleting(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('projetos.statuses.removeTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('projetos.statuses.removeDescription', { name: deleting?.name ?? '' })}
          </AlertDialogDescription>
          {others.length === 0 ? (
            <p className="text-sm font-medium text-warning-ink">{t('projetos.statuses.lastOne')}</p>
          ) : (
            <Field label={t('projetos.statuses.moveTo')}>
              <Select
                value={moveTo}
                onChange={(event) => {
                  setMoveTo(event.target.value);
                }}
              >
                {others.map((status) => (
                  <option key={status.id} value={status.id}>
                    {status.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {deleteError === null ? null : (
            <p
              role="alert"
              className="rounded-md border border-danger-mid bg-danger-soft p-2.5 text-sm text-danger-ink"
            >
              {deleteError}
            </p>
          )}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('projetos.statuses.cancel')}</Button>
            </AlertDialogCancel>
            <Button
              variant="danger"
              loading={remove.isPending}
              disabled={others.length === 0}
              onClick={confirmDelete}
            >
              {t('projetos.statuses.removeConfirm')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
