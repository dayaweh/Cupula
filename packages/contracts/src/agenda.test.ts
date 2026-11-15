import { describe, expect, it } from 'vitest';
import {
  AGENDA_ICONS,
  AGENDA_LIMITS,
  AGENDA_SOURCE_IDS,
  agendaFeedQuerySchema,
  agendaFeedSchema,
  agendaOccurrenceSchema,
  agendaRangeBounds,
  agendaSourceListSchema,
  agendaSourceSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const DAY_MS = 24 * 60 * 60 * 1_000;
const FROM = Date.UTC(2026, 10, 1);
const TO = FROM + 31 * DAY_MS;

describe('feed da agenda — listas fechadas', () => {
  it('as fontes e os ícones são as listas do contrato', () => {
    expect(AGENDA_SOURCE_IDS).toEqual(['events', 'tasks', 'routines', 'reminders']);
    expect(AGENDA_ICONS).toEqual(['calendar-days', 'square-check', 'list-checks', 'alarm-clock']);
    expect(AGENDA_LIMITS).toMatchObject({
      windowDays: 62,
      items: 1_000,
      itemsPerSource: 400,
    });
  });
});

describe('janela do feed (6.4)', () => {
  it('aceita até 62 dias e recusa 63', () => {
    const ok = agendaRangeBounds(FROM, FROM + 62 * DAY_MS);
    expect(ok).toEqual({ ok: true, from: FROM, to: FROM + 62 * DAY_MS });
    expect(agendaRangeBounds(FROM, FROM + 63 * DAY_MS)).toEqual({ ok: false, reason: 'window' });
  });

  it('recusa intervalo invertido, vazio e não inteiro', () => {
    expect(agendaRangeBounds(TO, FROM)).toEqual({ ok: false, reason: 'invalid' });
    expect(agendaRangeBounds(FROM, FROM)).toEqual({ ok: false, reason: 'invalid' });
    expect(agendaRangeBounds(FROM + 0.5, TO)).toEqual({ ok: false, reason: 'invalid' });
    expect(agendaRangeBounds(-1, TO)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('a query aplica a mesma regra', () => {
    expect(agendaFeedQuerySchema.safeParse({ from: FROM, to: TO }).success).toBe(true);
    expect(agendaFeedQuerySchema.safeParse({ from: FROM, to: FROM + 63 * DAY_MS }).success).toBe(
      false,
    );
    expect(agendaFeedQuerySchema.safeParse({ from: FROM }).success).toBe(false);
    expect(agendaFeedQuerySchema.parse({ from: FROM, to: TO })).toMatchObject({ limit: 50 });
  });

  it('fontes vêm como lista única, separadas por vírgula ou array', () => {
    expect(
      agendaFeedQuerySchema.parse({ from: FROM, to: TO, sources: 'events,reminders' }).sources,
    ).toEqual(['events', 'reminders']);
    expect(agendaFeedQuerySchema.parse({ from: FROM, to: TO, sources: ['tasks'] }).sources).toEqual(
      ['tasks'],
    );
    expect(
      agendaFeedQuerySchema.safeParse({ from: FROM, to: TO, sources: 'events,habitos' }).success,
    ).toBe(false);
    expect(
      agendaFeedQuerySchema.safeParse({ from: FROM, to: TO, sources: 'events,events' }).success,
    ).toBe(true);
  });
});

describe('ocorrência do feed (5.1)', () => {
  const occurrence = {
    kind: 'event',
    id: ID,
    occurrenceAt: FROM,
    title: 'Dentista',
    start: FROM,
    end: FROM + 3_600_000,
    allDay: false,
    timeZone: 'America/Sao_Paulo',
    palette: 'blue',
    icon: 'calendar-days',
    sourceId: ID,
    navigable: true,
    meta: {
      eventId: ID,
      calendarId: ID,
      travelMinutes: 20,
      link: 'https://meet.example.com/sala',
    },
  };

  it('valida o contrato fechado para toda fonte', () => {
    expect(agendaOccurrenceSchema.safeParse(occurrence).success).toBe(true);
    expect(agendaOccurrenceSchema.safeParse({ ...occurrence, kind: 'tarefa' }).success).toBe(false);
    expect(agendaOccurrenceSchema.safeParse({ ...occurrence, palette: '#1f6feb' }).success).toBe(
      false,
    );
    expect(agendaOccurrenceSchema.safeParse({ ...occurrence, icon: 'CalendarDays' }).success).toBe(
      false,
    );
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        meta: { taskId: ID, status: 'open', priority: 'high', checkedSteps: 2, totalSteps: 3 },
      }).success,
    ).toBe(true);
  });

  it('o feed tem teto de itens e marca truncamento', () => {
    expect(
      agendaFeedSchema.safeParse({ items: [occurrence], truncated: false, nextCursor: null })
        .success,
    ).toBe(true);
    expect(
      agendaFeedSchema.safeParse({
        items: Array.from({ length: AGENDA_LIMITS.items + 1 }, () => occurrence),
        truncated: true,
        nextCursor: null,
      }).success,
    ).toBe(false);
  });
});

describe('fontes do feed (5.1)', () => {
  it('cada fonte declara rótulo, ícone e paletas', () => {
    const source = {
      id: 'events',
      label: 'Eventos',
      icon: 'calendar-days',
      palettes: ['blue', 'amber'],
    };
    expect(agendaSourceSchema.safeParse(source).success).toBe(true);
    expect(agendaSourceSchema.safeParse({ ...source, id: 'habits' }).success).toBe(false);
    expect(agendaSourceSchema.safeParse({ ...source, palettes: [] }).success).toBe(false);
    expect(agendaSourceListSchema.safeParse({ items: [source] }).success).toBe(true);
  });
});
