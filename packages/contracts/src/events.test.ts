import { describe, expect, it } from 'vitest';
import {
  eventCreateInputSchema,
  eventDetailSchema,
  eventDuplicateInputSchema,
  eventGetQueryInputSchema,
  eventListQueryInputSchema,
  eventListQuerySchema,
  eventMoveInputSchema,
  eventRemindersInputSchema,
  eventScopeQueryInputSchema,
  eventScopeQuerySchema,
  eventSummarySchema,
  eventUpdateInputSchema,
  eventWriteResultSchema,
  isValidRrule,
  LIMITS,
  rruleInputSchema,
  safeEventLink,
  timeZoneSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';
const DAY_MS = 24 * 60 * 60 * 1_000;
const START = Date.UTC(2026, 10, 15, 12, 0);
const END = START + 60 * 60 * 1_000;
const ZONE = 'America/Sao_Paulo';

const createInput = {
  calendarId: ID,
  title: 'Dentista',
  allDay: false,
  startAt: START,
  endAt: END,
  timeZone: ZONE,
};

describe('S1 — RRULE: forma e lista fechada de 6.1', () => {
  it('recusa as regras inválidas da lista em menos de 50 ms', () => {
    const invalid = [
      'FREQ=MINUTELY',
      'FREQ=DAILY;COUNT=100000',
      'FREQ=DAILY;COUNT=10;UNTIL=20270101T000000Z',
      'FREQ=DAILY;BYHOUR=10',
      'FREQ=DAILY;BYMONTHDAY=0',
      'FREQ=DAILY;INTERVAL=0',
      'FREQ=DAILY;UNTIL=19000101T000000Z',
      'RRULE:FREQ=DAILY',
      'FREQ=DAILY;SECONDLY',
      'freq=daily',
      ';'.repeat(400),
    ];
    for (const rule of invalid) {
      const started = performance.now();
      expect(rruleInputSchema.safeParse(rule).success).toBe(false);
      expect(isValidRrule(rule)).toBe(false);
      expect(performance.now() - started).toBeLessThan(50);
    }
  });

  it('aceita as regras válidas da lista em menos de 50 ms, sem interpretar datas', () => {
    const valid = [
      'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30',
      'FREQ=DAILY;COUNT=500;INTERVAL=1',
      'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;INTERVAL=1',
      'FREQ=MONTHLY;BYMONTHDAY=31',
      'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29',
      'FREQ=DAILY;UNTIL=20270101T000000Z',
      'FREQ=WEEKLY;BYDAY=1MO,-1FR;WKST=MO',
      'FREQ=MONTHLY;BYSETPOS=-1;BYDAY=FR',
    ];
    for (const rule of valid) {
      const started = performance.now();
      expect(rruleInputSchema.safeParse(rule).success).toBe(true);
      expect(performance.now() - started).toBeLessThan(50);
    }
  });

  it('recusa teto de tamanho, caracteres fora do alfabeto e parte repetida', () => {
    expect(rruleInputSchema.safeParse(`FREQ=DAILY;${'X'.repeat(500)}`).success).toBe(false);
    expect(rruleInputSchema.safeParse('FREQ=DAILY;BYDAY=MO;BYDAY=TU').success).toBe(false);
    expect(rruleInputSchema.safeParse('FREQ=DAILY; BYDAY=MO').success).toBe(false);
    expect(rruleInputSchema.safeParse('FREQ=DAILY;BYDAY=MO\n').success).toBe(false);
    expect(rruleInputSchema.safeParse('').success).toBe(false);
  });
});

describe('S4 — fuso IANA de 6.2', () => {
  it('aceita America/Sao_Paulo e UTC', () => {
    expect(timeZoneSchema.safeParse('America/Sao_Paulo').success).toBe(true);
    expect(timeZoneSchema.safeParse('Europe/Lisbon').success).toBe(true);
    expect(timeZoneSchema.safeParse('UTC').success).toBe(true);
  });

  it('aceita nomes IANA válidos que o Node não lista em supportedValuesOf', () => {
    // O Node só lista os canônicos do ICU; os nomes de Firefox, Safari e Google o `Intl` resolve.
    for (const zone of [
      'Asia/Kolkata',
      'Europe/Kyiv',
      'America/Argentina/Buenos_Aires',
      'Etc/UTC',
      'Asia/Calcutta',
      'Europe/Kiev',
    ]) {
      expect(timeZoneSchema.safeParse(zone).success).toBe(true);
    }
  });

  it('recusa caminho, nome inventado, vazio, texto longo e deslocamento', () => {
    const invalid = [
      '../../etc/passwd',
      'Foo/Bar',
      '',
      'A'.repeat(300),
      '+05:00',
      'America/Sao_Paulo\n',
      'America/Sao Paulo',
    ];
    for (const zone of invalid) {
      expect(timeZoneSchema.safeParse(zone).success).toBe(false);
    }
  });

  it('a mensagem não ecoa o valor recebido', () => {
    const result = timeZoneSchema.safeParse('Foo/Bar');
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('Fuso inválido.');
      expect(JSON.stringify(result.error.issues)).not.toContain('Foo/Bar');
    }
  });
});

