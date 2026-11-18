import { isValidRrule } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { financeRrule, parseFinanceRule } from './recurrence-rule.tsx';

/*
 * Regra da recorrência financeira (contrato da fase 5, seção 2.5).
 *
 * A gramática é a da fase 2, restrita a `WEEKLY`, `MONTHLY` e `YEARLY`: o texto sai na ordem
 * canônica do contrato, o dia vem do início e o intervalo maior que 1 entra como `INTERVAL`.
 * Nada de motor novo, e o que a tela lê de volta é a mesma frequência e o mesmo intervalo.
 */

describe('RRULE da recorrência', () => {
  it('usa os presets da fase 2 para intervalo 1', () => {
    expect(financeRrule('WEEKLY', 1, '2026-01-31')).toBe('FREQ=WEEKLY;BYDAY=SA');
    expect(financeRrule('MONTHLY', 1, '2026-01-31')).toBe('FREQ=MONTHLY;BYMONTHDAY=31');
    expect(financeRrule('YEARLY', 1, '2026-03-05')).toBe('FREQ=YEARLY;BYMONTHDAY=5;BYMONTH=3');
  });

  it('acrescenta INTERVAL mantendo a ordem canônica e o dia do início', () => {
    const weekly = financeRrule('WEEKLY', 2, '2026-01-31');
    expect(weekly).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=SA');
    const monthly = financeRrule('MONTHLY', 3, '2026-01-31');
    expect(monthly).toBe('FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=31');
    const yearly = financeRrule('YEARLY', 2, '2026-03-05');
    expect(yearly).toBe('FREQ=YEARLY;INTERVAL=2;BYMONTHDAY=5;BYMONTH=3');
    for (const rule of [weekly, monthly, yearly]) expect(isValidRrule(rule)).toBe(true);
  });

  it('intervalo inválido volta para 1 em vez de gerar regra quebrada', () => {
    expect(financeRrule('MONTHLY', 0, '2026-01-31')).toBe('FREQ=MONTHLY;BYMONTHDAY=31');
    expect(financeRrule('MONTHLY', 400, '2026-01-31')).toBe('FREQ=MONTHLY;BYMONTHDAY=31');
    expect(financeRrule('MONTHLY', Number.NaN, '2026-01-31')).toBe('FREQ=MONTHLY;BYMONTHDAY=31');
  });

  it('lê a regra gravada de volta; fora da lista, assume mensal', () => {
    expect(parseFinanceRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO')).toEqual({
      frequency: 'WEEKLY',
      interval: 2,
    });
    expect(parseFinanceRule('FREQ=YEARLY;BYMONTHDAY=5;BYMONTH=3')).toEqual({
      frequency: 'YEARLY',
      interval: 1,
    });
    // `DAILY` não é recorrência financeira (2.5): a tela abre como mensal.
    expect(parseFinanceRule('FREQ=DAILY')).toEqual({ frequency: 'MONTHLY', interval: 1 });
    expect(parseFinanceRule('FREQ=MONTHLY;INTERVAL=0')).toEqual({
      frequency: 'MONTHLY',
      interval: 1,
    });
  });
});
