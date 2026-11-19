import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TIME_ZONE,
  addDays,
  allDayRange,
  assertSupportedTimeZone,
  dayStartMs,
  dayTimeToWallClock,
  daysBetween,
  formatDay,
  instantAtWallClock,
  isSupportedTimeZone,
  parseDay,
  resolveTimeZone,
  toZonedParts,
  wallClockAt,
  weekdayName,
  weekdayOfDay,
  zonedDateTimeToInstant,
} from './calendar-time.ts';
import { ValidationError } from './errors.ts';

const SAO_PAULO = 'America/Sao_Paulo';
const NEW_YORK = 'America/New_York';
const UTC = 'UTC';

describe('calendário: dia inteiro como data local', () => {
  it('meia-noite local vira o instante UTC do fuso', () => {
    // São Paulo é UTC−3: 15/11/2026 00:00 local = 03:00 UTC.
    expect(dayStartMs('2026-11-15', SAO_PAULO)).toBe(Date.UTC(2026, 10, 15, 3));
    expect(dayStartMs('2026-11-15', UTC)).toBe(Date.UTC(2026, 10, 15));
  });

  it('o dia inteiro nasce como data local, sem andar um dia', () => {
    expect(formatDay(dayStartMs('2026-11-15', SAO_PAULO), SAO_PAULO)).toBe('2026-11-15');
    // 23:59 de 14/11 em UTC ainda é 14/11 em São Paulo.
    expect(formatDay(Date.UTC(2026, 10, 15, 2, 59), SAO_PAULO)).toBe('2026-11-14');
    expect(formatDay(Date.UTC(2026, 10, 15, 3), SAO_PAULO)).toBe('2026-11-15');
  });

  it('end_date é inclusivo e end_at é a meia-noite do dia seguinte', () => {
    expect(allDayRange('2026-11-15', '2026-11-15', SAO_PAULO)).toEqual({
      startAt: Date.UTC(2026, 10, 15, 3),
      endAt: Date.UTC(2026, 10, 16, 3),
    });
    expect(allDayRange('2026-11-15', '2026-11-17', SAO_PAULO)).toEqual({
      startAt: Date.UTC(2026, 10, 15, 3),
      endAt: Date.UTC(2026, 10, 18, 3),
    });
  });

  it('evento com horário vira instante UTC do fuso do evento', () => {
    expect(zonedDateTimeToInstant('2026-11-15', '09:00', SAO_PAULO)).toBe(
      Date.UTC(2026, 10, 15, 12),
    );
    expect(dayTimeToWallClock('2026-11-15', '09:00')).toBe(Date.UTC(2026, 10, 15, 9));
  });

  it('aritmética de data local não passa por fuso', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(daysBetween('2026-11-15', '2026-11-17')).toBe(2);
    expect(daysBetween('2026-11-17', '2026-11-15')).toBe(-2);
    expect(weekdayOfDay('2026-11-15')).toBe(0);
    expect(weekdayName(0)).toBe('domingo');
    expect(weekdayName(1)).toBe('segunda');
  });

  it('recusa data que não existe', () => {
    expect(() => parseDay('2026-02-30')).toThrow(ValidationError);
    expect(() => parseDay('2026-13-01')).toThrow(ValidationError);
    expect(() => parseDay('15/11/2026')).toThrow(ValidationError);
    expect(() => allDayRange('2026-11-17', '2026-11-15', SAO_PAULO)).toThrow(ValidationError);
  });
});