describe('S5 — link do evento de 6.3', () => {
  it('aceita só http e https', () => {
    expect(safeEventLink('https://meet.example.com/abc?x=1')).toBe(
      'https://meet.example.com/abc?x=1',
    );
    expect(safeEventLink('http://localhost:3000/sala')).toBe('http://localhost:3000/sala');
    expect(safeEventLink('  https://exemplo.com/reuniao  ')).toBe('https://exemplo.com/reuniao');
  });

  it('recusa javascript, data, mailto, protocolo relativo, usuário/senha, CRLF e 2049', () => {
    const invalid = [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'mailto:alguem@exemplo.com',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'blob:https://exemplo.com/abc',
      '//evil.example/x',
      'https://usuario:senha@exemplo.com/',
      'https://exemplo.com/a b',
      'https://exemplo.com/\r\nX-Injected: 1',
      `https://exemplo.com/${'a'.repeat(2_049)}`,
      'https:sem-barras.example',
      '',
    ];
    for (const link of invalid) {
      expect(safeEventLink(link)).toBeNull();
      expect(eventCreateInputSchema.safeParse({ ...createInput, linkUrl: link }).success).toBe(
        false,
      );
    }
  });
});

describe('eventos — dia inteiro × com horário (2.2)', () => {
  it('aceita evento com horário e evento de dia inteiro', () => {
    expect(eventCreateInputSchema.safeParse(createInput).success).toBe(true);
    expect(
      eventCreateInputSchema.safeParse({
        ...createInput,
        allDay: true,
        startAt: undefined,
        endAt: undefined,
        startDate: '2026-11-15',
        endDate: '2026-11-16',
      }).success,
    ).toBe(true);
    const allDay = {
      calendarId: ID,
      title: 'Feriado',
      allDay: true,
      startDate: '2026-11-15',
      endDate: '2026-11-15',
      timeZone: ZONE,
    };
    expect(eventCreateInputSchema.safeParse(allDay).success).toBe(true);
    expect(
      eventCreateInputSchema.safeParse({
        ...allDay,
        startDate: '2026-11-16',
        endDate: '2026-11-15',
      }).success,
    ).toBe(false);
    expect(eventCreateInputSchema.safeParse({ ...allDay, endDate: undefined }).success).toBe(false);
  });

  it('recusa troca de instantes por datas e fim antes do início', () => {
    expect(
      eventCreateInputSchema.safeParse({
        ...createInput,
        startDate: '2026-11-15',
        endDate: '2026-11-15',
      }).success,
    ).toBe(false);
    expect(eventCreateInputSchema.safeParse({ ...createInput, endAt: START }).success).toBe(false);
    expect(eventCreateInputSchema.safeParse({ ...createInput, startAt: undefined }).success).toBe(
      false,
    );
    expect(
      eventCreateInputSchema.safeParse({ ...createInput, endAt: START + 365 * DAY_MS + 1 }).success,
    ).toBe(false);
    expect(
      eventCreateInputSchema.safeParse({ ...createInput, endAt: START + 365 * DAY_MS }).success,
    ).toBe(true);
  });

  it('recusa fuso inválido, campo extra e lembrete repetido', () => {
    expect(eventCreateInputSchema.safeParse({ ...createInput, timeZone: 'Foo/Bar' }).success).toBe(
      false,
    );
    expect(eventCreateInputSchema.safeParse({ ...createInput, convidados: [] }).success).toBe(
      false,
    );
    expect(
      eventCreateInputSchema.safeParse({ ...createInput, reminderMinutes: [10, 10] }).success,
    ).toBe(false);
    expect(
      eventCreateInputSchema.safeParse({ ...createInput, reminderMinutes: [10, 60, 120, 240] })
        .success,
    ).toBe(false);
    expect(
      eventCreateInputSchema.safeParse({ ...createInput, reminderMinutes: [10, 60, 10_081] })
        .success,
    ).toBe(false);
    expect(
      eventCreateInputSchema.safeParse({ ...createInput, reminderMinutes: [60, 10] }).success,
    ).toBe(true);
    expect(eventRemindersInputSchema.safeParse({ minutes: [] }).success).toBe(true);
  });

  it('aceita título vazio ("Sem título") e recusa título longo', () => {
    expect(eventCreateInputSchema.safeParse({ ...createInput, title: '' }).success).toBe(true);
    expect(
      eventCreateInputSchema.safeParse({ ...createInput, title: 'a'.repeat(301) }).success,
    ).toBe(false);
  });
});

