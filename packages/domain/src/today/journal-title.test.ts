import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { journalTitle, reviewTitle } from './journal-title.ts';

describe('título do dia no diário (2.3)', () => {
  it('escreve a data longa em português', () => {
    expect(journalTitle('2026-11-30')).toBe('Diário: 30 de novembro de 2026');
  });

  it('não completa o dia com zero à esquerda', () => {
    expect(journalTitle('2026-01-05')).toBe('Diário: 5 de janeiro de 2026');
  });
});

describe('rótulo da revisão semanal (2.6)', () => {
  it('mostra a semana ISO e o intervalo dentro do mesmo mês', () => {
    expect(reviewTitle('2026-11-23')).toBe('Revisão: semana 48 (23 a 29 de nov. de 2026)');
  });

  it('repete o mês quando a semana cruza o mês', () => {
    expect(reviewTitle('2026-11-30')).toBe('Revisão: semana 49 (30 de nov. a 6 de dez. de 2026)');
  });

  it('repete o ano quando a semana cruza o ano, inclusive a semana 53', () => {
    expect(reviewTitle('2026-12-28')).toBe(
      'Revisão: semana 53 (28 de dez. de 2026 a 3 de jan. de 2027)',
    );
  });

  it('a primeira semana do ano aparece como semana 1', () => {
    expect(reviewTitle('2027-01-04')).toBe('Revisão: semana 1 (4 a 10 de jan. de 2027)');
  });

  it('recusa um dia que não é segunda-feira', () => {
    expect(() => reviewTitle('2026-11-29')).toThrow(ValidationError);
  });
});
