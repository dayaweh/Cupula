import type { FinanceAccountKind, FinanceTransactionKind } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { addCents } from './money.ts';
import { endOfMonth, monthIndex, monthsBetween } from './months.ts';

/**
 * Saldos, dívida do cartão e patrimônio líquido (contrato da fase 5, seções 2.2, 2.4 e 4.1).
 *
 * Módulo **puro**: o banco entrega **totais agregados** (`SUM ... GROUP BY`, 6.4) e este
 * módulo aplica a regra de sinais e monta as séries. Nada de ler lançamento por
 * lançamento, nada de relógio: o dia entra por parâmetro.
 *
 * Regra de sinais (2.2):
 *
 * - receita soma; despesa subtrai;
 * - transferência **subtrai na origem e soma no destino** — por isso o agregado diz de que
 *   lado do lançamento a conta está (`side`), e o serviço emite uma linha por conta;
 * - ajuste soma o próprio sinal (pode ser negativo);
 * - lançamento **previsto** não entra no saldo: o serviço agrega somente `status = 'cleared'`,
 *   e é por isso que `MovementTotal` não carrega status.
 *
 * O saldo nunca é gravado: `accountBalance` recebe o saldo inicial e os agregados até o dia.
 * Antes de `openingDay` a conta ainda não existia e contribui com zero; movimento anterior
 * ao `openingDay` é ignorado (ele já está embutido no saldo inicial). Conta arquivada sai do
 * patrimônio a partir do dia seguinte ao arquivamento, mas o saldo do próprio dia continua
 * valendo — o histórico não muda.
 *
 * `netWorthSeries` percorre os agregados uma vez, em ordem de dia, e fotografa o fim de cada
 * mês (até 60, 6.4); é o mesmo desenho de custo de `habits/stats.ts`. Quem só precisa do saldo
 * de **um** dia (a visão geral e o saldo de partida do fluxo de caixa) usa as variantes
 * `*FromTotals`, que recebem uma linha por conta e tipo em vez da série diária (6.4 e 5.4).
 */

/**
 * De que lado do lançamento o agregado foi somado (2.2): `single` para receita, despesa e
 * ajuste; `origin`/`destination` para as duas pontas de uma transferência.
 */
export type MovementSide = 'single' | 'origin' | 'destination';

/** Conta como o módulo de saldo a vê: sem cor, ícone ou nome (2.2). */
export interface AccountBalanceInput {
  readonly accountId: string;
  readonly kind: FinanceAccountKind;
  readonly openingBalanceCents: number;
  /** Dia local `AAAA-MM-DD` em que o saldo inicial passa a valer. */
  readonly openingDay: string;
  /** Dia local do arquivamento, ou nulo enquanto a conta estiver ativa. */
  readonly archivedDay: string | null;
  /** Só no cartão: limite opcional (2.4). */
  readonly creditLimitCents: number | null;
}

/** O mínimo da regra de sinais 2.2, com ou sem o dia do grupo agregado. */
export interface MovementSignInput {
  readonly kind: FinanceTransactionKind;
  readonly side: MovementSide;
  /** Soma dos valores do grupo: sempre ≥ 0, menos em `adjustment`, que tem sinal (2.3). */
  readonly totalCents: number;
}

/**
 * Soma de lançamentos de **um tipo** numa conta, num dia (ou num grupo que o serviço
 * escolher). Para transferência o serviço emite duas linhas — origem e destino —, cada uma
 * com o próprio `accountId` e `side`.
 */
export interface MovementTotal extends MovementSignInput {
  readonly accountId: string;
  /** Dia local `AAAA-MM-DD` do grupo agregado. */
  readonly day: string;
}

/**
 * Soma de lançamentos de **um tipo** numa conta **até um dia**, sem o dia no grupo (6.4): é o
 * agregado de quem só precisa do saldo de um dia — a visão geral e o saldo de partida do
 * fluxo de caixa —, e não da série diária. O serviço corta no SQL os lançamentos anteriores
 * ao `openingDay` e posteriores ao arquivamento; por isso a linha não carrega o dia (a conta
 * não teria como conferir os dois juntos).
 */
export interface AccountMovementTotal extends MovementSignInput {
  readonly accountId: string;
}

/** Saldo de uma conta num dia. */
export interface AccountBalance {
  readonly accountId: string;
  readonly balanceCents: number;
}

/** Dívida, limite e disponível do cartão num dia (2.4). */
export interface CardDebt {
  readonly debtCents: number;
  readonly limitCents: number | null;
  readonly availableCents: number | null;
}

