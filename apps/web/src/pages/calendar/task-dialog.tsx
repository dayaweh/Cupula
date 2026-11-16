import type { Tag, TaskPriority, TaskSummary } from '@cupula/contracts';
import {
  formatDateTime,
  formatTime,
  parseLocalDateTime,
  zonedParts,
  type Translate,
} from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  IconButton,
  Input,
  Select,
  Textarea,
  cn,
} from '@cupula/ui';
import { Trash2, TriangleAlert } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { PRIORITY_LABEL_KEY } from './task-item.tsx';

/** Rótulo curto de um offset de lembrete, igual ao do evento (2.11). */
function reminderLabel(minutes: number, t: Translate): string {
  if (minutes === 0) return t('calendar.event.reminderOnTime');
  if (minutes % 1_440 === 0) return t('calendar.event.reminderDays', { count: minutes / 1_440 });
  if (minutes % 60 === 0) return t('calendar.event.reminderHours', { count: minutes / 60 });
  return t('calendar.event.reminderMinutes', { count: minutes });
}

/**
 * Diálogo de tarefa (contrato da fase 2, seções 2.4, 2.8, 2.13 e 7.2–7.7).
 *
 * Reúne numa folha só o que a tarefa tem: título, prazo (nenhum, um dia ou data e hora),
 * prioridade com nome e cor, repetição, estimativa, lembrete, tags, notas, nota ligada e
 * subtarefas. Como o diálogo de evento, **não chama API**: recebe os valores iniciais e
 * devolve o que a tela deve salvar, o que deixa o `409` de revisão (2.8) como uma barra
 * dentro do próprio formulário, com "manter a minha" e "usar a do servidor".
 *
 * O formulário só monta quando os valores iniciais existem (`initial !== null`): no modo
 * de edição o detalhe da tarefa (notas, tags, subtarefas) chega depois do resumo, e
 * montar antes misturaria campos vazios com os do servidor.
 */

export type TaskDueMode = 'none' | 'day' | 'time';

/** O que o formulário entrega para a tela salvar. */
export interface TaskFormValues {
  readonly title: string;
  readonly notes: string | null;
  readonly dueAt: number | null;
  readonly dueDate: string | null;
  readonly priority: TaskPriority;
  readonly rrule: string | null;
  readonly estimateMinutes: number | null;
  /** Lembrete da tarefa, em minutos antes (2.11 e QA-2-07); nulo = sem aviso. */
  readonly reminderOffsetMinutes: number | null;
  readonly tagIds: readonly string[];
}

/** `409` de revisão: o que a barra precisa mostrar (2.8). */
export interface TaskConflictState {
  readonly currentRevision: number;
  readonly updatedAt: number;
}

export interface TaskDialogProps {
  readonly open: boolean;
  readonly mode: 'create' | 'edit';
  /** Valores iniciais; `null` enquanto o detalhe da tarefa em edição carrega. */
  readonly initial: TaskFormValues | null;
  /** Id da nota ligada à tarefa em edição (`null` = sem nota). */
  readonly pageId: string | null;
  readonly tags: readonly Tag[];
  /** Subtarefas da tarefa em edição, na ordem do servidor. */
  readonly subtasks: readonly TaskSummary[];
  readonly today: string;
  readonly pending: boolean;
  readonly subtaskPending: boolean;
  readonly conflict: TaskConflictState | null;
  readonly conflictBusy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (values: TaskFormValues) => void;
  readonly onDelete: () => void;
  readonly onKeepMine: () => void;
  readonly onUseServer: () => void;
  readonly onAddSubtask: (title: string) => Promise<void>;
  readonly onToggleSubtask: (subtask: TaskSummary) => void;
  readonly onDeleteSubtask: (subtask: TaskSummary) => void;
  readonly onOpenNote: (pageId: string) => void;
  readonly onUnlinkNote: () => void;
}

