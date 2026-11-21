import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { cadenceState } from './cadence.ts';

const OFF = {
  everyDays: null,
  lastContactDay: null,
  startedDay: null,
  snoozedUntil: null,
} as const;

describe('cadência: cadenceState', () => {
  it('desligada não tem âncora, prazo nem vencimento', () => {
    expect(cadenceState(OFF, '2026-11-21')).toEqual({
      anchorDay: null,
      nextDueDay: null,
      daysUntilDue: null,
      isDue: false,
    });
  });

  it('ancora no último contato e soma os dias da cadência', () => {
    expect(
      cadenceState(
        {
          everyDays: 30,
          lastContactDay: '2026-01-20',
          startedDay: '2025-12-01',
          snoozedUntil: null,
        },
        '2026-02-16',
      ),
    ).toEqual({
      anchorDay: '2026-01-20',
      nextDueDay: '2026-02-19',
      daysUntilDue: 3,
      isDue: false,
    });
  });

  it('vence no próprio dia do prazo e fica atrasada depois', () => {
    const input = {
      everyDays: 30,
      lastContactDay: '2026-01-20',
      startedDay: null,
      snoozedUntil: null,
    };
    expect(cadenceState(input, '2026-02-19').isDue).toBe(true);
    expect(cadenceState(input, '2026-02-19').daysUntilDue).toBe(0);
    expect(cadenceState(input, '2026-02-24')).toMatchObject({
      nextDueDay: '2026-02-19',
      daysUntilDue: -5,
      isDue: true,
    });
  });

  it('sem contato ancora no dia em que a cadência foi ligada', () => {
    expect(
      cadenceState(
        { everyDays: 7, lastContactDay: null, startedDay: '2026-11-01', snoozedUntil: null },
        '2026-11-10',
      ),
    ).toEqual({
      anchorDay: '2026-11-01',
      nextDueDay: '2026-11-08',
      daysUntilDue: -2,
      isDue: true,
    });
  });

  it('o adiamento empurra o prazo, nunca o antecipa', () => {
    expect(
      cadenceState(
        {
          everyDays: 30,
          lastContactDay: '2026-01-20',
          startedDay: null,
          snoozedUntil: '2026-02-22',
        },
        '2026-02-19',
      ).nextDueDay,
    ).toBe('2026-02-22');
    expect(
      cadenceState(
        {
          everyDays: 30,
          lastContactDay: '2026-01-20',
          startedDay: null,
          snoozedUntil: '2026-02-10',
        },
        '2026-02-19',
      ).nextDueDay,
    ).toBe('2026-02-19');
  });

  it('sem âncora não inventa prazo', () => {
    expect(
      cadenceState(
        { everyDays: 30, lastContactDay: null, startedDay: null, snoozedUntil: null },
        '2026-11-21',
      ),
    ).toEqual({
      anchorDay: null,
      nextDueDay: null,
      daysUntilDue: null,
      isDue: false,
    });
  });

  it('recusa N fora de 1 a 3 650', () => {
    expect(() => cadenceState({ ...OFF, everyDays: 0 }, '2026-11-21')).toThrow(ValidationError);
    expect(() => cadenceState({ ...OFF, everyDays: 3_651 }, '2026-11-21')).toThrow(ValidationError);
    expect(() => cadenceState({ ...OFF, everyDays: 1.5 }, '2026-11-21')).toThrow(ValidationError);
  });

  it('recusa dia inexistente', () => {
    expect(() =>
      cadenceState(
        { everyDays: 30, lastContactDay: '2026-02-30', startedDay: null, snoozedUntil: null },
        '2026-11-21',
      ),
    ).toThrow(ValidationError);
  });
});
