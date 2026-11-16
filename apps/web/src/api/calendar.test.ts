import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  createCalendar,
  createEvent,
  deleteCalendar,
  deleteEvent,
  duplicateEvent,
  getEvent,
  isEventConflict,
  linkEventPage,
  listCalendars,
  listEvents,
  moveEvent,
  reorderCalendars,
  setEventReminders,
  updateCalendar,
  updateEvent,
} from './calendar.ts';
import { isApiError } from './client.ts';

const DAY = 24 * 60 * 60 * 1_000;
const HOUR = 60 * 60 * 1_000;

/** Erro de uma chamada que deveria falhar, sem `as` para calar o tipo. */
async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente de Calendário: calendários', () => {
  it('lista, cria, altera a paleta e reordena', async () => {
    const api = new FakeApi().install();
    const pessoal = api.addCalendar('Pessoal', { palette: 'blue' });
    const trabalho = api.addCalendar('Trabalho', { palette: 'amber' });

    const listed = await listCalendars();
    expect(listed.items.map((item) => item.name)).toEqual(['Pessoal', 'Trabalho']);

    const created = await createCalendar({ name: 'Família', palette: 'green', isDefault: true });
    expect(created.name).toBe('Família');
    expect(created.isDefault).toBe(true);
    // Trocar o padrão desmarca o anterior (4.2).
    expect((await listCalendars()).items.find((item) => item.id === pessoal.id)?.isDefault).toBe(
      false,
    );

    const updated = await updateCalendar(trabalho.id, { palette: 'violet', isVisible: false });
    expect(updated.palette).toBe('violet');
    expect(updated.isVisible).toBe(false);

    const reordered = await reorderCalendars([trabalho.id, created.id, pessoal.id]);
    expect(reordered.items.map((item) => item.id)).toEqual([trabalho.id, created.id, pessoal.id]);
    expect(reordered.items.map((item) => item.position)).toEqual([0, 1, 2]);
  });

  it('recusa apagar calendário com evento e libera depois de apagar o evento', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({ calendarId: calendar.id, title: 'Dentista' });

    const blocked = await failureOf(deleteCalendar(calendar.id));
    expect(isApiError(blocked)).toBe(true);
    if (!isApiError(blocked)) throw new Error('Era para recusar o calendário com evento.');
    expect(blocked.status).toBe(409);

    await deleteEvent(event.id, { scope: 'all' });
    expect(await deleteCalendar(calendar.id)).toEqual({ ok: true, events: 0 });
    // Sem calendário nenhum, a leitura seguinte aplica o primeiro uso de novo e cria
    // "Pessoal" (4.2, `ensureDefault`) — o apagado não volta.
    const after = await listCalendars();
    expect(after.items).toHaveLength(1);
    expect(after.items[0]?.name).toBe('Pessoal');
    expect(after.items[0]?.id).not.toBe(calendar.id);
  });

  it('limita a ordem à lista completa de calendários vivos', async () => {
    const api = new FakeApi().install();
    const primeiro = api.addCalendar('Um');
    api.addCalendar('Dois');

    const error = await failureOf(reorderCalendars([primeiro.id]));
    expect(isApiError(error)).toBe(true);
    if (!isApiError(error)) throw new Error('Era para recusar a ordem parcial.');
    expect(error.status).toBe(400);
  });
});

