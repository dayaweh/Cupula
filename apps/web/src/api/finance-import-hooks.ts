import type { FinanceImportCommitInput } from '@cupula/contracts';
import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import { commitFinanceImport, previewFinanceImport, undoFinanceImport } from './finance-import.ts';
import type { FinanceImportPreviewRequest } from './finance-import.ts';
import { financeKeys } from './finance-hooks.ts';
import { goalsKeys } from './goals-hooks.ts';

/**
 * Hooks da importação de extrato (contrato da fase 5, seções 2.9, 5 e I8).
 *
 * A prévia é leitura pura: não invalida nada e não fica em cache — o token vale 15 minutos no
 * servidor, e a tela guarda as linhas em estado local até confirmar. O `commit` e o desfazer
 * são escritas de lançamento em lote e refazem `['finance']`, `['agenda']` e `['goals']`, como
 * qualquer escrita de finanças.
 */

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function importWriteKeys(): QueryKey[] {
  return [financeKeys.all, agendaKeys.feeds, goalsKeys.all, agendaKeys.activity, agendaKeys.search];
}

/** `POST /finance/imports/preview`: multipart, sem cache e sem invalidar a tela. */
export function usePreviewFinanceImport() {
  return useMutation({
    mutationFn: (request: FinanceImportPreviewRequest) => previewFinanceImport(request),
  });
}

/** `POST /finance/imports/commit`: grava o lote e refaz saldos, agenda e metas (2.9 e I8). */
export function useCommitFinanceImport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: FinanceImportCommitInput) => commitFinanceImport(input),
    onSuccess: () => invalidate(client, importWriteKeys()),
  });
}

/** `DELETE /finance/imports/:id`: desfaz o lote inteiro (2.9). */
export function useUndoFinanceImport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => undoFinanceImport(id),
    onSuccess: () => invalidate(client, importWriteKeys()),
  });
}
