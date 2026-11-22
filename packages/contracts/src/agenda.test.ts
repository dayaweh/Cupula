import { describe, expect, it } from 'vitest';
import {
  AGENDA_ICONS,
  AGENDA_KINDS,
  AGENDA_LIMITS,
  AGENDA_MAX_INSTANT,
  AGENDA_SOURCE_IDS,
  agendaFeedQueryInputSchema,
  agendaFeedQuerySchema,
  agendaFeedSchema,
  agendaOccurrenceSchema,
  agendaRangeBounds,
  agendaRangeErrorMessage,
  agendaSourceListSchema,
  agendaSourceSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';
const DAY_MS = 24 * 60 * 60 * 1_000;
const FROM = Date.UTC(2026, 10, 1);
const TO = FROM + 31 * DAY_MS;

describe('feed da agenda — listas fechadas', () => {
  it('as fontes e os ícones são as listas do contrato', () => {
    expect(AGENDA_SOURCE_IDS).toEqual([
      'events',
      'tasks',
      'routines',
      'reminders',
      'habits',
      'finance',
      'projects',
      'people',
      'travel',
    ]);
    expect(AGENDA_ICONS).toEqual([
      'calendar-days',
      'square-check',
      'list-checks',
      'alarm-clock',
      'wallet',
      'folder-kanban',
      'users-round',
      'plane',
      'ticket',
      'map-pin',
    ]);
    expect(AGENDA_KINDS).toEqual([
      'event',
      'task',
      'routine',
      'reminder',
      'habit',
      'bill',
      'project',
      'person',
      'trip',
      'trip_reservation',
      'trip_item',
    ]);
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

  it('recusa fim de janela fora do calendário aceito, com mensagem própria (SEG-2-09)', () => {
    const max = 8_640_000_000_000_000;
    expect(agendaRangeBounds(max - DAY_MS, max)).toEqual({ ok: false, reason: 'horizon' });
    expect(agendaRangeBounds(FROM, max)).toEqual({ ok: false, reason: 'window' });
    expect(agendaRangeBounds(AGENDA_MAX_INSTANT - DAY_MS, AGENDA_MAX_INSTANT).ok).toBe(true);
    expect(agendaRangeErrorMessage('horizon')).toBe(
      'O fim do feed passa do limite de data aceito.',
    );
    expect(agendaFeedQuerySchema.safeParse({ from: FROM, to: max }).success).toBe(false);
  });

  it('a query aplica a mesma regra', () => {
    expect(agendaFeedQuerySchema.safeParse({ from: FROM, to: TO }).success).toBe(true);
    expect(agendaFeedQuerySchema.safeParse({ from: FROM, to: FROM + 63 * DAY_MS }).success).toBe(
      false,
    );
    expect(agendaFeedQuerySchema.safeParse({ from: FROM }).success).toBe(false);
    expect(agendaFeedQuerySchema.parse({ from: FROM, to: TO })).toMatchObject({ limit: 50 });
  });

  it('a variante de entrada convierte os instantes de texto e mantém a janela (REV-2-13)', () => {
    expect(
      agendaFeedQueryInputSchema.parse({
        from: String(FROM),
        to: String(TO),
        sources: 'events,tasks',
      }),
    ).toMatchObject({ from: FROM, to: TO, sources: ['events', 'tasks'], limit: 50 });
    expect(
      agendaFeedQueryInputSchema.safeParse({
        from: String(FROM),
        to: String(FROM + 63 * DAY_MS),
      }).success,
    ).toBe(false);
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
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        kind: 'habit',
        icon: 'square-check',
        meta: { habitId: ID, value: 1.5, target: 3, unit: 'L', done: false },
      }).success,
    ).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        kind: 'habit',
        meta: { habitId: ID, value: 1.5, target: 3, unit: 'a'.repeat(25) },
      }).success,
    ).toBe(false);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        kind: 'bill',
        icon: 'wallet',
        meta: {
          billOrigin: 'recurrence',
          recurrenceId: ID,
          accountId: OTHER_ID,
          amountCents: 150_000,
          kind: 'expense',
        },
      }).success,
    ).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        kind: 'bill',
        icon: 'wallet',
        meta: { billOrigin: 'generated', accountId: OTHER_ID, amountCents: 1, kind: 'expense' },
      }).success,
    ).toBe(false);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        kind: 'bill',
        icon: 'wallet',
        meta: { billOrigin: 'statement', accountId: OTHER_ID, amountCents: 0, kind: 'expense' },
      }).success,
    ).toBe(false);
  });

  it('marcador de projeto (fase 6, I2): prazo ou marco com meta de projeto', () => {
    const deadline = {
      ...occurrence,
      kind: 'project',
      icon: 'folder-kanban',
      title: 'Reforma da cozinha',
      allDay: true,
      meta: { projectId: ID, projectName: 'Reforma da cozinha', projectItem: 'deadline' },
    };
    expect(agendaOccurrenceSchema.safeParse(deadline).success).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...deadline,
        meta: {
          projectId: ID,
          projectName: 'Reforma',
          milestoneId: OTHER_ID,
          projectItem: 'milestone',
        },
      }).success,
    ).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...deadline,
        meta: { projectId: ID, projectName: 'Reforma', projectItem: 'start' },
      }).success,
    ).toBe(false);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        kind: 'task',
        icon: 'square-check',
        palette: 'teal',
        meta: {
          taskId: ID,
          status: 'open',
          projectId: OTHER_ID,
          projectName: 'Reforma da cozinha',
          projectPalette: 'teal',
        },
      }).success,
    ).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        kind: 'task',
        meta: { taskId: ID, projectId: OTHER_ID, projectPalette: '#1f6feb' },
      }).success,
    ).toBe(false);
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
    expect(agendaSourceSchema.safeParse({ ...source, id: 'habit' }).success).toBe(false);
    expect(agendaSourceSchema.safeParse({ ...source, palettes: [] }).success).toBe(false);
    expect(agendaSourceListSchema.safeParse({ items: [source] }).success).toBe(true);
    expect(agendaSourceSchema.safeParse({ ...source, id: 'habits' }).success).toBe(true);
    expect(
      agendaSourceListSchema.safeParse({
        items: [{ ...source, id: 'habits', label: 'Hábitos' }],
      }).success,
    ).toBe(true);
    expect(
      agendaSourceSchema.safeParse({
        ...source,
        id: 'finance',
        label: 'Finanças',
        icon: 'wallet',
      }).success,
    ).toBe(true);
    expect(
      agendaSourceSchema.safeParse({
        ...source,
        id: 'projects',
        label: 'Projetos',
        icon: 'folder-kanban',
      }).success,
    ).toBe(true);
    expect(
      agendaFeedQuerySchema.safeParse({ from: FROM, to: TO, sources: 'projects' }).success,
    ).toBe(true);
  });
});

