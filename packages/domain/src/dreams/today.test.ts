import { describe, expect, it } from 'vitest';
import { addDays } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { dreamOfDay } from './today.ts';

const OWNER = 'user_1';

const DREAMS = [
  { id: 'dream_b', userId: OWNER },
  { id: 'dream_a', userId: OWNER },
  { id: 'dream_c', userId: OWNER },
];

function picks(days: readonly string[], candidates = DREAMS): string[] {
  return days.map((day) => dreamOfDay(candidates, day)?.id ?? '');
}

describe('sonho do dia: dreamOfDay', () => {
  it('sem candidato não há sonho', () => {
    expect(dreamOfDay([], '2026-11-25')).toBeNull();
  });

  it('com um só candidato ele é o do dia', () => {
    const only = [{ id: 'dream_a', userId: OWNER }];
    expect(dreamOfDay(only, '2026-11-25')?.id).toBe('dream_a');
    expect(dreamOfDay(only, '2026-11-26')?.id).toBe('dream_a');
  });

  it('é determinístico para o mesmo dia e dono', () => {
    expect(dreamOfDay(DREAMS, '2026-11-25')).toEqual(dreamOfDay(DREAMS, '2026-11-25'));
  });

  it('não depende da ordem da lista', () => {
    const reversed = [...DREAMS].reverse();
    expect(dreamOfDay(reversed, '2026-11-25')).toEqual(dreamOfDay(DREAMS, '2026-11-25'));
  });

  it('não repete o de ontem quando há mais de um candidato', () => {
    const days = Array.from({ length: 30 }, (_, offset) => addDays('2026-11-25', offset));
    const chosen = picks(days);
    for (let index = 1; index < chosen.length; index += 1) {
      expect(chosen[index]).not.toBe(chosen[index - 1]);
    }
  });

  it('passa por todos os candidatos em dias seguidos', () => {
    const chosen = picks(['2026-11-25', '2026-11-26', '2026-11-27']);
    expect(new Set(chosen)).toEqual(new Set(['dream_a', 'dream_b', 'dream_c']));
  });

  it('o dono entra na conta do rodízio', () => {
    const otherOwner = DREAMS.map((dream) => ({ ...dream, userId: 'user_2' }));
    const days = Array.from({ length: 7 }, (_, offset) => addDays('2026-11-25', offset));
    expect(picks(days, otherOwner)).not.toEqual(picks(days));
  });

  it('recusa dia inválido', () => {
    expect(() => dreamOfDay(DREAMS, '2026-02-30')).toThrow(ValidationError);
  });
});
