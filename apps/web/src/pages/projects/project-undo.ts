import { listActivity, undoActivity } from '../../api/resources.ts';

export async function undoProjectUpdate(projectId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.action === 'update' &&
      item.entityType === 'project' &&
      item.entityId === projectId &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

export async function undoProjectDelete(projectId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'project_delete' && item.entityId === projectId && item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}
