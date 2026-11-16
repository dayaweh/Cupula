import { describe, expect, it } from 'vitest';
import { dayStartMs } from '../calendar-time.ts';
import type { RemoteEvent, RemoteEventBody } from './client.ts';
import {
  formatGoogleDateTime,
  fromRemoteEvent,
  mapRemoteOccurrence,
  toRemoteEventBody,
} from './map.ts';
import type { LocalEventInput, MapRemoteResult, MappedRemote } from './map.ts';

/**
 * Adaptador do evento (contrato da fase 3, 2.7, 6.3, S21, S29 e R10).
 */

const NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
const ZONE = 'America/Sao_Paulo';
const LISBON = 'Europe/Lisbon';
const CONTEXT = { now: NOW, fallbackTimeZone: ZONE };

function remoteEvent(overrides: Partial<RemoteEvent> = {}): RemoteEvent {
  return {
    id: 'evt_1',
    etag: '"r1"',
    updated: '2026-11-16T12:00:00.000Z',
    status: 'confirmed',
    eventType: 'default',
    summary: 'Reunião',
    description: null,
    location: null,
    hangoutLink: null,
    start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: ZONE },
    end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: ZONE },
    recurrence: null,
    recurringEventId: null,
    originalStartTime: null,
    reminders: null,
    iCalUID: null,
    extendedProperties: null,
    ...overrides,
  };
}

function echo(body: RemoteEventBody, id = 'evt_echo'): RemoteEvent {
  return {
    id,
    etag: '"r9"',
    updated: '2026-11-16T12:00:00.000Z',
    status: body.status,
    eventType: 'default',
    summary: body.summary,
    description: body.description,
    location: body.location,
    hangoutLink: null,
    start: body.start,
    end: body.end,
    recurrence: body.recurrence ?? null,
    recurringEventId: null,
    originalStartTime: null,
    reminders: body.reminders ?? null,
    iCalUID: body.iCalUID ?? null,
    extendedProperties: null,
  };
}

function mappedEvent(result: MapRemoteResult): Extract<MappedRemote, { type: 'event' }> {
  if (!result.ok) {
    throw new Error(`esperava mapeamento, veio ${result.reason}`);
  }
  if (result.mapped.type !== 'event') {
    throw new Error(`esperava evento, veio ${result.mapped.type}`);
  }
  return result.mapped;
}

function mappedInstance(result: MapRemoteResult): Extract<MappedRemote, { type: 'instance' }> {
  if (!result.ok) {
    throw new Error(`esperava mapeamento, veio ${result.reason}`);
  }
  if (result.mapped.type !== 'instance') {
    throw new Error(`esperava instância, veio ${result.mapped.type}`);
  }
  return result.mapped;
}

function localEvent(overrides: Partial<LocalEventInput> = {}): LocalEventInput {
  return {
    title: 'Reunião',
    description: 'pauta',
    location: 'Sala 1',
    allDay: false,
    startAt: Date.UTC(2026, 10, 16, 12, 0, 0),
    endAt: Date.UTC(2026, 10, 16, 13, 0, 0),
    startDate: null,
    endDate: null,
    timeZone: ZONE,
    rrule: null,
    status: 'confirmed',
    reminderMinutes: [10, 30],
    ...overrides,
  };
}

