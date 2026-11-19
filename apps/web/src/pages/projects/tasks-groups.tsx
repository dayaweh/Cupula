import type { ProjectTaskItem } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { FolderKanban, Layers, Palette } from 'lucide-react';
import { Link } from 'react-router';
import { AREA_BY_PALETTE } from './project-format.ts';
import { TasksRow } from './tasks-row.tsx';

/**
 * Grupos da visão "Tarefas" (contrato da fase 6, seções 2.10, 5.3 e 7.6).
 *
 * O servidor ordena por projeto (Avulsas no fim) e, dentro do grupo, pela ordem da tarefa.
 * A tela agrupa os itens contíguos pelo `projectId`, então uma página nova que comece no
 * meio de um projeto continua o mesmo grupo em vez de repetir o cabeçalho. "Avulsas" é a
 * seção sem projeto; ali não há link nem cor.
 */

export interface ProjectTaskGroup {
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly projectPalette: ProjectTaskItem['projectPalette'];
  readonly tasks: readonly ProjectTaskItem[];
}

/** Agrupa na ordem de chegada e deixa "Avulsas" no fim (5.3). */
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
  readonly onToggle: (task: ProjectTaskItem) => void;
}

export function TasksGroups({ groups, now, busyId, highlightedId, onToggle }: TasksGroupsProps) {
  const t = useT();

  return (
    <div className="grid gap-6">
      {groups.map((group) => {
        const headingId = `projetos-tarefas-${group.projectId ?? 'avulsas'}`;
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
              {group.tasks.map((task) => (
                <TasksRow
                  key={task.id}
                  task={task}
                  now={now}
                  busy={busyId === task.id}
                  highlighted={highlightedId === task.id}
                  onToggle={onToggle}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
