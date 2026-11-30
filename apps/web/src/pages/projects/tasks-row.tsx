import type { ProjectTaskItem } from '@cupula/contracts';
import { formatDayLabel, formatTime } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  cn,
} from '@cupula/ui';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  CalendarDays,
  MoreHorizontal,
  Repeat,
} from 'lucide-react';
import { Link } from 'react-router';
import { formatProjectDay, priorityLabel } from './project-format.ts';
import type { TaskMoveAction } from './tasks-move.ts';

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

const PRIORITY_TONE = {
  none: 'neutral',
  low: 'info',
  medium: 'warning',
  high: 'danger',
} as const;

function dayNoon(day: string): number {
  const match = DAY_KEY.exec(day);
  if (match === null) return Date.now();
  const [, year, month, date] = match;
  return Date.UTC(Number(year), Number(month) - 1, Number(date), 12);
}

function dueLabel(task: ProjectTaskItem): string | null {
  if (task.dueAt !== null) {
    return `${formatDayLabel(task.dueAt)}, ${formatTime(task.dueAt)}`;
  }
  if (task.dueDate !== null) return formatProjectDay(task.dueDate);
  return null;
}

function isOverdue(task: ProjectTaskItem, now: number): boolean {
  if (task.status !== 'open') return false;
  if (task.dueAt !== null) return task.dueAt < now;
  if (task.dueDate !== null) return dayNoon(task.dueDate) + 12 * 60 * 60 * 1_000 < now;
  return false;
}

export interface TasksRowProps {
  readonly task: ProjectTaskItem;
  readonly now: number;
  readonly busy: boolean;
  readonly highlighted: boolean;
  readonly focused: boolean;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  readonly onToggle: (task: ProjectTaskItem) => void;
  readonly onMove: (task: ProjectTaskItem, action: TaskMoveAction) => void;
}

export function TasksRow({
  task,
  now,
  busy,
  highlighted,
  focused,
  canMoveUp,
  canMoveDown,
  onToggle,
  onMove,
}: TasksRowProps) {
  const t = useT();
  const done = task.status === 'done';
  const overdue = isOverdue(task, now);
  const due = dueLabel(task);
  const title = (
    <>
      <bdi>{task.title}</bdi>
    </>
  );

  return (
    <li
      id={`projetos-tarefa-${task.id}`}
      aria-label={task.title}
      data-highlight={highlighted ? 'true' : undefined}
      data-done={done ? 'true' : undefined}
      data-overdue={overdue ? 'true' : undefined}
      className={cn(
        'flex min-w-0 items-start gap-2 rounded-lg border border-line bg-surface px-2.5 py-2',
        'transition-[border-color,background-color] duration-(--dur-1) ease-soft',
        'hover:border-line-strong hover:bg-surface-2',
        highlighted && 'border-action ring-2 ring-action/30',
        done && 'opacity-75',
      )}
    >
      <span className="grid size-8 shrink-0 place-items-center max-lg:size-11">
        <Checkbox
          checked={done}
          disabled={busy}
          aria-label={
            done
              ? t('projetos.tasksPage.reopen', { title: task.title })
              : t('projetos.tasksPage.complete', { title: task.title })
          }
          onCheckedChange={() => {
            onToggle(task);
          }}
        />
      </span>

      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {task.projectId === null ? (
            <span
              className={cn(
                'min-w-0 max-w-full truncate text-md font-medium text-ink',
                done && 'text-ink-3 line-through',
              )}
            >
              {title}
            </span>
          ) : (
            <Link
              to={`/projetos/${task.projectId}?tarefa=${task.id}`}
              className={cn(
                'min-w-0 max-w-full truncate rounded-sm text-md font-medium text-ink underline-offset-4 hover:underline',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action',
                done && 'text-ink-3 line-through',
              )}
            >
              {title}
            </Link>
          )}
          {task.priority === 'none' ? null : (
            <Badge tone={PRIORITY_TONE[task.priority]} size="sm">
              {priorityLabel(t, task.priority)}
            </Badge>
          )}
          {focused ? (
            <Badge tone="action" size="sm">
              {t('focus.badge')}
            </Badge>
          ) : null}
          {overdue ? (
            <Badge tone="danger" size="sm">
              {t('projetos.tasksPage.overdue')}
            </Badge>
          ) : null}
          {done ? (
            <Badge tone="success" size="sm">
              {t('projetos.tasksPage.done')}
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
          {task.rrule === null ? null : (
            <span className="inline-flex items-center gap-1">
              <Repeat aria-hidden="true" className="size-3.5" />
              <bdi>{t('projetos.tasksPage.recurring')}</bdi>
            </span>
          )}
        </div>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            label={t('projetos.tasksPage.taskMenu', { title: task.title })}
            size="sm"
            className="max-sm:min-h-11 max-sm:min-w-11"
          >
            <MoreHorizontal aria-hidden="true" />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            disabled={!canMoveUp}
            onSelect={() => {
              onMove(task, 'up');
            }}
          >
            <ArrowUp aria-hidden="true" />
            {t('projetos.tasksPage.moveUp', { title: task.title })}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!canMoveDown}
            onSelect={() => {
              onMove(task, 'down');
            }}
          >
            <ArrowDown aria-hidden="true" />
            {t('projetos.tasksPage.moveDown', { title: task.title })}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!canMoveUp}
            onSelect={() => {
              onMove(task, 'top');
            }}
          >
            <ArrowUpToLine aria-hidden="true" />
            {t('projetos.tasksPage.moveTop', { title: task.title })}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!canMoveDown}
            onSelect={() => {
              onMove(task, 'bottom');
            }}
          >
            <ArrowDownToLine aria-hidden="true" />
            {t('projetos.tasksPage.moveBottom', { title: task.title })}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