describe('fromRemoteEvent: evento único (2.7)', () => {
  it('mapeia hora com fuso e instante pelo offset da string', () => {
    const result = fromRemoteEvent(remoteEvent(), CONTEXT);
    const event = mappedEvent(result);
    expect(event.fields).toMatchObject({
      title: 'Reunião',
      allDay: false,
      startAt: Date.UTC(2026, 10, 16, 12, 0, 0),
      endAt: Date.UTC(2026, 10, 16, 13, 0, 0),
      startDate: null,
      endDate: null,
      timeZone: ZONE,
      rrule: null,
      reminderMinutes: null,
      status: 'confirmed',
    });
    expect(event.googleEventId).toBe('evt_1');
    expect(event.updatedAt).toBe(Date.UTC(2026, 10, 16, 12, 0, 0));
    expect(event.etag).toBe('"r1"');
  });

  it('dia inteiro: end.date exclusivo vira end_date inclusivo', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        start: { date: '2026-11-16' },
        end: { date: '2026-11-17' },
      }),
      CONTEXT,
    );
    const event = mappedEvent(result);
    expect(event.fields.allDay).toBe(true);
    expect(event.fields.startDate).toBe('2026-11-16');
    expect(event.fields.endDate).toBe('2026-11-16');
    expect(event.fields.startAt).toBe(dayStartMs('2026-11-16', ZONE));
    expect(event.fields.endAt).toBe(dayStartMs('2026-11-17', ZONE));
  });

  it('dia inteiro de vários dias devolve o último dia inclusivo', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        start: { date: '2026-11-16' },
        end: { date: '2026-11-19' },
      }),
      CONTEXT,
    );
    const event = mappedEvent(result);
    expect(event.fields.startDate).toBe('2026-11-16');
    expect(event.fields.endDate).toBe('2026-11-18');
  });

  it('end.date == start.date (zero dias) vira um dia e conta no status', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        start: { date: '2026-11-16' },
        end: { date: '2026-11-16' },
      }),
      CONTEXT,
    );
    const event = mappedEvent(result);
    expect(event.fields.endDate).toBe('2026-11-16');
    expect(result.ok && result.notes.zeroDayAllDay).toBe(true);
  });

  it('S21 — timeZone desconhecido cai no fuso do usuário sem mover o instante', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'Mars/Phobos' },
        end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'Mars/Phobos' },
      }),
      CONTEXT,
    );
    const event = mappedEvent(result);
    expect(event.fields.timeZone).toBe(ZONE);
    expect(event.fields.startAt).toBe(Date.UTC(2026, 10, 16, 12, 0, 0));
  });

  it('S21 — summary de 10 000 vira 300 e é contado', () => {
    const result = fromRemoteEvent(remoteEvent({ summary: 'a'.repeat(10_000) }), CONTEXT);
    const event = mappedEvent(result);
    expect(event.fields.title).toHaveLength(300);
    expect(result.ok && result.notes.truncated).toBe(true);
  });

  it('S21 — summary perde marcas de direção e controle', () => {
    const result = fromRemoteEvent(
      remoteEvent({ summary: '\u202eReunião\u2066\u0007 final' }),
      CONTEXT,
    );
    expect(mappedEvent(result).fields.title).toBe('Reunião final');
  });

  it('etag e updated inválidos viram nulos e não participam do "mais recente"', () => {
    const event = mappedEvent(
      fromRemoteEvent(remoteEvent({ etag: 'x'.repeat(200), updated: 'não é data' }), CONTEXT),
    );
    expect(event.etag).toBeNull();
    expect(event.updatedAt).toBeNull();
  });

  it('lembrete acima de 10 080 é descartado e contado', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 20_000 }] },
      }),
      CONTEXT,
    );
    const event = mappedEvent(result);
    expect(event.fields.reminderMinutes).toBeNull();
    expect(result.ok && result.notes.remindersDropped).toBe(1);
  });

  it('descrição com HTML não entra no app', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        description: '<p>Oi</p><script>alert(1)</script><img src=x onerror=alert(1)>',
      }),
      CONTEXT,
    );
    const event = mappedEvent(result);
    expect(event.fields.description).toBe('Oi\nalert(1)');
    expect(event.fields.description).not.toContain('<');
  });

  it('S21 — local com 10 000 vira 300', () => {
    const result = fromRemoteEvent(remoteEvent({ location: 'b'.repeat(10_000) }), CONTEXT);
    const event = mappedEvent(result);
    expect(event.fields.location).toHaveLength(300);
  });

  it('S29 — só hangoutLink https vira link_url', () => {
    for (const hostile of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '//evil.example/x',
      'http://evil.example/x',
      'https://user:senha@evil.example/x',
    ]) {
      const event = mappedEvent(fromRemoteEvent(remoteEvent({ hangoutLink: hostile }), CONTEXT));
      expect(event.fields.linkUrl).toBeNull();
    }
    const safe = mappedEvent(
      fromRemoteEvent(remoteEvent({ hangoutLink: 'https://meet.google.com/abc-defg' }), CONTEXT),
    );
    expect(safe.fields.linkUrl).toBe('https://meet.google.com/abc-defg');
  });

  it('S29 — local hostil continua texto e nunca vira link', () => {
    const event = mappedEvent(
      fromRemoteEvent(remoteEvent({ location: 'javascript:alert(1)' }), CONTEXT),
    );
    expect(event.fields.location).toBe('javascript:alert(1)');
    expect(event.fields.linkUrl).toBeNull();
  });

  it('lembretes: 4 offsets viram 3, método errado e minuto alto saem', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: 10 },
            { method: 'popup', minutes: 20 },
            { method: 'popup', minutes: 30 },
            { method: 'popup', minutes: 40 },
            { method: 'email', minutes: 50 },
            { method: 'popup', minutes: 20_000 },
          ],
        },
      }),
      CONTEXT,
    );
    const event = mappedEvent(result);
    expect(event.fields.reminderMinutes).toEqual([10, 20, 30]);
    expect(result.ok && result.notes.remindersDropped).toBe(3);
  });

  it('useDefault = true não copia o padrão do calendário', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        reminders: { useDefault: true, overrides: [{ method: 'popup', minutes: 10 }] },
      }),
      CONTEXT,
    );
    expect(mappedEvent(result).fields.reminderMinutes).toBeNull();
  });

  it('status diferente de confirmed é preservado', () => {
    const event = mappedEvent(fromRemoteEvent(remoteEvent({ status: 'tentative' }), CONTEXT));
    expect(event.fields.status).toBe('tentative');
  });

  it('recusa dateTime sem offset (não usa o fuso do processo)', () => {
    expect(
      fromRemoteEvent(
        remoteEvent({
          start: { dateTime: '2026-11-16T09:00:00' },
          end: { dateTime: '2026-11-16T10:00:00' },
        }),
        CONTEXT,
      ),
    ).toEqual({ ok: false, reason: 'invalid_time' });
  });

  it('recusa id inválido, tipo de evento e status desconhecido', () => {
    expect(fromRemoteEvent(remoteEvent({ id: '../x' }), CONTEXT)).toEqual({
      ok: false,
      reason: 'invalid_id',
    });
    expect(fromRemoteEvent(remoteEvent({ eventType: 'birthday' }), CONTEXT)).toEqual({
      ok: false,
      reason: 'unsupported_event_type',
    });
    expect(fromRemoteEvent(remoteEvent({ status: 'talvez' }), CONTEXT)).toEqual({
      ok: false,
      reason: 'invalid_status',
    });
  });

  it('recusa data irreal e duração inválida', () => {
    expect(
      fromRemoteEvent(
        remoteEvent({ start: { date: '2026-02-30' }, end: { date: '2026-03-01' } }),
        CONTEXT,
      ),
    ).toEqual({ ok: false, reason: 'invalid_time' });
    expect(
      fromRemoteEvent(
        remoteEvent({
          start: { dateTime: '2026-11-16T09:00:00-03:00' },
          end: { dateTime: '2026-11-16T09:00:00-03:00' },
        }),
        CONTEXT,
      ),
    ).toEqual({ ok: false, reason: 'invalid_duration' });
    expect(
      fromRemoteEvent(
        remoteEvent({
          start: { date: '2026-01-01' },
          end: { date: '2027-06-01' },
        }),
        CONTEXT,
      ),
    ).toEqual({ ok: false, reason: 'invalid_duration' });
  });
});

