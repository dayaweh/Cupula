import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { accountActiveAt, accountBalanceFromTotal } from './account-balance.ts';
import type { AccountBalanceInput } from './balances.ts';

/**
 * Saldo de uma conta a partir do agregado por conta (contrato da fase 5, seções 2.2 e 6.4):
 * é a parte pura do caminho que substitui a série diária no detalhe e na lista (5.5 das
 * medições). A equivalência com `accountBalance` é provada no teste do serviço, com
 * lançamentos de verdade no banco.
 */

function account(overrides: Partial<AccountBalanceInput> = {}): AccountBalanceInput {
  return {
    accountId: 'conta',
    kind: 'checking',
    openingBalanceCents: 100_000,
    openingDay: '2026-01-01',
    archivedDay: null,
    creditLimitCents: null,
    ...overrides,
  };
}

describe('saldo a partir do agregado por conta', () => {
  it('soma o total assinado ao saldo inicial, inclusive negativo', () => {
    expect(accountBalanceFromTotal(account(), -30_000, '2026-03-01')).toBe(70_000);
    expect(accountBalanceFromTotal(account(), 25_000, '2026-03-01')).toBe(125_000);
    expect(
      accountBalanceFromTotal(account({ openingBalanceCents: -10_000 }), 4_000, '2026-03-01'),
    ).toBe(-6_000);
  });

  it('devolve zero antes da abertura e depois do arquivamento', () => {
    expect(accountBalanceFromTotal(account(), 50_000, '2025-12-31')).toBe(0);
    expect(accountActiveAt(account(), '2026-01-01')).toBe(true);
    expect(accountActiveAt(account(), '2025-12-31')).toBe(false);

    const archived = account({ archivedDay: '2026-02-10' });
    expect(accountBalanceFromTotal(archived, 50_000, '2026-02-10')).toBe(150_000);
    expect(accountBalanceFromTotal(archived, 50_000, '2026-02-11')).toBe(0);
  });

  it('recusa total que não é centavo inteiro', () => {
    expect(() => accountBalanceFromTotal(account(), 1.5, '2026-03-01')).toThrow(ValidationError);
  });
});
