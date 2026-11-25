import { describe, expect, it } from 'vitest';
import { revisitDueDay } from './revisit.ts';

const LAST_VISIT = Date.parse('2026-11-25T13:00:00.000Z');
const LAST_VISIT_AT_NIGHT = Date.parse('2026-11-26T02:00:00.000Z');

describe('revisitar: revisitDueDay', () => {
  it('desligado não vence', () => {
    expect(revisitDueDay(LAST_VISIT, 'off', 'America/Sao_Paulo')).toBeNull();
  });

  it('sem última visita não há vencimento', () => {
    expect(revisitDueDay(null, 'monthly', 'America/Sao_Paulo')).toBeNull();
  });

  it('mensal vence 30 dias depois', () => {
    expect(revisitDueDay(LAST_VISIT, 'monthly', 'America/Sao_Paulo')).toBe('2026-12-25');
  });

  it('trimestral vence 90 dias depois', () => {
    expect(revisitDueDay(LAST_VISIT, 'quarterly', 'America/Sao_Paulo')).toBe('2027-02-23');
  });

  it('conta o dia no fuso do usuário', () => {
    expect(revisitDueDay(LAST_VISIT_AT_NIGHT, 'monthly', 'America/Sao_Paulo')).toBe('2026-12-25');
    expect(revisitDueDay(LAST_VISIT_AT_NIGHT, 'monthly', 'UTC')).toBe('2026-12-26');
  });
});