/** Ponto da série mensal de patrimônio líquido (2.2). */
export interface NetWorthPoint {
  readonly month: string;
  readonly balanceCents: number;
}

export interface NetWorthSeriesInput {
  readonly accounts: readonly AccountBalanceInput[];
  readonly movements: readonly MovementTotal[];
  /** Primeiro mês da série (`AAAA-MM`). */
  readonly fromMonth: string;
  /** Último mês da série; a janela para em `LIMITS.financeReportMonths` (6.4). */
  readonly toMonth: string;
}

function assertCents(value: number, message: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError(message);
  }
}

function assertAccount(account: AccountBalanceInput): void {
  parseDay(account.openingDay);
  if (account.archivedDay !== null) {
    parseDay(account.archivedDay);
  }
  assertCents(account.openingBalanceCents, 'Saldo inicial inválido.');
  if (account.kind === 'credit_card') {
    if (account.creditLimitCents !== null) {
      assertCents(account.creditLimitCents, 'Limite do cartão inválido.');
      if (account.creditLimitCents < 0) {
        throw new ValidationError('O limite do cartão não pode ser negativo.');
      }
    }
  } else if (account.creditLimitCents !== null) {
    throw new ValidationError('Só cartão de crédito tem limite.');
  }
}

/** Sinal do agregado pela regra 2.2; combinação inválida de tipo e lado é erro de serviço. */
export function signedMovementCents(movement: MovementSignInput): number {
  assertCents(movement.totalCents, 'Total do movimento inválido.');
  if (movement.kind === 'adjustment') {
    if (movement.side !== 'single') {
      throw new ValidationError('Ajuste não tem lado de transferência.');
    }
    return movement.totalCents;
  }
  if (movement.totalCents < 0) {
    throw new ValidationError('Receita, despesa e transferência têm valor positivo.');
  }
  if (movement.kind === 'income') {
    if (movement.side !== 'single') {
      throw new ValidationError('Receita não tem lado de transferência.');
    }
    return movement.totalCents;
  }
  if (movement.kind === 'expense') {
    if (movement.side !== 'single') {
      throw new ValidationError('Despesa não tem lado de transferência.');
    }
    return -movement.totalCents;
  }
  // Transferência: cada ponta é uma linha agregada do serviço.
  if (movement.side === 'origin') {
    return -movement.totalCents;
  }
  if (movement.side === 'destination') {
    return movement.totalCents;
  }
  throw new ValidationError('Transferência precisa da origem ou do destino.');
}

function movementApplies(
  movement: MovementTotal,
  account: AccountBalanceInput,
  day: string,
): boolean {
  return (
    movement.accountId === account.accountId &&
    isActiveAt(account, day) &&
    movement.day >= account.openingDay &&
    movement.day <= day
  );
}

/** A conta existe e ainda não foi arquivada no dia? */
function isActiveAt(account: AccountBalanceInput, day: string): boolean {
  return account.openingDay <= day && (account.archivedDay === null || account.archivedDay >= day);
}

function sumAccount(
  account: AccountBalanceInput,
  movements: readonly MovementTotal[],
  day: string,
): number {
  let total = account.openingBalanceCents;
  for (const movement of movements) {
    if (movementApplies(movement, account, day)) {
      total = addCents(total, signedMovementCents(movement));
    }
  }
  return total;
}

function indexAccounts(
  accounts: readonly AccountBalanceInput[],
): ReadonlyMap<string, AccountBalanceInput> {
  const byId = new Map<string, AccountBalanceInput>();
  for (const account of accounts) {
    assertAccount(account);
    if (byId.has(account.accountId)) {
      throw new ValidationError('Conta repetida na lista.');
    }
    byId.set(account.accountId, account);
  }
  return byId;
}

/** Saldo de uma conta no dia: saldo inicial + agregados efetivados até ali (2.2). */
export function accountBalance(
  account: AccountBalanceInput,
  movements: readonly MovementTotal[],
  day: string,
): number {
  assertAccount(account);
  parseDay(day);
  if (!isActiveAt(account, day)) {
    return 0;
  }
  return sumAccount(account, movements, day);
}

/** Saldos de todas as contas no dia, na ordem recebida. Custo linear nos agregados. */
export function accountBalances(
  accounts: readonly AccountBalanceInput[],
  movements: readonly MovementTotal[],
  day: string,
): AccountBalance[] {
  parseDay(day);
  const byId = indexAccounts(accounts);
  const totals = new Map<string, number>();
  for (const account of accounts) {
    if (isActiveAt(account, day)) {
      totals.set(account.accountId, account.openingBalanceCents);
    }
  }
  for (const movement of movements) {
    const account = byId.get(movement.accountId);
    if (account === undefined || !movementApplies(movement, account, day)) {
      continue;
    }
    const current = totals.get(account.accountId) ?? 0;
    totals.set(account.accountId, addCents(current, signedMovementCents(movement)));
  }
  return accounts.map((account) => ({
    accountId: account.accountId,
    balanceCents: totals.get(account.accountId) ?? 0,
  }));
}

