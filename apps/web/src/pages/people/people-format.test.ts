import { t } from '@cupula/i18n';
import { describe, expect, it } from 'vitest';
import { formatBirthday } from './person-detail-format.ts';
import {
  cadenceLabel,
  daysBetween,
  daysUntilMonthDay,
  formatMonthDay,
  lastContactLabel,
  monthDay,
  monthName,
  overdueLabel,
  shiftDay,
} from './people-format.ts';

describe('formato de pessoas', () => {
  it('conta dias entre datas e desloca o dia', () => {
    expect(daysBetween('2026-11-21', '2026-11-24')).toBe(3);
    expect(daysBetween('2026-11-21', '2026-11-21')).toBe(0);
    expect(shiftDay('2026-11-21', -5)).toBe('2026-11-16');
  });

  it('mostra o aniversário como dia/mês', () => {
    expect(monthDay(11, 12)).toBe('11-12');
    expect(formatMonthDay('11-12')).toBe('12/11');
    expect(formatMonthDay(monthDay(7, 3))).toBe('03/07');
    expect(formatBirthday({ month: 11, day: 12, year: 1992 })).toBe('12/11 de 1992');
    expect(formatBirthday({ month: 11, day: 12, year: null })).toBe('12/11');
    expect(formatBirthday(null)).toBe('');
    expect(monthName(11)).toBe('Novembro');
  });

  it('conta até o aniversário, inclusive 29/02', () => {
    expect(daysUntilMonthDay('02-29', '2027-02-27')).toBe(1);
    expect(daysUntilMonthDay('02-29', '2028-02-27')).toBe(2);
    expect(daysUntilMonthDay('11-21', '2026-11-21')).toBe(0);
  });

  it('descreve último contato', () => {
    expect(lastContactLabel(null, t, '2026-11-21')).toBe('Sem contato: nunca');
    expect(lastContactLabel('2026-11-21', t, '2026-11-21')).toBe('Contato hoje');
    expect(lastContactLabel('2026-11-16', t, '2026-11-21')).toBe('Sem contato há 5 dias');
  });

  it('descreve a cadência vencida, hoje e futura', () => {
    expect(cadenceLabel({ nextDueDay: null }, t, '2026-11-21')).toBeNull();
    expect(cadenceLabel({ nextDueDay: '2026-11-24' }, t, '2026-11-21')).toBe('Vence em 3 dias');
    expect(cadenceLabel({ nextDueDay: '2026-11-21' }, t, '2026-11-21')).toBe('Vence hoje');
    expect(cadenceLabel({ nextDueDay: '2026-11-16' }, t, '2026-11-21')).toBe('Atrasada há 5 dias');
    expect(overdueLabel('2026-11-18', t, '2026-11-21')).toBe('Atrasada há 3 dias');
  });
});
