import { describe, expect, it } from 'vitest';
import { dayStartMs } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { buildGoogleRecurrence, importRecurrence, mirrorReasonForRule } from './recurrence-map.ts';
import type { RecurrenceImport } from './recurrence-map.ts';

/**
 * `RRULE`/`EXDATE`/`RDATE` de ida e volta (contrato da fase 3, 2.7, 2.8 e S30).
 *
 * A gramática fechada da fase 2 não abre: o que não couber vira espelho com motivo fechado.
 */

const NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
const ZONE = 'America/Sao_Paulo';
const EXDATE_17 = Date.UTC(2026, 10, 17, 12, 0, 0);

function importRule(
  recurrence: readonly string[],
  allDay = false,
  timeZone = ZONE,
): RecurrenceImport {
  return importRecurrence({ recurrence, allDay, timeZone, now: NOW });
}

function requireRule(result: RecurrenceImport): Extract<RecurrenceImport, { kind: 'rule' }> {
  if (result.kind !== 'rule') {
    throw new Error(`esperava regra, veio ${result.kind}`);
  }
  return result;
}

function requireMirror(result: RecurrenceImport): Extract<RecurrenceImport, { kind: 'mirror' }> {
  if (result.kind !== 'mirror') {
    throw new Error(`esperava espelho, veio ${result.kind}`);
  }
  return result;
}

describe('S30 — ida e volta da regra', () => {
  it('regra canônica ⇄ RRULE: do Google sem mudança', () => {
    for (const rule of [
      'FREQ=DAILY',
      'FREQ=DAILY;INTERVAL=3',
      'FREQ=WEEKLY;BYDAY=MO,WE',
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;WKST=SU',
      'FREQ=MONTHLY;BYDAY=-1FR',
      'FREQ=MONTHLY;BYMONTHDAY=15',
      'FREQ=MONTHLY;BYSETPOS=1;BYDAY=2MO',
      'FREQ=YEARLY;BYMONTH=11;BYMONTHDAY=16',
      'FREQ=DAILY;UNTIL=20271231T000000Z',
      'FREQ=DAILY;COUNT=10',
    ]) {
      const first = requireRule(importRule([`RRULE:${rule}`]));
      expect(first.exceptions).toEqual([]);
      const lines = buildGoogleRecurrence({
        rrule: first.rrule,
        allDay: false,
        timeZone: ZONE,
        cancelled: [],
      });
      expect(lines).toEqual([`RRULE:${first.rrule}`]);
      const second = requireRule(importRule(lines ?? []));
      expect(second.rrule).toBe(first.rrule);
    }
  });

  it('EXDATE de evento com hora é UTC e volta ao mesmo instante', () => {
    const lines = buildGoogleRecurrence({
      rrule: 'FREQ=DAILY',
      allDay: false,
      timeZone: ZONE,
      cancelled: [EXDATE_17],
    });
    expect(lines).toEqual(['RRULE:FREQ=DAILY', 'EXDATE:20261117T120000Z']);
    const imported = requireRule(importRule(lines ?? []));
    expect(imported.rrule).toBe('FREQ=DAILY');
    expect(imported.exceptions).toEqual([
      { recurrenceAt: EXDATE_17, kind: 'cancelled', startAt: null },
    ]);
  });

  it('EXDATE de dia inteiro usa VALUE=DATE no fuso do evento', () => {
    const cancelled = dayStartMs('2026-11-17', ZONE);
    const lines = buildGoogleRecurrence({
      rrule: 'FREQ=DAILY',
      allDay: true,
      timeZone: ZONE,
      cancelled: [cancelled],
    });
    expect(lines).toEqual(['RRULE:FREQ=DAILY', 'EXDATE;VALUE=DATE:20261117']);
    const imported = requireRule(importRule(lines ?? [], true));
    expect(imported.exceptions).toEqual([
      { recurrenceAt: cancelled, kind: 'cancelled', startAt: null },
    ]);
  });

  it('EXDATE com TZID é interpretado no fuso do parâmetro', () => {
    const imported = requireRule(
      importRule(['RRULE:FREQ=DAILY', 'EXDATE;TZID=America/Sao_Paulo:20261117T090000']),
    );
    expect(imported.exceptions).toEqual([
      { recurrenceAt: EXDATE_17, kind: 'cancelled', startAt: null },
    ]);
  });

  it('RDATE vira exceção override com recurrence_at = start_at', () => {
    const instant = Date.UTC(2026, 10, 20, 12, 0, 0);
    const imported = requireRule(importRule(['RRULE:FREQ=DAILY', 'RDATE:20261120T120000Z']));
    expect(imported.exceptions).toEqual([
      { recurrenceAt: instant, kind: 'override', startAt: instant },
    ]);
  });

  it('lista de datas numa linha vira uma exceção por data', () => {
    const imported = requireRule(
      importRule(['RRULE:FREQ=WEEKLY', 'EXDATE:20261117T120000Z,20261118T120000Z']),
    );
    expect(imported.exceptions.map((exception) => exception.recurrenceAt)).toEqual([
      Date.UTC(2026, 10, 17, 12, 0, 0),
      Date.UTC(2026, 10, 18, 12, 0, 0),
    ]);
  });

  it('regra válida com exceção demais vira espelho', () => {
    const lines = ['RRULE:FREQ=DAILY'];
    for (let index = 0; index < 501; index += 1) {
      lines.push(`EXDATE;VALUE=DATE:2027${String((index % 12) + 1).padStart(2, '0')}15`);
    }
    // Datas repetidas não importam para a contagem: o teto é o da lista.
    const imported = requireMirror(importRule(lines, true));
    expect(imported.reason).toBe('too_many_exceptions');
  });
});

