import type { ProjectTaskItem } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { FolderKanban, Layers, Palette } from 'lucide-react';
import { Link } from 'react-router';
import { AREA_BY_PALETTE } from './project-format.ts';
import { siblingKey, type TaskMoveAction } from './tasks-move.ts';
import { TasksRow } from './tasks-row.tsx';

export interface ProjectTaskGroup {
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly projectPalette: ProjectTaskItem['projectPalette'];
  readonly tasks: readonly ProjectTaskItem[];
}

export function groupProjectTasks(items: readonly ProjectTaskItem[]): ProjectTaskGroup[] {
  const groups = new Map<string | null, ProjectTaskGroup>();
  for (const item of items) {
    const existing = groups.get(item.projectId);
    if (existing === undefined) {
      groups.set(item.projectId, {
        projectId: item.projectId,
        projectName: item.projectName,
        projectPalette: item.projectPalette,
        tasks: [item],
      });
      continue;
    }
    groups.set(item.projectId, { ...existing, tasks: [...existing.tasks, item] });
  }
  const ordered = [...groups.values()];
  return ordered
    .filter((group) => group.projectId !== null)
    .concat(ordered.filter((group) => group.projectId === null));
}

export interface TasksGroupsProps {
  readonly groups: readonly ProjectTaskGroup[];
  readonly now: number;
  readonly busyId: string | null;
  readonly highlightedId: string | null;
  readonly focusIds: ReadonlySet<string>;
  readonly onToggle: (task: ProjectTaskItem) => void;
  readonly onMove: (task: ProjectTaskItem, action: TaskMoveAction) => void;
}

export function TasksGroups({
  groups,
  now,
  busyId,
  highlightedId,
  focusIds,
  onToggle,
  onMove,
}: TasksGroupsProps) {
  const t = useT();

  return (
    <div className="grid gap-6">
      {groups.map((group) => {
        const headingId = `projetos-tarefas-${group.projectId ?? 'avulsas'}`;
        const siblingCounts = new Map<string, number>();
        const siblingIndexes = new Map<string, number>();
        for (const task of group.tasks) {
          const key = siblingKey(task);
          siblingIndexes.set(task.id, siblingCounts.get(key) ?? 0);
          siblingCounts.set(key, (siblingCounts.get(key) ?? 0) + 1);
        }
        return (
          <section
            key={group.projectId ?? 'avulsas'}
            aria-labelledby={headingId}
            data-area={
              group.projectPalette === null ? undefined : AREA_BY_PALETTE[group.projectPalette]
            }
            className="grid min-w-0 gap-2"
          >
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h2
                id={headingId}
                className="flex min-w-0 items-center gap-2 font-display text-xl leading-snug font-medium text-ink"
              >
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep"
                >
                  {group.projectId === null ? (
                    <Layers className="size-4" />
                  ) : (
                    <FolderKanban className="size-4" />
                  )}
                </span>
                {group.projectId === null ? (
                  <span>{t('projetos.tasksPage.avulsas')}</span>
                ) : (
                  <Link
                    to={`/projetos/${group.projectId}`}
                    className="min-w-0 truncate underline-offset-4 hover:underline"
                  >
                    <bdi>{group.projectName}</bdi>
                  </Link>
                )}
              </h2>
              <p className="inline-flex items-center gap-1 text-sm text-ink-3">
                {group.projectPalette === null ? null : (
                  <Palette aria-hidden="true" className="size-3.5" />
                )}
                {t('projetos.tasksPage.groupCount', { count: group.tasks.length })}
              </p>
            </div>

            <ul role="list" className="grid gap-2">
              {group.tasks.map((task) => {
                const key = siblingKey(task);
                const siblingIndex = siblingIndexes.get(task.id) ?? 0;
                const siblingCount = siblingCounts.get(key) ?? 1;
                return (
                  <TasksRow
                    key={task.id}
                    task={task}
                    now={now}
                    busy={busyId === task.id}
                    highlighted={highlightedId === task.id}
                    focused={focusIds.has(task.id)}
                    canMoveUp={siblingIndex > 0}
                    canMoveDown={siblingIndex < siblingCount - 1}
                    onToggle={onToggle}
                    onMove={onMove}
                  />
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
