import type { Circle, CirclePalette } from '@cupula/contracts';
import { CIRCLE_PALETTES } from '@cupula/contracts';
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
  IconButton,
  Input,
  Select,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isApiError } from '../../api/client.ts';
import {
  circlesKeys,
  useCircles,
  useCreateCircle,
  useDeleteCircle,
  useReorderCircles,
  useUpdateCircle,
} from '../../api/circles-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { AREA_BY_PALETTE } from './people-format.ts';
import { circlePaletteLabel } from './person-detail-format.ts';
import { undoPersonActivity } from './person-undo.ts';

export interface CircleDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export function CircleDialog({ open, onOpenChange }: CircleDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();
  const circles = useCircles();
  const create = useCreateCircle();
  const reorder = useReorderCircles();
  const [name, setName] = useState('');
  const [palette, setPalette] = useState<CirclePalette>('blue');
  const [createError, setCreateError] = useState<string | null>(null);

  const items = circles.data?.items ?? [];

  useEffect(() => {
    if (open) void client.invalidateQueries({ queryKey: circlesKeys.all });
  }, [open, client]);

  const submitCreate = () => {
    if (name.trim() === '') {
      setCreateError(t('people.circles.nameRequired'));
      return;
    }
    setCreateError(null);
    create.mutate(
      { name: name.trim(), palette },
      {
        onSuccess: () => {
          setName('');
          toast({ tone: 'success', title: t('people.circles.created') });
        },
        onError: (error) => {
          if (isApiError(error) && error.status === 409) {
            setCreateError(t('people.circles.duplicate'));
            return;
          }
          notifyError(error, t('people.circles.createFailed'));
        },
      },
    );
  };

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const ids = items.map((item) => item.id);
    const moved = ids[index];
    const swapped = ids[target];
    if (moved === undefined || swapped === undefined) return;
    ids[index] = swapped;
    ids[target] = moved;
    reorder.mutate(ids, {
      onError: (error) => {
        notifyError(error, t('people.circles.reorderFailed'));
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        closeLabel={t('common.close')}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto max-sm:max-h-[100dvh] max-sm:h-dvh max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      >
        <DialogHeader>
          <DialogTitle>{t('people.circles.title')}</DialogTitle>
          <DialogDescription>{t('people.circles.description')}</DialogDescription>
        </DialogHeader>

        {circles.isPending ? (
          <LoadingRows label={t('people.person.loading')} rows={3} />
        ) : circles.isError ? (
          <LoadError
            title={t('people.list.errorTitle')}
            error={circles.error}
            size="sm"
            onRetry={() => {
              void circles.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <p className="text-sm text-ink-3">{t('people.circles.empty')}</p>
        ) : (
          <ul className="grid gap-2">
            {items.map((circle, index) => (
              <li key={circle.id}>
                <CircleRow
                  circle={circle}
                  first={index === 0}
                  last={index === items.length - 1}
                  onMoveUp={() => {
                    move(index, -1);
                  }}
                  onMoveDown={() => {
                    move(index, 1);
                  }}
                  onDeleted={(count) => {
                    const label = circle.name;
                    onOpenChange(false);
                    toast({
                      tone: 'neutral',
                      title: t('people.circles.deleted'),
                      description: `${label} · ${t('people.circles.count', { count })}`,
                      action: {
                        label: t('people.person.undo'),
                        altText: t('people.circles.undoAlt', { name: label }),
                        onClick: () => {
                          void (async () => {
                            try {
                              const restored = await undoPersonActivity(
                                ['circle_delete'],
                                circle.id,
                              );
                              if (!restored) {
                                toast({ tone: 'danger', title: t('people.person.undoFailed') });
                                return;
                              }
                              await client.invalidateQueries();
                              toast({ tone: 'success', title: t('people.person.undone') });
                            } catch (error) {
                              notifyError(error, t('people.person.undoFailed'));
                            }
                          })();
                        },
                      },
                    });
                  }}
                />
              </li>
            ))}
          </ul>
        )}

        <form
          className="grid gap-3 rounded-lg border border-line bg-surface-2 p-3"
          aria-label={t('people.circles.create')}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submitCreate();
          }}
        >
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_auto] sm:items-end">
            <Field label={t('people.circles.newLabel')} error={createError ?? undefined}>
              <Input
                value={name}
                maxLength={40}
                placeholder={t('people.circles.newPlaceholder')}
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            </Field>
            <Field label={t('people.circles.color')}>
              <Select
                value={palette}
                onChange={(event) => {
                  setPalette(event.target.value as CirclePalette);
                }}
              >
                {CIRCLE_PALETTES.map((option) => (
                  <option key={option} value={option}>
                    {circlePaletteLabel(t, option)}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" size="sm" loading={create.isPending}>
              {t('people.circles.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface CircleRowProps {
  readonly circle: Circle;
  readonly first: boolean;
  readonly last: boolean;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
  readonly onDeleted: (count: number) => void;
}

function CircleRow({ circle, first, last, onMoveUp, onMoveDown, onDeleted }: CircleRowProps) {
  const t = useT();
  const notifyError = useErrorToast();
  const update = useUpdateCircle();
  const remove = useDeleteCircle();
  const [name, setName] = useState(circle.name);
  const [confirming, setConfirming] = useState(false);

  const saveName = () => {
    const trimmed = name.trim();
    if (trimmed === '' || trimmed === circle.name) {
      setName(circle.name);
      return;
    }
    update.mutate(
      { id: circle.id, input: { baseRevision: circle.revision, name: trimmed } },
      {
        onError: (error) => {
          setName(circle.name);
          notifyError(error, t('people.circles.renameFailed'));
        },
      },
    );
  };

  const savePalette = (next: CirclePalette) => {
    if (next === circle.palette) return;
    update.mutate(
      { id: circle.id, input: { baseRevision: circle.revision, palette: next } },
      {
        onError: (error) => {
          notifyError(error, t('people.circles.colorFailed'));
        },
      },
    );
  };

  const confirmDelete = () => {
    const count = circle.personCount;
    void remove
      .mutateAsync(circle.id)
      .then(() => {
        setConfirming(false);
        window.setTimeout(() => {
          onDeleted(count);
        }, 0);
      })
      .catch((error: unknown) => {
        notifyError(error, t('people.circles.deleteFailed'));
      });
  };

  return (
    <div className="grid gap-2 rounded-lg border border-line bg-surface p-3 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,9rem)_auto_auto] sm:items-center">
      <span
        aria-hidden="true"
        data-area={AREA_BY_PALETTE[circle.palette]}
        className="hidden size-3 rounded-full bg-area-mid sm:block"
      />
      <Field label={t('people.circles.title')}>
        <Input
          value={name}
          maxLength={40}
          aria-label={t('people.circles.nameAlt', { name: circle.name })}
          onChange={(event) => {
            setName(event.target.value);
          }}
          onBlur={saveName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              saveName();
            }
          }}
        />
      </Field>
      <Field label={t('people.circles.color')}>
        <Select
          value={circle.palette}
          aria-label={t('people.circles.colorAlt', { name: circle.name })}
          onChange={(event) => {
            savePalette(event.target.value as CirclePalette);
          }}
        >
          {CIRCLE_PALETTES.map((option) => (
            <option key={option} value={option}>
              {circlePaletteLabel(t, option)}
            </option>
          ))}
        </Select>
      </Field>
      <p className="text-sm text-ink-3">
        {t('people.circles.count', { count: circle.personCount })}
      </p>
      <div className="flex items-center gap-1">
        <IconButton
          size="sm"
          label={t('people.circles.moveUp', { name: circle.name })}
          disabled={first}
          onClick={onMoveUp}
        >
          <ChevronUp aria-hidden="true" />
        </IconButton>
        <IconButton
          size="sm"
          label={t('people.circles.moveDown', { name: circle.name })}
          disabled={last}
          onClick={onMoveDown}
        >
          <ChevronDown aria-hidden="true" />
        </IconButton>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="text-danger-ink"
          aria-label={t('people.circles.deleteAlt', { name: circle.name })}
          onClick={() => {
            setConfirming(true);
          }}
        >
          {t('common.delete')}
        </Button>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>
            {t('people.circles.deleteTitle', { name: circle.name })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('people.circles.deleteDescription', { count: circle.personCount })}
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('people.circles.deleteConfirm')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