describe('fromRemoteEvent: cancelamento e série (2.7)', () => {
  it('cancelado sem recurringEventId é exclusão lógica', () => {
    const result = fromRemoteEvent(remoteEvent({ status: 'cancelled' }), CONTEXT);
    expect(result.ok && result.mapped).toEqual({ type: 'deleted', googleEventId: 'evt_1' });
  });

  it('cancelado com recurringEventId é exceção cancelled da série', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        id: 'serie_1_20261117T120000Z',
        status: 'cancelled',
        recurringEventId: 'serie_1',
        originalStartTime: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: ZONE },
        start: null,
        end: null,
        summary: null,
      }),
      CONTEXT,
    );
    const instance = mappedInstance(result);
    expect(instance.recurringEventId).toBe('serie_1');
    expect(instance.exception.kind).toBe('cancelled');
    expect(instance.exception.recurrenceAt).toBe(Date.UTC(2026, 10, 17, 12, 0, 0));
    expect(instance.exception.startAt).toBeNull();
  });

  it('instância confirmada é exceção override com os campos dela', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        id: 'serie_1_20261117T120000Z',
        recurringEventId: 'serie_1',
        originalStartTime: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: ZONE },
        start: { dateTime: '2026-11-17T11:00:00-03:00', timeZone: ZONE },
        end: { dateTime: '2026-11-17T12:00:00-03:00', timeZone: ZONE },
        summary: 'Remarcada',
        status: 'tentative',
      }),
      CONTEXT,
    );
    const instance = mappedInstance(result);
    expect(instance.exception).toMatchObject({
      kind: 'override',
      recurrenceAt: Date.UTC(2026, 10, 17, 12, 0, 0),
      startAt: Date.UTC(2026, 10, 17, 14, 0, 0),
      endAt: Date.UTC(2026, 10, 17, 15, 0, 0),
      title: 'Remarcada',
      allDay: false,
      status: 'tentative',
    });
  });

  it('EXDATE vira exceção cancelled e RDATE vira override', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        recurrence: ['RRULE:FREQ=DAILY', 'EXDATE:20261117T120000Z', 'RDATE:20261120T120000Z'],
      }),
      CONTEXT,
    );
    const event = mappedEvent(result);
    expect(event.fields.rrule).toBe('FREQ=DAILY');
    expect(event.exceptions).toHaveLength(2);
    expect(event.exceptions[0]).toMatchObject({
      kind: 'cancelled',
      recurrenceAt: Date.UTC(2026, 10, 17, 12, 0, 0),
      startAt: null,
      googleEventId: null,
    });
    expect(event.exceptions[1]).toMatchObject({
      kind: 'override',
      recurrenceAt: Date.UTC(2026, 10, 20, 12, 0, 0),
      startAt: Date.UTC(2026, 10, 20, 12, 0, 0),
    });
  });

  it('regra fora da gramática vira mirror com motivo', () => {
    const result = fromRemoteEvent(remoteEvent({ recurrence: ['RRULE:FREQ=HOURLY'] }), CONTEXT);
    if (!result.ok || result.mapped.type !== 'mirror') {
      throw new Error('esperava espelho');
    }
    expect(result.mapped.reason).toBe('unsupported_freq');
    expect(result.mapped.ruleText).toBe('RRULE:FREQ=HOURLY');
    expect(result.mapped.summary).toBe('Reunião');
  });

  it('cupula_event_id volta como identidade local', () => {
    const localId = '01234567-89ab-4cde-8f01-23456789abcd';
    const event = mappedEvent(
      fromRemoteEvent(remoteEvent({ extendedProperties: { cupula_event_id: localId } }), CONTEXT),
    );
    expect(event.cupulaEventId).toBe(localId);
  });

  it('cupula_exception_of religa o evento autônomo à série', () => {
    const result = fromRemoteEvent(
      remoteEvent({
        id: 'evt_autonomo',
        extendedProperties: {
          cupula_exception_of: 'serie_1',
          cupula_original_start: String(Date.UTC(2026, 10, 17, 12, 0, 0)),
        },
      }),
      CONTEXT,
    );
    const instance = mappedInstance(result);
    expect(instance.recurringEventId).toBe('serie_1');
    expect(instance.exception.kind).toBe('override');
    expect(instance.exception.recurrenceAt).toBe(Date.UTC(2026, 10, 17, 12, 0, 0));
    expect(instance.exception.googleEventId).toBe('evt_autonomo');
  });

  it('ocorrência espelho é evento independente com google_recurring_event_id', () => {
    const result = mapRemoteOccurrence(
      remoteEvent({
        id: 'serie_1_20261117T120000Z',
        recurringEventId: 'serie_1',
        originalStartTime: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: ZONE },
        start: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: ZONE },
        end: { dateTime: '2026-11-17T10:00:00-03:00', timeZone: ZONE },
      }),
      CONTEXT,
    );
    const event = mappedEvent(result);
    expect(event.fields.rrule).toBeNull();
    expect(event.googleRecurringEventId).toBe('serie_1');
  });
});

