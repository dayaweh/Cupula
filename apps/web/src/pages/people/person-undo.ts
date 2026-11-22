import { listActivity, undoActivity } from '../../api/resources.ts';

export async function undoPersonActivity(
  entityTypes: readonly string[],
  entityId?: string,
): Promise<boolean> {
  const page = await listActivity(undefined, 20);
  const entry = page.items.find(
    (item) =>
      item.undoneAt === null &&
      entityTypes.includes(item.entityType) &&
      (entityId === undefined || item.entityId === entityId),
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}
