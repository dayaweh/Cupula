import type { ProjectTaskItem } from '@cupula/contracts';

export type TaskMoveAction = 'up' | 'down' | 'top' | 'bottom';

export function siblingKey(task: ProjectTaskItem): string {
  return `${task.parentId ?? ''}:${task.milestoneId ?? ''}`;
}

export function siblingsOf(
  items: readonly ProjectTaskItem[],
  task: ProjectTaskItem,
): ProjectTaskItem[] {
  const key = siblingKey(task);
  return items.filter((item) => siblingKey(item) === key);
}

export function beforeIdForMove(
  tasks: readonly { readonly id: string }[],
  index: number,
  action: TaskMoveAction,
): string | null {
  switch (action) {
    case 'up':
      return tasks[index - 1]?.id ?? null;
    case 'down':
      return tasks[index + 2]?.id ?? null;
    case 'top':
      return tasks[0]?.id ?? null;
    case 'bottom':
      return null;
  }
}
