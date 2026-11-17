import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { getAgendaFeed, getAgendaSources } from './agenda.ts';
import { moveEvent } from './calendar.ts';
import { isApiError } from './client.ts';

const HOUR = 60 * 60 * 1_000;
const DAY = 24 * HOUR;

const FROM = Date.UTC(2026, 10, 13);
const TO = Date.UTC(2026, 10, 14);

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

function dayWithEverything(): { api: FakeApi; calendarId: string; eventId: string } {
  const api = new FakeApi().install();
  const calendar = api.addCalendar('Pessoal', { palette: 'amber' });
  const page = api.addPage('Reunião de equipe');
  const event = api.addEvent({
    calendarId: calendar.id,
    title: 'Reunião',
    startAt: Date.UTC(2026, 10, 13, 10, 0),
    endAt: Date.UTC(2026, 10, 13, 11, 0),
    pageId: page.id,
  });
  api.addTask('Pagar contas', { dueDate: '2026-11-13' });
  api.addTask('Falar com a mãe', { dueAt: Date.UTC(2026, 10, 13, 15, 0) });
  api.addRoutine('Manhã', { startTime: '07:00', daysOfWeek: [5], steps: ['Água', 'Alongar'] });
  api.addReminder('Tomar remédio', Date.UTC(2026, 10, 13, 9, 0));
  api.addReminder('Revisar ata', Date.UTC(2026, 10, 13, 9, 30), 'pending', {
    entityType: 'page',
    entityId: page.id,
    blockId: api.id(),
  });
  // Lembrete preso ao evento: é aviso do item, não vira outro item na grade (2.6).
  api.addReminder('Reunião em 10 min', Date.UTC(2026, 10, 13, 9, 50), 'pending', {
    entityType: 'event',
    entityId: event.id,
  });
  return { api, calendarId: calendar.id, eventId: event.id };
}

describe('cliente da Agenda: feed', () => {
  it('junta evento, tarefa, rotina e lembrete na ordem do dia', async () => {
    dayWithEverything();

    const feed = await getAgendaFeed({ from: FROM, to: TO });
    expect(feed.truncated).toBe(false);
    expect(feed.nextCursor).toBeNull();
    expect(feed.items.map((item) => item.kind)).toEqual([
      'task',
      'routine',
      'reminder',
      'reminder',
      'event',
      'task',
    ]);
    expect(feed.items.map((item) => item.title)).toEqual([
      'Pagar contas',
      'Manhã',
      'Tomar remédio',
      'Revisar ata',
      'Reunião',
      'Falar com a mãe',
    ]);
  });

  it('marca dia inteiro, paleta da fonte e metadados de cada tipo', async () => {
    const { calendarId, eventId } = dayWithEverything();

    const feed = await getAgendaFeed({ from: FROM, to: TO });
    const allDay = feed.items[0];
    expect(allDay?.allDay).toBe(true);
    expect(allDay?.meta.status).toBe('open');
    expect(allDay?.meta.taskId).toBe(allDay?.id);

    const routine = feed.items[1];
    expect(routine?.palette).toBe('orange');
    expect(routine?.icon).toBe('list-checks');
    expect(routine?.meta.routineId).toBe(routine?.id);
    expect(routine?.meta.checkedSteps).toBe(0);
    expect(routine?.meta.totalSteps).toBe(2);

    const pageReminder = feed.items[3];
    expect(pageReminder?.kind).toBe('reminder');
    expect(pageReminder?.meta.pageId).not.toBeNull();
    expect(pageReminder?.meta.blockId).not.toBeNull();

    const event = feed.items[4];
    expect(event?.kind).toBe('event');
    expect(event?.palette).toBe('amber');
    expect(event?.icon).toBe('calendar-days');
    expect(event?.sourceId).toBe(calendarId);
    expect(event?.meta.eventId).toBe(eventId);
    expect(event?.meta.calendarId).toBe(calendarId);
  });

  it('filtra por fonte e pagina por cursor', async () => {
    dayWithEverything();

    const onlyEvents = await getAgendaFeed({ from: FROM, to: TO, sources: ['events'] });
    expect(onlyEvents.items.map((item) => item.kind)).toEqual(['event']);

    const tasksAndRoutines = await getAgendaFeed({
      from: FROM,
      to: TO,
      sources: ['tasks', 'routines'],
    });
    expect(tasksAndRoutines.items.map((item) => item.kind)).toEqual(['task', 'routine', 'task']);

    const first = await getAgendaFeed({ from: FROM, to: TO, limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    if (first.nextCursor === null) throw new Error('Era para ter próxima página.');
    const second = await getAgendaFeed({ from: FROM, to: TO, limit: 2, cursor: first.nextCursor });
    expect(second.items[0]?.title).toBe('Tomar remédio');
  });

  it('mostra a ocorrência movida no dia novo e some do dia antigo (2.1)', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const start = Date.UTC(2026, 10, 13, 10, 0);
    const event = api.addEvent({
      calendarId: calendar.id,
      title: 'Semanal',
      startAt: start,
      endAt: start + HOUR,
      rrule: 'FREQ=WEEKLY',
    });

    await moveEvent(event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence: start,
      start: start + DAY,
      end: start + DAY + HOUR,
    });

    const today = await getAgendaFeed({ from: FROM, to: TO });
    expect(today.items).toEqual([]);

    const tomorrow = await getAgendaFeed({ from: FROM + DAY, to: TO + DAY });
    expect(tomorrow.items.map((item) => item.title)).toEqual(['Semanal']);
    expect(tomorrow.items[0]?.occurrenceAt).toBe(start);
    expect(tomorrow.items[0]?.start).toBe(start + DAY);
  });

  it('recusa janela acima de 62 dias e intervalo invertido', async () => {
    new FakeApi().install();
    const wide = await failureOf(getAgendaFeed({ from: FROM, to: FROM + 63 * DAY }));
    expect(isApiError(wide) && wide.status === 400).toBe(true);

    const backwards = await failureOf(getAgendaFeed({ from: TO, to: FROM }));
    expect(isApiError(backwards) && backwards.status === 400).toBe(true);
  });

  it('lista as fontes com ícone e paletas', async () => {
    new FakeApi().install();
    const sources = await getAgendaSources();
    // Fase 4: o hábito entra como fonte própria do feed (contrato 2.8).
    expect(sources.items.map((item) => item.id)).toEqual([
      'events',
      'tasks',
      'routines',
      'reminders',
      'habits',
    ]);
    expect(sources.items[0]?.icon).toBe('calendar-days');
    expect(sources.items[1]?.icon).toBe('square-check');
    expect(sources.items[4]?.icon).toBe('list-checks');
    expect(sources.items.every((item) => item.palettes.length > 0)).toBe(true);
  });
});