describe('regra fora da gramática vira espelho (2.8)', () => {
  const cases: readonly { readonly line: string; readonly reason: string }[] = [
    { line: 'RRULE:FREQ=HOURLY', reason: 'unsupported_freq' },
    { line: 'RRULE:FREQ=MINUTELY', reason: 'unsupported_freq' },
    { line: 'RRULE:FREQ=SECONDLY', reason: 'unsupported_freq' },
    { line: 'RRULE:FREQ=DAILY;BYHOUR=9', reason: 'unsupported_parts' },
    { line: 'RRULE:FREQ=YEARLY;BYYEARDAY=100', reason: 'unsupported_parts' },
    { line: 'RRULE:FREQ=YEARLY;BYWEEKNO=20', reason: 'unsupported_parts' },
    { line: 'RRULE:FREQ=DAILY;COUNT=501', reason: 'too_many' },
    { line: 'RRULE:FREQ=DAILY;INTERVAL=400', reason: 'too_many' },
    {
      line: 'RRULE:FREQ=DAILY;COUNT=3;UNTIL=20261231T000000Z',
      reason: 'unsupported_parts',
    },
    { line: 'RRULE:FREQ=DAILY;BYEASTER=1', reason: 'unsupported_parts' },
    { line: 'RRULE:FREQ=DAILY;UNTIL=20000101T000000Z', reason: 'unsupported_parts' },
    { line: 'RRULE:FREQ=DAILY;DTSTART=20261116T120000Z', reason: 'unsupported_parts' },
  ];

  it('cada família recebe o motivo fechado', () => {
    for (const { line, reason } of cases) {
      const imported = importRule([line]);
      expect(imported.kind).toBe('mirror');
      if (imported.kind === 'mirror') {
        expect(imported.reason).toBe(reason);
        expect(imported.ruleText.length).toBeLessThanOrEqual(2_000);
      }
    }
  });

  it('duas RRULE, EXRULE e linha malformada também vão ao espelho', () => {
    expect(requireMirror(importRule(['RRULE:FREQ=DAILY', 'RRULE:FREQ=WEEKLY'])).reason).toBe(
      'multi_rule',
    );
    expect(requireMirror(importRule(['RRULE:FREQ=DAILY', 'EXRULE:FREQ=DAILY'])).reason).toBe(
      'exrule',
    );
    expect(requireMirror(importRule(['RRULE:FREQ=DAILY', 'LIXO:1'])).reason).toBe(
      'unsupported_parts',
    );
    expect(requireMirror(importRule(['RRULE:FREQ=DAILY', 'EXDATE:20260230T120000Z'])).reason).toBe(
      'unsupported_parts',
    );
    expect(requireMirror(importRule([`RRULE:${'A'.repeat(600)}`])).reason).toBe(
      'unsupported_parts',
    );
    expect(requireMirror(importRule(['RDATE:20261120T120000Z'])).reason).toBe('unsupported_parts');
  });

  it('a heurística do motivo é estável', () => {
    expect(mirrorReasonForRule('FREQ=HOURLY')).toBe('unsupported_freq');
    expect(mirrorReasonForRule('FREQ=DAILY;BYHOUR=9')).toBe('unsupported_parts');
    expect(mirrorReasonForRule('FREQ=DAILY;COUNT=600')).toBe('too_many');
  });
});

describe('buildGoogleRecurrence', () => {
  it('evento único sem exceção não manda recurrence', () => {
    expect(
      buildGoogleRecurrence({ rrule: null, allDay: false, timeZone: ZONE, cancelled: [] }),
    ).toBeNull();
  });

  it('evento único com exceção é erro de programação', () => {
    expect(() =>
      buildGoogleRecurrence({
        rrule: null,
        allDay: false,
        timeZone: ZONE,
        cancelled: [EXDATE_17],
      }),
    ).toThrow(ValidationError);
  });

  it('aceita a regra com ou sem o prefixo RRULE:', () => {
    expect(
      buildGoogleRecurrence({
        rrule: 'RRULE:FREQ=DAILY',
        allDay: false,
        timeZone: ZONE,
        cancelled: [],
      }),
    ).toEqual(['RRULE:FREQ=DAILY']);
  });

  it('deduplica e ordena as exceções canceladas', () => {
    const lines = buildGoogleRecurrence({
      rrule: 'FREQ=DAILY',
      allDay: false,
      timeZone: ZONE,
      cancelled: [EXDATE_17, EXDATE_17, Date.UTC(2026, 10, 16, 12, 0, 0)],
    });
    expect(lines).toEqual([
      'RRULE:FREQ=DAILY',
      'EXDATE:20261116T120000Z',
      'EXDATE:20261117T120000Z',
    ]);
  });

  it('recusa exceção demais', () => {
    const cancelled = Array.from({ length: 501 }, (_, index) => NOW + index * 60_000);
    expect(() =>
      buildGoogleRecurrence({ rrule: 'FREQ=DAILY', allDay: false, timeZone: ZONE, cancelled }),
    ).toThrow(ValidationError);
  });
});