/** Dia local (`AAAA-MM-DD`) de um instante no fuso do app. */
export function dateKeyOf(instant: number): string {
  const { year, month, day } = zonedParts(instant);
  const yearText = String(year).padStart(4, '0');
  const monthText = String(month).padStart(2, '0');
  const dayText = String(day).padStart(2, '0');
  return `${yearText}-${monthText}-${dayText}`;
}

/** Tipo de prazo que os valores representam. */
export function dueModeOf(values: TaskFormValues): TaskDueMode {
  if (values.dueAt !== null) return 'time';
  if (values.dueDate !== null) return 'day';
  return 'none';
}

export type RecurrenceMode = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'custom';

/**
 * Lembretes oferecidos para a tarefa (2.11 e QA-2-07): um offset só, de 0 a 1 440 minutos.
 * São os mesmos valores do evento, para a pessoa não ter duas escalas de aviso no app.
 */
export const TASK_REMINDER_PRESETS: readonly number[] = [0, 5, 10, 15, 30, 60, 120, 1_440];

const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const WEEKDAYS_RULE = 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';

/** Código do dia da semana (`SU`…`SA`) de um `AAAA-MM-DD`; `MO` se a data for inválida. */
function weekdayCodeOf(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (match === null) return 'MO';
  const [, year, month, date] = match;
  const code =
    WEEKDAY_CODES[
      new Date(Date.UTC(Number(year), Number(month) - 1, Number(date), 12)).getUTCDay()
    ];
  return code ?? 'MO';
}

/** Regra de repetição de um preset, derivada do dia escolhido (semana e mês). */
export function ruleForMode(
  mode: RecurrenceMode,
  day: string,
  custom: string | null,
): string | null {
  if (mode === 'none') return null;
  if (mode === 'daily') return 'FREQ=DAILY';
  if (mode === 'weekdays') return WEEKDAYS_RULE;
  if (mode === 'weekly') return `FREQ=WEEKLY;BYDAY=${weekdayCodeOf(day)}`;
  if (mode === 'monthly') {
    const dayOfMonth = Number(day.slice(8, 10));
    return `FREQ=MONTHLY;BYMONTHDAY=${Number.isInteger(dayOfMonth) && dayOfMonth > 0 ? dayOfMonth : 1}`;
  }
  return custom;
}

