import { describe, expect, it } from 'vitest';
import {
  RATE_SCALE,
  TRAVEL_BUDGET_CATEGORIES,
  TRAVEL_CURRENCIES,
  TRAVEL_CURRENCY_CODES,
  TRAVEL_RATE_SOURCES,
  convertToBrlCents,
  travelBudgetInputSchema,
  travelBudgetSummarySchema,
  travelCurrencyInfo,
  travelExpenseCreateInputSchema,
  travelExpenseFutureDayIssue,
  travelExpenseRateInputSchema,
  travelExpenseSchema,
  travelExpenseUpdateInputSchema,
  travelRateQuerySchema,
  travelRateSchema,
  travelReservationPaidAccountInputSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

describe('reserva paga — entrada com conta (2.3, 7.6)', () => {
  it('aceita a conta escolhida e recusa campo extra', () => {
    expect(
      travelReservationPaidAccountInputSchema.safeParse({ paid: true, baseRevision: 2 }).success,
    ).toBe(true);
    expect(
      travelReservationPaidAccountInputSchema.safeParse({
        paid: true,
        baseRevision: 2,
        accountId: OTHER_ID,
      }).success,
    ).toBe(true);
    expect(
      travelReservationPaidAccountInputSchema.safeParse({
        paid: true,
        baseRevision: 2,
        accountId: 'conta',
      }).success,
    ).toBe(false);
    expect(
      travelReservationPaidAccountInputSchema.safeParse({
        paid: true,
        baseRevision: 2,
        accountId: OTHER_ID,
        extra: 1,
      }).success,
    ).toBe(false);
  });
});

describe('gasto — entrada (2.6, 9.2)', () => {
  const expense = {
    category: 'food',
    description: 'Pastéis de Belém',
    day: '2027-03-04',
    amountMinor: 1_250,
    currency: 'EUR',
    rateScaled: 612_000_000,
    rateSource: 'api',
  };

  it('aceita gasto em moeda estrangeira e em reais', () => {
    expect(travelExpenseCreateInputSchema.safeParse(expense).success).toBe(true);
    expect(
      travelExpenseCreateInputSchema.safeParse({
        ...expense,
        currency: 'BRL',
        amountMinor: 2_750,
        rateScaled: 100_000_000,
        rateSource: 'api',
      }).success,
    ).toBe(true);
    expect(
      travelExpenseCreateInputSchema.safeParse({ ...expense, rateScaled: undefined }).success,
    ).toBe(true);
  });

  it('recusa moeda fora da lista', () => {
    expect(travelExpenseCreateInputSchema.safeParse({ ...expense, currency: 'XYZ' }).success).toBe(
      false,
    );
    expect(travelExpenseCreateInputSchema.safeParse({ ...expense, currency: 'eur' }).success).toBe(
      false,
    );
  });

  it('recusa taxa zero e origem de taxa fora da lista', () => {
    expect(travelExpenseCreateInputSchema.safeParse({ ...expense, rateScaled: 0 }).success).toBe(
      false,
    );
    expect(
      travelExpenseCreateInputSchema.safeParse({ ...expense, rateSource: 'banco' }).success,
    ).toBe(false);
    expect(TRAVEL_RATE_SOURCES).toEqual(['api', 'manual']);
    expect(
      travelExpenseCreateInputSchema.safeParse({ ...expense, rateSource: 'manual' }).success,
    ).toBe(true);
  });

  it('recusa dia futuro pela regra do dia local', () => {
    expect(travelExpenseFutureDayIssue('2026-11-22', '2026-11-22')).toBeNull();
    expect(travelExpenseFutureDayIssue('2026-11-21', '2026-11-22')).toBeNull();
    expect(travelExpenseFutureDayIssue('2026-11-23', '2026-11-22')).not.toBeNull();
  });

  it('recusa categoria fora das seis', () => {
    expect(TRAVEL_BUDGET_CATEGORIES).toEqual([
      'transport',
      'stay',
      'food',
      'tours',
      'shopping',
      'other',
    ]);
    expect(
      travelExpenseCreateInputSchema.safeParse({ ...expense, category: 'health' }).success,
    ).toBe(false);
  });

  it('recusa brlCents e campo calculado na entrada', () => {
    expect(travelExpenseCreateInputSchema.safeParse({ ...expense, brlCents: 7_650 }).success).toBe(
      false,
    );
    expect(
      travelExpenseCreateInputSchema.safeParse({ ...expense, paidByName: 'Helena' }).success,
    ).toBe(false);
    expect(
      travelExpenseCreateInputSchema.safeParse({ ...expense, transactionId: ID }).success,
    ).toBe(false);
  });

  it('a edição exige baseRevision e algum campo', () => {
    expect(travelExpenseUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(
      travelExpenseUpdateInputSchema.safeParse({ baseRevision: 1, amountMinor: 1_300 }).success,
    ).toBe(true);
    expect(travelExpenseUpdateInputSchema.safeParse({ baseRevision: 1, brlCents: 1 }).success).toBe(
      false,
    );
  });

  it('a correção manual pede taxa e revisão', () => {
    expect(
      travelExpenseRateInputSchema.safeParse({ rateScaled: 612_000_000, baseRevision: 2 }).success,
    ).toBe(true);
    expect(travelExpenseRateInputSchema.safeParse({ rateScaled: 0, baseRevision: 2 }).success).toBe(
      false,
    );
  });
});

describe('gasto — saída (5.7)', () => {
  const expense = {
    id: ID,
    tripId: OTHER_ID,
    category: 'transport',
    description: 'Voo de ida',
    day: '2027-03-03',
    amountMinor: 42_000,
    currency: 'EUR',
    rateScaled: 612_000_000,
    rateSource: 'api',
    rateDay: '2027-03-03',
    brlCents: 257_040,
    accountId: ID,
    paidByUserId: OTHER_ID,
    paidByName: 'Helena',
    reservationId: ID,
    transactionId: OTHER_ID,
    revision: 1,
  };

  it('valida o gasto com valor original e lançamento', () => {
    expect(travelExpenseSchema.safeParse(expense).success).toBe(true);
    expect(travelExpenseSchema.safeParse({ ...expense, rateSource: 'planilha' }).success).toBe(
      false,
    );
    expect(travelExpenseSchema.safeParse({ ...expense, brlCents: 0 }).success).toBe(false);
  });
});

describe('orçamento (2.6, 9.2)', () => {
  it('recusa categoria repetida e valor negativo', () => {
    expect(
      travelBudgetInputSchema.safeParse({
        totalCents: 120_000,
        categories: [
          { category: 'transport', plannedCents: 120_000 },
          { category: 'stay', plannedCents: 0 },
        ],
      }).success,
    ).toBe(true);
    expect(
      travelBudgetInputSchema.safeParse({
        totalCents: 120_000,
        categories: [
          { category: 'transport', plannedCents: 60_000 },
          { category: 'transport', plannedCents: 60_000 },
        ],
      }).success,
    ).toBe(false);
    expect(
      travelBudgetInputSchema.safeParse({
        totalCents: 120_000,
        categories: [{ category: 'transport', plannedCents: -1 }],
      }).success,
    ).toBe(false);
    expect(travelBudgetInputSchema.safeParse({ totalCents: -1, categories: [] }).success).toBe(
      false,
    );
  });

  it('a saída soma planejado, previsto e realizado com quem pagou', () => {
    const summary = {
      totalCents: 120_000,
      plannedCents: 120_000,
      predictedCents: 257_040,
      realizedCents: 275_400,
      remainingCents: -155_400,
      percent: 229,
      categories: [
        {
          category: 'transport',
          plannedCents: 120_000,
          predictedCents: 0,
          realizedCents: 275_400,
          percent: 229,
        },
      ],
      payers: [{ userId: OTHER_ID, name: 'Helena', brlCents: 275_400 }],
      goal: { id: ID, title: 'Viagem', percent: 40, currentValue: 2_000, targetValue: 5_000 },
    };
    expect(travelBudgetSummarySchema.safeParse(summary).success).toBe(true);
    expect(
      travelBudgetSummarySchema.safeParse({ ...summary, categories: [{ category: 'x' }] }).success,
    ).toBe(false);
    expect(travelBudgetSummarySchema.safeParse({ ...summary, goal: null }).success).toBe(true);
  });
});

describe('cotação (2.5)', () => {
  it('a taxa traz dia, origem e o aviso de cotação antiga', () => {
    const rate = {
      currency: 'EUR',
      day: '2027-03-04',
      rateScaled: 612_000_000,
      source: 'awesomeapi',
      stale: false,
      fetchedAt: 1_760_000_000_000,
    };
    expect(travelRateSchema.safeParse(rate).success).toBe(true);
    expect(travelRateSchema.safeParse({ ...rate, source: 'banco' }).success).toBe(false);
    expect(travelRateSchema.safeParse({ ...rate, stale: true }).success).toBe(true);
    expect(travelRateQuerySchema.safeParse({ currency: 'EUR' }).success).toBe(true);
    expect(travelRateQuerySchema.safeParse({ currency: 'EUR', day: '2027-03-04' }).success).toBe(
      true,
    );
    expect(travelRateQuerySchema.safeParse({ currency: 'XYZ' }).success).toBe(false);
  });
});

describe('moedas e conversão (2.5, 9.2)', () => {
  it('são 30 moedas ISO com minorUnits e símbolo', () => {
    expect(TRAVEL_CURRENCIES).toHaveLength(30);
    expect(TRAVEL_CURRENCY_CODES).toHaveLength(30);
    expect(new Set(TRAVEL_CURRENCY_CODES).size).toBe(30);
    expect(TRAVEL_CURRENCIES.map((currency) => currency.code)).toEqual([...TRAVEL_CURRENCY_CODES]);
    expect(travelCurrencyInfo('BRL')).toEqual({ code: 'BRL', minorUnits: 2, symbol: 'R$' });
    expect(travelCurrencyInfo('EUR')).toEqual({ code: 'EUR', minorUnits: 2, symbol: '€' });
    expect(travelCurrencyInfo('JPY')?.minorUnits).toBe(0);
    expect(travelCurrencyInfo('KRW')?.minorUnits).toBe(0);
    expect(travelCurrencyInfo('CLP')?.minorUnits).toBe(0);
    expect(travelCurrencyInfo('PYG')?.minorUnits).toBe(0);
    expect(travelCurrencyInfo('XXX')).toBeUndefined();
    for (const currency of TRAVEL_CURRENCIES) {
      expect(currency.code).toMatch(/^[A-Z]{3}$/);
      expect(currency.minorUnits === 0 || currency.minorUnits === 2).toBe(true);
      expect(currency.symbol.length).toBeGreaterThan(0);
    }
  });

  it('a escala é 1e8 e € 45,00 a 6,12 vale R$ 275,40', () => {
    expect(RATE_SCALE).toBe(100_000_000);
    expect(
      convertToBrlCents({ amountMinor: 4_500, currency: 'EUR', rateScaled: 612_000_000 }),
    ).toEqual({ ok: true, brlCents: 27_540 });
  });

  it('a moeda de 0 casas usa a unidade, não o centavo', () => {
    expect(
      convertToBrlCents({ amountMinor: 1_000, currency: 'JPY', rateScaled: 3_400_000 }),
    ).toEqual({ ok: true, brlCents: 3_400 });
    expect(convertToBrlCents({ amountMinor: 100, currency: 'KRW', rateScaled: 400_000 })).toEqual({
      ok: true,
      brlCents: 40,
    });
  });

  it('reais não chamam rede e a taxa 1 devolve o mesmo valor', () => {
    expect(
      convertToBrlCents({ amountMinor: 2_750, currency: 'BRL', rateScaled: RATE_SCALE }),
    ).toEqual({ ok: true, brlCents: 2_750 });
  });

  it('arredonda para o centavo mais próximo', () => {
    expect(convertToBrlCents({ amountMinor: 3, currency: 'USD', rateScaled: 333_333_333 })).toEqual(
      { ok: true, brlCents: 10 },
    );
    expect(convertToBrlCents({ amountMinor: 1, currency: 'USD', rateScaled: 50_000_000 })).toEqual({
      ok: true,
      brlCents: 1,
    });
  });

  it('recusa moeda fora da lista, valores inválidos e estouro', () => {
    expect(
      convertToBrlCents({ amountMinor: 100, currency: 'XXX', rateScaled: RATE_SCALE }),
    ).toEqual({ ok: false, reason: 'invalid_currency' });
    expect(convertToBrlCents({ amountMinor: 0, currency: 'EUR', rateScaled: RATE_SCALE })).toEqual({
      ok: false,
      reason: 'invalid_amount',
    });
    expect(convertToBrlCents({ amountMinor: 100, currency: 'EUR', rateScaled: 0 })).toEqual({
      ok: false,
      reason: 'invalid_rate',
    });
    expect(
      convertToBrlCents({
        amountMinor: 99_999_999_999,
        currency: 'USD',
        rateScaled: 9_000_000_000_000_000,
      }),
    ).toEqual({ ok: false, reason: 'overflow' });
  });
});