describe('eventos — escrita com escopo e revisão (2.8 e 2.10)', () => {
  it('toda escrita exige baseRevision', () => {
    expect(eventUpdateInputSchema.safeParse({ title: 'Novo' }).success).toBe(false);
    expect(eventUpdateInputSchema.safeParse({ baseRevision: 1, title: 'Novo' }).success).toBe(true);
    expect(eventMoveInputSchema.safeParse({ start: START, end: END }).success).toBe(false);
    expect(
      eventMoveInputSchema.safeParse({ baseRevision: 1, start: START, end: END }).success,
    ).toBe(true);
  });

  it('patch vazio é recusado e escopo por ocorrência exige occurrence', () => {
    expect(eventUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(eventUpdateInputSchema.safeParse({ baseRevision: 1, scope: 'this' }).success).toBe(
      false,
    );
    expect(
      eventUpdateInputSchema.safeParse({
        baseRevision: 1,
        scope: 'this',
        occurrence: START,
        title: 'Só esta',
      }).success,
    ).toBe(true);
    expect(
      eventUpdateInputSchema.safeParse({ baseRevision: 1, scope: 'all', title: 'Todos' }).success,
    ).toBe(true);
  });

  it('mover aceita instantes ou datas, nunca os dois', () => {
    const dates = { startDate: '2026-11-16', endDate: '2026-11-16' };
    expect(eventMoveInputSchema.safeParse({ baseRevision: 1, ...dates }).success).toBe(true);
    expect(
      eventMoveInputSchema.safeParse({ baseRevision: 1, start: START, end: END, ...dates }).success,
    ).toBe(false);
    expect(
      eventMoveInputSchema.safeParse({ baseRevision: 1, startDate: '2026-11-16' }).success,
    ).toBe(false);
  });

  it('apagar exige occurring fora de "all"', () => {
    expect(eventScopeQuerySchema.safeParse({ scope: 'all' }).success).toBe(true);
    expect(eventScopeQuerySchema.safeParse({ scope: 'this' }).success).toBe(false);
    expect(eventScopeQuerySchema.safeParse({ scope: 'following', occurrence: START }).success).toBe(
      true,
    );
    expect(eventScopeQuerySchema.safeParse({ scope: 'all', other: 1 }).success).toBe(false);
  });

  it('duplicar exige a ocorrência', () => {
    expect(eventDuplicateInputSchema.safeParse({ occurrence: START }).success).toBe(true);
    expect(eventDuplicateInputSchema.safeParse({}).success).toBe(false);
  });

  it('resultado da escrita e consulta de faixa', () => {
    expect(
      eventWriteResultSchema.safeParse({
        eventId: ID,
        revision: 2,
        split: { oldEventId: ID, newEventId: ID },
      }).success,
    ).toBe(true);
    expect(
      eventWriteResultSchema.safeParse({ eventId: ID, revision: 2, split: null }).success,
    ).toBe(true);
    expect(eventListQuerySchema.parse({ from: START, to: END })).toMatchObject({ limit: 50 });
    expect(eventListQuerySchema.safeParse({ from: START, to: END, limit: '25' }).success).toBe(
      true,
    );
  });

  it('a variante de entrada aceita instante em texto, e é a que a rota usa (REV-2-13)', () => {
    expect(
      eventListQueryInputSchema.parse({
        from: String(START),
        to: String(END),
        calendarId: ID,
        limit: '25',
      }),
    ).toMatchObject({ from: START, to: END, calendarId: ID, limit: 25 });
    expect(eventListQueryInputSchema.safeParse({ from: 'nada', to: String(END) }).success).toBe(
      false,
    );
    expect(
      eventGetQueryInputSchema.parse({ occurrence: String(START), to: String(END) }),
    ).toMatchObject({ occurrence: START, to: END });
    expect(
      eventScopeQueryInputSchema.safeParse({ scope: 'following', occurrence: String(START) })
        .success,
    ).toBe(true);
    expect(eventScopeQueryInputSchema.safeParse({ scope: 'this' }).success).toBe(false);
  });

  it('a resposta do evento é validada como a API devolve', () => {
    const summary = {
      id: ID,
      calendarId: ID,
      title: 'Dentista',
      allDay: false,
      startAt: START,
      endAt: END,
      startDate: null,
      endDate: null,
      timeZone: ZONE,
      rrule: null,
      status: 'confirmed',
      revision: 1,
      origin: 'local',
      pageId: null,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(eventSummarySchema.safeParse(summary).success).toBe(true);
    expect(eventSummarySchema.safeParse({ ...summary, status: 'done' }).success).toBe(false);
  });

  it('o detalhe do bloco de tarefa traz taskId e taskOccurrenceAt só na saída (5.4)', () => {
    const detail = {
      id: ID,
      calendarId: ID,
      title: 'Trabalhar na reforma',
      allDay: false,
      startAt: START,
      endAt: END,
      startDate: null,
      endDate: null,
      timeZone: ZONE,
      rrule: null,
      status: 'confirmed',
      revision: 1,
      origin: 'local',
      pageId: null,
      createdAt: 1,
      updatedAt: 1,
      description: null,
      location: null,
      linkUrl: null,
      travelMinutes: null,
      reminderMinutes: null,
      exceptions: [],
    };
    expect(eventDetailSchema.safeParse(detail).success).toBe(true);
    expect(
      eventDetailSchema.parse({ ...detail, taskId: OTHER_ID, taskOccurrenceAt: START }),
    ).toMatchObject({ taskId: OTHER_ID, taskOccurrenceAt: START });
    expect(
      eventDetailSchema.safeParse({ ...detail, taskId: 'tarefa', taskOccurrenceAt: START }).success,
    ).toBe(false);
    const create = {
      calendarId: ID,
      title: 'Bloco',
      startAt: START,
      endAt: END,
      timeZone: ZONE,
    };
    expect(eventCreateInputSchema.safeParse(create).success).toBe(true);
    expect(eventCreateInputSchema.safeParse({ ...create, taskId: OTHER_ID }).success).toBe(false);
    expect(eventUpdateInputSchema.safeParse({ baseRevision: 1, taskId: OTHER_ID }).success).toBe(
      false,
    );
  });
});

describe('evento com pessoas (2.8)', () => {
  const person = { id: OTHER_ID, name: 'Helena Prado', nickname: 'Hel', photoFileId: ID };

  it('criação e edição aceitam até 50 pessoas', () => {
    expect(eventCreateInputSchema.safeParse({ ...createInput, personIds: [ID] }).success).toBe(
      true,
    );
    expect(
      eventCreateInputSchema.safeParse({
        ...createInput,
        personIds: Array.from({ length: LIMITS.eventPeople }, () => ID),
      }).success,
    ).toBe(true);
    expect(
      eventCreateInputSchema.safeParse({
        ...createInput,
        personIds: Array.from({ length: LIMITS.eventPeople + 1 }, () => ID),
      }).success,
    ).toBe(false);
    expect(eventUpdateInputSchema.safeParse({ baseRevision: 1, personIds: [] }).success).toBe(true);
    expect(
      eventUpdateInputSchema.safeParse({
        baseRevision: 1,
        personIds: Array.from({ length: LIMITS.eventPeople + 1 }, () => ID),
      }).success,
    ).toBe(false);
    expect(
      eventCreateInputSchema.safeParse({ ...createInput, personIds: ['helena'] }).success,
    ).toBe(false);
  });

  it('o detalhe devolve as pessoas e nunca como convidados no Google', () => {
    const detail = {
      ...createInput,
      id: OTHER_ID,
      status: 'confirmed',
      revision: 1,
      origin: 'local',
      pageId: null,
      startDate: null,
      endDate: null,
      rrule: null,
      createdAt: 1,
      updatedAt: 1,
      description: null,
      location: null,
      linkUrl: null,
      travelMinutes: null,
      reminderMinutes: null,
      exceptions: [],
    };
    expect(eventDetailSchema.safeParse({ ...detail, people: [person] }).success).toBe(true);
    expect(eventDetailSchema.safeParse({ ...detail, people: [] }).success).toBe(true);
    expect(
      eventDetailSchema.safeParse({ ...detail, people: [{ id: OTHER_ID, name: 'Helena' }] })
        .success,
    ).toBe(false);
    const withAttendees = eventDetailSchema.parse({
      ...detail,
      attendees: [{ email: 'helena@exemplo.com' }],
    });
    expect(withAttendees).not.toHaveProperty('attendees');
  });
});
