import { listActivity, undoActivity } from '../../api/resources.ts';

export async function undoGoalDeletion(goalId: string): Promise<boolean> {
  const page = await listActivity(undefined, 30);
  const entry = page.items.find(
    (item) =>
      item.action === 'delete' &&
      (item.entityType === 'goal_delete' || item.entityType === 'goal') &&
      item.entityId === goalId &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}