describe('toRemoteEventBody (2.7)', () => {
  it('evento com hora envia dateTime com offset e timeZone', () => {
    const body = toRemoteEventBody(localEvent());
    expect(body.start).toEqual({
      dateTime: '2026-11-16T09:00:00-03:00',
      timeZone: ZONE,
    });
    expect(body.end).toEqual({
      dateTime: '2026-11-16T10:00:00-03:00',
      timeZone: ZONE,
    });
  });

  it('dia inteiro envia date e end exclusivo', () => {
    const zone = ZONE;
    const body = toRemoteEventBody(
      localEvent({
        allDay: true,
        startAt: dayStartMs('2026-11-16', zone),
        endAt: dayStartMs('2026-11-17', zone),
        startDate: '2026-11-16',
        endDate: '2026-11-16',
      }),
    );
    expect(body.start).toEqual({ date: '2026-11-16' });
    expect(body.end).toEqual({ date: '2026-11-17' });
  });

  it('só envia os campos que modelamos: nada de attendees/Meet/anexos', () => {
    const body = toRemoteEventBody(localEvent());
    expect(Object.keys(body).sort()).toEqual([
      'description',
      'end',
      'location',
      'reminders',
      'start',
      'status',
      'summary',
    ]);
  });

  it('descrição e local nulos vão como null para limpar no PATCH', () => {
    const body = toRemoteEventBody(localEvent({ description: null, location: null }));
    expect(body.description).toBeNull();
    expect(body.location).toBeNull();
  });

  it('lembrete nulo não envia o campo; não nulo vira popup', () => {
    expect('reminders' in toRemoteEventBody(localEvent({ reminderMinutes: null }))).toBe(false);
    expect(toRemoteEventBody(localEvent({ reminderMinutes: [5] })).reminders).toEqual({
      useDefault: false,
      overrides: [{ method: 'popup', minutes: 5 }],
    });
  });

  it('série envia RRULE + EXDATE; sem série limpa com recurrence: [] quando pedido', () => {
    const body = toRemoteEventBody(localEvent({ rrule: 'FREQ=DAILY' }), {
      cancelledExceptions: [Date.UTC(2026, 10, 17, 12, 0, 0)],
    });
    expect(body.recurrence).toEqual(['RRULE:FREQ=DAILY', 'EXDATE:20261117T120000Z']);
    const cleared = toRemoteEventBody(localEvent(), { clearRecurrence: true });
    expect(cleared.recurrence).toEqual([]);
    expect('recurrence' in toRemoteEventBody(localEvent())).toBe(false);
  });

  it('iCalUID e extendedProperties entram quando pedidos', () => {
    const body = toRemoteEventBody(localEvent(), {
      iCalUID: 'abc@cupula.local',
      extendedProperties: { cupula_event_id: 'abc' },
    });
    expect(body.iCalUID).toBe('abc@cupula.local');
    expect(body.extendedProperties).toEqual({ private: { cupula_event_id: 'abc' } });
  });

  it('formatGoogleDateTime respeita o fuso e o offset', () => {
    expect(formatGoogleDateTime(Date.UTC(2026, 10, 16, 12, 0, 0), ZONE)).toEqual({
      dateTime: '2026-11-16T09:00:00-03:00',
      timeZone: ZONE,
    });
    expect(formatGoogleDateTime(Date.UTC(2026, 10, 16, 12, 0, 0), 'UTC')).toEqual({
      dateTime: '2026-11-16T12:00:00+00:00',
      timeZone: 'UTC',
    });
  });
});

