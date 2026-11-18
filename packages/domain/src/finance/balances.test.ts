import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import type { AccountBalanceInput, AccountMovementTotal, MovementTotal } from './balances.ts';
import {
  accountBalance,
  accountBalances,
  accountBalancesFromTotals,
  cardDebt,
  cardDebtFromBalance,
  netWorth,
  netWorthFromTotals,
  netWorthSeries,
  nonCardBalance,
  nonCardBalanceFromTotals,
  signedMovementCents,
} from './balances.ts';

/** Tabela de casos dos saldos e do patrimônio (contrato da fase 5, 2.2 e 2.4). */

function account(overrides: Partial<AccountBalanceInput> = {}): AccountBalanceInput {
  return {
    accountId: 'checking',
    kind: 'checking',
    openingBalanceCents: 200_000,
    openingDay: '2026-01-01',
    archivedDay: null,
    creditLimitCents: null,
    ...overrides,
  };
}

const accounts: readonly AccountBalanceInput[] = [
  account(),
  account({ accountId: 'wallet', kind: 'cash', openingBalanceCents: 0 }),
  account({
    accountId: 'savings',
    kind: 'savings',
    openingBalanceCents: 50_000,
    openingDay: '2026-02-01',
  }),
  account({
    accountId: 'card',
    kind: 'credit_card',
    openingBalanceCents: 0,
    creditLimitCents: 500_000,
  }),
  account({
    accountId: 'old',
    openingBalanceCents: 10_000,
    archivedDay: '2026-03-31',
  }),
];

const movements: readonly MovementTotal[] = [
  { accountId: 'checking', day: '2026-01-10', kind: 'income', side: 'single', totalCents: 100_000 },
  { accountId: 'checking', day: '2026-01-15', kind: 'expense', side: 'single', totalCents: 4_590 },
  {
    accountId: 'checking',
    day: '2026-01-20',
    kind: 'transfer',
    side: 'origin',
    totalCents: 10_000,
  },
  {
    accountId: 'wallet',
    day: '2026-01-20',
    kind: 'transfer',
    side: 'destination',
    totalCents: 10_000,
  },
  { accountId: 'savings', day: '2026-01-20', kind: 'income', side: 'single', totalCents: 99_999 },
  {
    accountId: 'savings',
    day: '2026-02-05',
    kind: 'adjustment',
    side: 'single',
    totalCents: -2_000,
  },
  { accountId: 'card', day: '2026-01-05', kind: 'expense', side: 'single', totalCents: 60_000 },
  {
    accountId: 'checking',
    day: '2026-02-01',
    kind: 'transfer',
    side: 'origin',
    totalCents: 60_000,
  },
  {
    accountId: 'card',
    day: '2026-02-01',
    kind: 'transfer',
    side: 'destination',
    totalCents: 60_000,
  },
];

function checking(): AccountBalanceInput {
  const found = accounts.find((item) => item.accountId === 'checking');
  if (found === undefined) {
    throw new Error('conta de teste ausente');
  }
  return found;
}

function byId(accountId: string): AccountBalanceInput {
  const found = accounts.find((item) => item.accountId === accountId);
  if (found === undefined) {
    throw new Error('conta de teste ausente');
  }
  return found;
}

