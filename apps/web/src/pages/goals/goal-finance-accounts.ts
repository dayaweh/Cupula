import { useQuery } from '@tanstack/react-query';
import { listFinanceAccounts } from '../../api/finance.ts';
import { financeKeys } from '../../api/finance-hooks.ts';

/**
 * Contas de Finanças para a meta financeira (contrato da fase 5, 2.7 e I3).
 *
 * O seletor do formulário oferece as contas **não arquivadas** (sem cartão) e o detalhe lista
 * as ligadas, inclusive a arquivada, que é justamente o que dispara o aviso. A consulta usa a
 * chave e o cliente oficiais de Finanças, então qualquer escrita de conta ou lançamento
 * invalida `['finance', 'accounts', …]` e a meta relê o saldo.
 *
 * Fica aqui, e não em `finance-hooks.ts`, porque aquele módulo não aceita `enabled`: um
 * `useFinanceAccounts(true)` no detalhe faria toda meta manual buscar contas sem precisar.
 */

/** `GET /finance/accounts?archived=true`, ligada só quando a meta lê a fonte `finance`. */
export function useGoalFinanceAccounts(enabled: boolean) {
  return useQuery({
    queryKey: financeKeys.accounts(true),
    queryFn: ({ signal }) => listFinanceAccounts(true, signal),
    enabled,
  });
}
