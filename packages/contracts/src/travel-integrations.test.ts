import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_ENTITY_TYPES,
  AGENDA_ICONS,
  AGENDA_KINDS,
  AGENDA_SOURCE_IDS,
  DEFAULT_SETTINGS,
  REMINDER_SOURCES,
  agendaOccurrenceSchema,
  activityEntrySchema,
  financeTransactionCreateInputSchema,
  financeTransactionListQuerySchema,
  financeTransactionSchema,
  pageAttachedSchema,
  personDetailSchema,
  settingsPatchSchema,
  settingsSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

describe('agenda — fonte Viagens (2.4, 5.8)', () => {
  it('as listas sobem para 9 fontes, 11 tipos e 10 ícones', () => {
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
  });

  it('a faixa da viagem, a reserva e o item do roteiro entram no feed', () => {
    const base = {
      id: ID,
      occurrenceAt: 1_806_900_000_000,
      title: 'Lisboa e Porto 2027',
      start: 1_806_900_000_000,
      end: 1_807_500_000_000,
      allDay: true,
      timeZone: 'Europe/Lisbon',
      palette: 'teal',
      navigable: true,
      sourceId: null,
    };
    expect(
      agendaOccurrenceSchema.safeParse({
        ...base,
        kind: 'trip',
        icon: 'plane',
        meta: { tripId: ID, tripName: 'Lisboa e Porto 2027', tripStatus: 'booked' },
      }).success,
    ).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...base,
        kind: 'trip_reservation',
        icon: 'ticket',
        allDay: false,
        meta: {
          tripId: ID,
          reservationId: OTHER_ID,
          reservationType: 'stay',
          place: 'Porto',
          confirmationCode: 'HTL9',
        },
      }).success,
    ).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...base,
        kind: 'trip_item',
        icon: 'map-pin',
        allDay: false,
        meta: { tripId: ID, itemId: OTHER_ID, place: 'Sintra' },
      }).success,
    ).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...base,
        kind: 'trip',
        icon: 'plane',
        meta: { tripId: ID, tripStatus: 'sonho' },
      }).success,
    ).toBe(false);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...base,
        kind: 'trip',
        icon: 'plane',
        meta: { tripId: ID, tripName: 'a'.repeat(121) },
      }).success,
    ).toBe(false);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...base,
        kind: 'trip_reservation',
        icon: 'ticket',
        meta: { tripId: ID, reservationId: OTHER_ID, reservationType: 'cruise' },
      }).success,
    ).toBe(false);
  });
});

describe('sino — a reserva de viagem (2.3, 5.8)', () => {
  it('a fonte travel_reservation entra na lista fechada', () => {
    expect(REMINDER_SOURCES).toContain('travel_reservation');
    expect(REMINDER_SOURCES).toContain('dream_revisit');
    expect(REMINDER_SOURCES).toContain('dream_realized');
    expect(REMINDER_SOURCES).toHaveLength(16);
  });
});

describe('ajustes — Recursos online (2.13)', () => {
  it('o padrão é ligado e o patch aceita o bloco', () => {
    expect(DEFAULT_SETTINGS.online).toEqual({ enabled: true });
    expect(settingsSchema.parse(DEFAULT_SETTINGS).online).toEqual({ enabled: true });
    expect(settingsPatchSchema.safeParse({ online: { enabled: false } }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ online: { enabled: true } }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ online: { enabled: 'sim' } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ online: { enabled: true, extra: 1 } }).success).toBe(
      false,
    );
    expect(settingsPatchSchema.safeParse({ online: true }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, online: undefined }).success).toBe(true);
    expect(
      settingsSchema.safeParse({ ...DEFAULT_SETTINGS, online: { enabled: true, extra: 1 } })
        .success,
    ).toBe(false);
  });
});

