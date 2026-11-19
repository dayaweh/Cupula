import {
  LIMITS,
  PROJECT_PRIORITIES,
  type ProjectDetail,
  type ProjectPalette,
  type ProjectPriority,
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
  Input,
  Select,
  cn,
  useToast,
} from '@cupula/ui';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useLifeAreas } from '../../api/hooks.ts';
import { getPage } from '../../api/notes.ts';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import {
  useCreateProject,
  useProject,
  useProjectStatuses,
  useSetProjectArea,
  useUpdateProject,
} from '../../api/projects-hooks.ts';
import { NotePickerDialog, type NoteTarget } from '../calendar/note-picker.tsx';
import { LoadError, LoadingRows } from '../query-state.tsx';
import {
  AREA_BY_PALETTE,
  PROJECT_PALETTE_OPTIONS,
  priorityLabel,
  paletteLabel,
} from './project-format.ts';

/**
 * Diálogo de projeto (contrato da fase 6, seções 2.2, 7.2 e 7.3).
 *
 * O mesmo formulário cria e edita. A cúpula é escolhida só na criação: o contrato não permite
 * mover projeto de cúpula nesta fase (2.1). O status inicial cai no primeiro `not_started` por
 * posição; a área é a do próprio membro, e na edição ela sai por `PUT /projects/:id/area`, não
 * pelo `PATCH` (4.4). A nota ligada é opcional e só aceita página pessoal sem subpáginas (2.2);
 * o servidor continua sendo a última palavra sobre vínculo e conflito.
 */

export interface ProjectDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Cúpula do filtro `?cupula=` ou a pessoal, quando a criação abre. */
  readonly cupolaId?: string | undefined;
  /** Projeto em edição; `null`/ausente abre a criação. */
  readonly projectId?: string | null;
}

