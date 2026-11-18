import { t } from '@cupula/i18n';
import { describe, expect, it } from 'vitest';
import { currentMonth } from './life-wheel-months.ts';
import { goalSourceText, todayDay } from './goal-status.tsx';

/*
 * Dia e mês padrão no fuso **do usuário** (2.2 e REV-4-20).
 *
 * O caso é a virada do dia e do mês: o mesmo instante é 30/11 em São Paulo e 01/12 em
 * Kiritimati (UTC+14). Antes, o formulário de check-in e o mês da Roda usavam o fuso fixo do
 * produto e discordavam do servidor, que grava no fuso do usuário.
 */

/** 30/11/2026 20:30 em São Paulo; 01/12/2026 13:30 em Kiritimati. */
const BOUNDARY = Date.UTC(2026, 10, 30, 23, 30);

describe('dia e mês no fuso do usuário', () => {
  it('o mesmo instante cai em dias diferentes conforme o fuso', () => {
    expect(todayDay('America/Sao_Paulo', BOUNDARY)).toBe('2026-11-30');
    expect(todayDay('Pacific/Kiritimati', BOUNDARY)).toBe('2026-12-01');
  });

  it('o mês corrente da Roda segue o mesmo fuso', () => {
    expect(currentMonth('America/Sao_Paulo', BOUNDARY)).toBe('2026-11');
    expect(currentMonth('Pacific/Kiritimati', BOUNDARY)).toBe('2026-12');
    expect(currentMonth('Pacific/Kiritimati', BOUNDARY)).toBe(
      todayDay('Pacific/Kiritimati', BOUNDARY).slice(0, 7),
    );
  });

  it('a fonte `finance` da meta tem rótulo próprio (fase 5, I3)', () => {
    expect(goalSourceText('finance', t)).toBe('Por finanças');
    expect(goalSourceText('habit', t)).toBe('Por hábito');
  });
});