describe('saldos: signedMovementCents', () => {
  const cases: readonly {
    readonly name: string;
    readonly movement: MovementTotal;
    readonly expected: number;
  }[] = [
    {
      name: 'receita soma',
      movement: {
        accountId: 'a',
        day: '2026-01-01',
        kind: 'income',
        side: 'single',
        totalCents: 500,
      },
      expected: 500,
    },
    {
      name: 'despesa subtrai',
      movement: {
        accountId: 'a',
        day: '2026-01-01',
        kind: 'expense',
        side: 'single',
        totalCents: 500,
      },
      expected: -500,
    },
    {
      name: 'transferência subtrai na origem',
      movement: {
        accountId: 'a',
        day: '2026-01-01',
        kind: 'transfer',
        side: 'origin',
        totalCents: 500,
      },
      expected: -500,
    },
    {
      name: 'transferência soma no destino',
      movement: {
        accountId: 'b',
        day: '2026-01-01',
        kind: 'transfer',
        side: 'destination',
        totalCents: 500,
      },
      expected: 500,
    },
    {
      name: 'ajuste positivo',
      movement: {
        accountId: 'a',
        day: '2026-01-01',
        kind: 'adjustment',
        side: 'single',
        totalCents: 500,
      },
      expected: 500,
    },
    {
      name: 'ajuste negativo',
      movement: {
        accountId: 'a',
        day: '2026-01-01',
        kind: 'adjustment',
        side: 'single',
        totalCents: -500,
      },
      expected: -500,
    },
  ];

  it.each(cases)('$name', ({ movement, expected }) => {
    expect(signedMovementCents(movement)).toBe(expected);
  });

  const invalid: readonly { readonly name: string; readonly movement: MovementTotal }[] = [
    {
      name: 'transferência sem lado',
      movement: {
        accountId: 'a',
        day: '2026-01-01',
        kind: 'transfer',
        side: 'single',
        totalCents: 500,
      },
    },
    {
      name: 'receita com lado de transferência',
      movement: {
        accountId: 'a',
        day: '2026-01-01',
        kind: 'income',
        side: 'origin',
        totalCents: 500,
      },
    },
    {
      name: 'despesa negativa',
      movement: {
        accountId: 'a',
        day: '2026-01-01',
        kind: 'expense',
        side: 'single',
        totalCents: -500,
      },
    },
    {
      name: 'ajuste com lado de transferência',
      movement: {
        accountId: 'a',
        day: '2026-01-01',
        kind: 'adjustment',
        side: 'destination',
        totalCents: 500,
      },
    },
    {
      name: 'valor fracionário',
      movement: {
        accountId: 'a',
        day: '2026-01-01',
        kind: 'income',
        side: 'single',
        totalCents: 1.5,
      },
    },
  ];

  it.each(invalid)('recusa $name', ({ movement }) => {
    expect(() => signedMovementCents(movement)).toThrow(ValidationError);
  });
});

describe('saldos: accountBalance', () => {
  const cases: readonly {
    readonly name: string;
    readonly accountId: string;
    readonly day: string;
    readonly expected: number;
  }[] = [
    {
      name: 'saldo inicial antes de qualquer movimento',
      accountId: 'checking',
      day: '2026-01-09',
      expected: 200_000,
    },
    { name: 'receita soma no dia', accountId: 'checking', day: '2026-01-10', expected: 300_000 },
    { name: 'despesa subtrai', accountId: 'checking', day: '2026-01-15', expected: 295_410 },
    {
      name: 'transferência subtrai na origem',
      accountId: 'checking',
      day: '2026-01-20',
      expected: 285_410,
    },
    {
      name: 'transferência soma no destino',
      accountId: 'wallet',
      day: '2026-01-20',
      expected: 10_000,
    },
    {
      name: 'conta antes do dia de abertura vale zero',
      accountId: 'savings',
      day: '2026-01-31',
      expected: 0,
    },
    {
      name: 'movimento antes da abertura é ignorado',
      accountId: 'savings',
      day: '2026-02-01',
      expected: 50_000,
    },
    {
      name: 'ajuste com o próprio sinal',
      accountId: 'savings',
      day: '2026-02-28',
      expected: 48_000,
    },
    {
      name: 'cartão fica negativo (dívida)',
      accountId: 'card',
      day: '2026-01-31',
      expected: -60_000,
    },
    {
      name: 'pagamento da fatura zera a dívida',
      accountId: 'card',
      day: '2026-02-01',
      expected: 0,
    },
    {
      name: 'conta arquivada mantém o saldo do dia do arquivamento',
      accountId: 'old',
      day: '2026-03-31',
      expected: 10_000,
    },
    { name: 'conta arquivada some depois', accountId: 'old', day: '2026-04-01', expected: 0 },
  ];

  it.each(cases)('$name', ({ accountId, day, expected }) => {
    expect(accountBalance(byId(accountId), movements, day)).toBe(expected);
  });

  it('recusa dia inexistente', () => {
    expect(() => accountBalance(checking(), movements, '2026-02-30')).toThrow(ValidationError);
  });
});