export function ProjectDialog({
  open,
  onOpenChange,
  cupolaId,
  projectId = null,
}: ProjectDialogProps) {
  const t = useT();
  const editing = projectId !== null;
  const detail = useProject(projectId ?? '', editing);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>
            {editing ? t('projetos.dialog.editTitle') : t('projetos.dialog.newTitle')}
          </DialogTitle>
          <DialogDescription>
            {editing ? t('projetos.dialog.editDescription') : t('projetos.dialog.newDescription')}
          </DialogDescription>
        </DialogHeader>

        {!open ? null : editing ? (
          detail.isPending ? (
            <LoadingRows label={t('projetos.pages.loading')} rows={3} />
          ) : detail.isError ? (
            <LoadError
              title={t('projetos.pages.errorTitle')}
              error={detail.error}
              onRetry={() => {
                void detail.refetch();
              }}
              size="sm"
            />
          ) : (
            <ProjectForm
              detail={detail.data}
              cupolaId={detail.data.cupolaId}
              onOpenChange={onOpenChange}
            />
          )
        ) : (
          <ProjectForm
            {...(cupolaId === undefined ? {} : { cupolaId })}
            onOpenChange={onOpenChange}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface FormErrors {
  readonly name?: string;
  readonly due?: string;
}

function ProjectForm({
  detail,
  cupolaId,
  onOpenChange,
}: {
  readonly detail?: ProjectDetail;
  readonly cupolaId?: string | undefined;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const cupolas = useCupolas();
  const areas = useLifeAreas();
  const create = useCreateProject();
  const update = useUpdateProject();
  const setArea = useSetProjectArea();

  const personal = cupolas.data?.items.find((item) => item.isPersonal);
  const [chosenCupola, setChosenCupola] = useState(
    detail?.cupolaId ?? cupolaId ?? personal?.id ?? '',
  );
  const fallbackCupola =
    chosenCupola !== '' ? chosenCupola : (personal?.id ?? cupolas.data?.items[0]?.id ?? '');
  const effectiveCupola = detail?.cupolaId ?? fallbackCupola;
  const statuses = useProjectStatuses(effectiveCupola === '' ? undefined : effectiveCupola);
  const statusItems = statuses.data?.items ?? [];
  const defaultStatus =
    statusItems.find((item) => item.kind === 'not_started') ?? statusItems[0] ?? undefined;

  const [name, setName] = useState(detail?.name ?? '');
  const [description, setDescription] = useState(detail?.description ?? '');
  const [icon, setIcon] = useState(detail?.icon ?? '');
  const [palette, setPalette] = useState<ProjectPalette>(detail?.palette ?? 'violet');
  const [priority, setPriority] = useState<ProjectPriority>(detail?.priority ?? 'none');
  const [statusId, setStatusId] = useState(detail?.status.id ?? '');
  const [startDay, setStartDay] = useState(detail?.startDay ?? '');
  const [dueDay, setDueDay] = useState(detail?.dueDay ?? '');
  const [areaId, setAreaId] = useState(detail?.lifeAreaId ?? '');
  const [pageId, setPageId] = useState(detail?.pageId ?? '');
  const [noteTitle, setNoteTitle] = useState<string | null>(detail?.note?.title ?? null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});

  const effectiveStatus = statusId !== '' ? statusId : (defaultStatus?.id ?? '');
  const pending = create.isPending || update.isPending || setArea.isPending;
  const areaItems = areas.data?.items ?? [];

  const validate = (): boolean => {
    const next: { name?: string; due?: string } = {};
    if (name.trim().length === 0) next.name = t('projetos.dialog.nameRequired');
    if (startDay !== '' && dueDay !== '' && dueDay < startDay) {
      next.due = t('projetos.dialog.dueBeforeStart');
    }
    setErrors(next);
    return next.name === undefined && next.due === undefined;
  };

  const chooseNote = (target: NoteTarget) => {
    setPickerOpen(false);
    void (async () => {
      try {
        const page = await getPage(target.id);
        if (page.childCount > 0) {
          setNoteError(t('projetos.dialog.noteHasChildren'));
          return;
        }
        if (page.cupolaId !== null) {
          setNoteError(t('projetos.dialog.noteInCupola'));
          return;
        }
        setNoteError(null);
        setPageId(page.id);
        setNoteTitle(page.title);
      } catch (error) {
        notifyError(error, t('projetos.dialog.noteError'));
      }
    })();
  };

  const finish = () => {
    onOpenChange(false);
  };

  const submit = () => {
    if (!validate()) return;
    const common = {
      name: name.trim(),
      description: description.trim() === '' ? null : description.trim(),
      icon: icon.trim() === '' ? null : icon.trim(),
      palette,
      priority,
      startDay: startDay === '' ? null : startDay,
      dueDay: dueDay === '' ? null : dueDay,
      pageId: pageId === '' ? null : pageId,
    };
    const statusPart = effectiveStatus === '' ? {} : { statusId: effectiveStatus };

    if (detail === undefined) {
      create.mutate(
        {
          ...(effectiveCupola === '' ? {} : { cupolaId: effectiveCupola }),
          ...common,
          ...statusPart,
          lifeAreaId: areaId === '' ? null : areaId,
        },
        {
          onSuccess: () => {
            toast({ tone: 'success', title: t('projetos.dialog.created') });
            finish();
          },
          onError: (error) => {
            notifyError(error, t('projetos.dialog.createFailed'));
          },
        },
      );
      return;
    }

    update.mutate(
      {
        id: detail.id,
        input: {
          baseRevision: detail.revision,
          ...common,
          ...statusPart,
        },
      },
      {
        onSuccess: () => {
          const nextArea = areaId === '' ? null : areaId;
          if (nextArea !== detail.lifeAreaId) {
            setArea.mutate(
              { id: detail.id, input: { lifeAreaId: nextArea } },
              {
                onSuccess: () => {
                  toast({ tone: 'success', title: t('projetos.dialog.saved') });
                  finish();
                },
                onError: (error) => {
                  notifyError(error, t('projetos.dialog.areaFailed'));
                },
              },
            );
            return;
          }
          toast({ tone: 'success', title: t('projetos.dialog.saved') });
          finish();
        },
        onError: (error) => {
          notifyError(error, t('projetos.dialog.saveFailed'));
        },
      },
    );
  };

  return (
    <form
      className="grid gap-4"
      aria-label={
        detail === undefined ? t('projetos.dialog.newTitle') : t('projetos.dialog.editTitle')
      }
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('projetos.dialog.name')} error={errors.name} className="sm:col-span-2">
          <Input
            value={name}
            autoFocus
            maxLength={LIMITS.projectName}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </Field>

        <Field
          label={t('projetos.dialog.shortDescription')}
          hint={t('projetos.dialog.descriptionHint')}
          className="sm:col-span-2"
        >
          <Input
            value={description}
            maxLength={LIMITS.projectDescription}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
          />
        </Field>

        <Field label={t('projetos.dialog.icon')} hint={t('projetos.dialog.iconHint')}>
          <Input
            value={icon}
            maxLength={LIMITS.iconName}
            placeholder={t('projetos.dialog.iconPlaceholder')}
            onChange={(event) => {
              setIcon(event.target.value);
            }}
          />
        </Field>

        <Field label={t('projetos.dialog.palette')}>
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              data-area={AREA_BY_PALETTE[palette]}
              className={cn('size-3 shrink-0 rounded-full bg-area-mid')}
            />
            <Select
              value={palette}
              onChange={(event) => {
                setPalette(event.target.value as ProjectPalette);
              }}
            >
              {PROJECT_PALETTE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {paletteLabel(t, option)}
                </option>
              ))}
            </Select>
          </span>
        </Field>

        <Field label={t('projetos.dialog.cupola')}>
          <Select
            value={effectiveCupola}
            disabled={detail !== undefined}
            onChange={(event) => {
              setChosenCupola(event.target.value);
              setStatusId('');
            }}
          >
            {(cupolas.data?.items ?? []).map((cupola) => (
              <option key={cupola.id} value={cupola.id}>
                {cupola.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('projetos.dialog.status')}>
          <Select
            value={effectiveStatus}
            onChange={(event) => {
              setStatusId(event.target.value);
            }}
          >
            {statusItems.map((status) => (
              <option key={status.id} value={status.id}>
                {status.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('projetos.dialog.start')}>
          <Input
            type="date"
            value={startDay}
            onChange={(event) => {
              setStartDay(event.target.value);
            }}
          />
        </Field>

        <Field label={t('projetos.dialog.due')} error={errors.due}>
          <Input
            type="date"
            value={dueDay}
            onChange={(event) => {
              setDueDay(event.target.value);
            }}
          />
        </Field>

        <Field label={t('projetos.dialog.priority')}>
          <Select
            value={priority}
            onChange={(event) => {
              setPriority(event.target.value as ProjectPriority);
            }}
          >
            {PROJECT_PRIORITIES.map((option) => (
              <option key={option} value={option}>
                {priorityLabel(t, option)}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('projetos.dialog.area')}>
          <Select
            value={areaId}
            onChange={(event) => {
              setAreaId(event.target.value);
            }}
          >
            <option value="">{t('projetos.dialog.noArea')}</option>
            {areaItems.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="grid gap-2 rounded-lg border border-line bg-surface p-3">
        <p className="text-md font-medium text-ink">{t('projetos.dialog.noteTitle')}</p>
        {pageId === '' ? (
          <p className="text-sm text-ink-3">{t('projetos.dialog.noteHint')}</p>
        ) : (
          <p className="min-w-0 text-sm text-ink-2">
            <bdi>{noteTitle ?? t('projetos.dialog.noteLinked')}</bdi>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            onClick={() => {
              setPickerOpen(true);
            }}
          >
            {pageId === '' ? t('projetos.dialog.notePick') : t('projetos.dialog.noteChange')}
          </Button>
          {pageId === '' ? null : (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="max-sm:min-h-11"
              onClick={() => {
                setPageId('');
                setNoteTitle(null);
                setNoteError(null);
              }}
            >
              {t('projetos.dialog.noteRemove')}
            </Button>
          )}
        </div>
        {noteError === null ? null : (
          <p role="alert" className="text-sm font-medium text-danger-ink">
            {noteError}
          </p>
        )}
      </div>

      <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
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
        <Button type="submit" loading={pending} className="max-sm:min-h-11">
          {detail === undefined ? t('projetos.dialog.create') : t('projetos.dialog.save')}
        </Button>
      </div>

      {pickerOpen ? (
        <NotePickerDialog
          onOpenChange={setPickerOpen}
          onSelect={(target) => {
            chooseNote(target);
          }}
        />
      ) : null}
    </form>
  );
}
