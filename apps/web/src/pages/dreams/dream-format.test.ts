import { t } from '@cupula/i18n';
import { describe, expect, it } from 'vitest';
import { dreamYear, formatDreamDay, formatDreamDayLong, horizonLabel } from './dream-format.tsx';

describe('formato do sonho', () => {
  it('mostra o horizonte em ano, algum dia e data', () => {
    expect(horizonLabel({ kind: 'year', year: 2027, day: null }, t)).toBe('2027');
    expect(horizonLabel({ kind: 'someday', year: null, day: null }, t)).toBe('Algum dia');
    expect(horizonLabel({ kind: 'date', year: null, day: '2027-03-15' }, t)).toBe('15 mar 2027');
    expect(horizonLabel({ kind: 'year', year: 2025, day: null }, t)).toBe('2025');
  });

  it('formata o dia curto e o dia por extenso', () => {
    expect(formatDreamDay('2027-03-15')).toBe('15 mar 2027');
    expect(formatDreamDayLong('2026-09-14')).toBe('14 de setembro de 2026');
    expect(formatDreamDayLong('2025-05-18')).toBe('18 de maio de 2025');
  });

  it('extrai o ano do horizonte', () => {
    expect(dreamYear({ kind: 'year', year: 2027, day: null })).toBe(2027);
    expect(dreamYear({ kind: 'date', year: null, day: '2031-01-02' })).toBe(2031);
    expect(dreamYear({ kind: 'someday', year: null, day: null })).toBeNull();
  });
});
