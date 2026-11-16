import type { TaskDetail, TaskPriority, TaskSummary } from '@cupula/contracts';
import { formatDayLabel, formatTime, zonedParts, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  cn,
} from '@cupula/ui';
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Clock,
  MoreHorizontal,
  NotebookPen,
  Repeat,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router';
import { useTask } from '../../api/agenda-hooks.ts';

/**
 * Linha de uma tarefa nas quatro listas (contrato da fase 2, seções 2.4, 2.8, 2.13 e
 * 7.2–7.7).
 *
 * A prioridade nunca é só cor: cada badge leva o nome da prioridade ao lado do token de
 * cor, então quem não distingue os matizes continua lendo "Alta", "Média" ou "Baixa"
 * (7.4). O título é o próprio botão que abre o formulário, a caixa de marcar conclui ou
 * reabre, e o menu dá o caminho de teclado para mover e excluir — arrastar nunca é o
 * único caminho (7.6).
 *
 * Tags e subtarefas só existem no detalhe da tarefa (o resumo das listas não as traz).
 * O detalhe chega por item, uma consulta curta que o React Query compartilha e mantém em
 * cache; o contrato não tem rota de detalhe em lote e inventar uma seria contrato novo.
 */

/** Rótulo de cada prioridade — sempre visível junto da cor. */
export const PRIORITY_LABEL_KEY = {
  none: 'calendar.tasks.priority.none',
  low: 'calendar.tasks.priority.low',
  medium: 'calendar.tasks.priority.medium',
  high: 'calendar.tasks.priority.high',
} as const;

/** Cor da prioridade nos tokens do design system (nunca `#RRGGBB`, 2.3). */
export const PRIORITY_TONE = {
  none: 'neutral',
  low: 'info',
  medium: 'warning',
  high: 'danger',
} as const;

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Meio-dia UTC do dia `AAAA-MM-DD`: formatar em São Paulo nunca cai no dia anterior. */
export function dayNoon(day: string): number {
  const match = DAY_KEY.exec(day);
  if (match === null) return Date.now();
  const [, year, month, date] = match;
  return Date.UTC(Number(year), Number(month) - 1, Number(date), 12);
}

/** O dia de hoje (`AAAA-MM-DD`) no fuso do app, para comparar prazos sem hora. */
export function todayKey(now: number): string {
  const { year, month, day } = zonedParts(now);
  const yearText = String(year).padStart(4, '0');
  const monthText = String(month).padStart(2, '0');
  const dayText = String(day).padStart(2, '0');
  return `${yearText}-${monthText}-${dayText}`;
}

/** Prazo escrito para a pessoa: `hoje, 18:00` ou `sexta-feira`. */
export function taskDueLabel(task: TaskSummary, t: Translate): string | null {
  if (task.dueAt !== null) {
    return t('calendar.tasks.item.dueAt', {
      day: formatDayLabel(task.dueAt),
      time: formatTime(task.dueAt),
    });
  }
  if (task.dueDate !== null) return formatDayLabel(dayNoon(task.dueDate));
  return null;
}

/** Atrasada é prazo anterior a agora — a lista do servidor já filtra, o item só pinta. */
export function isTaskOverdue(task: TaskSummary, now: number): boolean {
  if (task.status === 'done') return false;
  if (task.dueAt !== null) return task.dueAt < now;
  if (task.dueDate !== null) return task.dueDate < todayKey(now);
  return false;
}

export interface TaskItemProps {
  readonly task: TaskSummary;
  /** Nomes das tags por id (`GET /tags`), para o badge não mostrar id. */
  readonly tagNames: ReadonlyMap<string, string>;
  readonly now: number;
  readonly busy: boolean;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  readonly onToggle: (task: TaskSummary) => void;
  readonly onEdit: (task: TaskSummary) => void;
  readonly onDelete: (task: TaskSummary) => void;
  readonly onMoveUp: (task: TaskSummary) => void;
  readonly onMoveDown: (task: TaskSummary) => void;
}

/** Até três tags no item; o resto vira "+N" para a linha não estourar em 360 px (7.7). */
const VISIBLE_TAGS = 3;

