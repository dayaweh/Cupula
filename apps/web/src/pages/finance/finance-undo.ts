import { listActivity, undoActivity } from '../../api/resources.ts';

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
