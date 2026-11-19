import { LIMITS, type ProjectMilestone } from '@cupula/contracts';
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  IconButton,
  Input,
  useToast,
} from '@cupula/ui';
import { CalendarDays, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { useLocation } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useAddProjectMilestone,
  useRemoveProjectMilestone,
  useUpdateProjectMilestone,
} from '../../api/projects-hooks.ts';
import { formatDetailDay, isValidDetailDay } from './detail-format.ts';

/**
 * Marcos do projeto (contrato da fase 6, seções 2.6 e 7.4).
 *
 * O marco é nome + data, sem "concluído" próprio: quem diz se o trabalho acabou são as
 * tarefas. A lista sai por data crescente. Apagar não apaga tarefa — elas voltam para "Sem
 * marco" —, então o diálogo diz quantas serão movidas antes de confirmar.
 *
 * Toda escrita é de `editor`/`owner`; o leitor vê só a lista.
 */

export interface DetailMilestonesProps {
  readonly projectId: string;
  readonly projectName: string;
  readonly milestones: readonly ProjectMilestone[];
  /** Tarefas de primeiro nível por marco, para a contagem do diálogo de exclusão. */
  readonly taskCounts: ReadonlyMap<string, number>;
  readonly canEdit: boolean;
}

interface MilestoneDraft {
  readonly title: string;
  readonly day: string;
}

interface MilestoneErrors {
  title?: string;
  day?: string;
}