describe('Finanças — lançamento de viagem (2.7, 5.8)', () => {
  const transaction = {
    id: ID,
    kind: 'expense',
    day: '2027-03-04',
    amountCents: 27_540,
    accountId: ID,
    transferAccountId: null,
    categoryId: OTHER_ID,
    description: 'Jantar',
    note: 'Viagem: Lisboa 2027',
    paymentMethod: null,
    status: 'cleared',
    statementMonth: null,
    installmentGroupId: null,
    installmentIndex: null,
    installmentCount: null,
    recurrenceId: null,
    occurrenceDay: null,
    importBatchId: null,
    autoClear: false,
    pageId: null,
    revision: 1,
    tagIds: [],
    attachmentCount: 0,
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
  };

  it('a saída ganha o vínculo e o selo com o valor original', () => {
    expect(financeTransactionSchema.safeParse(transaction).success).toBe(true);
    expect(
      financeTransactionSchema.safeParse({ ...transaction, travelExpenseId: ID }).success,
    ).toBe(true);
    expect(
      financeTransactionSchema.safeParse({
        ...transaction,
        travelExpenseId: ID,
        travel: {
          tripId: OTHER_ID,
          tripName: 'Lisboa e Porto 2027',
          expenseId: ID,
          amountMinor: 4_500,
          currency: 'EUR',
          rateScaled: 612_000_000,
        },
      }).success,
    ).toBe(true);
    expect(
      financeTransactionSchema.safeParse({
        ...transaction,
        travel: {
          tripId: OTHER_ID,
          tripName: 'x',
          expenseId: ID,
          amountMinor: 0,
          currency: 'EUR',
          rateScaled: 1,
        },
      }).success,
    ).toBe(false);
  });

  it('o filtro Viagens entra na lista e na exportação', () => {
    expect(
      financeTransactionListQuerySchema.safeParse({
        from: '2027-03-01',
        to: '2027-03-31',
        travel: '1',
      }).success,
    ).toBe(true);
    expect(
      financeTransactionListQuerySchema.parse({
        from: '2027-03-01',
        to: '2027-03-31',
        travel: '0',
      }).travel,
    ).toBe(false);
    expect(
      financeTransactionListQuerySchema.safeParse({
        from: '2027-03-01',
        to: '2027-03-31',
        travelTripId: ID,
      }).success,
    ).toBe(true);
    expect(
      financeTransactionListQuerySchema.safeParse({
        from: '2027-03-01',
        to: '2027-03-31',
        travel: 'sim',
      }).success,
    ).toBe(false);
  });

  it('a escrita não aceita travelExpenseId nem o selo', () => {
    const input = {
      kind: 'expense',
      day: '2027-03-04',
      amountCents: 27_540,
      accountId: ID,
      categoryId: OTHER_ID,
      description: 'Jantar',
    };
    expect(financeTransactionCreateInputSchema.safeParse(input).success).toBe(true);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...input, travelExpenseId: ID }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({
        ...input,
        travel: { tripId: ID },
      }).success,
    ).toBe(false);
  });
});

describe('nota ligada à viagem (2.12, 5.8)', () => {
  it('o painel attached lista a viagem', () => {
    expect(
      pageAttachedSchema.safeParse({
        tasks: [],
        events: [],
        reminders: [],
        travelTrip: { id: ID, name: 'Lisboa e Porto 2027' },
      }).success,
    ).toBe(true);
    expect(
      pageAttachedSchema.safeParse({
        tasks: [],
        events: [],
        reminders: [],
        travelTrip: { id: ID, name: 'a'.repeat(121) },
      }).success,
    ).toBe(false);
    expect(
      pageAttachedSchema.parse({ tasks: [], events: [], reminders: [] }).travelTrip,
    ).toBeUndefined();
  });
});

describe('pessoa — bloco Viagens (5.8)', () => {
  it('o detalhe aceita as viagens do dono com a pessoa como companheira', () => {
    const detail = {
      id: ID,
      name: 'Helena Prado',
      nickname: null,
      photoFileId: null,
      company: null,
      role: null,
      circles: [],
      tagIds: [],
      lifeAreaId: null,
      birthday: null,
      nextBirthday: null,
      lastContactDay: null,
      contactEveryDays: null,
      nextDueDay: null,
      isDue: false,
      revision: 1,
      metWhere: null,
      emails: [],
      phones: [],
      links: [],
      page: null,
      dates: [],
      cadence: { startedDay: null, snoozedUntil: null },
      remindDaysBefore: 0,
      counters: { interactions: 0, mentions: 0, notes: 0, events: 0, tasks: 0 },
      importBatchId: null,
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_000_000,
      recentTasks: [],
      recentEvents: [],
    };
    expect(personDetailSchema.safeParse(detail).success).toBe(true);
    expect(
      personDetailSchema.safeParse({
        ...detail,
        trips: [
          {
            id: OTHER_ID,
            name: 'Lisboa e Porto 2027',
            startDay: '2027-03-03',
            endDay: '2027-03-09',
            status: 'booked',
            coverFileId: null,
          },
        ],
      }).success,
    ).toBe(true);
    expect(personDetailSchema.safeParse({ ...detail, trips: [{ id: OTHER_ID }] }).success).toBe(
      false,
    );
  });
});

describe('atividade — tipos da viagem (3.4)', () => {
  it('os novos tipos entram sem repetição', () => {
    for (const type of [
      'travel_trip',
      'travel_trip_delete',
      'travel_itinerary_move',
      'travel_reservation_delete',
      'travel_expense',
      'travel_expense_delete',
      'travel_budget',
      'travel_rate_manual',
      'travel_checklist',
      'travel_checklist_apply',
      'travel_checklist_item_task',
      'travel_photo',
      'travel_cover',
      'travel_place',
      'travel_companion',
    ]) {
      expect(ACTIVITY_ENTITY_TYPES).toContain(type);
    }
    expect(new Set(ACTIVITY_ENTITY_TYPES).size).toBe(ACTIVITY_ENTITY_TYPES.length);
    expect(
      activityEntrySchema.safeParse({
        id: ID,
        actorType: 'user',
        actorId: ID,
        action: 'update',
        entityType: 'travel_expense',
        entityId: OTHER_ID,
        summary: 'Gasto alterado',
        before: null,
        after: null,
        requestId: null,
        undoneAt: null,
        undoOfId: null,
        undoable: true,
        createdAt: 1_760_000_000_000,
      }).success,
    ).toBe(true);
  });
});