describe('saldos: accountBalances', () => {
  it('devolve uma linha por conta, na ordem recebida', () => {
    const balances = accountBalances(accounts, movements, '2026-02-01');
    expect(balances.map((item) => item.accountId)).toEqual([
      'checking',
      'wallet',
      'savings',
      'card',
      'old',
    ]);
    expect(balances.map((item) => item.balanceCents)).toEqual([225_410, 10_000, 50_000, 0, 10_000]);
  });

  it('recusa conta repetida', () => {
    expect(() => accountBalances([checking(), checking()], movements, '2026-01-31')).toThrow(
      ValidationError,
    );
  });
});

describe('saldos: cartão', () => {
  it('dívida, limite e disponível no dia', () => {
    expect(cardDebt(byId('card'), movements, '2026-01-05')).toEqual({
      debtCents: 60_000,
      limitCents: 500_000,
      availableCents: 440_000,
    });
  });

  it('sem limite o disponível é nulo', () => {
    const card = account({
      accountId: 'card-free',
      kind: 'credit_card',
      openingBalanceCents: 0,
      creditLimitCents: null,
    });
    expect(cardDebt(card, [], '2026-01-05')).toEqual({
      debtCents: 0,
      limitCents: null,
      availableCents: null,
    });
  });

  it('acima do limite o disponível fica negativo', () => {
    const card = byId('card');
    const spent: readonly MovementTotal[] = [
      {
        accountId: 'card',
        day: '2026-01-05',
        kind: 'expense',
        side: 'single',
        totalCents: 600_000,
      },
    ];
    expect(cardDebt(card, spent, '2026-01-05').availableCents).toBe(-100_000);
  });

  it('recusa conta que não é cartão', () => {
    expect(() => cardDebt(checking(), movements, '2026-01-31')).toThrow(ValidationError);
  });
});

describe('saldos: netWorth e nonCardBalance', () => {
  it('patrimônio soma as contas abertas, com o cartão negativo', () => {
    expect(netWorth(accounts, movements, '2026-01-31')).toBe(245_410);
  });

  it('patrimônio inclui poupança aberta e conta arquivada até o arquivamento', () => {
    expect(netWorth(accounts, movements, '2026-03-31')).toBe(293_410);
  });

  it('patrimônio exclui conta arquivada depois do arquivamento', () => {
    expect(netWorth(accounts, movements, '2026-04-01')).toBe(283_410);
  });

  it('saldo das contas que não são cartão ignora a dívida', () => {
    expect(nonCardBalance(accounts, movements, '2026-01-31')).toBe(305_410);
    expect(nonCardBalance(accounts, movements, '2026-04-01')).toBe(283_410);
  });
});

