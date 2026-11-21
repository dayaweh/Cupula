import { listActivity, undoActivity } from '../../api/resources.ts';

export async function undoTaskMove(taskId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) => item.entityType === 'task_move' && item.entityId === taskId && item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}
