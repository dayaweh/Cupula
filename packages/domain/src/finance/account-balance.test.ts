import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { accountActiveAt, accountBalanceFromTotal } from './account-balance.ts';
import type { AccountBalanceInput } from './balances.ts';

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

  it('abertura e arquivamento valem no próprio dia', () => {
    const later = account({ openingDay: '2026-02-01', archivedDay: '2026-02-28' });
    expect(accountActiveAt(later, '2026-02-01')).toBe(true);
    expect(accountActiveAt(later, '2026-02-28')).toBe(true);
    expect(accountActiveAt(later, '2026-01-31')).toBe(false);
    expect(accountActiveAt(later, '2026-03-01')).toBe(false);
  });

  it('arquivamento antes da abertura deixa a conta sempre inativa', () => {
    const closed = account({ archivedDay: '2025-12-31' });
    expect(accountActiveAt(closed, '2026-01-01')).toBe(false);
    expect(accountBalanceFromTotal(closed, 10_000, '2026-01-01')).toBe(0);
  });

  it('conta sem arquivamento continua ativa depois da abertura', () => {
    expect(accountActiveAt(account(), '2030-12-31')).toBe(true);
  });

  it('mensagens de erro do saldo são as que o usuário lê', () => {
    expect(() =>
      accountBalanceFromTotal(account({ openingBalanceCents: 1.5 }), 0, '2026-03-01'),
    ).toThrow('Saldo inicial inválido.');
    expect(() =>
      accountBalanceFromTotal(account({ openingBalanceCents: 2 ** 53 }), 0, '2026-03-01'),
    ).toThrow('Saldo inicial inválido.');
    expect(() => accountBalanceFromTotal(account(), Number.NaN, '2026-03-01')).toThrow(
      'Total do movimento inválido.',
    );
    expect(() => accountBalanceFromTotal(account(), 2 ** 53, '2026-03-01')).toThrow(
      'Total do movimento inválido.',
    );
    expect(() => accountBalanceFromTotal(account(), 0, '2026-02-30')).toThrow('Data inválida.');
    expect(() =>
      accountBalanceFromTotal(account({ openingDay: '2026-13-01' }), 0, '2026-03-01'),
    ).toThrow('Data inválida.');
    expect(() =>
      accountBalanceFromTotal(account({ archivedDay: '2026-02-30' }), 0, '2026-03-01'),
    ).toThrow('Data inválida.');
  });
});
