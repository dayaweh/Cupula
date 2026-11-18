import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import type { AccountBalanceInput } from './balances.ts';
import { addCents } from './money.ts';

/**
 * Saldo de hoje a partir do agregado por conta (contrato da fase 5, seções 2.2 e 6.4).
 *
 * O detalhe e a lista de contas precisam de **um** número por conta. A série diária de
 * `finance/balances.ts` (uma linha por conta, dia e tipo) serve ao patrimônio e ao fluxo de
 * caixa, mas obriga a percorrer o histórico inteiro para chegar ao saldo de hoje — a causa
 * medida em `docs/medicoes/fase-5.md`, 5.5. Aqui o serviço entrega **uma linha por conta**,
 * já com o sinal da 2.2 aplicado no SQL (`SUM(CASE kind ...)`), e este módulo só soma o saldo
 * inicial e confere a janela em que a conta existia.
 *
 * A regra de sinais é a **mesma** de `signedMovementCents` e não é reescrita como decisão
 * paralela: o SQL reduz receita a `+valor`, despesa e transferência de saída a `−valor`,
 * transferência de entrada a `+valor` e ajuste ao próprio sinal; o piso do previsto é o
 * `status = 'cleared'` do `WHERE`. Quem muda a regra muda nos dois lugares de uma vez.
 *
 * Antes do `openingDay` a conta ainda não existia e contribui com zero (o movimento anterior
 * já está embutido no saldo inicial); depois do dia do arquivamento ela também não contribui,
 * porque o serviço corta a leitura nesse dia — o saldo mostrado continua sendo o do
 * arquivamento, e não zero (2.2).
 */

/** Soma de lançamentos efetivados de **uma** conta até um dia, já com o sinal da 2.2. */
export interface AccountSignedTotal {
  readonly accountId: string;
  readonly totalCents: number;
}

function assertCents(value: number, message: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError(message);
  }
}

/** A conta existia no dia? Fora da janela ela não soma, nem com movimento no agregado. */
export function accountActiveAt(account: AccountBalanceInput, day: string): boolean {
  return account.openingDay <= day && (account.archivedDay === null || account.archivedDay >= day);
}

/**
 * Saldo da conta no dia: saldo inicial + a soma assinada dos lançamentos efetivados até ele
 * (2.2). Devolve zero quando a conta não existia no dia, como `accountBalance`.
 */
export function accountBalanceFromTotal(
  account: AccountBalanceInput,
  totalCents: number,
  day: string,
): number {
  parseDay(day);
  parseDay(account.openingDay);
  if (account.archivedDay !== null) {
    parseDay(account.archivedDay);
  }
  assertCents(account.openingBalanceCents, 'Saldo inicial inválido.');
  assertCents(totalCents, 'Total do movimento inválido.');
  if (!accountActiveAt(account, day)) {
    return 0;
  }
  return addCents(account.openingBalanceCents, totalCents);
}
