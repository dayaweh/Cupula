import { t } from '@cupula/i18n';
import { describe, expect, it } from 'vitest';
import {
  dayInZone,
  lastDayOfMonth,
  monthInZone,
  monthLabel,
  monthShortLabel,
  monthSpan,
  shiftDay,
  shiftMonth,
  todayDay,
} from './finance-format.ts';

/*
 * Um conjunto só de data/mês em Finanças (REV-5-11).
 *
 * O "hoje" sai do fuso do produto, o mesmo em que o servidor decide o dia e o status; antes
 * havia um módulo com São Paulo fixo e outro com o fuso do usuário, e a visão geral e a lista
 * de lançamentos abriam em meses diferentes na virada. O instante escolhido é 00:30 em São
 * Paulo e 23:30 do dia anterior em Manaus: os dois fusos do produto divergem ali.
 */

const TURN_OF_MONTH = Date.parse('2026-12-01T03:30:00Z');

describe('finance-format: um leitor de dia e mês, no fuso pedido', () => {
  it('o dia e o mês dependem do fuso, como o servidor (2.2 e 7.3)', () => {
    expect(dayInZone(TURN_OF_MONTH, 'America/Sao_Paulo')).toBe('2026-12-01');
    expect(dayInZone(TURN_OF_MONTH, 'America/Manaus')).toBe('2026-11-30');
    expect(monthInZone(TURN_OF_MONTH, 'America/Sao_Paulo')).toBe('2026-12');
    expect(monthInZone(TURN_OF_MONTH, 'America/Manaus')).toBe('2026-11');
    expect(todayDay('America/Sao_Paulo', TURN_OF_MONTH)).toBe('2026-12-01');
    expect(todayDay('America/Manaus', TURN_OF_MONTH)).toBe('2026-11-30');
  });

  it('soma meses atravessando o ano e respeita fevereiro', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-03', -13)).toBe('2025-02');
    expect(lastDayOfMonth('2026-02')).toBe('2026-02-28');
    expect(lastDayOfMonth('2028-02')).toBe('2028-02-29');
    expect(monthSpan('2026-11', 3)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(shiftDay('2026-11-30', 1)).toBe('2026-12-01');
  });

  it('rotula o mês por extenso e no selo curto de fatura', () => {
    expect(monthLabel('2026-11', t)).toBe('novembro de 2026');
    expect(monthShortLabel('2026-11')).toBe('nov/2026');
    expect(monthShortLabel('2027-01')).toBe('jan/2027');
  });
});
