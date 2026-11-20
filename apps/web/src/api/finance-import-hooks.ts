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

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function importWriteKeys(): QueryKey[] {
  return [financeKeys.all, agendaKeys.feeds, goalsKeys.all, agendaKeys.activity, agendaKeys.search];
}

export function usePreviewFinanceImport() {
  return useMutation({
    mutationFn: (request: FinanceImportPreviewRequest) => previewFinanceImport(request),
  });
}

export function useCommitFinanceImport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: FinanceImportCommitInput) => commitFinanceImport(input),
    onSuccess: () => invalidate(client, importWriteKeys()),
  });
}

export function useUndoFinanceImport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => undoFinanceImport(id),
    onSuccess: () => invalidate(client, importWriteKeys()),
  });
}