describe('ida e volta sem perda (2.7 e R10)', () => {
  it('evento com hora em America/Sao_Paulo', () => {
    const local = localEvent();
    const back = mappedEvent(fromRemoteEvent(echo(toRemoteEventBody(local)), CONTEXT));
    expect(back.fields).toMatchObject({
      title: local.title,
      description: local.description,
      location: local.location,
      linkUrl: null,
      allDay: false,
      startAt: local.startAt,
      endAt: local.endAt,
      startDate: null,
      endDate: null,
      timeZone: ZONE,
      rrule: null,
      reminderMinutes: [10, 30],
      status: 'confirmed',
    });
  });

  it('evento com hora em Europe/Lisbon na virada do horário de verão', () => {
    const startAt = Date.parse('2026-03-29T09:00:00+01:00');
    const endAt = Date.parse('2026-03-29T10:30:00+01:00');
    const local = localEvent({
      startAt,
      endAt,
      timeZone: LISBON,
      reminderMinutes: null,
    });
    const back = mappedEvent(
      fromRemoteEvent(echo(toRemoteEventBody(local)), { now: NOW, fallbackTimeZone: LISBON }),
    );
    expect(back.fields.startAt).toBe(startAt);
    expect(back.fields.endAt).toBe(endAt);
    expect(back.fields.timeZone).toBe(LISBON);
  });

  it('evento de dia inteiro em dia de DST', () => {
    const startAt = dayStartMs('2026-03-29', LISBON);
    const endAt = dayStartMs('2026-03-30', LISBON);
    const local = localEvent({
      allDay: true,
      startAt,
      endAt,
      startDate: '2026-03-29',
      endDate: '2026-03-29',
      timeZone: LISBON,
      reminderMinutes: null,
    });
    const back = mappedEvent(
      fromRemoteEvent(echo(toRemoteEventBody(local)), { now: NOW, fallbackTimeZone: LISBON }),
    );
    expect(back.fields.allDay).toBe(true);
    expect(back.fields.startDate).toBe('2026-03-29');
    expect(back.fields.endDate).toBe('2026-03-29');
    expect(back.fields.startAt).toBe(startAt);
    expect(back.fields.endAt).toBe(endAt);
  });

  it('série com EXDATE volta com a mesma regra e as mesmas exceções', () => {
    const cancelledAt = Date.UTC(2026, 10, 17, 12, 0, 0);
    const local = localEvent({ rrule: 'FREQ=DAILY;INTERVAL=2' });
    const body = toRemoteEventBody(local, { cancelledExceptions: [cancelledAt] });
    const back = mappedEvent(fromRemoteEvent(echo(body), CONTEXT));
    expect(back.fields.rrule).toBe('FREQ=DAILY;INTERVAL=2');
    expect(back.exceptions).toHaveLength(1);
    expect(back.exceptions[0]).toMatchObject({
      kind: 'cancelled',
      recurrenceAt: cancelledAt,
    });
  });

  it('série de dia inteiro com EXDATE volta em VALUE=DATE', () => {
    const cancelledAt = dayStartMs('2026-11-17', ZONE);
    const local = localEvent({
      allDay: true,
      startAt: dayStartMs('2026-11-16', ZONE),
      endAt: dayStartMs('2026-11-17', ZONE),
      startDate: '2026-11-16',
      endDate: '2026-11-16',
      rrule: 'FREQ=DAILY',
      reminderMinutes: null,
    });
    const body = toRemoteEventBody(local, { cancelledExceptions: [cancelledAt] });
    expect(body.recurrence).toEqual(['RRULE:FREQ=DAILY', 'EXDATE;VALUE=DATE:20261117']);
    const back = mappedEvent(fromRemoteEvent(echo(body), CONTEXT));
    expect(back.fields.rrule).toBe('FREQ=DAILY');
    expect(back.exceptions[0]?.recurrenceAt).toBe(cancelledAt);
  });

  it('status tentative e descrição com quebra de linha sobrevivem', () => {
    const local = localEvent({
      status: 'tentative',
      description: 'linha 1\nlinha 2',
    });
    const back = mappedEvent(fromRemoteEvent(echo(toRemoteEventBody(local)), CONTEXT));
    expect(back.fields.status).toBe('tentative');
    expect(back.fields.description).toBe('linha 1\nlinha 2');
  });
});