describe('marcador de pessoa (fase 7, 2.5)', () => {
  const birthday = {
    kind: 'person',
    id: ID,
    occurrenceAt: FROM,
    title: 'Helena Prado · 34 anos',
    start: FROM,
    end: FROM,
    allDay: true,
    timeZone: 'America/Sao_Paulo',
    palette: 'magenta',
    icon: 'users-round',
    sourceId: null,
    navigable: true,
    meta: { personId: ID, personName: 'Helena Prado', personItem: 'birthday', age: 34 },
  };

  it('o aniversário é dia inteiro, magenta e com a pessoa no meta', () => {
    expect(agendaOccurrenceSchema.safeParse(birthday).success).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...birthday,
        title: 'Helena Prado · Casamento',
        meta: {
          personId: ID,
          personName: 'Helena Prado',
          personItem: 'date',
          dateId: OTHER_ID,
          label: 'Casamento',
        },
      }).success,
    ).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...birthday,
        meta: { personId: ID, personName: 'Helena Prado', personItem: 'anniversary' },
      }).success,
    ).toBe(false);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...birthday,
        meta: { personId: ID, personName: 'Helena Prado', personItem: 'birthday', age: -1 },
      }).success,
    ).toBe(false);
    expect(agendaOccurrenceSchema.safeParse({ ...birthday, palette: 'teal' }).success).toBe(true);
    expect(agendaOccurrenceSchema.safeParse({ ...birthday, icon: 'calendar-days' }).success).toBe(
      true,
    );
  });

  it('a fonte people entra na query e na lista de fontes', () => {
    expect(agendaFeedQuerySchema.safeParse({ from: FROM, to: TO, sources: 'people' }).success).toBe(
      true,
    );
    expect(
      agendaFeedQueryInputSchema.safeParse({
        from: String(FROM),
        to: String(TO),
        sources: 'events,people',
      }).success,
    ).toBe(true);
    const source = { id: 'people', label: 'Pessoas', icon: 'users-round', palettes: ['magenta'] };
    expect(agendaSourceSchema.safeParse(source).success).toBe(true);
    expect(
      agendaSourceListSchema.safeParse({
        items: [
          { id: 'events', label: 'Eventos', icon: 'calendar-days', palettes: ['blue'] },
          { id: 'people', label: 'Pessoas', icon: 'users-round', palettes: ['magenta'] },
        ],
      }).success,
    ).toBe(true);
  });
});