describe('cliente de Calendário: eventos', () => {
  it('cria evento com horário e evento de dia inteiro derivando os instantes', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const start = Date.UTC(2026, 10, 15, 12, 0);

    const timed = await createEvent({
      calendarId: calendar.id,
      title: 'Almoço',
      allDay: false,
      startAt: start,
      endAt: start + HOUR,
      timeZone: 'America/Sao_Paulo',
      reminderMinutes: [60, 10],
    });
    expect(timed.revision).toBe(1);
    expect(timed.reminderMinutes).toEqual([10, 60]);
    expect(timed.exceptions).toEqual([]);

    const allDay = await createEvent({
      calendarId: calendar.id,
      title: 'Feriado',
      allDay: true,
      startDate: '2026-11-15',
      endDate: '2026-11-15',
      timeZone: 'America/Sao_Paulo',
    });
    // O fake trata o dia em UTC: 00:00 do dia até 00:00 do dia seguinte (2.2).
    expect(allDay.startAt).toBe(Date.UTC(2026, 10, 15));
    expect(allDay.endAt).toBe(Date.UTC(2026, 10, 16));
    expect(allDay.startDate).toBe('2026-11-15');
    expect(allDay.endDate).toBe('2026-11-15');
  });

  it('lista por faixa e por calendário, com a série recorrente dentro da janela', async () => {
    const api = new FakeApi().install();
    const pessoal = api.addCalendar('Pessoal');
    const trabalho = api.addCalendar('Trabalho', { palette: 'amber' });
    const start = Date.UTC(2026, 10, 2, 12, 0);

    api.addEvent({
      calendarId: pessoal.id,
      title: 'Semanal',
      startAt: start,
      endAt: start + HOUR,
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
    });
    api.addEvent({
      calendarId: trabalho.id,
      title: 'Pontual',
      startAt: Date.UTC(2026, 10, 25, 9, 0),
    });

    const week = await listEvents({
      from: Date.UTC(2026, 10, 16),
      to: Date.UTC(2026, 10, 23),
    });
    expect(week.items.map((item) => item.title)).toEqual(['Semanal']);

    const onlyWork = await listEvents({
      from: Date.UTC(2026, 10, 1),
      to: Date.UTC(2026, 11, 1),
      calendarId: trabalho.id,
    });
    expect(onlyWork.items.map((item) => item.title)).toEqual(['Pontual']);

    const unknown = await failureOf(
      listEvents({
        from: Date.UTC(2026, 10, 1),
        to: Date.UTC(2026, 10, 2),
        calendarId: api.id(),
      }),
    );
    expect(isApiError(unknown) && unknown.status === 404).toBe(true);
  });

  it('edita a série inteira e sobe a revisão', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({ calendarId: calendar.id, title: 'Reunião' });

    const result = await updateEvent(event.id, { baseRevision: 1, title: 'Reunião de equipe' });
    expect(result.revision).toBe(2);
    expect(result.split).toBeNull();
    expect((await getEvent(event.id)).title).toBe('Reunião de equipe');
  });

  it('409 de revisão vira EventConflictError com currentRevision e updatedAt', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({ calendarId: calendar.id, title: 'Dentista' });

    await updateEvent(event.id, { baseRevision: 1, title: 'Dentista (novo)' });
    const error = await failureOf(updateEvent(event.id, { baseRevision: 1, title: 'Outra aba' }));

    expect(isEventConflict(error)).toBe(true);
    if (!isEventConflict(error)) throw new Error('Era para ser conflito de revisão.');
    expect(error.eventId).toBe(event.id);
    expect(error.currentRevision).toBe(2);
    expect(error.updatedAt).toBe(api.now);
    // Nada foi gravado pelo envio perdedor.
    expect((await getEvent(event.id)).title).toBe('Dentista (novo)');
  });

  it('409 sem details sobe como ApiError, sem inventar conflito', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({ calendarId: calendar.id, title: 'Dentista' });
    api.force(`PATCH /events/${event.id}`, 409, 'conflict', 'O evento mudou.');

    const error = await failureOf(updateEvent(event.id, { baseRevision: 1, title: 'Novo' }));
    expect(isEventConflict(error)).toBe(false);
    expect(isApiError(error)).toBe(true);
    if (!isApiError(error)) throw new Error('Era para ser ApiError.');
    expect(error.status).toBe(409);
  });

  it('arrastar com escopo "só este" grava exceção da ocorrência', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const start = Date.UTC(2026, 10, 2, 12, 0);
    const event = api.addEvent({
      calendarId: calendar.id,
      title: 'Semanal',
      startAt: start,
      endAt: start + HOUR,
      rrule: 'FREQ=WEEKLY',
    });

    const result = await moveEvent(event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence: start,
      start: start + DAY,
      end: start + DAY + HOUR,
    });
    expect(result.split).toBeNull();
    // A revisão da série sobe mesmo com a escrita na exceção (bumpRevision no serviço, 2.8):
    // é o que o duplo passou a reproduzir depois do REV-2-06.
    expect(result.revision).toBe(2);

    const detail = await getEvent(event.id);
    expect(detail.exceptions).toHaveLength(1);
    expect(detail.exceptions[0]?.kind).toBe('override');
    expect(detail.exceptions[0]?.recurrenceAt).toBe(start);
    expect(detail.exceptions[0]?.startAt).toBe(start + DAY);
  });

  it('arrastar com escopo "este e os próximos" divide a série', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const start = Date.UTC(2026, 10, 2, 12, 0);
    const event = api.addEvent({
      calendarId: calendar.id,
      title: 'Semanal',
      startAt: start,
      endAt: start + HOUR,
      rrule: 'FREQ=WEEKLY',
    });

    const result = await updateEvent(event.id, {
      baseRevision: 1,
      scope: 'following',
      occurrence: start + 7 * DAY,
      title: 'Semanal (novo horário)',
    });
    expect(result.split).not.toBeNull();
    if (result.split === null) throw new Error('Era para dividir a série.');
    expect(result.split.oldEventId).toBe(event.id);
    expect(result.eventId).toBe(result.split.newEventId);

    const oldSeries = await getEvent(event.id);
    expect(oldSeries.rrule).toContain('UNTIL=');
    const newSeries = await getEvent(result.split.newEventId);
    expect(newSeries.title).toBe('Semanal (novo horário)');
    expect(newSeries.startAt).toBe(start + 7 * DAY);
  });

  it('apaga "só este" com exceção cancelada e "todos" com exclusão da série', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const start = Date.UTC(2026, 10, 2, 12, 0);
    const event = api.addEvent({
      calendarId: calendar.id,
      title: 'Semanal',
      startAt: start,
      endAt: start + HOUR,
      rrule: 'FREQ=WEEKLY',
    });

    const deleteThis = await failureOf(deleteEvent(event.id, { scope: 'this', occurrence: start }));
    expect(deleteThis).toBeNull();
    const detail = await getEvent(event.id);
    expect(detail.exceptions.map((item) => item.kind)).toEqual(['cancelled']);
    expect(detail.exceptions[0]?.startAt).toBeNull();

    // O DELETE vai com o escopo na query string e sem corpo.
    const call = api.callsTo('DELETE', `/events/${event.id}`)[0];
    expect(call?.query.get('scope')).toBe('this');
    expect(call?.query.get('occurrence')).toBe(String(start));
    expect(call?.rawBody).toBeUndefined();

    await deleteEvent(event.id, { scope: 'all' });
    const gone = await failureOf(getEvent(event.id));
    expect(isApiError(gone) && gone.status === 404).toBe(true);
  });

  it('recusa escopo por ocorrência que não pertence à regra (S9)', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const start = Date.UTC(2026, 10, 2, 12, 0);
    const event = api.addEvent({
      calendarId: calendar.id,
      title: 'Semanal',
      startAt: start,
      endAt: start + HOUR,
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
    });

    const error = await failureOf(
      deleteEvent(event.id, { scope: 'this', occurrence: start + 2 * DAY }),
    );
    expect(isApiError(error) && error.status === 400).toBe(true);
    expect((await getEvent(event.id)).exceptions).toEqual([]);
  });

  it('duplica a ocorrência como evento único', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const start = Date.UTC(2026, 10, 2, 12, 0);
    const event = api.addEvent({
      calendarId: calendar.id,
      title: 'Semanal',
      startAt: start,
      endAt: start + HOUR,
      rrule: 'FREQ=WEEKLY',
    });

    const copy = await duplicateEvent(event.id, { occurrence: start + 7 * DAY });
    expect(copy.id).not.toBe(event.id);
    expect(copy.rrule).toBeNull();
    expect(copy.startAt).toBe(start + 7 * DAY);
    expect(copy.exceptions).toEqual([]);
  });

  it('grava lembretes em ordem e liga a nota ao evento', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const page = api.addPage('Reunião');
    const event = api.addEvent({ calendarId: calendar.id, title: 'Reunião' });

    const withReminders = await setEventReminders(event.id, { minutes: [60, 10] });
    expect(withReminders.reminderMinutes).toEqual([10, 60]);

    const linked = await linkEventPage(event.id, { pageId: page.id });
    expect(linked.pageId).toBe(page.id);

    const missing = await failureOf(linkEventPage(event.id, { pageId: api.id() }));
    expect(isApiError(missing) && missing.status === 404).toBe(true);
  });

  it('valida a resposta pelo schema e recusa envelope fora do contrato', async () => {
    const api = new FakeApi().install();
    api.forced.set('GET /calendars', { status: 200, body: { items: [{ name: 'sem id' }] } });

    const error = await failureOf(listCalendars());
    expect(isApiError(error)).toBe(true);
    if (!isApiError(error)) throw new Error('Era para ser erro de resposta inválida.');
    expect(error.code).toBe('invalid_response');
  });
});
