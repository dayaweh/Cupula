import { useQuery } from '@tanstack/react-query';
import { listFinanceAccounts } from '../../api/finance.ts';
import { financeKeys } from '../../api/finance-hooks.ts';

export function useGoalFinanceAccounts(enabled: boolean) {
  return useQuery({
    queryKey: financeKeys.accounts(true),
    queryFn: ({ signal }) => listFinanceAccounts(true, signal),
    enabled,
  });
}
