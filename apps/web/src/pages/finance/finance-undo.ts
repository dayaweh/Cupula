import { listActivity, undoActivity } from '../../api/resources.ts';

/**
 * Desfazer a exclusão de um lançamento pelo histórico de atividades (contrato da fase 5,
 * I8 e 7.2).
 *
 * O `DELETE /finance/transactions/:id` é exclusão lógica e não devolve o id da atividade. A
 * entrada do log é a mais recente de `delete` de `finance_transaction_edit` ainda não desfeita,
 * daquele lançamento **ou do grupo de parcelas** (apagar "esta e as próximas" registra o
 * grupo). Desfazer pelo servidor devolve as linhas e os anexos de uma vez, em vez de uma
 * segunda gravação que perderia histórico. O tipo é o do retrato que o serviço grava em toda
 * escrita de lançamento (`finance-transactions.ts`), não o nome da entidade (QA-5-01).
 */
export async function undoFinanceTransactionDeletion(
  transactionId: string,
  installmentGroupId: string | null,
): Promise<boolean> {
  const page = await listActivity(undefined, 30);
  const entry = page.items.find(
    (item) =>
      item.action === 'delete' &&
      item.entityType === 'finance_transaction_edit' &&
      item.undoneAt === null &&
      (item.entityId === transactionId ||
        (installmentGroupId !== null && item.entityId === installmentGroupId)),
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}
