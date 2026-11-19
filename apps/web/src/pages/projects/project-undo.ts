import { listActivity, undoActivity } from '../../api/resources.ts';

/**
 * Desfazer a última mudança de status de um projeto (contrato da fase 6, seções 2.3 e 7.2).
 *
 * O `PATCH /projects/:id` grava uma entrada de atividade com o retrato anterior (I9) e não
 * devolve o id da entrada. A mais recente de `update` daquele projeto ainda não desfeita é o
 * retrato certo; desfazer pelo servidor devolve o status e o `closed_at` de uma vez. Devolve
 * `false` quando a entrada não foi encontrada (por exemplo, outra aba já desfez).
 */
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

/** Desfaz a exclusão mais recente do projeto (retrato de `project_delete`, 2.2). */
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
