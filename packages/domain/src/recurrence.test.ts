import { RRule } from 'rrule';
import { describe, expect, it, vi } from 'vitest';
import { isValidRrule } from '@cupula/contracts';
import { addDays, allDayRange, dayStartMs, zonedDateTimeToInstant } from './calendar-time.ts';
import { ValidationError } from './errors.ts';
import {
  createRecurrenceWork,
  defaultRecurrenceLimits,
  expandSeries,
  nextAfter,
  parseAndCanonicalize,
  splitRule,
} from './recurrence.ts';
import type {
  Occurrence,
  RecurrenceLimits,
  RecurrenceRange,
  SeriesException,
  SeriesInput,
} from './recurrence.ts';

const SAO_PAULO = 'America/Sao_Paulo';
const NEW_YORK = 'America/New_York';
const HOUR = 60 * 60 * 1_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 15, 12);
const LIMITS = defaultRecurrenceLimits(NOW);

function timedSeries(
  rrule: string | null,
  startDay = '2026-11-15',
  hour = '09:00',
  timeZone = SAO_PAULO,
  exceptions: readonly SeriesException[] = [],
): SeriesInput {
  const startAt = zonedDateTimeToInstant(startDay, hour, timeZone);
  return { startAt, endAt: startAt + HOUR, allDay: false, timeZone, rrule, exceptions };
}

function allDaySeries(
  rrule: string | null,
  startDay = '2026-11-15',
  endDay = startDay,
  timeZone = SAO_PAULO,
): SeriesInput {
  const { startAt, endAt } = allDayRange(startDay, endDay, timeZone);
  return { startAt, endAt, allDay: true, timeZone, rrule };
}

function rangeFrom(day: string, days: number, timeZone = SAO_PAULO): RecurrenceRange {
  return { from: dayStartMs(day, timeZone), to: dayStartMs(addDays(day, days), timeZone) };
}

function starts(occurrences: readonly Occurrence[]): number[] {
  return occurrences.map((occurrence) => occurrence.startAt);
}

/**
 * Menor de várias medidas do mesmo trabalho.
 *
 * O teto de 50 ms da 6.1 é sobre o trabalho do expansor, não sobre a pausa do escalonador:
 * sob a suíte inteira em paralelo uma medição isolada pega 60–70 ms de um processo
 * desalocado no meio, e o teste reprova sem que nada tenha ficado mais lento. Repetir e
 * ficar com a menor mede o trabalho de verdade — um laço de fato gasta segundos em
 * **todas** as rodadas, então a proteção continua valendo.
 */
const MEASURE_ROUNDS = 7;

