import type { RoutineDayStatus, TaskSummary } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Card, CardHeader, CardTitle, Checkbox, cn, useToast } from '@cupula/ui';
import { ListChecks, SquareCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  useCheckRoutineStep,
  useCompleteTask,
  useReopenTask,
  useRoutineDay,
  useTodayTasks,
} from '../../api/agenda-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { PRIORITY_LABEL_KEY, PRIORITY_TONE, taskDueLabel } from '../calendar/task-item.tsx';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { todayClock, useUserTimeZone } from './today-agenda.tsx';

/*
 * "Tarefas e rotinas do dia" da Tela Inicial (contrato da fase 2, seções 2.4, 2.5, 7.2 e 7.8).
 *
 * O bloco mostra as tarefas de hoje **e** as atrasadas juntas, como a 7.8 pede: o que ficou
 * para trás não desaparece da Início. A consulta é `GET /tasks/today`, que já devolve os dois
 * blocos numa chamada; a tarefa atrasada não é duplicada em "Hoje" (2.4).
 *
 * As rotinas vêm de `GET /routines/today`, que traz o estado de cada passo no dia, então a
 * marcação acontece aqui mesmo — sem abrir a tela de rotinas. Cada escrita invalida o dia, a
 * grade e a agenda da Início pelos hooks (`agenda-hooks.ts`), sem invalidação global (5.7).
 *
 * `aria-live` anuncia a conclusão e a marcação: quem usa leitor de tela ouve o resultado da
 * ação, que a lista recarregada não conta sozinha (7.6).
 */

/** Destino da tarefa na aba de tarefas (2.14): a tela de lá lê `?tarefa=`. */
export function taskDestination(task: TaskSummary): string {
  return `/calendario/tarefas?tarefa=${encodeURIComponent(task.id)}`;
}

/** Destino da rotina com o dia aberto (2.14). */
export function routineDestination(routineId: string, day: string): string {
  return `/calendario/rotinas?rotina=${encodeURIComponent(routineId)}&dia=${day}`;
}

function TaskRow({
  task,
  busy,
  overdue,
  onToggle,
  onOpen,
}: {
  readonly task: TaskSummary;
  readonly busy: boolean;
  readonly overdue: boolean;
  readonly onToggle: (task: TaskSummary) => void;
  readonly onOpen: (task: TaskSummary) => void;
}) {
  const t = useT();
  const due = taskDueLabel(task, t);
  const done = task.status === 'done';

  return (
    <li className="min-w-0">
      <div
        data-priority={task.priority}
        data-overdue={overdue ? 'true' : undefined}
        data-done={done ? 'true' : undefined}
        className="flex min-w-0 items-start gap-2 rounded-lg border border-line bg-surface px-2.5 py-2"
      >
        <span className="grid size-8 shrink-0 place-items-center max-lg:size-11">
          <Checkbox
            checked={done}
            disabled={busy}
            aria-label={
              done
                ? t('home.agenda.tasks.reopen', { title: task.title })
                : t('home.agenda.tasks.complete', { title: task.title })
            }
            onCheckedChange={() => {
              onToggle(task);
            }}
          />
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <button
              type="button"
              onClick={() => {
                onOpen(task);
              }}
              className={cn(
                'min-w-0 max-w-full truncate rounded-sm text-left text-md font-medium text-ink',
                'hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action',
                done && 'text-ink-3 line-through',
              )}
            >
              <bdi>{task.title}</bdi>
            </button>
            {task.priority === 'none' ? null : (
              <Badge tone={PRIORITY_TONE[task.priority]} size="sm">
                {t(PRIORITY_LABEL_KEY[task.priority])}
              </Badge>
            )}
            {overdue ? (
              <Badge tone="warning" size="sm">
                {t('home.agenda.tasks.overdueBadge')}
              </Badge>
            ) : null}
          </div>
          {due === null ? null : <p className="text-sm text-ink-3">{due}</p>}
        </div>
      </div>
    </li>
  );
}