/**
 * Dívida do cartão no dia (`−saldo`), limite e disponível (2.4). A dívida inclui as
 * parcelas futuras, porque todas nascem `cleared` na compra. Sem limite, `availableCents`
 * é nulo; acima do limite o disponível fica negativo, e a tela avisa.
 */
export function cardDebt(
  account: AccountBalanceInput,
  movements: readonly MovementTotal[],
  day: string,
): CardDebt {
  if (account.kind !== 'credit_card') {
    throw new ValidationError('Só cartão de crédito tem dívida de fatura.');
  }
  return cardDebtFromBalance(account, accountBalance(account, movements, day));
}

/**
 * A mesma dívida de `cardDebt` a partir do saldo já calculado (2.4): é o que a visão geral
 * usa quando o saldo vem do agregado por conta.
 */
export function cardDebtFromBalance(account: AccountBalanceInput, balanceCents: number): CardDebt {
  if (account.kind !== 'credit_card') {
    throw new ValidationError('Só cartão de crédito tem dívida de fatura.');
  }
  assertCents(balanceCents, 'Saldo da conta inválido.');
  const debtCents = balanceCents < 0 ? -balanceCents : 0;
  const limitCents = account.creditLimitCents;
  return {
    debtCents,
    limitCents,
    availableCents: limitCents === null ? null : limitCents - debtCents,
  };
}

/** Saldo somado das contas que não são cartão (fluxo de caixa futuro, 2.8). */
export function nonCardBalance(
  accounts: readonly AccountBalanceInput[],
  movements: readonly MovementTotal[],
  day: string,
): number {
  parseDay(day);
  const byId = indexAccounts(accounts);
  const totals = new Map<string, number>();
  for (const account of accounts) {
    if (account.kind !== 'credit_card' && isActiveAt(account, day)) {
      totals.set(account.accountId, account.openingBalanceCents);
    }
  }
  for (const movement of movements) {
    const account = byId.get(movement.accountId);
    if (account === undefined || account.kind === 'credit_card') {
      continue;
    }
    if (!movementApplies(movement, account, day)) {
      continue;
    }
    const current = totals.get(account.accountId) ?? 0;
    totals.set(account.accountId, addCents(current, signedMovementCents(movement)));
  }
  let total = 0;
  for (const value of totals.values()) {
    total = addCents(total, value);
  }
  return total;
}

/**
 * Patrimônio líquido no dia: soma dos saldos das contas não arquivadas (2.2). O cartão
 * entra com o saldo negativo, que é a dívida (2.4).
 */
export function netWorth(
  accounts: readonly AccountBalanceInput[],
  movements: readonly MovementTotal[],
  day: string,
): number {
  parseDay(day);
  const byId = indexAccounts(accounts);
  const totals = new Map<string, number>();
  for (const account of accounts) {
    if (isActiveAt(account, day)) {
      totals.set(account.accountId, account.openingBalanceCents);
    }
  }
  for (const movement of movements) {
    const account = byId.get(movement.accountId);
    if (account === undefined || !movementApplies(movement, account, day)) {
      continue;
    }
    const current = totals.get(account.accountId) ?? 0;
    totals.set(account.accountId, addCents(current, signedMovementCents(movement)));
  }
  let total = 0;
  for (const account of accounts) {
    if (totals.has(account.accountId)) {
      total = addCents(total, totals.get(account.accountId) ?? 0);
    }
  }
  return total;
}

/**
 * Soma por conta dos agregados sem dia (6.4), só para as contas ativas no dia. O corte do
 * `openingDay` e do arquivamento é do SQL; aqui fica só a regra de sinais.
 */
function totalsByAccount(
  accounts: readonly AccountBalanceInput[],
  totals: readonly AccountMovementTotal[],
  day: string,
): ReadonlyMap<string, number> {
  const byId = indexAccounts(accounts);
  const sums = new Map<string, number>();
  for (const total of totals) {
    const account = byId.get(total.accountId);
    if (account === undefined || !isActiveAt(account, day)) {
      continue;
    }
    const current = sums.get(account.accountId) ?? 0;
    sums.set(account.accountId, addCents(current, signedMovementCents(total)));
  }
  return sums;
}