export function TaskItem({
  task,
  tagNames,
  now,
  busy,
  canMoveUp,
  canMoveDown,
  onToggle,
  onEdit,
  onDelete,
  onMoveUp,
  onMoveDown,
}: TaskItemProps) {
  const t = useT();
  const detail: TaskDetail | undefined = useTask(task.id).data;
  const done = task.status === 'done';
  const overdue = isTaskOverdue(task, now);
  const due = taskDueLabel(task, t);
  const tagIds = detail?.tagIds ?? [];
  const tags = tagIds
    .map((id) => tagNames.get(id))
    .filter((name): name is string => name !== undefined);
  const hiddenTags = Math.max(0, tags.length - VISIBLE_TAGS);
  const subtasks = detail?.subtasks ?? [];
  const checkedSubtasks = subtasks.filter((subtask) => subtask.status === 'done').length;

  return (
    <li className="min-w-0">
      <div
        data-priority={task.priority}
        data-overdue={overdue ? 'true' : undefined}
        data-done={done ? 'true' : undefined}
        className={cn(
          'flex min-w-0 items-start gap-2 rounded-lg border border-line bg-surface px-2.5 py-2',
          'transition-[border-color,background-color] duration-(--dur-1) ease-soft',
          'hover:border-line-strong hover:bg-surface-2',
          done && 'opacity-75',
        )}
      >
        <span className="grid size-8 shrink-0 place-items-center max-lg:size-11">
          <Checkbox
            checked={done}
            disabled={busy}
            aria-label={
              done
                ? t('calendar.tasks.item.reopen', { title: task.title })
                : t('calendar.tasks.item.complete', { title: task.title })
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
                onEdit(task);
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
              <Badge tone={PRIORITY_TONE[task.priority]} size="sm" data-priority={task.priority}>
                {t(PRIORITY_LABEL_KEY[task.priority])}
              </Badge>
            )}
            {overdue ? (
              <Badge tone="danger" size="sm">
                {t('calendar.tasks.item.overdue')}
              </Badge>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
            {due === null ? null : (
              <span
                className={cn(
                  'inline-flex items-center gap-1',
                  overdue && 'font-medium text-danger-ink',
                )}
              >
                <CalendarDays aria-hidden="true" className="size-3.5" />
                <bdi>{due}</bdi>
              </span>
            )}
            {task.estimateMinutes === null ? null : (
              <span className="inline-flex items-center gap-1">
                <Clock aria-hidden="true" className="size-3.5" />
                <bdi>{t('calendar.tasks.item.estimate', { count: task.estimateMinutes })}</bdi>
              </span>
            )}
            {task.rrule === null ? null : (
              <span className="inline-flex items-center gap-1">
                <Repeat aria-hidden="true" className="size-3.5" />
                <bdi>{t('calendar.tasks.item.repeats')}</bdi>
              </span>
            )}
            {subtasks.length === 0 ? null : (
              <span className="inline-flex items-center gap-1">
                <bdi>
                  {t('calendar.tasks.item.subtasks', {
                    checked: checkedSubtasks,
                    count: subtasks.length,
                  })}
                </bdi>
              </span>
            )}
            {tags.slice(0, VISIBLE_TAGS).map((name) => (
              <Badge key={name} tone="outline" size="sm">
                <bdi>{name}</bdi>
              </Badge>
            ))}
            {hiddenTags === 0 ? null : (
              <Badge tone="neutral" size="sm">
                +{hiddenTags}
              </Badge>
            )}
          </div>

          {task.pageId === null ? null : (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="h-auto justify-self-start px-0 text-action-ink hover:bg-transparent"
              iconStart={<NotebookPen aria-hidden="true" />}
            >
              <Link to={`/anotacoes/${task.pageId}`}>{t('calendar.tasks.item.openNote')}</Link>
            </Button>
          )}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              label={t('calendar.tasks.item.menu', { title: task.title })}
              size="sm"
              disabled={busy}
              className="max-lg:size-11"
            >
              <MoreHorizontal aria-hidden="true" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {done ? (
              <DropdownMenuItem
                onSelect={() => {
                  onToggle(task);
                }}
              >
                <RotateCcw aria-hidden="true" />
                {t('calendar.tasks.item.reopenAction')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              onSelect={() => {
                onEdit(task);
              }}
            >
              {t('calendar.tasks.item.edit')}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!canMoveUp}
              onSelect={() => {
                onMoveUp(task);
              }}
            >
              <ArrowUp aria-hidden="true" />
              {t('calendar.tasks.item.moveUp')}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!canMoveDown}
              onSelect={() => {
                onMoveDown(task);
              }}
            >
              <ArrowDown aria-hidden="true" />
              {t('calendar.tasks.item.moveDown')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              tone="danger"
              onSelect={() => {
                onDelete(task);
              }}
            >
              <Trash2 aria-hidden="true" />
              {t('calendar.tasks.item.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}

/** Tipos de prioridade na ordem em que aparecem nos seletores. */
export const PRIORITIES: readonly TaskPriority[] = ['none', 'low', 'medium', 'high'];