function measure(run: () => void): number {
  let best = Number.POSITIVE_INFINITY;
  for (let round = 0; round < MEASURE_ROUNDS; round += 1) {
    const started = performance.now();
    run();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

/**
 * Instala a contagem de vezes que o expansor percorreu a regra. A checagem de "regra que
 * nunca casa" (6.1) tem de decidir **antes** de chamar o `rrule`; é essa contagem que
 * prova a ausência de laço, sem depender do relógio da máquina.
 */
function spyOnRuleWalking(): { walked: () => number; restore: () => void } {
  const spy = vi.spyOn(RRule.prototype, 'between');
  return {
    walked: () => spy.mock.calls.length,
    restore: () => {
      spy.mockRestore();
    },
  };
}

describe('regra de repetição: validação e forma canônica (6.1)', () => {
  it('uma fonte só: o veredito do contrato e o do serviço coincidem (REV-2-11)', () => {
    // Lista com os casos em que as duas gramáticas já divergiram e com os limites do 6.1.
    const rules = [
      'FREQ=DAILY',
      'FREQ=WEEKLY;BYDAY=MO,WE,FR',
      'FREQ=MONTHLY;BYDAY=1MO',
      'FREQ=MONTHLY;BYDAY=-1FR',
      'FREQ=MONTHLY;BYDAY=1MO,01MO',
      'FREQ=DAILY;INTERVAL=366',
      'FREQ=DAILY;INTERVAL=367',
      'FREQ=DAILY;COUNT=500',
      'FREQ=DAILY;COUNT=501',
      'FREQ=DAILY;BYMONTHDAY=01,1',
      'FREQ=DAILY;BYSETPOS=5',
      'FREQ=YEARLY;BYMONTH=12',
      'FREQ=DAILY;UNTIL=20270101T000000Z',
      'FREQ=DAILY;UNTIL=19000101T000000Z',
      'FREQ=DAILY;WKST=SU',
      'FREQ=DAILY;WKST=XX',
      'FREQ=DAILY;COUNT=2;UNTIL=20270101T000000Z',
      'FREQ=DAILY;BYHOUR=9',
    ];
    for (const rule of rules) {
      const routeSays = isValidRrule(rule);
      const serviceSays = ((): boolean => {
        try {
          parseAndCanonicalize(rule, LIMITS);
          return true;
        } catch {
          return false;
        }
      })();
      expect(serviceSays, rule).toBe(routeSays);
    }
    // E o caso que a rota aceitava e o serviço recusava agora é recusado pelos dois.
    expect(isValidRrule('FREQ=MONTHLY;BYDAY=1MO,01MO')).toBe(false);
    expect(() => parseAndCanonicalize('FREQ=MONTHLY;BYDAY=1MO,01MO', LIMITS)).toThrow(
      ValidationError,
    );
  });

  it('S1: recusa regras inválidas antes de tocar o parser', () => {
    const invalid = [
      'FREQ=MINUTELY',
      'FREQ=SECONDLY',
      'FREQ=DAILY;COUNT=100000',
      'FREQ=DAILY;COUNT=5;UNTIL=20270101T000000Z',
      'FREQ=DAILY;BYHOUR=9',
      'FREQ=DAILY;UNTIL=19000101T000000Z',
      'freq=daily',
      'FREQ=DAILY;BYMONTHDAY=0',
      'FREQ=DAILY;BYSETPOS=0',
      'FREQ=DAILY;COUNT=1;COUNT=2',
      'FREQ=DAILY;BYDAY=MO,MO',
      'FREQ=DAILY;UNTIL=20270101T000000',
      'FREQ=DAILY;UNTIL=20271301T000000Z',
      'FREQ=DAILY;BYSECOND=0',
      ';'.repeat(400),
      'FREQ=DAILY;'.concat('X'.repeat(600)),
    ];
    // A recusa é da lista fechada, **antes** do parser: a biblioteca `rrule` só é
    // instanciada para regra aceita, e `toString` é o caminho da forma canônica. A
    // contagem prova a ordem sem depender do tempo da máquina (6.1).
    const spy = vi.spyOn(RRule.prototype, 'toString');
    try {
      for (const rule of invalid) {
        expect(() => parseAndCanonicalize(rule, LIMITS)).toThrow(ValidationError);
      }
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('S1: as regras válidas canônicas expandem em menos de 50 ms na janela de 62 dias', () => {
    const valid = [
      'FREQ=DAILY;COUNT=500;INTERVAL=1',
      'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;INTERVAL=1',
      'FREQ=MONTHLY;BYMONTHDAY=31',
      'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29',
    ];
    const window = rangeFrom('2026-11-15', 62);
    for (const rule of valid) {
      const canonical = parseAndCanonicalize(rule, LIMITS);
      const series = timedSeries(canonical);
      let occurrences: readonly Occurrence[] = [];
      const elapsed = measure(() => {
        occurrences = expandSeries(series, window, LIMITS);
      });
      // O trabalho é limitado pelo teto de ocorrências da 6.4, e é isso que o teto de
      // tempo está protegendo: 62 dias nunca geram mais que a janela.
      expect(occurrences.length).toBeLessThanOrEqual(62);
      expect(elapsed).toBeLessThan(50);
    }
  });

  it('canonicaliza ordem das partes e omite o padrão', () => {
    expect(parseAndCanonicalize('WKST=SU;BYDAY=WE,MO;FREQ=WEEKLY', LIMITS)).toBe(
      'FREQ=WEEKLY;BYDAY=MO,WE;WKST=SU',
    );
    expect(parseAndCanonicalize('FREQ=DAILY;INTERVAL=1', LIMITS)).toBe('FREQ=DAILY');
    expect(parseAndCanonicalize('FREQ=MONTHLY;BYMONTHDAY=31,1', LIMITS)).toBe(
      'FREQ=MONTHLY;BYMONTHDAY=1,31',
    );
    expect(parseAndCanonicalize('FREQ=YEARLY;BYMONTH=11,2', LIMITS)).toBe(
      'FREQ=YEARLY;BYMONTH=2,11',
    );
    expect(parseAndCanonicalize('FREQ=WEEKLY;BYDAY=1FR,-1MO', LIMITS)).toBe(
      'FREQ=WEEKLY;BYDAY=-1MO,1FR',
    );
    expect(parseAndCanonicalize('FREQ=MONTHLY;BYDAY=MO;BYMONTHDAY=1,15;BYSETPOS=1', LIMITS)).toBe(
      'FREQ=MONTHLY;BYDAY=MO;BYMONTHDAY=1,15;BYSETPOS=1',
    );
    expect(parseAndCanonicalize('FREQ=DAILY;COUNT=500', LIMITS)).toBe('FREQ=DAILY;COUNT=500');
    expect(parseAndCanonicalize('FREQ=YEARLY;UNTIL=20270101T000000Z', LIMITS)).toBe(
      'FREQ=YEARLY;UNTIL=20270101T000000Z',
    );
  });

  it('a forma canônica volta a ser aceita sem mudar (round-trip)', () => {
    const rules = [
      'FREQ=DAILY',
      'FREQ=WEEKLY;BYDAY=-1MO,1FR;WKST=SU',
      'FREQ=MONTHLY;BYDAY=MO;BYMONTHDAY=1,15;BYSETPOS=-1',
      'FREQ=YEARLY;BYMONTH=2;UNTIL=20270101T000000Z',
    ];
    for (const rule of rules) {
      const canonical = parseAndCanonicalize(rule, LIMITS);
      expect(parseAndCanonicalize(canonical, LIMITS)).toBe(canonical);
    }
  });
});

describe('expansão de série', () => {
  it('S2: regra válida que nunca casa devolve vazio sem percorrer o calendário', () => {
    const series = timedSeries('FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30');
    const window = rangeFrom('2026-11-15', 62);
    const spy = spyOnRuleWalking();
    try {
      expect(expandSeries(series, window, LIMITS)).toEqual([]);
      expect(nextAfter(series, NOW, LIMITS)).toBeNull();
      // Zero chamadas ao iterador da biblioteca: a checagem de 6.1 decidiu antes.
      expect(spy.walked()).toBe(0);
    } finally {
      spy.restore();
    }
  });

  it('S2: outras famílias impossíveis não varrem o calendário', () => {
    const impossible = [
      'FREQ=DAILY;BYSETPOS=5',
      'FREQ=WEEKLY;BYSETPOS=5',
      'FREQ=MONTHLY;BYDAY=6MO',
      'FREQ=MONTHLY;BYMONTHDAY=1;BYSETPOS=2',
      'FREQ=YEARLY;BYSETPOS=2',
    ];
    const window = rangeFrom('2026-11-15', 62);
    const spy = spyOnRuleWalking();
    try {
      for (const rule of impossible) {
        const series = timedSeries(rule);
        expect(expandSeries(series, window, LIMITS), rule).toEqual([]);
        expect(nextAfter(series, NOW, LIMITS), rule).toBeNull();
      }
      expect(spy.walked()).toBe(0);
    } finally {
      spy.restore();
    }
  });

  it('SÉRIE antiga avança o dtstart por períodos e expande em milissegundos (SEG-2-01)', () => {
    const old: SeriesInput = {
      startAt: 0,
      endAt: HOUR,
      allDay: false,
      timeZone: SAO_PAULO,
      rrule: 'FREQ=DAILY',
    };
    const range: RecurrenceRange = { from: NOW, to: NOW + 62 * DAY };
    expect(expandSeries(old, range, LIMITS)).toHaveLength(62);

    // Aquece e mede a mediana de 10 rodadas. Antes do avanço do `dtstart` esta série (1970)
    // custava ~100 ms por expansão; a recente sempre custou poucos milissegundos.
    const times: number[] = [];
    for (let round = 0; round < 10; round += 1) {
      const startedAt = performance.now();
      expandSeries(old, range, LIMITS);
      times.push(performance.now() - startedAt);
    }
    times.sort((left, right) => left - right);
    expect(times[5]).toBeLessThan(25);
  });

  it('avanço do dtstart preserva a fase da regra (SEG-2-01)', () => {
    const window: RecurrenceRange = {
      from: zonedDateTimeToInstant('2026-11-16', '00:00', SAO_PAULO),
      to: zonedDateTimeToInstant('2026-12-01', '00:00', SAO_PAULO),
    };
    const starts = (series: SeriesInput): number[] =>
      expandSeries(series, window, LIMITS).map((occurrence) => occurrence.startAt);

    // Semanal com dois dias: 1970 e 2026, ambos começando numa segunda, mesma grade.
    const weeklyRule = 'FREQ=WEEKLY;BYDAY=MO,WE';
    const oldWeekly = timedSeries(weeklyRule, '1970-01-05', '09:00');
    const newWeekly = timedSeries(weeklyRule, '2026-11-02', '09:00');
    expect(starts(oldWeekly)).toEqual(starts(newWeekly));
    expect(starts(oldWeekly)).toHaveLength(5);

    // Mensal no último dia útil: a fase do ordinal também é preservada.
    const monthlyRule = 'FREQ=MONTHLY;BYDAY=-1FR';
    expect(starts(timedSeries(monthlyRule, '1970-01-30', '09:00'))).toEqual(
      starts(timedSeries(monthlyRule, '2026-10-30', '09:00')),
    );
  });

  it('UNTIL vencido é série terminada na leitura e regra inválida na escrita (SEG-2-02)', () => {
    const rule = 'FREQ=DAILY;UNTIL=20150101T000000Z';
    // Escrita: a janela de `UNTIL` continua sendo regra de entrada.
    expect(() => parseAndCanonicalize(rule, LIMITS)).toThrow(ValidationError);
    // Leitura: forma válida, `UNTIL` antigo → nenhuma ocorrência, sem exceção.
    expect(expandSeries(timedSeries(rule), { from: NOW, to: NOW + DAY }, LIMITS)).toEqual([]);
    expect(nextAfter(timedSeries(rule), NOW, LIMITS)).toBeNull();
  });

  it('ocorrência no extremo do `Date` não estoura o rrule (SEG-2-03)', () => {
    const series = timedSeries('FREQ=DAILY');
    const max = 8_640_000_000_000_000;
    // Os dois extremos do `timestampSchema` respondem "sem próxima", nunca um erro do rrule.
    expect(() => nextAfter(series, max, LIMITS)).not.toThrow();
    expect(nextAfter(series, max, LIMITS)).toBeNull();
    expect(nextAfter(series, max - 1, LIMITS)).toBeNull();
  });

  it('não confunde regra rara com regra impossível', () => {
    // 2029 começa numa segunda-feira, então o ano tem 53 segundas.
    const fiftyThird = timedSeries('FREQ=YEARLY;BYDAY=53MO', '2026-01-05');
    expect(starts(expandSeries(fiftyThird, rangeFrom('2029-12-30', 3), LIMITS))).toEqual([
      Date.UTC(2029, 11, 31, 12),
    ]);
    // `5MO` num mês existe em alguns meses; `BYSETPOS=5` num mês com cinco segundas existe.
    const fifth = timedSeries('FREQ=MONTHLY;BYDAY=MO;BYSETPOS=5', '2026-01-05');
    expect(expandSeries(fifth, rangeFrom('2029-01-01', 366), LIMITS).length).toBeGreaterThan(0);
  });

  it('expande a regra diária dentro da janela e respeita a duração', () => {
    const series = timedSeries('FREQ=DAILY;COUNT=3');
    const occurrences = expandSeries(series, rangeFrom('2026-11-15', 5), LIMITS);
    expect(starts(occurrences)).toEqual([
      Date.UTC(2026, 10, 15, 12),
      Date.UTC(2026, 10, 16, 12),
      Date.UTC(2026, 10, 17, 12),
    ]);
    for (const occurrence of occurrences) {
      expect(occurrence.endAt - occurrence.startAt).toBe(HOUR);
      expect(occurrence.recurrenceAt).toBe(occurrence.startAt);
      expect(occurrence.allDay).toBe(false);
    }
  });

  it('cancelled some e override substitui a ocorrência', () => {
    const series = timedSeries('FREQ=DAILY;COUNT=3', '2026-11-15', '09:00', SAO_PAULO, [
      { recurrenceAt: Date.UTC(2026, 10, 16, 12), kind: 'cancelled' },
      {
        recurrenceAt: Date.UTC(2026, 10, 17, 12),
        kind: 'override',
        startAt: Date.UTC(2026, 10, 17, 14),
        endAt: Date.UTC(2026, 10, 17, 14, 30),
      },
    ]);
    const occurrences = expandSeries(series, rangeFrom('2026-11-15', 5), LIMITS);
    expect(starts(occurrences)).toEqual([Date.UTC(2026, 10, 15, 12), Date.UTC(2026, 10, 17, 14)]);
    const moved = occurrences[1];
    expect(moved?.endAt).toBe(Date.UTC(2026, 10, 17, 14, 30));
    expect(moved?.recurrenceAt).toBe(Date.UTC(2026, 10, 17, 12));
  });

  it('campo nulo do override herda da série', () => {
    const series = timedSeries('FREQ=DAILY;COUNT=2', '2026-11-15', '09:00', SAO_PAULO, [
      {
        recurrenceAt: Date.UTC(2026, 10, 16, 12),
        kind: 'override',
        startAt: null,
        endAt: Date.UTC(2026, 10, 16, 15),
      },
    ]);
    const occurrences = expandSeries(series, rangeFrom('2026-11-15', 3), LIMITS);
    expect(starts(occurrences)).toEqual([Date.UTC(2026, 10, 15, 12), Date.UTC(2026, 10, 16, 12)]);
    expect(occurrences[1]?.endAt).toBe(Date.UTC(2026, 10, 16, 15));
  });

  it('override que move para dentro da janela uma ocorrência de fora é incluído', () => {
    const series = timedSeries('FREQ=WEEKLY;BYDAY=WE;COUNT=10', '2026-11-18', '09:00', SAO_PAULO, [
      {
        recurrenceAt: Date.UTC(2026, 10, 25, 12),
        kind: 'override',
        startAt: Date.UTC(2026, 10, 21, 15),
        endAt: Date.UTC(2026, 10, 21, 16),
      },
    ]);
    const occurrences = expandSeries(series, rangeFrom('2026-11-21', 1), LIMITS);
    expect(starts(occurrences)).toEqual([Date.UTC(2026, 10, 21, 15)]);
    expect(occurrences[0]?.recurrenceAt).toBe(Date.UTC(2026, 10, 25, 12));
  });

  it('dia inteiro expande como data local e mantém o fim inclusivo', () => {
    const series = allDaySeries('FREQ=DAILY;COUNT=3', '2026-11-15', '2026-11-16');
    const occurrences = expandSeries(series, rangeFrom('2026-11-15', 6), LIMITS);
    expect(occurrences).toHaveLength(3);
    expect(starts(occurrences)).toEqual([
      Date.UTC(2026, 10, 15, 3),
      Date.UTC(2026, 10, 16, 3),
      Date.UTC(2026, 10, 17, 3),
    ]);
    for (const occurrence of occurrences) {
      expect(occurrence.allDay).toBe(true);
      expect(occurrence.endAt - occurrence.startAt).toBe(2 * 24 * HOUR);
    }
  });

  it('dia inteiro em Nova York atravessa o horário de verão sem andar de dia', () => {
    const series = allDaySeries('FREQ=DAILY;COUNT=3', '2026-03-07', '2026-03-07', NEW_YORK);
    const occurrences = expandSeries(series, rangeFrom('2026-03-07', 4, NEW_YORK), LIMITS);
    expect(starts(occurrences)).toEqual([
      Date.UTC(2026, 2, 7, 5),
      Date.UTC(2026, 2, 8, 5),
      Date.UTC(2026, 2, 9, 4),
    ]);
    expect(occurrences.map((occurrence) => occurrence.allDay)).toEqual([true, true, true]);
  });

  it('evento com horário em Nova York mantém as 9h locais na virada do DST', () => {
    const series = timedSeries('FREQ=DAILY;COUNT=3', '2026-03-07', '09:00', NEW_YORK);
    const occurrences = expandSeries(series, rangeFrom('2026-03-07', 4, NEW_YORK), LIMITS);
    expect(starts(occurrences)).toEqual([
      Date.UTC(2026, 2, 7, 14),
      Date.UTC(2026, 2, 8, 13),
      Date.UTC(2026, 2, 9, 13),
    ]);
  });

  it('respeita BYSETPOS com o último dia útil do mês', () => {
    const series = timedSeries(
      'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
      '2026-11-01',
      '09:00',
    );
    const occurrences = expandSeries(series, rangeFrom('2026-11-01', 61), LIMITS);
    expect(starts(occurrences)).toEqual([Date.UTC(2026, 10, 30, 12), Date.UTC(2026, 11, 31, 12)]);
  });

  it('teto de ocorrências por série', () => {
    const limits: RecurrenceLimits = { ...LIMITS, maxOccurrences: 5 };
    const series = timedSeries('FREQ=DAILY;COUNT=100');
    const occurrences = expandSeries(series, rangeFrom('2026-11-15', 62), limits);
    expect(occurrences).toHaveLength(5);
  });

  it('teto de iterações por série', () => {
    const limits: RecurrenceLimits = { ...LIMITS, maxIterations: 3 };
    const series = timedSeries('FREQ=DAILY;COUNT=100');
    const occurrences = expandSeries(series, rangeFrom('2026-11-15', 62), limits);
    expect(occurrences).toHaveLength(3);
  });

  it('orçamento agregado desconta candidatos e sinaliza o corte com um candidato de sonda (SEG-2-01)', () => {
    const series = timedSeries('FREQ=DAILY');
    const window = rangeFrom('2026-11-15', 62);

    // Fatia pequena: o expansor gera o que cabia mais um candidato, que é a prova do corte.
    const small = createRecurrenceWork(10);
    const cut = expandSeries(series, window, LIMITS, small);
    expect(cut).toHaveLength(11);
    expect(small).toEqual({ remaining: 0, exhausted: true });

    // Fatia folgada: a série inteira cabe e o orçamento só é debitado.
    const ample = createRecurrenceWork(1_000);
    const full = expandSeries(series, window, LIMITS, ample);
    expect(full).toHaveLength(62);
    expect(ample.exhausted).toBe(false);
    expect(ample.remaining).toBeGreaterThanOrEqual(1_000 - 62);
    expect(ample.remaining).toBeLessThan(1_000);

    // Orçamento zerado ainda entrega a sonda, nunca uma série vazia sem aviso.
    const none = createRecurrenceWork(0);
    expect(expandSeries(series, window, LIMITS, none)).toHaveLength(1);
    expect(none.exhausted).toBe(true);
  });

  it('janela invertida é recusada', () => {
    const series = timedSeries('FREQ=DAILY;COUNT=3');
    expect(() => expandSeries(series, { from: NOW + 1, to: NOW }, LIMITS)).toThrow(ValidationError);
  });
});

describe('próxima ocorrência (parte de S15)', () => {
  it('tarefa recorrente avança um dia', () => {
    const series = timedSeries('FREQ=DAILY');
    const next = nextAfter(series, series.startAt, LIMITS);
    expect(next?.startAt).toBe(Date.UTC(2026, 10, 16, 12));
  });

  it('ocorrência no futuro depois de agora continua valendo', () => {
    const series = timedSeries('FREQ=DAILY;COUNT=2');
    const before = nextAfter(series, series.startAt - 1, LIMITS);
    expect(before?.startAt).toBe(series.startAt);
  });

  it('COUNT esgotado devolve "sem próxima"', () => {
    const series = timedSeries('FREQ=DAILY;COUNT=2');
    const second = Date.UTC(2026, 10, 16, 12);
    expect(nextAfter(series, series.startAt, LIMITS)?.startAt).toBe(second);
    expect(nextAfter(series, second, LIMITS)).toBeNull();
  });

  it('COUNT=1 esgota na primeira ocorrência', () => {
    const series = timedSeries('FREQ=DAILY;COUNT=1');
    expect(nextAfter(series, series.startAt, LIMITS)).toBeNull();
  });

  it('dia inteiro avança um dia local', () => {
    const series = allDaySeries('FREQ=DAILY');
    const next = nextAfter(series, series.startAt, LIMITS);
    expect(next?.startAt).toBe(Date.UTC(2026, 10, 16, 3));
    expect(next?.allDay).toBe(true);
  });

  it('evento único não tem próxima', () => {
    const series = timedSeries(null);
    expect(nextAfter(series, series.startAt - 1, LIMITS)?.startAt).toBe(series.startAt);
    expect(nextAfter(series, series.startAt, LIMITS)).toBeNull();
  });
});

describe('divisão de série: splitRule (2.10)', () => {
  const cutoff = Date.UTC(2026, 10, 18, 12); // quarta ocorrência da série diária

  it('recalcula COUNT e fecha a série velha com UNTIL', () => {
    const result = splitRule('FREQ=DAILY;COUNT=10', cutoff, LIMITS, {
      startAt: Date.UTC(2026, 10, 15, 12),
      timeZone: SAO_PAULO,
    });
    expect(result.before).toBe('FREQ=DAILY;UNTIL=20261118T115959Z');
    expect(result.after).toBe('FREQ=DAILY;COUNT=7');
  });

  it('corte na primeira ocorrência mantém o COUNT inteiro na série nova', () => {
    const result = splitRule('FREQ=DAILY;COUNT=4', Date.UTC(2026, 10, 15, 12), LIMITS, {
      startAt: Date.UTC(2026, 10, 15, 12),
      timeZone: SAO_PAULO,
    });
    expect(result.before).toBe('FREQ=DAILY;UNTIL=20261115T115959Z');
    expect(result.after).toBe('FREQ=DAILY;COUNT=4');
  });

  it('corte na última ocorrência deixa COUNT=1 na série nova', () => {
    const result = splitRule('FREQ=DAILY;COUNT=4', Date.UTC(2026, 10, 18, 12), LIMITS, {
      startAt: Date.UTC(2026, 10, 15, 12),
      timeZone: SAO_PAULO,
    });
    expect(result.after).toBe('FREQ=DAILY;COUNT=1');
  });

  it('sem COUNT, herda o UNTIL na série nova', () => {
    const result = splitRule(
      'FREQ=WEEKLY;BYDAY=MO;UNTIL=20270101T000000Z',
      Date.UTC(2026, 10, 30, 12),
      LIMITS,
      {
        startAt: Date.UTC(2026, 10, 16, 12),
        timeZone: SAO_PAULO,
      },
    );
    expect(result.before).toBe('FREQ=WEEKLY;UNTIL=20261130T115959Z;BYDAY=MO');
    expect(result.after).toBe('FREQ=WEEKLY;UNTIL=20270101T000000Z;BYDAY=MO');
  });

  it('sem COUNT nem UNTIL, a série nova continua infinita', () => {
    const result = splitRule('FREQ=DAILY', cutoff, LIMITS);
    expect(result.before).toBe('FREQ=DAILY;UNTIL=20261118T115959Z');
    expect(result.after).toBe('FREQ=DAILY');
  });

  it('COUNT sem início de série é recusado', () => {
    expect(() => splitRule('FREQ=DAILY;COUNT=10', cutoff, LIMITS)).toThrow(ValidationError);
  });

  it('corte que não é ocorrência da regra é recusado', () => {
    expect(() =>
      splitRule('FREQ=DAILY;COUNT=10', Date.UTC(2026, 10, 18, 13), LIMITS, {
        startAt: Date.UTC(2026, 10, 15, 12),
        timeZone: SAO_PAULO,
      }),
    ).toThrow(ValidationError);
  });

  it('corte depois do UNTIL é recusado', () => {
    expect(() =>
      splitRule('FREQ=DAILY;UNTIL=20261117T115959Z', Date.UTC(2026, 10, 18, 12), LIMITS, {
        startAt: Date.UTC(2026, 10, 15, 12),
        timeZone: SAO_PAULO,
      }),
    ).toThrow(ValidationError);
  });

  it('regra impossível é recusada sem percorrer a regra', () => {
    const spy = spyOnRuleWalking();
    try {
      expect(() =>
        splitRule('FREQ=DAILY;BYSETPOS=5', cutoff, LIMITS, {
          startAt: Date.UTC(2026, 10, 15, 12),
          timeZone: SAO_PAULO,
        }),
      ).toThrow(ValidationError);
      expect(spy.walked()).toBe(0);
    } finally {
      spy.restore();
    }
  });
});