function RoutineRow({
  routine,
  busy,
  onOpen,
  onCheck,
}: {
  readonly routine: RoutineDayStatus;
  readonly busy: boolean;
  readonly onOpen: (routine: RoutineDayStatus) => void;
  readonly onCheck: (routine: RoutineDayStatus, stepId: string, checked: boolean) => void;
}) {
  const t = useT();
  return (
    <li className="min-w-0">
      <div className="grid gap-2 rounded-lg border border-line bg-surface px-2.5 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {routine.icon === null ? (
            <ListChecks aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
          ) : (
            <bdi className="shrink-0">{routine.icon}</bdi>
          )}
          <button
            type="button"
            onClick={() => {
              onOpen(routine);
            }}
            className="min-w-0 max-w-full truncate rounded-sm text-left text-md font-medium text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <bdi>{routine.title}</bdi>
          </button>
          <span className="shrink-0 text-sm text-ink-3">
            {t('home.agenda.tasks.steps', {
              count: routine.total,
              checked: routine.checked,
            })}
          </span>
        </div>
        {routine.steps.length === 0 ? null : (
          <ul className="grid gap-1 pl-1">
            {routine.steps.map((step) => (
              <li key={step.stepId} className="flex min-w-0 items-center gap-2">
                <Checkbox
                  size="sm"
                  checked={step.checked}
                  disabled={busy}
                  aria-label={t('home.agenda.tasks.stepLabel', { title: step.title })}
                  onCheckedChange={(checked) => {
                    onCheck(routine, step.stepId, checked === true);
                  }}
                />
                <span
                  className={cn(
                    'min-w-0 truncate text-md text-ink-2',
                    step.checked && 'text-ink-3 line-through',
                  )}
                >
                  <bdi>{step.title}</bdi>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

/** "Tarefas e rotinas do dia": marcar de dentro da Início, sem abrir outra área. */
export function TodayTasks() {
  const t = useT();
  const navigate = useNavigate();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const timeZone = useUserTimeZone();
  const [now] = useState(() => Date.now());
  const clock = useMemo(() => todayClock(now, timeZone), [now, timeZone]);
  const today = useTodayTasks(clock.day);
  const routines = useRoutineDay(clock.day);
  const complete = useCompleteTask();
  const reopen = useReopenTask();
  const checkStep = useCheckRoutineStep();
  const [announcement, setAnnouncement] = useState('');

  const todayTasks = today.data?.today ?? [];
  const overdueTasks = today.data?.overdue ?? [];
  const routineItems = routines.data?.items ?? [];
  const busy = complete.isPending || reopen.isPending || checkStep.isPending;

  /** A mesma caixa conclui e reabre: a tarefa já feita não pode ser "concluída" de novo (4.4). */
  const toggleTask = (task: TaskSummary) => {
    const input = { baseRevision: task.revision };
    if (task.status === 'done') {
      reopen.mutate(
        { id: task.id, input },
        {
          onSuccess: () => {
            setAnnouncement(t('home.agenda.tasks.reopened', { title: task.title }));
          },
          onError: (error) => {
            notifyError(error, t('home.agenda.tasks.failed'));
          },
        },
      );
      return;
    }
    complete.mutate(
      { id: task.id, input },
      {
        onSuccess: () => {
          setAnnouncement(t('home.agenda.tasks.done', { title: task.title }));
          toast({ tone: 'success', title: t('home.agenda.tasks.doneToast') });
        },
        onError: (error) => {
          notifyError(error, t('home.agenda.tasks.failed'));
        },
      },
    );
  };

  const toggleStep = (routine: RoutineDayStatus, stepId: string, checked: boolean) => {
    checkStep.mutate(
      { id: routine.routineId, input: { stepId, day: routine.day, checked } },
      {
        onSuccess: () => {
          setAnnouncement(t('home.agenda.tasks.stepDone', { title: routine.title }));
        },
        onError: (error) => {
          notifyError(error, t('home.agenda.tasks.stepFailed'));
        },
      },
    );
  };

  const empty =
    today.isSuccess &&
    routines.isSuccess &&
    todayTasks.length === 0 &&
    overdueTasks.length === 0 &&
    routineItems.length === 0;

  return (
    <Card padding="lg" role="region" aria-labelledby="inicio-tarefas-titulo">
      <CardHeader>
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
          <SquareCheck aria-hidden="true" className="size-5" />
        </span>
        <CardTitle id="inicio-tarefas-titulo">{t('home.agenda.tasks.title')}</CardTitle>
      </CardHeader>

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {today.isPending ? (
        <LoadingRows label={t('home.agenda.tasks.loading')} />
      ) : today.isError ? (
        <LoadError
          size="sm"
          title={t('home.agenda.tasks.errorTitle')}
          error={today.error}
          onRetry={() => {
            void today.refetch();
          }}
        />
      ) : empty ? (
        <p className="text-md text-pretty text-ink-2">
          <span className="block font-medium text-ink">{t('home.agenda.tasks.emptyTitle')}</span>{' '}
          {t('home.agenda.tasks.emptyDescription')}
        </p>
      ) : (
        <div className="grid gap-5">
          {todayTasks.length === 0 ? null : (
            <section aria-label={t('home.agenda.tasks.today')} className="grid gap-2">
              <h3 className="text-sm font-semibold text-ink-2">{t('home.agenda.tasks.today')}</h3>
              <ul className="grid gap-1.5">
                {todayTasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    busy={busy}
                    overdue={false}
                    onToggle={toggleTask}
                    onOpen={(item) => {
                      void navigate(taskDestination(item));
                    }}
                  />
                ))}
              </ul>
            </section>
          )}

          {overdueTasks.length === 0 ? null : (
            <section aria-label={t('home.agenda.tasks.overdue')} className="grid gap-2">
              <h3 className="text-sm font-semibold text-ink-2">{t('home.agenda.tasks.overdue')}</h3>
              <ul className="grid gap-1.5">
                {overdueTasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    busy={busy}
                    overdue
                    onToggle={toggleTask}
                    onOpen={(item) => {
                      void navigate(taskDestination(item));
                    }}
                  />
                ))}
              </ul>
            </section>
          )}

          {routines.isError ? (
            <LoadError
              size="sm"
              title={t('home.agenda.tasks.routinesErrorTitle')}
              error={routines.error}
              onRetry={() => {
                void routines.refetch();
              }}
            />
          ) : routineItems.length === 0 ? null : (
            <section aria-label={t('home.agenda.tasks.routines')} className="grid gap-2">
              <h3 className="text-sm font-semibold text-ink-2">
                {t('home.agenda.tasks.routines')}
              </h3>
              <ul className="grid gap-1.5">
                {routineItems.map((routine) => (
                  <RoutineRow
                    key={routine.routineId}
                    routine={routine}
                    busy={busy}
                    onOpen={(item) => {
                      void navigate(routineDestination(item.routineId, clock.day));
                    }}
                    onCheck={toggleStep}
                  />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Card>
  );
}