describe('saldos: agregado por conta (6.4 e 5.4)', () => {
  /** Agregado sem dia, equivalente a `movements` até `day` (é o corte que o serviço faz no SQL). */
  function totalsUntil(day: string): AccountMovementTotal[] {
    const byKey = new Map<
      string,
      {
        accountId: string;
        kind: MovementTotal['kind'];
        side: MovementTotal['side'];
        totalCents: number;
      }
    >();
    for (const movement of movements) {
      const account = accounts.find((item) => item.accountId === movement.accountId);
      if (account === undefined || movement.day > day || movement.day < account.openingDay) {
        continue;
      }
      const key = `${movement.accountId}|${movement.kind}|${movement.side}`;
      const current = byKey.get(key);
      if (current === undefined) {
        byKey.set(key, {
          accountId: movement.accountId,
          kind: movement.kind,
          side: movement.side,
          totalCents: movement.totalCents,
        });
        continue;
      }
      current.totalCents += movement.totalCents;
    }
    return [...byKey.values()];
  }

  it('os saldos do agregado por conta batem com os da série diária', () => {
    for (const day of ['2026-01-31', '2026-03-31', '2026-04-01']) {
      const totals = totalsUntil(day);
      expect(accountBalancesFromTotals(accounts, totals, day)).toEqual(
        accountBalances(accounts, movements, day),
      );
      expect(netWorthFromTotals(accounts, totals, day)).toBe(netWorth(accounts, movements, day));
      expect(nonCardBalanceFromTotals(accounts, totals, day)).toBe(
        nonCardBalance(accounts, movements, day),
      );
    }
  });

  it('conta arquivada sai do agregado a partir do dia seguinte', () => {
    const totals = totalsUntil('2026-04-01');
    expect(accountBalancesFromTotals(accounts, totals, '2026-03-31')).toContainEqual({
      accountId: 'old',
      balanceCents: 10_000,
    });
    expect(accountBalancesFromTotals(accounts, totals, '2026-04-01')).toContainEqual({
      accountId: 'old',
      balanceCents: 0,
    });
  });

  it('dívida do cartão a partir do saldo do dia', () => {
    expect(cardDebtFromBalance(byId('card'), -60_000)).toEqual({
      debtCents: 60_000,
      limitCents: 500_000,
      availableCents: 440_000,
    });
    expect(() => cardDebtFromBalance(checking(), 0)).toThrow(ValidationError);
  });
});

describe('saldos: netWorthSeries', () => {
  const series = netWorthSeries({
    accounts,
    movements,
    fromMonth: '2026-01',
    toMonth: '2026-04',
  });

  it('fotografa o fim de cada mês', () => {
    expect(series).toEqual([
      { month: '2026-01', balanceCents: 245_410 },
      { month: '2026-02', balanceCents: 293_410 },
      { month: '2026-03', balanceCents: 293_410 },
      { month: '2026-04', balanceCents: 283_410 },
    ]);
  });

  it('mês sem movimento repete o saldo anterior', () => {
    const months = netWorthSeries({
      accounts: [account()],
      movements: [],
      fromMonth: '2026-01',
      toMonth: '2026-03',
    });
    expect(months.map((point) => point.balanceCents)).toEqual([200_000, 200_000, 200_000]);
  });

  it('recusa janela maior que sessenta meses', () => {
    expect(() =>
      netWorthSeries({
        accounts,
        movements,
        fromMonth: '2026-01',
        toMonth: '2031-01',
      }),
    ).toThrow(ValidationError);
  });

  it('recusa janela invertida', () => {
    expect(() =>
      netWorthSeries({ accounts, movements, fromMonth: '2026-05', toMonth: '2026-04' }),
    ).toThrow(ValidationError);
  });

  it('movimento de conta desconhecida é ignorado', () => {
    const points = netWorthSeries({
      accounts: [account()],
      movements: [
        {
          accountId: 'fantasma',
          day: '2026-01-10',
          kind: 'expense',
          side: 'single',
          totalCents: 100,
        },
      ],
      fromMonth: '2026-01',
      toMonth: '2026-01',
    });
    expect(points[0]?.balanceCents).toBe(200_000);
  });

  it('movimento depois do arquivamento não volta para o patrimônio', () => {
    const stray: MovementTotal = {
      accountId: 'old',
      day: '2026-04-01',
      kind: 'income',
      side: 'single',
      totalCents: 5_000,
    };
    expect(netWorth(accounts, [...movements, stray], '2026-04-01')).toBe(283_410);
    const points = netWorthSeries({
      accounts,
      movements: [...movements, stray],
      fromMonth: '2026-04',
      toMonth: '2026-04',
    });
    expect(points[0]?.balanceCents).toBe(283_410);
  });
});
