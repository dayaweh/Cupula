import { describe, expect, it } from 'vitest';
import {
  TRAVEL_RESERVATION_STATUSES,
  TRAVEL_RESERVATION_TYPES,
  TRAVEL_STATUSES,
  TRAVEL_STORED_STATUSES,
  LIMITS,
  travelBudgetInputSchema,
  travelChecklistApplyInputSchema,
  travelChecklistCreateInputSchema,
  travelChecklistItemUpdateInputSchema,
  travelChecklistListSchema,
  travelChecklistSchema,
  travelChecklistTemplateCreateInputSchema,
  travelChecklistTemplateListSchema,
  travelChecklistTemplateSchema,
  travelExpenseListSchema,
  travelItineraryDayIssue,
  travelItineraryItemCreateInputSchema,
  travelItineraryItemSchema,
  travelItineraryItemUpdateInputSchema,
  travelItineraryMoveInputSchema,
  travelItinerarySchema,
  travelOverviewSchema,
  travelOverviewTripSchema,
  travelPhotoOrderInputSchema,
  travelPhotoListSchema,
  travelPhotoSchema,
  travelPhotoUpdateInputSchema,
  travelPlaceCreateInputSchema,
  travelPlaceSchema,
  travelPlaceTimelineSchema,
  travelPlaceTripInputSchema,
  travelPlaceVisitInputSchema,
  travelReservationCreateInputSchema,
  travelReservationListSchema,
  travelReservationPaidInputSchema,
  travelReservationSchema,
  travelReservationUpdateInputSchema,
  travelStopInputSchema,
  travelTripCreateInputSchema,
  travelTripDetailSchema,
  travelTripListQuerySchema,
  travelTripListSchema,
  travelTripSchema,
  travelTripUpdateInputSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

describe('viagem — entrada (2.1, 9.2)', () => {
  const base = { name: 'Lisboa e Porto 2027' };

  it('aceita o nome e recusa vazio ou maior que 120', () => {
    expect(travelTripCreateInputSchema.safeParse(base).success).toBe(true);
    expect(travelTripCreateInputSchema.safeParse({ name: '' }).success).toBe(false);
    expect(travelTripCreateInputSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(travelTripCreateInputSchema.safeParse({ name: 'a'.repeat(120) }).success).toBe(true);
    expect(travelTripCreateInputSchema.safeParse({ name: 'a'.repeat(121) }).success).toBe(false);
    expect(travelTripCreateInputSchema.safeParse({ name: 'Duas\nlinhas' }).success).toBe(false);
  });

  it('os seis status são lidos e só três são graváveis', () => {
    expect(TRAVEL_STATUSES).toEqual([
      'dream',
      'planning',
      'booked',
      'ongoing',
      'done',
      'cancelled',
    ]);
    expect(TRAVEL_STORED_STATUSES).toEqual(['dream', 'planning', 'cancelled']);
    for (const status of ['dream', 'planning', 'cancelled'] as const) {
      expect(travelTripCreateInputSchema.safeParse({ ...base, status }).success).toBe(true);
    }
    for (const status of ['booked', 'ongoing', 'done', 'planejando']) {
      expect(travelTripCreateInputSchema.safeParse({ ...base, status }).success).toBe(false);
    }
  });

  it('recusa data invertida e meia data', () => {
    expect(
      travelTripCreateInputSchema.safeParse({
        ...base,
        startDay: '2027-03-03',
        endDay: '2027-03-09',
      }).success,
    ).toBe(true);
    expect(
      travelTripCreateInputSchema.safeParse({
        ...base,
        startDay: '2027-03-09',
        endDay: '2027-03-03',
      }).success,
    ).toBe(false);
    expect(travelTripCreateInputSchema.safeParse({ ...base, startDay: '2027-03-03' }).success).toBe(
      false,
    );
    expect(travelTripCreateInputSchema.safeParse({ ...base, endDay: '2027-03-09' }).success).toBe(
      false,
    );
    expect(
      travelTripCreateInputSchema.safeParse({
        ...base,
        startDay: '2027-02-30',
        endDay: '2027-03-09',
      }).success,
    ).toBe(false);
  });

  it('recusa fuso inválido', () => {
    expect(
      travelTripCreateInputSchema.safeParse({ ...base, timeZone: 'Europe/Lisbon' }).success,
    ).toBe(true);
    expect(
      travelTripCreateInputSchema.safeParse({ ...base, timeZone: 'Marte/Olympus' }).success,
    ).toBe(false);
  });

  it('recusa orçamento negativo ou acima do teto', () => {
    expect(travelTripCreateInputSchema.safeParse({ ...base, budgetTotalCents: 0 }).success).toBe(
      true,
    );
    expect(travelTripCreateInputSchema.safeParse({ ...base, budgetTotalCents: -1 }).success).toBe(
      false,
    );
    expect(
      travelTripCreateInputSchema.safeParse({ ...base, budgetTotalCents: 99_999_999_999 }).success,
    ).toBe(true);
    expect(
      travelTripCreateInputSchema.safeParse({ ...base, budgetTotalCents: 100_000_000_000 }).success,
    ).toBe(false);
  });

  it('conta, meta e cúpula precisam de identificador', () => {
    expect(
      travelTripCreateInputSchema.safeParse({
        ...base,
        cupolaId: ID,
        goalId: OTHER_ID,
        defaultAccountId: ID,
      }).success,
    ).toBe(true);
    expect(travelTripCreateInputSchema.safeParse({ ...base, cupolaId: 1 }).success).toBe(false);
    expect(travelTripCreateInputSchema.safeParse({ ...base, goalId: 'meta' }).success).toBe(false);
    expect(travelTripCreateInputSchema.safeParse({ ...base, defaultAccountId: [] }).success).toBe(
      false,
    );
  });

  it('recusa campo calculado na entrada', () => {
    expect(travelTripCreateInputSchema.safeParse({ ...base, days: 7 }).success).toBe(false);
    expect(travelTripCreateInputSchema.safeParse({ ...base, myRole: 'owner' }).success).toBe(false);
    expect(travelTripCreateInputSchema.safeParse({ ...base, revision: 1 }).success).toBe(false);
    expect(travelTripCreateInputSchema.safeParse({ ...base, counts: {} }).success).toBe(false);
  });

  it('a edição exige baseRevision e algum campo', () => {
    expect(travelTripUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(travelTripUpdateInputSchema.safeParse({ name: 'Porto' }).success).toBe(false);
    expect(travelTripUpdateInputSchema.safeParse({ baseRevision: 1, name: 'Porto' }).success).toBe(
      true,
    );
    expect(
      travelTripUpdateInputSchema.safeParse({ baseRevision: 1, status: 'ongoing' }).success,
    ).toBe(false);
    expect(
      travelTripUpdateInputSchema.safeParse({
        baseRevision: 1,
        startDay: '2027-03-03',
        endDay: '2027-03-09',
      }).success,
    ).toBe(true);
    expect(
      travelTripUpdateInputSchema.safeParse({ baseRevision: 1, startDay: '2027-03-03' }).success,
    ).toBe(false);
  });

  it('a lista filtra por status derivado, ano e ordenação', () => {
    expect(travelTripListQuerySchema.parse({})).toMatchObject({ sort: 'date', limit: 50 });
    for (const status of TRAVEL_STATUSES) {
      expect(travelTripListQuerySchema.safeParse({ status }).success).toBe(true);
    }
    expect(travelTripListQuerySchema.safeParse({ status: 'sonho' }).success).toBe(false);
    expect(travelTripListQuerySchema.safeParse({ year: 2027 }).success).toBe(true);
    expect(travelTripListQuerySchema.safeParse({ year: '2027' }).success).toBe(false);
    expect(travelTripListQuerySchema.safeParse({ sort: 'nome' }).success).toBe(false);
  });
});

describe('viagem — saída (5.7)', () => {
  const trip = {
    id: ID,
    name: 'Lisboa e Porto 2027',
    cupolaId: null,
    myRole: null,
    status: 'booked',
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    days: 7,
    timeZone: 'Europe/Lisbon',
    coverFileId: null,
    lifeAreaId: OTHER_ID,
    tagIds: [ID],
    page: { id: OTHER_ID, title: 'Lisboa e Porto 2027' },
    defaultAccountId: null,
    budgetTotalCents: 500_000,
    remindEnabled: true,
    goalId: null,
    destination: { city: 'Lisboa', country: 'Portugal' },
    nextReservation: {
      type: 'flight',
      title: 'Voo TP123',
      startAt: 1_772_580_000_000,
      timeZone: 'Europe/Lisbon',
    },
    checklist: { name: 'Mala', checkedCount: 3, itemCount: 12 },
    counts: { stops: 2, reservations: 1, expenses: 0, photos: 0 },
    revision: 3,
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
  };

  it('valida a saída com status derivado, datas efetivas e contadores', () => {
    expect(travelTripSchema.safeParse(trip).success).toBe(true);
    expect(travelTripSchema.safeParse({ ...trip, status: 'planejando' }).success).toBe(false);
    expect(travelTripSchema.safeParse({ ...trip, days: -1 }).success).toBe(false);
    expect(
      travelTripSchema.safeParse({ ...trip, startDay: null, endDay: null, days: 0 }).success,
    ).toBe(true);
  });

  it('traz o sino, o destino, a próxima reserva e o anel da checklist', () => {
    expect(travelTripSchema.safeParse({ ...trip, remindEnabled: undefined }).success).toBe(false);
    expect(travelTripSchema.safeParse({ ...trip, destination: { city: 'Lisboa' } }).success).toBe(
      false,
    );
    expect(travelTripSchema.safeParse({ ...trip, nextReservation: { type: 'voo' } }).success).toBe(
      false,
    );
    expect(
      travelTripSchema.safeParse({ ...trip, checklist: { name: 'Mala', checkedCount: 3 } }).success,
    ).toBe(false);
    expect(
      travelTripSchema.safeParse({
        ...trip,
        destination: null,
        nextReservation: null,
        checklist: null,
      }).success,
    ).toBe(true);
  });
});

describe('parada — entrada (2.1, 9.2)', () => {
  const stop = {
    city: 'Lisboa',
    country: 'Portugal',
    countryCode: 'PT',
    startDay: '2027-03-03',
    endDay: '2027-03-06',
  };

  it('aceita cidade, país e datas reais', () => {
    expect(travelStopInputSchema.safeParse(stop).success).toBe(true);
    expect(travelStopInputSchema.safeParse({ ...stop, city: '' }).success).toBe(false);
    expect(travelStopInputSchema.safeParse({ ...stop, country: 'a'.repeat(81) }).success).toBe(
      false,
    );
    expect(travelStopInputSchema.safeParse({ ...stop, startDay: '2027-02-30' }).success).toBe(
      false,
    );
  });

  it('recusa fim antes do início', () => {
    expect(
      travelStopInputSchema.safeParse({ ...stop, startDay: '2027-03-06', endDay: '2027-03-03' })
        .success,
    ).toBe(false);
  });

  it('recusa coordenada fora da faixa', () => {
    expect(travelStopInputSchema.safeParse({ ...stop, lat: -90, lon: 180 }).success).toBe(true);
    expect(travelStopInputSchema.safeParse({ ...stop, lat: 90, lon: -180 }).success).toBe(true);
    expect(travelStopInputSchema.safeParse({ ...stop, lat: 90.1 }).success).toBe(false);
    expect(travelStopInputSchema.safeParse({ ...stop, lon: -180.1 }).success).toBe(false);
    expect(travelStopInputSchema.safeParse({ ...stop, lat: '38' }).success).toBe(false);
  });

  it('recusa país fora da lista fechada', () => {
    expect(travelStopInputSchema.safeParse({ ...stop, countryCode: 'XX' }).success).toBe(false);
    expect(travelStopInputSchema.safeParse({ ...stop, countryCode: 'pt' }).success).toBe(false);
    expect(travelStopInputSchema.safeParse({ ...stop, countryCode: null }).success).toBe(true);
  });
});

describe('roteiro — entrada (2.2, 9.2)', () => {
  const item = { day: '2027-03-04', title: 'Torre de Belém' };

  it('aceita título, dia e hora válida', () => {
    expect(travelItineraryItemCreateInputSchema.safeParse(item).success).toBe(true);
    expect(travelItineraryItemCreateInputSchema.safeParse({ ...item, time: '09:30' }).success).toBe(
      true,
    );
    expect(travelItineraryItemCreateInputSchema.safeParse({ ...item, day: null }).success).toBe(
      true,
    );
  });

  it('recusa título maior que 200 e nota maior que 500', () => {
    expect(
      travelItineraryItemCreateInputSchema.safeParse({ ...item, title: 'a'.repeat(200) }).success,
    ).toBe(true);
    expect(
      travelItineraryItemCreateInputSchema.safeParse({ ...item, title: 'a'.repeat(201) }).success,
    ).toBe(false);
    expect(
      travelItineraryItemCreateInputSchema.safeParse({ ...item, note: 'a'.repeat(500) }).success,
    ).toBe(true);
    expect(
      travelItineraryItemCreateInputSchema.safeParse({ ...item, note: 'a'.repeat(501) }).success,
    ).toBe(false);
  });

  it('recusa hora 25:00 e aceita a ausência de hora', () => {
    expect(travelItineraryItemCreateInputSchema.safeParse({ ...item, time: '25:00' }).success).toBe(
      false,
    );
    expect(travelItineraryItemCreateInputSchema.safeParse({ ...item, time: '9:30' }).success).toBe(
      false,
    );
    expect(travelItineraryItemCreateInputSchema.safeParse({ ...item, time: null }).success).toBe(
      true,
    );
  });

  it('recusa link javascript: e aceita http ou https', () => {
    expect(
      travelItineraryItemCreateInputSchema.safeParse({
        ...item,
        link: 'https://www.museudeartedelisboa.pt',
      }).success,
    ).toBe(true);
    expect(
      travelItineraryItemCreateInputSchema.safeParse({ ...item, link: 'javascript:alert(1)' })
        .success,
    ).toBe(false);
    expect(
      travelItineraryItemCreateInputSchema.safeParse({
        ...item,
        link: `https://exemplo.com/${'a'.repeat(2_040)}`,
      }).success,
    ).toBe(false);
  });

  it('recusa campo calculado na entrada', () => {
    expect(
      travelItineraryItemCreateInputSchema.safeParse({ ...item, derived: false }).success,
    ).toBe(false);
    expect(travelItineraryItemCreateInputSchema.safeParse({ ...item, revision: 1 }).success).toBe(
      false,
    );
  });

  it('dia fora da viagem é recusado pela regra do intervalo', () => {
    expect(travelItineraryDayIssue('2027-03-04', '2027-03-03', '2027-03-09')).toBeNull();
    expect(travelItineraryDayIssue('2027-03-03', '2027-03-03', '2027-03-09')).toBeNull();
    expect(travelItineraryDayIssue('2027-03-09', '2027-03-03', '2027-03-09')).toBeNull();
    expect(travelItineraryDayIssue('2027-03-10', '2027-03-03', '2027-03-09')).not.toBeNull();
    expect(travelItineraryDayIssue('2027-03-02', '2027-03-03', '2027-03-09')).not.toBeNull();
    expect(travelItineraryDayIssue(null, '2027-03-03', '2027-03-09')).toBeNull();
    expect(travelItineraryDayIssue('2027-03-04', null, null)).not.toBeNull();
  });

  it('a edição e o movimento seguem o molde das tarefas', () => {
    expect(travelItineraryItemUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(
      travelItineraryItemUpdateInputSchema.safeParse({ baseRevision: 1, title: 'Mosteiro' })
        .success,
    ).toBe(true);
    expect(
      travelItineraryItemUpdateInputSchema.safeParse({ baseRevision: 1, time: '25:00' }).success,
    ).toBe(false);
    expect(
      travelItineraryMoveInputSchema.safeParse({
        day: '2027-03-05',
        beforeId: OTHER_ID,
        baseRevision: 2,
      }).success,
    ).toBe(true);
    expect(
      travelItineraryMoveInputSchema.safeParse({ day: null, beforeId: null, baseRevision: 2 })
        .success,
    ).toBe(true);
    expect(
      travelItineraryMoveInputSchema.safeParse({ day: '2027-03-05', baseRevision: 2 }).success,
    ).toBe(false);
  });
});

describe('reserva — entrada (2.3, 9.2)', () => {
  const flight = {
    type: 'flight',
    title: 'Voo para Lisboa',
    startAt: Date.UTC(2027, 2, 3, 21, 40),
    endAt: Date.UTC(2027, 2, 4, 6, 30),
    timeZone: 'Europe/Lisbon',
    place: 'Aeroporto de Lisboa',
    confirmationCode: 'TP1234',
    amountMinor: 42_000,
    currency: 'EUR',
    status: 'confirmed',
    airline: 'TAP',
    flightNumber: 'TP1234',
    origin: 'GRU',
    destination: 'LIS',
  };

  it('aceita os sete tipos com os campos comuns', () => {
    expect(travelReservationCreateInputSchema.safeParse(flight).success).toBe(true);
    const common = {
      title: flight.title,
      startAt: flight.startAt,
      endAt: flight.endAt,
      timeZone: flight.timeZone,
      place: flight.place,
      confirmationCode: flight.confirmationCode,
      amountMinor: flight.amountMinor,
      currency: flight.currency,
      status: flight.status,
    };
    for (const type of TRAVEL_RESERVATION_TYPES) {
      expect(travelReservationCreateInputSchema.safeParse({ ...common, type }).success).toBe(true);
    }
    expect(TRAVEL_RESERVATION_TYPES).toHaveLength(7);
    expect(TRAVEL_RESERVATION_STATUSES).toEqual(['pending', 'confirmed', 'cancelled']);
  });

  it('recusa tipo fora da lista', () => {
    expect(
      travelReservationCreateInputSchema.safeParse({ ...flight, type: 'cruise' }).success,
    ).toBe(false);
    expect(
      travelReservationCreateInputSchema.safeParse({ ...flight, type: 'Flight' }).success,
    ).toBe(false);
  });

  it('recusa fim antes do início e duração acima de 30 dias', () => {
    expect(
      travelReservationCreateInputSchema.safeParse({
        ...flight,
        startAt: flight.endAt,
        endAt: flight.startAt,
      }).success,
    ).toBe(false);
    expect(
      travelReservationCreateInputSchema.safeParse({
        ...flight,
        startAt: flight.endAt,
        endAt: flight.endAt,
      }).success,
    ).toBe(false);
    const day = 24 * 60 * 60 * 1_000;
    expect(
      travelReservationCreateInputSchema.safeParse({
        ...flight,
        endAt: flight.startAt + 30 * day,
      }).success,
    ).toBe(true);
    expect(
      travelReservationCreateInputSchema.safeParse({
        ...flight,
        endAt: flight.startAt + 30 * day + 1,
      }).success,
    ).toBe(false);
  });

  it('recusa campo de voo em hospedagem e vice-versa', () => {
    const stay = {
      type: 'stay',
      title: 'Hotel Avenida',
      startAt: flight.startAt,
      endAt: flight.endAt,
      timeZone: 'Europe/Lisbon',
      address: 'Avenida da Liberdade, 1',
      checkIn: '15:00',
      checkOut: '11:00',
    };
    expect(travelReservationCreateInputSchema.safeParse(stay).success).toBe(true);
    expect(
      travelReservationCreateInputSchema.safeParse({ ...stay, flightNumber: 'TP1234' }).success,
    ).toBe(false);
    expect(
      travelReservationCreateInputSchema.safeParse({
        ...flight,
        address: 'Avenida da Liberdade, 1',
      }).success,
    ).toBe(false);
    expect(
      travelReservationCreateInputSchema.safeParse({ ...flight, checkIn: '15:00' }).success,
    ).toBe(false);
  });

  it('recusa moeda fora da lista e valor zero', () => {
    expect(
      travelReservationCreateInputSchema.safeParse({ ...flight, currency: 'XXX' }).success,
    ).toBe(false);
    expect(
      travelReservationCreateInputSchema.safeParse({ ...flight, amountMinor: 0 }).success,
    ).toBe(false);
    expect(
      travelReservationCreateInputSchema.safeParse({ ...flight, amountMinor: null }).success,
    ).toBe(true);
  });

  it('recusa pago sem valor e fuso inválido', () => {
    expect(
      travelReservationCreateInputSchema.safeParse({
        ...flight,
        amountMinor: null,
        currency: null,
        paid: true,
      }).success,
    ).toBe(false);
    expect(
      travelReservationCreateInputSchema.safeParse({
        ...flight,
        amountMinor: null,
        currency: null,
        paid: false,
      }).success,
    ).toBe(true);
    expect(
      travelReservationCreateInputSchema.safeParse({ ...flight, timeZone: 'Lisboa' }).success,
    ).toBe(false);
    expect(
      travelReservationCreateInputSchema.safeParse({ ...flight, remindMinutes: 10_081 }).success,
    ).toBe(false);
  });

  it('recusa campo calculado na entrada', () => {
    expect(
      travelReservationCreateInputSchema.safeParse({ ...flight, amountBrlCents: 100 }).success,
    ).toBe(false);
    expect(
      travelReservationCreateInputSchema.safeParse({ ...flight, paidExpenseId: ID }).success,
    ).toBe(false);
    expect(travelReservationCreateInputSchema.safeParse({ ...flight, revision: 1 }).success).toBe(
      false,
    );
  });

  it('a edição exige baseRevision e recusa campo de outro tipo', () => {
    expect(
      travelReservationUpdateInputSchema.safeParse({ baseRevision: 1, status: 'cancelled' })
        .success,
    ).toBe(true);
    expect(
      travelReservationUpdateInputSchema.safeParse({
        baseRevision: 1,
        type: 'stay',
        airline: 'TAP',
      }).success,
    ).toBe(false);
    expect(
      travelReservationUpdateInputSchema.safeParse({
        baseRevision: 1,
        type: 'stay',
        address: 'Rua',
      }).success,
    ).toBe(true);
    expect(travelReservationUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(
      travelReservationUpdateInputSchema.safeParse({ baseRevision: 1, startAt: 10, endAt: 5 })
        .success,
    ).toBe(false);
  });

  it('marcar pago pede revisão e booleano', () => {
    expect(
      travelReservationPaidInputSchema.safeParse({ paid: true, baseRevision: 2 }).success,
    ).toBe(true);
    expect(
      travelReservationPaidInputSchema.safeParse({ paid: 'sim', baseRevision: 2 }).success,
    ).toBe(false);
    expect(travelReservationPaidInputSchema.safeParse({ paid: true }).success).toBe(false);
  });
});

describe('reserva — saída (5.7)', () => {
  const reservation = {
    id: ID,
    tripId: OTHER_ID,
    type: 'flight',
    title: 'Voo para Lisboa',
    startAt: 1_806_900_000_000,
    endAt: 1_806_930_000_000,
    timeZone: 'Europe/Lisbon',
    place: 'Aeroporto de Lisboa',
    confirmationCode: 'TP1234',
    amountMinor: 42_000,
    currency: 'EUR',
    amountBrlCents: 257_040,
    status: 'confirmed',
    paid: true,
    paidExpenseId: ID,
    remindMinutes: null,
    note: null,
    flight: { airline: 'TAP', number: 'TP1234', origin: 'GRU', destination: 'LIS' },
    stay: null,
    files: [{ id: ID, name: 'bilhete.pdf', size: 1_024, mime: 'application/pdf' }],
    revision: 2,
  };

  it('valida o voo com anexos e o item derivado', () => {
    expect(travelReservationSchema.safeParse(reservation).success).toBe(true);
    expect(travelReservationSchema.safeParse({ ...reservation, type: 'cruise' }).success).toBe(
      false,
    );
    expect(
      travelReservationSchema.safeParse({
        ...reservation,
        files: Array.from({ length: 6 }, () => reservation.files[0]),
      }).success,
    ).toBe(false);
    expect(
      travelItineraryItemSchema.safeParse({
        id: `${ID}:r`,
        derived: true,
        reservationId: ID,
        day: '2027-03-03',
        time: '22:40',
        title: 'Voo TP1234 · Lisboa',
        type: 'flight',
        place: 'Aeroporto de Lisboa',
        status: 'confirmed',
      }).success,
    ).toBe(true);
    expect(
      travelItineraryItemSchema.safeParse({
        id: `${ID}:r`,
        derived: true,
        reservationId: ID,
        day: '2027-03-03',
        time: '22:40',
        title: 'Voo TP1234 · Lisboa',
        type: 'flight',
        place: null,
        status: 'cancelled',
      }).success,
    ).toBe(true);
  });
});

describe('checklist — entrada e saída (2.9, 9.2)', () => {
  it('recusa nome vazio no modelo e item repetido', () => {
    expect(
      travelChecklistTemplateCreateInputSchema.safeParse({
        name: 'Mala',
        items: [{ title: 'Documentos' }, { title: 'Remédios' }],
      }).success,
    ).toBe(true);
    expect(
      travelChecklistTemplateCreateInputSchema.safeParse({ name: '', items: [] }).success,
    ).toBe(false);
    expect(
      travelChecklistTemplateCreateInputSchema.safeParse({
        name: 'Mala',
        items: [{ title: 'Documentos' }, { title: 'Documentos' }],
      }).success,
    ).toBe(false);
    expect(
      travelChecklistTemplateCreateInputSchema.safeParse({
        name: 'Mala',
        items: [{ title: 'Documentos' }, { title: ' documentos ' }],
      }).success,
    ).toBe(false);
    expect(
      travelChecklistTemplateCreateInputSchema.safeParse({
        name: 'Mala',
        items: Array.from({ length: 101 }, (_, index) => ({ title: `Item ${String(index)}` })),
      }).success,
    ).toBe(false);
  });

  it('a checklist da viagem cria do zero ou de um modelo', () => {
    expect(travelChecklistCreateInputSchema.safeParse({ name: 'Antes de sair' }).success).toBe(
      true,
    );
    expect(
      travelChecklistCreateInputSchema.safeParse({ name: 'Mala', templateId: ID }).success,
    ).toBe(true);
    expect(travelChecklistCreateInputSchema.safeParse({ name: '' }).success).toBe(false);
    expect(travelChecklistApplyInputSchema.safeParse({ templateId: ID }).success).toBe(true);
    expect(travelChecklistApplyInputSchema.safeParse({}).success).toBe(false);
  });

  it('a saída traz progresso e itens com a tarefa criada', () => {
    const checklist = {
      id: ID,
      tripId: OTHER_ID,
      name: 'Mala',
      templateId: null,
      position: 0,
      checkedCount: 1,
      itemCount: 2,
      items: [
        { id: ID, title: 'Documentos', checked: true, position: 0, taskId: null, revision: 1 },
        { id: OTHER_ID, title: 'Remédios', checked: false, position: 1, taskId: ID, revision: 3 },
      ],
      revision: 1,
    };
    expect(travelChecklistSchema.safeParse(checklist).success).toBe(true);
    expect(travelChecklistSchema.safeParse({ ...checklist, itemCount: -1 }).success).toBe(false);
    expect(
      travelChecklistItemUpdateInputSchema.safeParse({ baseRevision: 1, checked: true }).success,
    ).toBe(true);
    expect(travelChecklistItemUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
  });

  it('o modelo lido repete os itens na ordem', () => {
    const template = {
      id: ID,
      name: 'Mala',
      position: 0,
      items: [
        { id: ID, title: 'Documentos', position: 0 },
        { id: OTHER_ID, title: 'Remédios', position: 1 },
      ],
      revision: 2,
    };
    expect(travelChecklistTemplateSchema.safeParse(template).success).toBe(true);
    expect(
      travelChecklistTemplateSchema.safeParse({ ...template, items: [{ id: ID }] }).success,
    ).toBe(false);
  });
});

describe('foto — entrada e saída (2.10)', () => {
  it('a legenda e o dia são editáveis; a saída é a da galeria', () => {
    expect(
      travelPhotoUpdateInputSchema.safeParse({
        baseRevision: 1,
        caption: 'Praça do Comércio',
        takenDay: '2027-03-04',
      }).success,
    ).toBe(true);
    expect(
      travelPhotoUpdateInputSchema.safeParse({ baseRevision: 1, caption: 'a'.repeat(201) }).success,
    ).toBe(false);
    const photo = {
      id: ID,
      fileId: OTHER_ID,
      caption: null,
      takenDay: null,
      position: 0,
      revision: 1,
    };
    expect(travelPhotoSchema.safeParse(photo).success).toBe(true);
    expect(travelPhotoSchema.safeParse({ ...photo, position: -1 }).success).toBe(false);
    expect(travelPhotoOrderInputSchema.safeParse({ ids: [ID, OTHER_ID] }).success).toBe(true);
    expect(travelPhotoOrderInputSchema.safeParse({ ids: [ID, ID] }).success).toBe(false);
  });
});

describe('lugar — entrada e saída (2.11, 9.2)', () => {
  const place = {
    name: 'Lisboa',
    city: 'Lisboa',
    country: 'Portugal',
    countryCode: 'PT',
    lat: 38.7223,
    lon: -9.1393,
    kind: 'wish',
  };

  it('o desejo não exige dia e o visitado exige', () => {
    expect(travelPlaceCreateInputSchema.safeParse(place).success).toBe(true);
    expect(travelPlaceCreateInputSchema.safeParse({ ...place, kind: 'visited' }).success).toBe(
      false,
    );
    expect(
      travelPlaceCreateInputSchema.safeParse({
        ...place,
        kind: 'visited',
        visitedDay: '2027-03-06',
      }).success,
    ).toBe(true);
    expect(travelPlaceCreateInputSchema.safeParse({ ...place, kind: 'sonho' }).success).toBe(false);
  });

  it('recusa país, coordenada e nota fora dos limites', () => {
    expect(travelPlaceCreateInputSchema.safeParse({ ...place, countryCode: 'XX' }).success).toBe(
      false,
    );
    expect(travelPlaceCreateInputSchema.safeParse({ ...place, lat: -91 }).success).toBe(false);
    expect(travelPlaceCreateInputSchema.safeParse({ ...place, lon: 181 }).success).toBe(false);
    expect(
      travelPlaceCreateInputSchema.safeParse({ ...place, note: 'a'.repeat(1_001) }).success,
    ).toBe(false);
    expect(travelPlaceCreateInputSchema.safeParse({ ...place, name: '' }).success).toBe(false);
  });

  it('marcar visitado pede o dia e aceita a origem', () => {
    expect(travelPlaceVisitInputSchema.safeParse({ day: '2027-03-06' }).success).toBe(true);
    expect(
      travelPlaceVisitInputSchema.safeParse({
        day: '2027-03-06',
        tripId: ID,
        itineraryItemId: OTHER_ID,
      }).success,
    ).toBe(true);
    expect(travelPlaceVisitInputSchema.safeParse({}).success).toBe(false);
  });

  it('o lugar pode virar viagem sonho herdando área, tags e cúpula', () => {
    expect(travelPlaceTripInputSchema.safeParse({}).success).toBe(true);
    expect(
      travelPlaceTripInputSchema.safeParse({
        lifeAreaId: ID,
        tagIds: [OTHER_ID],
        cupolaId: ID,
        timeZone: 'Europe/Lisbon',
      }).success,
    ).toBe(true);
    expect(travelPlaceTripInputSchema.safeParse({ tagIds: [1] }).success).toBe(false);
  });

  it('a saída traz o lugar com a origem da visita', () => {
    const output = {
      id: ID,
      name: 'Lisboa',
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.7223,
      lon: -9.1393,
      note: null,
      kind: 'visited',
      tripId: OTHER_ID,
      itineraryItemId: ID,
      visitedDay: '2027-03-06',
      revision: 2,
    };
    expect(travelPlaceSchema.safeParse(output).success).toBe(true);
    expect(travelPlaceSchema.safeParse({ ...output, kind: 'wish' }).success).toBe(true);
    expect(travelPlaceSchema.safeParse({ ...output, visitedDay: '2027-02-30' }).success).toBe(
      false,
    );
    expect(travelPlaceSchema.safeParse({ ...output, countryCode: null }).success).toBe(true);
    expect(
      travelPlaceSchema.safeParse({
        ...output,
        dream: { id: OTHER_ID, title: 'Morar perto de um farol' },
      }).success,
    ).toBe(true);
    expect(travelPlaceSchema.safeParse({ ...output, dream: null }).success).toBe(true);
    expect(travelPlaceSchema.safeParse({ ...output, dream: { id: OTHER_ID } }).success).toBe(false);
  });
});

describe('detalhe, Início e linha do tempo (5.7)', () => {
  it('o detalhe junta paradas, orçamento, checklists, companheiros e lugar', () => {
    const detail = {
      id: ID,
      name: 'Lisboa e Porto 2027',
      cupolaId: null,
      myRole: 'owner',
      status: 'booked',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      days: 7,
      timeZone: 'Europe/Lisbon',
      coverFileId: null,
      lifeAreaId: null,
      tagIds: [],
      page: null,
      defaultAccountId: null,
      budgetTotalCents: 0,
      remindEnabled: true,
      goalId: null,
      destination: null,
      checklist: null,
      counts: { stops: 0, reservations: 0, expenses: 0, photos: 0 },
      revision: 1,
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_000_000,
      stops: [],
      budget: {
        totalCents: 0,
        plannedCents: 0,
        predictedCents: 0,
        realizedCents: 0,
        remainingCents: 0,
        percent: 0,
        categories: [],
        payers: [],
        goal: null,
      },
      checklists: [],
      nextReservation: null,
      companions: [],
      wishPlace: null,
    };
    expect(travelTripDetailSchema.safeParse(detail).success).toBe(true);
    expect(
      travelTripDetailSchema.safeParse({
        ...detail,
        companions: [{ id: ID, name: 'Helena', nickname: null, photoFileId: null }],
      }).success,
    ).toBe(true);
    expect(
      travelTripDetailSchema.safeParse({
        ...detail,
        dream: { id: OTHER_ID, title: 'Lisboa e Porto' },
      }).success,
    ).toBe(true);
    expect(travelTripDetailSchema.safeParse({ ...detail, dream: null }).success).toBe(true);
    expect(travelTripDetailSchema.safeParse({ ...detail, dream: { id: OTHER_ID } }).success).toBe(
      false,
    );
  });

  it('o cartão da Início traz dias, destino, origem e os itens de hoje', () => {
    const next = {
      tripId: ID,
      name: 'Lisboa e Porto 2027',
      coverFileId: null,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      status: 'booked',
      daysUntil: 101,
      dayNumber: null,
      totalDays: 7,
      destinationCode: 'LIS',
      originCode: 'GRU',
      todayItems: [],
      nextReservation: {
        type: 'flight',
        title: 'Voo TP1234 · Lisboa',
        startAt: 1_806_900_000_000,
        timeZone: 'Europe/Lisbon',
      },
      checklist: { name: 'Mala', checkedCount: 3, itemCount: 12 },
    };
    expect(travelOverviewTripSchema.safeParse(next).success).toBe(true);
    expect(
      travelOverviewTripSchema.safeParse({
        ...next,
        dayNumber: 3,
        originCode: null,
        todayItems: [{ time: '09:30', title: 'Torre de Belém' }],
      }).success,
    ).toBe(true);
    expect(
      travelOverviewTripSchema.safeParse({
        ...next,
        todayItems: Array.from({ length: 5 }, () => ({ time: null, title: 'Item' })),
      }).success,
    ).toBe(false);
    expect(travelOverviewSchema.safeParse({ next, current: null, wish: null }).success).toBe(true);
  });

  it('a linha do tempo agrupa por ano com a contagem do servidor', () => {
    const timeline = {
      countryCount: 1,
      cityCount: 2,
      years: [
        {
          year: 2027,
          countries: ['PT'],
          places: [
            {
              id: ID,
              name: 'Lisboa',
              city: 'Lisboa',
              country: 'Portugal',
              countryCode: 'PT',
              lat: 38.7223,
              lon: -9.1393,
              note: null,
              kind: 'visited',
              tripId: null,
              itineraryItemId: null,
              visitedDay: '2027-03-06',
              revision: 1,
            },
          ],
        },
      ],
    };
    expect(travelPlaceTimelineSchema.safeParse(timeline).success).toBe(true);
    expect(
      travelPlaceTimelineSchema.safeParse({ ...timeline, years: [{ year: 'x' }] }).success,
    ).toBe(false);
  });
});

describe('roteiro lido — dias e Sem dia (5.7)', () => {
  it('os dias trazem os itens e a caixa Sem dia é um grupo com dia nulo', () => {
    const manual = {
      id: ID,
      day: '2027-03-04',
      position: 0,
      title: 'Torre de Belém',
      time: null,
      place: null,
      note: null,
      link: null,
      derived: false,
      revision: 1,
    };
    expect(
      travelItinerarySchema.safeParse({
        days: [{ day: '2027-03-04', items: [manual] }],
        undated: { day: null, items: [{ ...manual, id: OTHER_ID, day: null }] },
      }).success,
    ).toBe(true);
    expect(
      travelItinerarySchema.safeParse({
        days: [{ day: '2027-03-04', items: [manual] }],
        undated: { day: '2027-03-04', items: [] },
      }).success,
    ).toBe(true);
    expect(
      travelItinerarySchema.safeParse({
        days: [{ day: '2027-02-30', items: [] }],
        undated: { day: null, items: [] },
      }).success,
    ).toBe(false);
  });
});

describe('limites da fase 8 (5.8)', () => {
  it('os tetos de campo, lista e número são os do contrato', () => {
    expect(LIMITS).toMatchObject({
      travelTripName: 120,
      travelStopCity: 120,
      travelStopCountry: 80,
      travelItineraryTitle: 200,
      travelItineraryPlace: 200,
      travelItineraryNote: 500,
      travelItineraryLink: 2_048,
      travelReservationTitle: 200,
      travelReservationPlace: 200,
      travelConfirmationCode: 60,
      travelReservationNote: 1_000,
      travelAirline: 120,
      travelFlightNumber: 20,
      travelAirport: 80,
      travelAddress: 300,
      travelCheckIn: 20,
      travelChecklistName: 120,
      travelChecklistItemTitle: 200,
      travelPhotoCaption: 200,
      travelPlaceName: 120,
      travelPlaceCity: 120,
      travelPlaceCountry: 80,
      travelPlaceNote: 1_000,
      travelTrips: 500,
      travelStopsPerTrip: 30,
      travelItineraryItemsPerTrip: 1_000,
      travelItineraryItems: 20_000,
      travelReservationsPerTrip: 100,
      travelReservationFiles: 5,
      travelExpensesPerTrip: 1_000,
      travelExpenses: 20_000,
      travelPhotosPerTrip: 200,
      travelChecklistsPerTrip: 20,
      travelChecklistItems: 100,
      travelChecklistTemplates: 20,
      travelTemplateItems: 100,
      travelCompanionsPerTrip: 20,
      travelPlaces: 2_000,
      travelTagsPerTrip: 20,
      travelCurrencies: 30,
      travelBudgetCategories: 6,
      travelPhotoMaxBytes: 10 * 1_024 * 1_024,
      travelPhotoMaxPixels: 12_000_000,
      travelPhotoMaxSide: 4_096,
      travelPhotoUploadMaxBytes: 10 * 1_024 * 1_024,
      travelRateScale: 100_000_000,
      travelReservationMaxDays: 30,
      travelRemindMinutesMax: 10_080,
      travelRatesWindowDays: 30,
      travelGeocodePerSecond: 1,
      travelGeocodeResults: 5,
      travelMapCacheBytes: 256 * 1_024 * 1_024,
      travelMapCacheTtlDays: 30,
      travelTileMaxBytes: 524_288,
      travelStyleMaxBytes: 2_097_152,
      travelExternalTimeoutMs: 8_000,
      agendaSources: 9,
      agendaKinds: 11,
      agendaIcons: 10,
    });
  });
});

describe('listas de saída (5.1, 5.3, 5.4, 5.5)', () => {
  it('viagens paginam e as filhas vêm em lista da viagem', () => {
    expect(travelTripListSchema.safeParse({ items: [], nextCursor: null }).success).toBe(true);
    expect(travelReservationListSchema.safeParse({ items: [] }).success).toBe(true);
    expect(travelPhotoListSchema.safeParse({ items: [] }).success).toBe(true);
    expect(travelExpenseListSchema.safeParse({ items: [], nextCursor: null }).success).toBe(true);
    expect(travelChecklistTemplateListSchema.safeParse({ items: [] }).success).toBe(true);
    expect(travelChecklistListSchema.safeParse({ items: [] }).success).toBe(true);
  });

  it('o orçamento não aceita percentual calculado na entrada', () => {
    expect(
      travelBudgetInputSchema.safeParse({
        totalCents: 1_000,
        categories: [{ category: 'food', plannedCents: 1_000, percent: 100 }],
      }).success,
    ).toBe(false);
  });
});