export function DetailMilestones({
  projectId,
  projectName,
  milestones,
  taskCounts,
  canEdit,
}: DetailMilestonesProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const add = useAddProjectMilestone();
  const remove = useRemoveProjectMilestone();
  const [draft, setDraft] = useState<MilestoneDraft>({ title: '', day: '' });
  const [errors, setErrors] = useState<MilestoneErrors>({});
  const [editing, setEditing] = useState<ProjectMilestone | null>(null);
  const [deleting, setDeleting] = useState<ProjectMilestone | null>(null);
  const { hash } = useLocation();

  const ordered = [...milestones].sort(
    (left, right) => left.day.localeCompare(right.day) || left.id.localeCompare(right.id),
  );
  const limitReached = ordered.length >= LIMITS.projectMilestones;

  useEffect(() => {
    const prefix = '#marco-';
    if (!hash.startsWith(prefix)) return;
    let milestoneId = hash.slice(prefix.length);
    try {
      milestoneId = decodeURIComponent(milestoneId);
    } catch {
      return;
    }
    const element = document.getElementById(`marco-${milestoneId}`);
    if (element === null) return;
    element.scrollIntoView({ block: 'start' });
  }, [hash, ordered.length]);

  const submitNew = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found: MilestoneErrors = {};
    if (draft.title.trim().length === 0) found.title = t('projetos.detail.milestoneTitleRequired');
    if (draft.day.length === 0) found.day = t('projetos.detail.milestoneDayRequired');
    else if (!isValidDetailDay(draft.day)) found.day = t('projetos.detail.milestoneDayInvalid');
    setErrors(found);
    if (found.title !== undefined || found.day !== undefined) return;

    add.mutate(
      { id: projectId, input: { title: draft.title.trim(), day: draft.day } },
      {
        onSuccess: () => {
          setDraft({ title: '', day: '' });
          toast({ tone: 'success', title: t('projetos.detail.milestoneCreated') });
        },
        onError: (error) => {
          notifyError(error, t('projetos.detail.milestoneCreateFailed'));
        },
      },
    );
  };

  const confirmRemove = (milestone: ProjectMilestone) => {
    remove.mutate(
      { id: projectId, milestoneId: milestone.id },
      {
        onSuccess: () => {
          setDeleting(null);
          toast({ tone: 'success', title: t('projetos.detail.milestoneRemoved') });
        },
        onError: (error) => {
          notifyError(error, t('projetos.detail.milestoneRemoveFailed'));
        },
      },
    );
  };

  const deleteCount = deleting === null ? 0 : (taskCounts.get(deleting.id) ?? 0);

  return (
    <Card
      padding="md"
      role="region"
      aria-label={t('projetos.detail.milestonesLabel', { name: projectName })}
      className="grid gap-4"
    >
      <div className="grid gap-1">
        <h2 className="font-display text-xl leading-snug font-medium text-ink">
          {t('projetos.detail.tabMilestones')}
        </h2>
        <p className="text-sm text-ink-3">{t('projetos.detail.milestonesEmptyDescription')}</p>
      </div>

      {canEdit ? (
        <form noValidate onSubmit={submitNew} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_auto] sm:items-start">
            <Field label={t('projetos.detail.milestoneTitle')} error={errors.title} required>
              <Input
                value={draft.title}
                maxLength={LIMITS.projectName}
                dir="auto"
                disabled={add.isPending || limitReached}
                onChange={(event) => {
                  setDraft((current) => ({ ...current, title: event.target.value }));
                }}
              />
            </Field>
            <Field label={t('projetos.detail.milestoneDay')} error={errors.day} required>
              <Input
                type="date"
                value={draft.day}
                disabled={add.isPending || limitReached}
                onChange={(event) => {
                  setDraft((current) => ({ ...current, day: event.target.value }));
                }}
              />
            </Field>
            <Button
              type="submit"
              className="sm:mt-7"
              iconStart={<Plus aria-hidden="true" />}
              loading={add.isPending}
              disabled={add.isPending || limitReached}
            >
              {t('projetos.detail.milestoneCreate')}
            </Button>
          </div>
        </form>
      ) : null}

      {ordered.length === 0 ? (
        <p className="text-md text-ink-2">{t('projetos.detail.milestonesEmpty')}</p>
      ) : (
        <ol className="grid min-w-0 gap-2">
          {ordered.map((milestone) => {
            const count = taskCounts.get(milestone.id) ?? 0;
            return (
              <li
                key={milestone.id}
                id={`marco-${milestone.id}`}
                className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface-2 px-3 py-2"
              >
                <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <p className="text-md break-words text-ink">
                    <bdi>{milestone.title}</bdi>
                  </p>
                  <p className="text-sm text-ink-3 tabular-nums">
                    {formatDetailDay(milestone.day)}
                    {' · '}
                    {t('projetos.detail.milestoneTaskCount', { count })}
                  </p>
                </div>
                {canEdit ? (
                  <div className="flex items-center gap-1">
                    <IconButton
                      label={t('projetos.detail.milestoneEdit', { title: milestone.title })}
                      className="max-sm:min-h-11 max-sm:min-w-11"
                      onClick={() => {
                        setEditing(milestone);
                      }}
                    >
                      <Pencil aria-hidden="true" />
                    </IconButton>
                    <IconButton
                      label={t('projetos.detail.milestoneRemove', { title: milestone.title })}
                      variant="ghost"
                      className="text-danger-ink max-sm:min-h-11 max-sm:min-w-11"
                      disabled={remove.isPending}
                      onClick={() => {
                        setDeleting(milestone);
                      }}
                    >
                      <Trash2 aria-hidden="true" />
                    </IconButton>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      <MilestoneEditor
        key={editing?.id ?? 'fechado'}
        open={editing !== null}
        milestone={editing}
        projectId={projectId}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      />

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('projetos.detail.milestoneRemoveTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {deleting === null ? null : (
              <bdi>
                {t('projetos.detail.milestoneRemoveDescription', {
                  title: deleting.title,
                  count: deleteCount,
                })}
              </bdi>
            )}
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
                  if (deleting !== null) confirmRemove(deleting);
                }}
              >
                {t('projetos.detail.milestoneRemoveConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

interface MilestoneEditorProps {
  readonly open: boolean;
  readonly milestone: ProjectMilestone | null;
  readonly projectId: string;
  readonly onOpenChange: (open: boolean) => void;
}

function MilestoneEditor({ open, milestone, projectId, onOpenChange }: MilestoneEditorProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateProjectMilestone();
  const [title, setTitle] = useState(milestone?.title ?? '');
  const [day, setDay] = useState(milestone?.day ?? '');
  const [errors, setErrors] = useState<MilestoneErrors>({});

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (milestone === null) return;
    const found: MilestoneErrors = {};
    if (title.trim().length === 0) found.title = t('projetos.detail.milestoneTitleRequired');
    if (day.length === 0) found.day = t('projetos.detail.milestoneDayRequired');
    else if (!isValidDetailDay(day)) found.day = t('projetos.detail.milestoneDayInvalid');
    setErrors(found);
    if (found.title !== undefined || found.day !== undefined) return;

    update.mutate(
      {
        id: projectId,
        milestoneId: milestone.id,
        input: { baseRevision: milestone.revision, title: title.trim(), day },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('projetos.detail.milestoneSaved') });
          onOpenChange(false);
        },
        onError: (error) => {
          notifyError(error, t('projetos.detail.milestoneSaveFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="sm">
        <form noValidate onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t('projetos.detail.milestoneEditTitle')}</DialogTitle>
            <DialogDescription>{t('projetos.detail.milestonesEmptyDescription')}</DialogDescription>
          </DialogHeader>
          <Field label={t('projetos.detail.milestoneTitle')} error={errors.title} required>
            <Input
              autoFocus
              value={title}
              maxLength={LIMITS.projectName}
              dir="auto"
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </Field>
          <Field label={t('projetos.detail.milestoneDay')} error={errors.day} required>
            <Input
              type="date"
              value={day}
              onChange={(event) => {
                setDay(event.target.value);
              }}
            />
          </Field>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={update.isPending}>
              {t('projetos.detail.milestoneSave')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
