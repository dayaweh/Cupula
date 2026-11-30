import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { pick } from './quote-of-day.ts';

const QUOTES = Array.from({ length: 12 }, (_, index) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  text: `Frase ${String(index)}`,
}));

function addDays(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

describe('frase do dia: rodízio estável (2.14)', () => {
  it('escolhe uma frase da lista', () => {
    const chosen = pick('usuario-1', '2026-11-30', QUOTES);
    expect(chosen).not.toBeNull();
    expect(QUOTES).toContainEqual(chosen);
  });

  it('não muda durante o mesmo dia', () => {
    const first = pick('usuario-1', '2026-11-30', QUOTES);
    const second = pick('usuario-1', '2026-11-30', QUOTES);
    const third = pick('usuario-1', '2026-11-30', [...QUOTES]);
    expect(second).toBe(first);
    expect(third).toBe(first);
  });

  it('muda a cada dia, também na virada do mês e do ano', () => {
    let day = '2026-12-25';
    let previous = pick('usuario-1', day, QUOTES);
    for (let index = 0; index < 40; index += 1) {
      day = addDays(day, 1);
      const current = pick('usuario-1', day, QUOTES);
      expect(current).not.toBe(previous);
      previous = current;
    }
  });

  it('sem frases devolve nulo', () => {
    expect(pick('usuario-1', '2026-11-30', [])).toBeNull();
  });

  it('uma lista de uma frase devolve sempre a mesma', () => {
    const only = QUOTES.slice(0, 1);
    expect(pick('usuario-1', '2026-11-30', only)).toBe(only[0]);
    expect(pick('usuario-1', '2026-12-01', only)).toBe(only[0]);
  });

  it('recusa dia fora do formato AAAA-MM-DD', () => {
    for (const day of ['30/11/2026', '2026-13-01', '2026-02-30', '']) {
      expect(() => pick('usuario-1', day, QUOTES)).toThrow(ValidationError);
    }
  });
});