describe('calendário: horário de verão nos dois sentidos', () => {
  it('Nova York: hora que não existe cai no primeiro instante válido depois do buraco', () => {
    // 08/03/2026: o relógio pula de 02:00 para 03:00 (EDT, UTC−4).
    expect(zonedDateTimeToInstant('2026-03-08', '02:30', NEW_YORK)).toBe(Date.UTC(2026, 2, 8, 7));
    expect(formatDay(Date.UTC(2026, 2, 8, 7), NEW_YORK)).toBe('2026-03-08');
    expect(wallClockAt(Date.UTC(2026, 2, 8, 7), NEW_YORK)).toBe(Date.UTC(2026, 2, 8, 3));
  });

  it('Nova York: hora que existe duas vezes usa a primeira ocorrência', () => {
    // 01/11/2026: 02:00 volta para 01:00 (EST, UTC−5). 01:30 ocorre às 05:30Z e às 06:30Z.
    expect(zonedDateTimeToInstant('2026-11-01', '01:30', NEW_YORK)).toBe(
      Date.UTC(2026, 10, 1, 5, 30),
    );
    expect(zonedDateTimeToInstant('2026-11-01', '03:30', NEW_YORK)).toBe(
      Date.UTC(2026, 10, 1, 8, 30),
    );
  });

  it('São Paulo histórico: adiantamento à meia-noite e atraso às 23h', () => {
    // 04/11/2018: 00:00 virou 01:00 (UTC−2). A meia-noite não existiu.
    expect(dayStartMs('2018-11-04', SAO_PAULO)).toBe(Date.UTC(2018, 10, 4, 3));
    expect(wallClockAt(Date.UTC(2018, 10, 4, 3), SAO_PAULO)).toBe(Date.UTC(2018, 10, 4, 1));

    // 17/02/2019: 00:00 voltou para 23:00 do dia 16. 23:30 do dia 16 existe duas vezes;
    // a primeira ocorrência é 01:30Z (UTC−2).
    expect(zonedDateTimeToInstant('2019-02-16', '23:30', SAO_PAULO)).toBe(
      Date.UTC(2019, 1, 17, 1, 30),
    );
    expect(zonedDateTimeToInstant('2019-02-16', '22:30', SAO_PAULO)).toBe(
      Date.UTC(2019, 1, 17, 0, 30),
    );
    expect(dayStartMs('2019-02-17', SAO_PAULO)).toBe(Date.UTC(2019, 1, 17, 3));
  });

  it('relógio de parede e instante voltam um para o outro fora dos buracos', () => {
    const instants = [
      Date.UTC(2026, 0, 15, 12),
      Date.UTC(2026, 2, 8, 12),
      Date.UTC(2026, 10, 1, 12),
      Date.UTC(2018, 10, 4, 12),
    ];
    for (const instant of instants) {
      for (const zone of [SAO_PAULO, NEW_YORK, UTC]) {
        expect(instantAtWallClock(wallClockAt(instant, zone), zone)).toBe(instant);
      }
    }
  });

  it('partes do relógio local seguem o fuso', () => {
    const parts = toZonedParts(Date.UTC(2026, 10, 15, 12, 34, 56), SAO_PAULO);
    expect(parts).toEqual({
      year: 2026,
      month: 11,
      day: 15,
      hour: 9,
      minute: 34,
      second: 56,
      weekday: 0,
    });
  });
});

describe('fuso aceito: formato e resolução do Intl (6.2)', () => {
  it('aceita fusos IANA conhecidos e UTC explícito', () => {
    for (const zone of [SAO_PAULO, NEW_YORK, 'Europe/Lisbon', UTC]) {
      expect(isSupportedTimeZone(zone)).toBe(true);
      expect(assertSupportedTimeZone(zone)).toBe(zone);
    }
  });

  it('aceita nomes IANA válidos que o Node não lista em supportedValuesOf', () => {
    // Firefox, Safari e o Google mandam estes nomes; `Intl.supportedValuesOf` do Node só
    // devolve os canônicos do ICU e os recusava, e o evento caía no fuso padrão deslocado.
    for (const zone of [
      'Asia/Kolkata',
      'Europe/Kyiv',
      'America/Argentina/Buenos_Aires',
      'Etc/UTC',
      'Asia/Calcutta',
      'Europe/Kiev',
    ]) {
      expect(isSupportedTimeZone(zone)).toBe(true);
      expect(assertSupportedTimeZone(zone)).toBe(zone);
    }
  });

  it('recusa caminho, nome inventado, vazio, longo e deslocamento numérico', () => {
    const invalid = [
      '../../etc/passwd',
      'Foo/Bar',
      '',
      'x'.repeat(300),
      '+05:00',
      'America/Sao Paulo',
    ];
    for (const zone of invalid) {
      expect(isSupportedTimeZone(zone)).toBe(false);
      expect(() => assertSupportedTimeZone(zone)).toThrow(ValidationError);
    }
  });

  it('a mensagem de erro não ecoa o valor recebido', () => {
    try {
      assertSupportedTimeZone('../../etc/passwd');
      expect.unreachable('deveria recusar');
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      if (error instanceof ValidationError) {
        expect(error.message).toBe('Fuso inválido.');
        expect(error.message).not.toContain('passwd');
      }
    }
  });

  it('leitura cai para o fuso padrão quando o banco traz nome desconhecido', () => {
    expect(resolveTimeZone('Foo/Bar')).toBe(DEFAULT_TIME_ZONE);
    expect(resolveTimeZone('Foo/Bar', UTC)).toBe(UTC);
    expect(resolveTimeZone(SAO_PAULO)).toBe(SAO_PAULO);
  });
});