/** Reverso de `ruleForMode`: qual preset a regra existente representa. */
export function recurrenceModeOf(rule: string | null): RecurrenceMode {
  if (rule === null || rule.length === 0) return 'none';
  if (rule === 'FREQ=DAILY') return 'daily';
  if (rule === WEEKDAYS_RULE) return 'weekdays';
  if (/^FREQ=WEEKLY;BYDAY=[A-Z]{2}$/.test(rule)) return 'weekly';
  if (/^FREQ=MONTHLY;BYMONTHDAY=\d{1,2}$/.test(rule)) return 'monthly';
  return 'custom';
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

function isDayKey(day: string): boolean {
  if (!DAY_KEY.test(day)) return false;
  const [year, month, date] = day.split('-');
  if (year === undefined || month === undefined || date === undefined) return false;
  const instant = Date.UTC(Number(year), Number(month) - 1, Number(date), 12);
  return new Date(instant).getUTCDate() === Number(date);
}

/** Barra do conflito de revisão da tarefa (2.8 e 7.5). */
function TaskConflictBar({
  conflict,
  busy,
  onKeepMine,
  onUseServer,
}: {
  readonly conflict: TaskConflictState;
  readonly busy: boolean;
  readonly onKeepMine: () => void;
  readonly onUseServer: () => void;
}) {
  const t = useT();
  return (
    <section
      role="alert"
      aria-label={t('calendar.tasks.conflict.title')}
      data-current-revision={conflict.currentRevision}
      className="grid gap-3 rounded-lg border border-warning-mid bg-warning-soft p-3 text-warning-ink sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
      <div className="grid min-w-0 gap-2">
        <div className="grid gap-0.5">
          <p className="text-md font-semibold">{t('calendar.tasks.conflict.title')}</p>
          <p className="text-sm text-ink-2">
            {t('calendar.tasks.conflict.description', { time: formatDateTime(conflict.updatedAt) })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={onKeepMine} loading={busy}>
            {t('calendar.tasks.conflict.keepMine')}
          </Button>
          <Button size="sm" variant="secondary" onClick={onUseServer} disabled={busy}>
            {t('calendar.tasks.conflict.useServer')}
          </Button>
        </div>
      </div>
    </section>
  );
}

interface TaskFormProps {
  readonly mode: 'create' | 'edit';
  readonly initial: TaskFormValues;
  readonly pageId: string | null;
  readonly tags: readonly Tag[];
  readonly subtasks: readonly TaskSummary[];
  readonly today: string;
  readonly pending: boolean;
  readonly subtaskPending: boolean;
  readonly onCancel: () => void;
  readonly onSubmit: (values: TaskFormValues) => void;
  readonly onDelete: () => void;
  readonly onAddSubtask: (title: string) => Promise<void>;
  readonly onToggleSubtask: (subtask: TaskSummary) => void;
  readonly onDeleteSubtask: (subtask: TaskSummary) => void;
  readonly onOpenNote: (pageId: string) => void;
  readonly onUnlinkNote: () => void;
}

function TaskForm({
  mode,
  initial,
  pageId,
  tags,
  subtasks,
  today,
  pending,
  subtaskPending,
  onCancel,
  onSubmit,
  onDelete,
  onAddSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onOpenNote,
  onUnlinkNote,
}: TaskFormProps) {
  const t = useT();
  const [title, setTitle] = useState(initial.title);
  const [notes, setNotes] = useState(initial.notes ?? '');
  const [dueMode, setDueMode] = useState<TaskDueMode>(dueModeOf(initial));
  const [date, setDate] = useState(
    initial.dueAt !== null ? dateKeyOf(initial.dueAt) : (initial.dueDate ?? today),
  );
  const [time, setTime] = useState(initial.dueAt !== null ? formatTime(initial.dueAt) : '09:00');
  const [priority, setPriority] = useState<TaskPriority>(initial.priority);
  const [recurrence, setRecurrence] = useState<RecurrenceMode>(recurrenceModeOf(initial.rrule));
  const [estimate, setEstimate] = useState(
    initial.estimateMinutes === null ? '' : String(initial.estimateMinutes),
  );
  const [tagIds, setTagIds] = useState<string[]>([...initial.tagIds]);
  const [reminder, setReminder] = useState(
    initial.reminderOffsetMinutes === null ? 'none' : String(initial.reminderOffsetMinutes),
  );
  const [subtaskDraft, setSubtaskDraft] = useState('');
  const [errors, setErrors] = useState<{
    readonly title?: string;
    readonly date?: string;
    readonly estimate?: string;
  }>({});

  const toggleTag = (id: string) => {
    setTagIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextTitle = title.replace(/\s+/gu, ' ').trim();
    const nextErrors: { title?: string; date?: string; estimate?: string } = {};

    if (nextTitle.length === 0) nextErrors.title = t('calendar.tasks.dialog.titleRequired');

    let dueAt: number | null = null;
    let dueDate: string | null = null;
    if (dueMode === 'day') {
      if (isDayKey(date)) dueDate = date;
      else nextErrors.date = t('calendar.tasks.dialog.dateRequired');
    } else if (dueMode === 'time') {
      const instant = parseLocalDateTime(`${date}T${time}`);
      if (instant === null) nextErrors.date = t('calendar.tasks.dialog.timeInvalid');
      else dueAt = instant;
    }

    let estimateMinutes: number | null = null;
    if (estimate.trim().length > 0) {
      const value = Number(estimate);
      if (Number.isInteger(value) && value >= 1 && value <= 10_080) estimateMinutes = value;
      else nextErrors.estimate = t('calendar.tasks.dialog.estimateRange');
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSubmit({
      title: nextTitle,
      notes: notes.trim().length === 0 ? null : notes,
      dueAt,
      dueDate,
      priority,
      rrule: ruleForMode(recurrence, date, initial.rrule),
      estimateMinutes,
      reminderOffsetMinutes: reminder === 'none' ? null : Number(reminder),
      tagIds,
    });
  };

  const addSubtask = () => {
    const draft = subtaskDraft.replace(/\s+/gu, ' ').trim();
    if (draft.length === 0) return;
    void onAddSubtask(draft).then(
      () => {
        setSubtaskDraft('');
      },
      () => {
        // O aviso já saiu em toast na tela; o texto fica para tentar de novo.
      },
    );
  };

  const checkedSubtasks = subtasks.filter((subtask) => subtask.status === 'done').length;

  return (
    <form
      noValidate
      aria-label={
        mode === 'create'
          ? t('calendar.tasks.dialog.createTitle')
          : t('calendar.tasks.dialog.editTitle')
      }
      onSubmit={submit}
      className="grid gap-4"
    >
      <Field label={t('calendar.tasks.dialog.title')} error={errors.title}>
        <Input
          value={title}
          maxLength={300}
          dir="auto"
          autoFocus
          placeholder={t('calendar.tasks.dialog.titlePlaceholder')}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('calendar.tasks.dialog.when')}>
          <Select
            value={dueMode}
            onChange={(event) => {
              setDueMode(
                event.target.value === 'day'
                  ? 'day'
                  : event.target.value === 'time'
                    ? 'time'
                    : 'none',
              );
            }}
          >
            <option value="none">{t('calendar.tasks.dialog.whenNone')}</option>
            <option value="day">{t('calendar.tasks.dialog.whenDay')}</option>
            <option value="time">{t('calendar.tasks.dialog.whenTime')}</option>
          </Select>
        </Field>
        <Field label={t('calendar.tasks.dialog.priority')}>
          <Select
            value={priority}
            onChange={(event) => {
              const value = event.target.value;
              const next =
                value === 'low'
                  ? 'low'
                  : value === 'medium'
                    ? 'medium'
                    : value === 'high'
                      ? 'high'
                      : 'none';
              setPriority(next);
            }}
          >
            <option value="none">{t(PRIORITY_LABEL_KEY.none)}</option>
            <option value="low">{t(PRIORITY_LABEL_KEY.low)}</option>
            <option value="medium">{t(PRIORITY_LABEL_KEY.medium)}</option>
            <option value="high">{t(PRIORITY_LABEL_KEY.high)}</option>
          </Select>
        </Field>
      </div>

      {dueMode === 'none' ? null : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('calendar.tasks.dialog.date')} error={errors.date}>
            <Input
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
              }}
            />
          </Field>
          {dueMode === 'time' ? (
            <Field label={t('calendar.tasks.dialog.time')}>
              <Input
                type="time"
                value={time}
                onChange={(event) => {
                  setTime(event.target.value);
                }}
              />
            </Field>
          ) : null}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('calendar.tasks.dialog.recurrence')}
          help={t('calendar.tasks.dialog.recurrenceHint')}
        >
          <Select
            value={recurrence}
            onChange={(event) => {
              const value = event.target.value;
              const next =
                value === 'daily'
                  ? 'daily'
                  : value === 'weekdays'
                    ? 'weekdays'
                    : value === 'weekly'
                      ? 'weekly'
                      : value === 'monthly'
                        ? 'monthly'
                        : value === 'custom'
                          ? 'custom'
                          : 'none';
              setRecurrence(next);
            }}
          >
            <option value="none">{t('calendar.tasks.dialog.recurrenceNone')}</option>
            <option value="daily">{t('calendar.tasks.dialog.recurrenceDaily')}</option>
            <option value="weekdays">{t('calendar.tasks.dialog.recurrenceWeekdays')}</option>
            <option value="weekly">{t('calendar.tasks.dialog.recurrenceWeekly')}</option>
            <option value="monthly">{t('calendar.tasks.dialog.recurrenceMonthly')}</option>
            {recurrence === 'custom' ? (
              <option value="custom">{t('calendar.tasks.dialog.recurrenceCustom')}</option>
            ) : null}
          </Select>
        </Field>
        <Field
          label={t('calendar.tasks.dialog.estimate')}
          hint={t('calendar.tasks.dialog.estimateHint')}
          error={errors.estimate}
        >
          <Input
            type="number"
            min={1}
            max={10_080}
            step={1}
            inputMode="numeric"
            value={estimate}
            onChange={(event) => {
              setEstimate(event.target.value);
            }}
          />
        </Field>
      </div>

      {/* Aviso da tarefa (2.11): um offset só, como o contrato guarda (QA-2-07). */}
      <Field
        label={t('calendar.tasks.dialog.reminder')}
        help={t('calendar.tasks.dialog.reminderHint')}
      >
        <Select
          value={reminder}
          onChange={(event) => {
            setReminder(event.target.value);
          }}
        >
          <option value="none">{t('calendar.tasks.dialog.reminderNone')}</option>
          {TASK_REMINDER_PRESETS.map((minutes) => (
            <option key={minutes} value={minutes}>
              {reminderLabel(minutes, t)}
            </option>
          ))}
        </Select>
      </Field>

      <div className="grid gap-2">
        <p className="flex items-baseline justify-between gap-3 text-sm font-medium text-ink">
          <span>{t('calendar.tasks.dialog.tags')}</span>
          {tagIds.length === 0 ? null : (
            <span className="text-xs font-normal text-ink-3">
              {t('calendar.tasks.dialog.tagsSelected', { count: tagIds.length })}
            </span>
          )}
        </p>
        {tags.length === 0 ? (
          <p className="text-sm text-ink-3">{t('calendar.tasks.dialog.tagsEmpty')}</p>
        ) : (
          <div
            role="group"
            aria-label={t('calendar.tasks.dialog.tags')}
            className="flex flex-wrap gap-1.5"
          >
            {tags.map((tag) => {
              const selected = tagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    toggleTag(tag.id);
                  }}
                  className={cn(
                    'inline-flex min-h-8 items-center rounded-sm border px-2 text-sm transition-colors',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action',
                    selected
                      ? 'border-action bg-action-soft font-medium text-action-ink'
                      : 'border-line text-ink-2 hover:border-ink-3 hover:text-ink',
                  )}
                >
                  <bdi>{tag.name}</bdi>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <Field label={t('calendar.tasks.dialog.notes')}>
        <Textarea
          rows={3}
          dir="auto"
          value={notes}
          placeholder={t('calendar.tasks.dialog.notesPlaceholder')}
          onChange={(event) => {
            setNotes(event.target.value);
          }}
        />
      </Field>

      {pageId === null ? null : (
        <section
          aria-label={t('calendar.tasks.dialog.note')}
          className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2"
        >
          <span className="min-w-0 flex-1 text-sm text-ink-2">
            {t('calendar.tasks.dialog.note')}
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              onOpenNote(pageId);
            }}
          >
            {t('calendar.tasks.dialog.openNote')}
          </Button>
          <Button size="sm" variant="ghost" onClick={onUnlinkNote}>
            {t('calendar.tasks.dialog.unlinkNote')}
          </Button>
        </section>
      )}

      {mode === 'create' ? null : (
        <section aria-labelledby="task-subtasks" className="grid gap-2">
          <p className="flex items-baseline justify-between gap-3">
            <span id="task-subtasks" className="text-sm font-medium text-ink">
              {t('calendar.tasks.dialog.subtasks')}
            </span>
            <span className="text-xs text-ink-3">
              {t('calendar.tasks.dialog.subtasksHint', {
                checked: checkedSubtasks,
                total: subtasks.length,
              })}
            </span>
          </p>
          {subtasks.length === 0 ? (
            <p className="text-sm text-ink-3">{t('calendar.tasks.dialog.noSubtasks')}</p>
          ) : (
            <ul className="grid gap-1">
              {subtasks.map((subtask) => (
                <li
                  key={subtask.id}
                  className="flex min-w-0 items-center gap-2 rounded-md px-1 py-1"
                >
                  <Checkbox
                    checked={subtask.status === 'done'}
                    disabled={subtaskPending}
                    aria-label={
                      subtask.status === 'done'
                        ? t('calendar.tasks.item.reopen', { title: subtask.title })
                        : t('calendar.tasks.item.complete', { title: subtask.title })
                    }
                    onCheckedChange={() => {
                      onToggleSubtask(subtask);
                    }}
                  />
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-sm',
                      subtask.status === 'done' && 'text-ink-3 line-through',
                    )}
                  >
                    <bdi>{subtask.title}</bdi>
                  </span>
                  <IconButton
                    label={t('calendar.tasks.dialog.removeSubtask', { title: subtask.title })}
                    size="sm"
                    disabled={subtaskPending}
                    onClick={() => {
                      onDeleteSubtask(subtask);
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <Input
              size="sm"
              maxLength={300}
              value={subtaskDraft}
              aria-label={t('calendar.tasks.dialog.subtaskPlaceholder')}
              placeholder={t('calendar.tasks.dialog.subtaskPlaceholder')}
              onChange={(event) => {
                setSubtaskDraft(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  addSubtask();
                }
              }}
            />
            <Button
              size="sm"
              variant="secondary"
              loading={subtaskPending}
              disabled={subtaskDraft.trim().length === 0}
              onClick={addSubtask}
            >
              {t('calendar.tasks.dialog.addSubtask')}
            </Button>
          </div>
        </section>
      )}

      <DialogFooter>
        {mode === 'create' ? null : (
          <Button variant="ghost" className="text-danger-ink sm:mr-auto" onClick={onDelete}>
            <Trash2 aria-hidden="true" />
            {t('calendar.tasks.dialog.delete')}
          </Button>
        )}
        <Button variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={pending}>
          {t('calendar.tasks.dialog.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function TaskDialog({
  open,
  mode,
  initial,
  pageId,
  tags,
  subtasks,
  today,
  pending,
  subtaskPending,
  conflict,
  conflictBusy,
  onOpenChange,
  onSubmit,
  onDelete,
  onKeepMine,
  onUseServer,
  onAddSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onOpenNote,
  onUnlinkNote,
}: TaskDialogProps) {
  const t = useT();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        closeLabel={t('common.close')}
        className="max-lg:[&_button]:min-h-11"
      >
        <DialogHeader>
          <DialogTitle>
            {mode === 'create'
              ? t('calendar.tasks.dialog.createTitle')
              : t('calendar.tasks.dialog.editTitle')}
          </DialogTitle>
          <DialogDescription>{t('calendar.tasks.dialog.description')}</DialogDescription>
        </DialogHeader>

        {conflict === null ? null : (
          <TaskConflictBar
            conflict={conflict}
            busy={conflictBusy}
            onKeepMine={onKeepMine}
            onUseServer={onUseServer}
          />
        )}

        {initial === null ? (
          <p role="status" className="py-6 text-sm text-ink-3">
            {t('calendar.tasks.loading')}
          </p>
        ) : (
          <TaskForm
            mode={mode}
            initial={initial}
            pageId={pageId}
            tags={tags}
            subtasks={subtasks}
            today={today}
            pending={pending}
            subtaskPending={subtaskPending}
            onCancel={() => {
              onOpenChange(false);
            }}
            onSubmit={onSubmit}
            onDelete={onDelete}
            onAddSubtask={onAddSubtask}
            onToggleSubtask={onToggleSubtask}
            onDeleteSubtask={onDeleteSubtask}
            onOpenNote={onOpenNote}
            onUnlinkNote={onUnlinkNote}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