/** Saldo de uma conta ativa no dia, a partir dos agregados sem dia (2.2 e 6.4). */
function balanceFromTotals(
  account: AccountBalanceInput,
  sums: ReadonlyMap<string, number>,
  day: string,
): number {
  if (!isActiveAt(account, day)) {
    return 0;
  }
  return addCents(account.openingBalanceCents, sums.get(account.accountId) ?? 0);
}

/**
 * Saldos de todas as contas no dia, na ordem recebida, a partir do agregado por conta
 * (2.2 e 6.4). É a versão de `accountBalances` para quem não precisa da série diária.
 */
export function accountBalancesFromTotals(
  accounts: readonly AccountBalanceInput[],
  totals: readonly AccountMovementTotal[],
  day: string,
): AccountBalance[] {
  parseDay(day);
  const sums = totalsByAccount(accounts, totals, day);
  return accounts.map((account) => ({
    accountId: account.accountId,
    balanceCents: balanceFromTotals(account, sums, day),
  }));
}

/**
 * Patrimônio líquido no dia a partir do agregado por conta (2.2 e 6.4): mesma regra de
 * `netWorth`, sem a série diária. O cartão entra com o saldo negativo, que é a dívida.
 */
export function netWorthFromTotals(
  accounts: readonly AccountBalanceInput[],
  totals: readonly AccountMovementTotal[],
  day: string,
): number {
  parseDay(day);
  const sums = totalsByAccount(accounts, totals, day);
  let total = 0;
  for (const account of accounts) {
    if (isActiveAt(account, day)) {
      total = addCents(total, balanceFromTotals(account, sums, day));
    }
  }
  return total;
}

/**
 * Saldo somado das contas que não são cartão a partir do agregado por conta (2.8 e 5.4):
 * é o saldo de partida do fluxo de caixa, que não precisa da série diária.
 */
export function nonCardBalanceFromTotals(
  accounts: readonly AccountBalanceInput[],
  totals: readonly AccountMovementTotal[],
  day: string,
): number {
  parseDay(day);
  const sums = totalsByAccount(accounts, totals, day);
  let total = 0;
  for (const account of accounts) {
    if (account.kind === 'credit_card' || !isActiveAt(account, day)) {
      continue;
    }
    total = addCents(total, balanceFromTotals(account, sums, day));
  }
  return total;
}

/**
 * Patrimônio líquido no fim de cada mês da janela (2.2 e 2.8), com no máximo 60 meses
 * (6.4). A varredura é única: os agregados são ordenados por dia e cada mês só recebe o que
 * ainda não entrou. Conta arquivada antes do fim do mês sai do patrimônio; aberta depois,
 * ainda não soma.
 */
export function netWorthSeries(input: NetWorthSeriesInput): NetWorthPoint[] {
  // O intervalo é conferido antes de materializar a lista: um pedido absurdo não chega a
  // montar dezenas de milhares de meses.
  const span = monthIndex(input.toMonth) - monthIndex(input.fromMonth);
  if (span < 0) {
    throw new ValidationError('O mês final precisa ser o inicial ou depois.');
  }
  if (span + 1 > LIMITS.financeReportMonths) {
    throw new ValidationError(
      `A série de patrimônio cobre no máximo ${String(LIMITS.financeReportMonths)} meses.`,
    );
  }
  const months = monthsBetween(input.fromMonth, input.toMonth);
  const byId = indexAccounts(input.accounts);
  const sorted = [...input.movements].sort((left, right) =>
    left.day < right.day ? -1 : left.day > right.day ? 1 : 0,
  );
  const running = new Map<string, number>();
  const points: NetWorthPoint[] = [];
  let cursor = 0;

  for (const month of months) {
    const monthEnd = endOfMonth(month);
    while (cursor < sorted.length) {
      const movement = sorted[cursor];
      if (movement === undefined || movement.day > monthEnd) {
        break;
      }
      cursor += 1;
      const account = byId.get(movement.accountId);
      if (account === undefined || movement.day < account.openingDay) {
        continue;
      }
      if (account.archivedDay !== null && movement.day > account.archivedDay) {
        continue;
      }
      const current = running.get(movement.accountId) ?? 0;
      running.set(movement.accountId, addCents(current, signedMovementCents(movement)));
    }

    let balance = 0;
    for (const account of input.accounts) {
      if (!isActiveAt(account, monthEnd)) {
        continue;
      }
      const opening = account.openingBalanceCents;
      const moved = running.get(account.accountId) ?? 0;
      balance = addCents(balance, addCents(opening, moved));
    }
    points.push({ month, balanceCents: balance });
  }
  return points;
}
