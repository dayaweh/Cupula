import { listActivity, undoActivity } from '../../api/resources.ts';

/**
 * Desfazer a exclusão de uma meta pelo histórico de atividades (contrato da fase 4, 3.4 e 7.1).
 *
 * O `DELETE /goals/:id` é exclusão lógica e não devolve o id da atividade; a entrada do log é
 * a mais recente de `delete` daquela meta ainda não desfeita. Desfazer pelo servidor devolve a
 * meta inteira — marcos e registros incluídos —, em vez de uma segunda gravação que perderia
 * o histórico. Devolve `false` quando a entrada não foi encontrada.
 */
export async function undoGoalDeletion(goalId: string): Promise<boolean> {
  const page = await listActivity(undefined, 30);
  const entry = page.items.find(
    (item) =>
      item.action === 'delete' &&
      item.entityType === 'goal' &&
      item.entityId === goalId &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}
