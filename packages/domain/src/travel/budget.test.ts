import { describe, expect, it } from 'vitest';
import { budgetSummary, predictedFromReservations } from './budget.ts';

describe('orçamento: budgetSummary', () => {
  it('soma planejado, previsto e realizado por categoria', () => {
    const summary = budgetSummary({
      total: 500_000,
      planned: [{ category: 'transport', cents: 120_000 }],
      predicted: [{ category: 'transport', cents: 257_040 }],
      realized: [{ category: 'transport', cents: 257_040 }],
    });
    expect(summary).toMatchObject({
      totalCents: 500_000,
      plannedCents: 120_000,
      predictedCents: 257_040,
      realizedCents: 257_040,
      remainingCents: 242_960,
      percent: 214,
    });
    expect(summary.categories[0]).toEqual({
      category: 'transport',
      plannedCents: 120_000,
      predictedCents: 257_040,
      realizedCents: 257_040,
      percent: 214,
    });
  });

  it('lista as seis categorias em ordem, com zero onde não há valor', () => {
    const summary = budgetSummary({
      total: 0,
      planned: [],
      predicted: [],
      realized: [],
    });
    expect(summary.categories.map((line) => line.category)).toEqual([
      'transport',
      'stay',
      'food',
      'tours',
      'shopping',
      'other',
    ]);
    expect(summary.categories.every((line) => line.percent === 0)).toBe(true);
    expect(summary.remainingCents).toBe(0);
    expect(summary.percent).toBe(0);
  });

  it('falta fica negativa quando o realizado passa do total', () => {
    const summary = budgetSummary({
      total: 100_000,
      planned: [],
      predicted: [],
      realized: [{ category: 'food', cents: 130_000 }],
    });
    expect(summary.remainingCents).toBe(-30_000);
  });
});

describe('orçamento: predictedFromReservations', () => {
  const flight = {
    type: 'flight' as const,
    status: 'confirmed' as const,
    paid: false,
    amountMinor: 4500,
    currency: 'EUR',
    startAt: Date.UTC(2027, 2, 3, 22, 40),
    timeZone: 'Europe/Lisbon',
  };
  const stay = {
    type: 'stay' as const,
    status: 'pending' as const,
    paid: false,
    amountMinor: 20_000,
    currency: 'BRL',
    startAt: Date.UTC(2027, 2, 6, 15, 0),
    timeZone: 'Europe/Lisbon',
  };
  const rates = [
    { currency: 'EUR', day: '2027-03-03', rateScaled: 612_000_000 },
    { currency: 'BRL', day: '2027-03-03', rateScaled: 100_000_000 },
  ];

  it('converte as reservas vivas e não pagas, na categoria do tipo', () => {
    expect(predictedFromReservations([flight, stay], rates, '2027-02-20')).toEqual([
      { category: 'transport', cents: 27_540 },
      { category: 'stay', cents: 20_000 },
      { category: 'food', cents: 0 },
      { category: 'tours', cents: 0 },
      { category: 'shopping', cents: 0 },
      { category: 'other', cents: 0 },
    ]);
  });

  it('reserva paga ou cancelada sai do previsto', () => {
    const predicted = predictedFromReservations(
      [
        { ...flight, paid: true },
        { ...stay, status: 'cancelled' },
      ],
      rates,
      '2027-02-20',
    );
    expect(predicted.every((line) => line.cents === 0)).toBe(true);
  });

  it('reserva no futuro usa a cotação mais recente de hoje', () => {
    const future = { ...flight, startAt: Date.UTC(2027, 2, 20, 10, 0) };
    const predicted = predictedFromReservations(
      [future],
      [{ currency: 'EUR', day: '2027-02-20', rateScaled: 600_000_000 }],
      '2027-02-20',
    );
    expect(predicted[0]).toEqual({ category: 'transport', cents: 27_000 });
  });

  it('reserva em reais entra no previsto sem depender de cotação guardada', () => {
    const predicted = predictedFromReservations(
      [
        {
          type: 'stay',
          status: 'pending',
          paid: false,
          amountMinor: 80_000,
          currency: 'BRL',
          startAt: Date.UTC(2026, 2, 3, 12),
          timeZone: 'America/Sao_Paulo',
        },
      ],
      [],
      '2026-11-22',
    );
    expect(predicted.find((line) => line.category === 'stay')?.cents).toBe(80_000);
    expect(predicted.find((line) => line.category === 'transport')?.cents).toBe(0);
  });
});
