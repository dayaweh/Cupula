import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import {
  createEventValues,
  eventCreateInputFrom,
  eventUpdateInputFrom,
  eventValuesFromDetail,
} from './calendar-shell.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const TIME_ZONE = 'America/Sao_Paulo';

describe('valores do diálogo de evento com pessoas', () => {
  it('leva as pessoas do detalhe para o formulário e para as entradas', () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    const calendar = api.addCalendar('Pessoal', { isDefault: true });
    const event = api.addEvent({
      calendarId: calendar.id,
      title: 'Jantar com a Helena',
      personIds: [helena.id],
    });

    const values = eventValuesFromDetail(event, null, null);
    expect(values.people.map((person) => person.id)).toEqual([helena.id]);
    expect(eventCreateInputFrom(values, calendar.id).personIds).toEqual([helena.id]);
    expect(eventUpdateInputFrom(values, event.revision, null, null, undefined).personIds).toEqual([
      helena.id,
    ]);
    expect(
      eventUpdateInputFrom(values, event.revision, 'this', event.startAt, undefined),
    ).not.toHaveProperty('personIds');
  });

  it('cria um evento sem pessoas', () => {
    expect(createEventValues('2026-11-18', TIME_ZONE).people).toEqual([]);
  });
});
