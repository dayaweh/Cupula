import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  addTravelChecklistItem,
  addTravelCompanion,
  applyTravelChecklistTemplate,
  createTravelChecklist,
  createTravelPlace,
  createTripFromTravelPlace,
  getTravelPlacesTimeline,
  listTravelChecklistTemplates,
  listTravelPlaces,
  listTravelPhotos,
  removeTravelChecklist,
  removeTravelChecklistItem,
  removeTravelPhoto,
  removeTravelPlace,
  reorderTravelPhotos,
  searchTravelPlaces,
  travelChecklistItemToTask,
  updateTravelChecklist,
  updateTravelPhoto,
  uploadTravelPhoto,
  visitTravelPlace,
  wishTravelPlace,
  createTravelItineraryItem,
  createTravelReservation,
  getTravelReservation,
  listTravelChecklists,
  listTravelReservations,
  moveTravelItineraryItem,
  removeTravelItineraryItem,
  removeTravelReservationFile,
  setTravelReservationPaid,
  travelItineraryItemToTask,
  updateTravelChecklistItem,
  uploadTravelReservationFile,
  createTravelTrip,
  deleteTravelTrip,
  getTravelItinerary,
  getTravelMap,
  getTravelOverview,
  getTravelTrip,
  getTravelTripImpact,
  listTravelCompanions,
  listTravelTrips,
  listPersonTravelTrips,
  removeTravelCompanion,
  reorderTravelTrips,
  setTravelTripAccount,
  setTravelTripArea,
  setTravelTripCover,
  setTravelTripGoal,
  updateTravelTrip,
} from './travel.ts';
import { getTravelBudget, listTravelExpenses } from './travel-money.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

const LISBON_START = '2027-03-03';
const LISBON_END = '2027-03-06';
const PORTO_START = '2027-03-06';
const PORTO_END = '2027-03-09';

function lisboaEPorto() {
  return {
    name: 'Lisboa e Porto 2027',
    timeZone: 'Europe/Lisbon',
    lifeAreaId: null,
    tagIds: [],
    stops: [
      {
        city: 'Lisboa',
        country: 'Portugal',
        countryCode: 'PT' as const,
        startDay: LISBON_START,
        endDay: LISBON_END,
      },
      {
        city: 'Porto',
        country: 'Portugal',
        countryCode: 'PT' as const,
        startDay: PORTO_START,
        endDay: PORTO_END,
      },
    ],
  };
}

describe('cliente de Viagens: leitura de viagens', () => {
  it('cria a viagem com paradas e devolve status derivado, datas efetivas, nota e checklists', async () => {
    const api = setup();
    api.addFinanceAccount('Conta', 'checking');

    const trip = await createTravelTrip(lisboaEPorto());

    expect(trip.name).toBe('Lisboa e Porto 2027');
    expect(trip.status).toBe('planning');
    expect(trip.startDay).toBe(LISBON_START);
    expect(trip.endDay).toBe(PORTO_END);
    expect(trip.days).toBe(7);
    expect(trip.myRole).toBeNull();
    expect(trip.stops.map((stop) => stop.city)).toEqual(['Lisboa', 'Porto']);
    expect(trip.page?.title).toBe('Lisboa e Porto 2027');
    expect(trip.checklists.map((checklist) => checklist.name)).toEqual(['Mala', 'Antes de sair']);
    expect(trip.budget.totalCents).toBe(0);
    expect(trip.budget.plannedCents).toBe(0);
    expect(trip.revision).toBe(1);
    expect(api.callsTo('POST', '/travel/trips')).toHaveLength(1);
  });

  it('sonho é a viagem sem datas e não tem dias', async () => {
    const api = setup();
    const trip = await createTravelTrip({ name: 'Japão', timeZone: 'Asia/Tokyo' });

    expect(trip.status).toBe('dream');
    expect(trip.startDay).toBeNull();
    expect(trip.endDay).toBeNull();
    expect(trip.days).toBe(0);
    expect(api.callsTo('GET', '/travel/trips')).toHaveLength(0);
  });

  it('reserva confirmada antes do início vira "reservada"', async () => {
    const api = setup();
    api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTrip(lisboaEPorto());

    api.addTravelReservation(trip.id, {
      type: 'flight',
      title: 'Voo TP123',
      startAt: Date.parse('2027-03-03T22:40:00Z'),
      endAt: Date.parse('2027-03-04T00:10:00Z'),
      timeZone: 'Europe/Lisbon',
      status: 'confirmed',
    });

    expect((await getTravelTrip(trip.id)).status).toBe('booked');
  });

  it('deriva em andamento, concluída e cancelada', async () => {
    const api = setup();
    const ongoing = api.addTravelTrip('Agora', { startDay: '2026-11-10', endDay: '2026-11-15' });
    const done = api.addTravelTrip('Antes', { startDay: '2026-10-01', endDay: '2026-10-05' });
    const cancelled = api.addTravelTrip('Cancelada', {
      startDay: '2027-01-10',
      endDay: '2027-01-12',
      status: 'cancelled',
    });

    expect((await getTravelTrip(ongoing.id)).status).toBe('ongoing');
    expect((await getTravelTrip(done.id)).status).toBe('done');
    expect((await getTravelTrip(cancelled.id)).status).toBe('cancelled');
  });

  it('filtra por status derivado, área, tag, ano e nome/parada, e ordena', async () => {
    const api = setup();
    const area = api.addLifeArea('Lazer');
    const tag = {
      id: api.id(),
      name: 'família',
      color: null,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.tags.push(tag);
    const sonho = api.addTravelTrip('Sonho', { lifeAreaId: area.id, tagIds: [tag.id] });
    const lisboa = api.addTravelTrip('Lisboa', {
      startDay: LISBON_START,
      endDay: LISBON_END,
      stops: [{ city: 'Lisboa', country: 'Portugal', startDay: LISBON_START, endDay: LISBON_END }],
    });
    api.addTravelTrip('Porto', {
      startDay: '2027-05-01',
      endDay: '2027-05-03',
      stops: [{ city: 'Porto', country: 'Portugal', startDay: '2027-05-01', endDay: '2027-05-03' }],
    });

    expect((await listTravelTrips({ status: 'dream' })).items.map((item) => item.id)).toEqual([
      sonho.id,
    ]);
    expect((await listTravelTrips({ areaId: area.id })).items.map((item) => item.id)).toEqual([
      sonho.id,
    ]);
    expect((await listTravelTrips({ tagId: tag.id })).items.map((item) => item.id)).toEqual([
      sonho.id,
    ]);
    expect((await listTravelTrips({ year: 2027 })).items.map((item) => item.name)).toEqual([
      'Lisboa',
      'Porto',
    ]);
    expect((await listTravelTrips({ q: 'porto' })).items.map((item) => item.name)).toEqual([
      'Porto',
    ]);
    expect((await listTravelTrips({ sort: 'name' })).items.map((item) => item.name)).toEqual([
      'Lisboa',
      'Porto',
      'Sonho',
    ]);

    const page = await listTravelTrips({ limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.items.map((item) => item.id)).toEqual([
      lisboa.id,
      (await listTravelTrips({ q: 'porto' })).items[0]?.id,
    ]);
    expect(page.nextCursor).toBe('2');
    const next = await listTravelTrips({
      limit: 2,
      ...(page.nextCursor === null ? {} : { cursor: page.nextCursor }),
    });
    expect(next.items.map((item) => item.id)).toEqual([sonho.id]);
    expect(api.callsTo('GET', '/travel/trips').at(-1)?.query.get('limit')).toBe('2');
  });

  it('responde 404 para id desconhecido', async () => {
    setup();
    await expect(getTravelTrip('00000000-0000-7000-8000-0000000000ff')).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('cliente de Viagens: escrita com revisão', () => {
  it('edita com baseRevision e responde 409 na revisão vencida', async () => {
    setup();
    const trip = await createTravelTrip(lisboaEPorto());

    const updated = await updateTravelTrip(trip.id, {
      baseRevision: trip.revision,
      name: 'Portugal 2027',
    });
    expect(updated.name).toBe('Portugal 2027');
    expect(updated.revision).toBe(2);

    await expect(
      updateTravelTrip(trip.id, { baseRevision: trip.revision, name: 'Outra' }),
    ).rejects.toMatchObject({ status: 409, details: { currentRevision: 2 } });
  });

  it('encurtar a viagem não apaga item: manda para "Sem dia"', async () => {
    const api = setup();
    const trip = await createTravelTrip(lisboaEPorto());
    const day8 = api.addTravelItineraryItem(trip.id, { day: '2027-03-08', title: 'Vinho' });
    const day9 = api.addTravelItineraryItem(trip.id, { day: '2027-03-09', title: 'Regresso' });

    const shortened = await updateTravelTrip(trip.id, {
      baseRevision: trip.revision,
      stops: [
        { city: 'Lisboa', country: 'Portugal', startDay: LISBON_START, endDay: LISBON_END },
        { city: 'Porto', country: 'Portugal', startDay: PORTO_START, endDay: '2027-03-07' },
      ],
    });

    expect(shortened.endDay).toBe('2027-03-07');
    const itinerary = await getTravelItinerary(trip.id);
    expect(itinerary.undated.items.map((item) => item.id)).toEqual([day8.id, day9.id]);
    expect(shortened.counts.stops).toBe(2);
  });

  it('reordena a lista numa escrita', async () => {
    const api = setup();
    const first = api.addTravelTrip('Primeira');
    const second = api.addTravelTrip('Segunda');

    await reorderTravelTrips([second.id, first.id]);

    expect((await listTravelTrips({ sort: 'created' })).items.map((item) => item.name)).toEqual([
      'Primeira',
      'Segunda',
    ]);
    expect((await listTravelTrips()).items.map((item) => item.name)).toEqual([
      'Segunda',
      'Primeira',
    ]);
  });

  it('troca capa, área, meta e conta pelo detalhe', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const other = api.addFinanceAccount('Cartão', 'credit_card');
    const area = api.addLifeArea('Lazer');
    const goal = api.addGoal('Viagem', { kind: 'numeric', targetValue: 10_000 });
    const trip = await createTravelTrip(lisboaEPorto());
    const photo = api.addTravelPhoto(trip.id, { fileName: 'capa.jpg' });
    const fresh = await getTravelTrip(trip.id);

    const withCover = await setTravelTripCover(trip.id, {
      photoId: photo.id,
      baseRevision: fresh.revision,
    });
    expect(withCover.coverFileId).toBe(photo.fileId);

    const withArea = await setTravelTripArea(trip.id, { lifeAreaId: area.id });
    expect(withArea.lifeAreaId).toBe(area.id);

    const withGoal = await setTravelTripGoal(trip.id, { goalId: goal.id });
    expect(withGoal.goalId).toBe(goal.id);

    const withAccount = await setTravelTripAccount(trip.id, { accountId: other.id });
    expect(withAccount.defaultAccountId).toBe(other.id);
    expect(withAccount.defaultAccountId).not.toBe(account.id);
  });

  it('apaga com desfazer devolvendo o impacto', async () => {
    const api = setup();
    api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTrip(lisboaEPorto());
    api.addTravelReservation(trip.id, {
      title: 'Hotel',
      startAt: Date.parse('2027-03-03T15:00:00Z'),
      endAt: Date.parse('2027-03-06T11:00:00Z'),
      timeZone: 'Europe/Lisbon',
    });
    api.addTravelExpense(trip.id, { amountMinor: 10_000 });

    const impact = await getTravelTripImpact(trip.id);
    expect(impact).toMatchObject({ stops: 2, reservations: 1, expenses: 1, expensesCents: 10_000 });

    expect(await deleteTravelTrip(trip.id)).toEqual({ ok: true });
    await expect(getTravelTrip(trip.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('cliente de Viagens: roteiro com reservas derivadas', () => {
  it('monta os dias efetivos com as reservas derivadas no topo e "Sem dia"', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa e Porto 2027', {
      startDay: LISBON_START,
      endDay: PORTO_END,
      timeZone: 'Europe/Lisbon',
      stops: [
        { city: 'Lisboa', country: 'Portugal', startDay: LISBON_START, endDay: LISBON_END },
        { city: 'Porto', country: 'Portugal', startDay: PORTO_START, endDay: PORTO_END },
      ],
    });
    const voo = api.addTravelReservation(trip.id, {
      type: 'flight',
      title: 'Voo TP123',
      startAt: Date.parse('2027-03-03T22:40:00Z'),
      endAt: Date.parse('2027-03-04T00:10:00Z'),
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      status: 'confirmed',
    });
    api.addTravelItineraryItem(trip.id, {
      day: '2027-03-04',
      title: 'Alfama',
      time: '09:30',
    });
    api.addTravelItineraryItem(trip.id, { day: '2027-03-04', title: 'Jantar' });
    api.addTravelItineraryItem(trip.id, { day: null, title: 'Pendência' });

    const itinerary = await getTravelItinerary(trip.id);

    expect(itinerary.days.map((day) => day.day)).toEqual([
      '2027-03-03',
      '2027-03-04',
      '2027-03-05',
      '2027-03-06',
      '2027-03-07',
      '2027-03-08',
      '2027-03-09',
    ]);
    const first = itinerary.days[0]?.items[0];
    expect(first).toMatchObject({
      derived: true,
      reservationId: voo.id,
      id: `${voo.id}:r`,
      day: '2027-03-03',
      time: '22:40',
      title: 'Voo TP123',
      type: 'flight',
    });
    const day4 = itinerary.days[1]?.items.map((item) => item.title);
    expect(day4).toEqual(['Alfama', 'Jantar']);
    expect(itinerary.undated.items.map((item) => item.title)).toEqual(['Pendência']);
  });
});

describe('cliente de Viagens: mover item e virar tarefa', () => {
  it('move entre dias e reordena dentro do dia', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', {
      startDay: LISBON_START,
      endDay: LISBON_END,
    });
    const a = api.addTravelItineraryItem(trip.id, { day: '2027-03-04', title: 'A' });
    const b = api.addTravelItineraryItem(trip.id, { day: '2027-03-04', title: 'B' });
    const c = api.addTravelItineraryItem(trip.id, { day: '2027-03-05', title: 'C' });

    if (a.derived || c.derived) throw new Error('Item manual esperado.');
    const moved = await moveTravelItineraryItem(trip.id, c.id, {
      day: '2027-03-04',
      beforeId: b.id,
      baseRevision: c.revision,
    });
    const day = moved.days.find((entry) => entry.day === '2027-03-04');
    expect(day?.items.map((item) => item.title)).toEqual(['A', 'C', 'B']);
    expect(a.id).not.toBe(c.id);

    await expect(
      moveTravelItineraryItem(trip.id, a.id, {
        day: '2027-03-05',
        beforeId: c.id,
        baseRevision: a.revision,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('recusa dia fora da viagem e aceita "Sem dia"', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', {
      startDay: LISBON_START,
      endDay: LISBON_END,
    });

    await expect(
      createTravelItineraryItem(trip.id, { day: '2027-03-20', title: 'Fora' }),
    ).rejects.toMatchObject({ status: 400 });

    const item = await createTravelItineraryItem(trip.id, {
      day: null,
      title: 'Sem dia',
      note: 'Ainda sem data',
    });
    expect(item.derived).toBe(false);
    if (item.derived) throw new Error('Item manual esperado.');
    expect(item.day).toBeNull();
    expect(item.revision).toBe(1);
  });

  it('transforma item do roteiro em tarefa e apaga item', async () => {
    const api = setup();
    const real = api.addTravelTrip('Lisboa', { startDay: LISBON_START, endDay: LISBON_END });
    const item = api.addTravelItineraryItem(real.id, {
      day: '2027-03-04',
      title: 'Comprar ingresso',
    });

    const link = await travelItineraryItemToTask(real.id, item.id);
    expect(api.tasks.some((task) => task.id === link.taskId)).toBe(true);

    expect(await removeTravelItineraryItem(real.id, item.id)).toEqual({ ok: true });
    const itinerary = await getTravelItinerary(real.id);
    expect(itinerary.days.flatMap((day) => day.items).some((entry) => entry.id === item.id)).toBe(
      false,
    );
  });
});

describe('cliente de Viagens: reservas', () => {
  it('cria voo com campos próprios e lista por tipo, status e pago', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', { startDay: LISBON_START, endDay: LISBON_END });

    const voo = await createTravelReservation(trip.id, {
      type: 'flight',
      title: 'Voo TP123',
      startAt: Date.parse('2027-03-03T22:40:00Z'),
      endAt: Date.parse('2027-03-04T00:10:00Z'),
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      confirmationCode: 'ABC123',
      amountMinor: 4500,
      currency: 'EUR',
      status: 'confirmed',
      airline: 'TAP',
      flightNumber: 'TP123',
      origin: 'LIS',
      destination: 'OPO',
    });

    expect(voo.flight).toEqual({
      airline: 'TAP',
      number: 'TP123',
      origin: 'LIS',
      destination: 'OPO',
    });
    expect(voo.stay).toBeNull();
    expect(voo.amountBrlCents).toBe(27_540);
    expect(voo.files).toEqual([]);

    api.addTravelReservation(trip.id, {
      type: 'stay',
      title: 'Hotel',
      startAt: Date.parse('2027-03-04T15:00:00Z'),
      endAt: Date.parse('2027-03-06T11:00:00Z'),
      timeZone: 'Europe/Lisbon',
    });

    expect((await listTravelReservations(trip.id, { type: 'flight' })).items).toHaveLength(1);
    expect((await listTravelReservations(trip.id, { status: 'confirmed' })).items).toHaveLength(1);
    expect((await listTravelReservations(trip.id, { paid: false })).items).toHaveLength(2);
    expect((await listTravelReservations(trip.id, { paid: true })).items).toEqual([]);

    expect(() =>
      createTravelReservation(trip.id, {
        type: 'stay',
        title: 'Errado',
        startAt: Date.parse('2027-03-04T15:00:00Z'),
        endAt: Date.parse('2027-03-06T11:00:00Z'),
        timeZone: 'Europe/Lisbon',
        airline: 'TAP',
      } as never),
    ).toThrow();
  });

  it('recusa id de outra viagem com 404', async () => {
    const api = setup();
    const tripA = api.addTravelTrip('A', { startDay: LISBON_START, endDay: LISBON_END });
    const tripB = api.addTravelTrip('B', { startDay: LISBON_START, endDay: LISBON_END });
    const voo = api.addTravelReservation(tripA.id, {
      title: 'Voo',
      startAt: Date.parse('2027-03-03T22:40:00Z'),
      endAt: Date.parse('2027-03-04T00:10:00Z'),
      timeZone: 'Europe/Lisbon',
    });

    await expect(getTravelReservation(tripB.id, voo.id)).rejects.toMatchObject({ status: 404 });
  });

  it('marcar paga cria o gasto e o lançamento, e desmarcar apaga os dois', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = api.addTravelTrip('Lisboa', {
      startDay: LISBON_START,
      endDay: LISBON_END,
      defaultAccountId: account.id,
    });
    const voo = api.addTravelReservation(trip.id, {
      type: 'flight',
      title: 'Voo',
      startAt: Date.parse('2027-03-03T22:40:00Z'),
      endAt: Date.parse('2027-03-04T00:10:00Z'),
      timeZone: 'Europe/Lisbon',
      amountMinor: 42_000,
      currency: 'EUR',
      status: 'confirmed',
    });

    expect((await getTravelBudget(trip.id)).predictedCents).toBe(257_040);

    const paid = await setTravelReservationPaid(trip.id, voo.id, {
      paid: true,
      baseRevision: voo.revision,
    });
    expect(paid.paid).toBe(true);
    expect(paid.paidExpenseId).not.toBeNull();

    const expenses = await listTravelExpenses(trip.id);
    expect(expenses.items).toHaveLength(1);
    expect(expenses.items[0]).toMatchObject({
      category: 'transport',
      amountMinor: 42_000,
      currency: 'EUR',
      rateScaled: 612_000_000,
      rateSource: 'api',
      rateDay: '2027-03-03',
      brlCents: 257_040,
      reservationId: voo.id,
    });

    const budget = await getTravelBudget(trip.id);
    expect(budget.predictedCents).toBe(0);
    expect(budget.realizedCents).toBe(257_040);
    expect(budget.percent).toBe(0);

    const idempotent = await setTravelReservationPaid(trip.id, voo.id, {
      paid: true,
      baseRevision: paid.revision,
    });
    expect(idempotent.paidExpenseId).toBe(paid.paidExpenseId);
    expect((await listTravelExpenses(trip.id)).items).toHaveLength(1);

    const unpaid = await setTravelReservationPaid(trip.id, voo.id, {
      paid: false,
      baseRevision: idempotent.revision,
    });
    expect(unpaid.paid).toBe(false);
    expect(unpaid.paidExpenseId).toBeNull();
    expect((await listTravelExpenses(trip.id)).items).toEqual([]);
  });

  it('anexa até 5 arquivos e recusa o sexto', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', { startDay: LISBON_START, endDay: LISBON_END });
    const voo = api.addTravelReservation(trip.id, {
      title: 'Voo',
      startAt: Date.parse('2027-03-03T22:40:00Z'),
      endAt: Date.parse('2027-03-04T00:10:00Z'),
      timeZone: 'Europe/Lisbon',
    });

    let current = voo;
    for (let index = 1; index <= 5; index += 1) {
      const file = new File(['conteudo'], `bilhete-${String(index)}.pdf`, {
        type: 'application/pdf',
      });
      current = await uploadTravelReservationFile(trip.id, voo.id, file);
    }
    expect(current.files).toHaveLength(5);

    const sixth = new File(['conteudo'], 'sexto.pdf', { type: 'application/pdf' });
    await expect(uploadTravelReservationFile(trip.id, voo.id, sixth)).rejects.toMatchObject({
      status: 409,
    });

    const removed = await removeTravelReservationFile(trip.id, voo.id, current.files[0]?.id ?? '');
    expect(removed.files).toHaveLength(4);
  });
});

describe('cliente de Viagens: Início, mapa e companheiros', () => {
  it('resume a viagem em andamento com o roteiro de hoje', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Agora', {
      startDay: '2026-11-12',
      endDay: '2026-11-15',
      timeZone: 'America/Sao_Paulo',
      seedChecklists: true,
    });
    const checklist = (await listTravelChecklists(trip.id)).items[0];
    if (checklist === undefined) throw new Error('Checklist semeada ausente.');
    await updateTravelChecklistItem(trip.id, checklist.id, checklist.items[0]?.id ?? '', {
      baseRevision: checklist.items[0]?.revision ?? 1,
      checked: true,
    });
    api.addTravelReservation(trip.id, {
      title: 'Passeio',
      startAt: Date.parse('2026-11-13T14:00:00Z'),
      endAt: Date.parse('2026-11-13T16:00:00Z'),
      timeZone: 'America/Sao_Paulo',
    });
    api.addTravelItineraryItem(trip.id, {
      day: '2026-11-13',
      title: 'Café',
      time: '09:00',
    });

    const overview = await getTravelOverview();
    expect(overview.current?.tripId).toBe(trip.id);
    expect(overview.current?.dayNumber).toBe(2);
    expect(overview.current?.totalDays).toBe(4);
    expect(overview.current?.todayItems.map((item) => item.title)).toEqual(['Passeio', 'Café']);
    expect(overview.current?.checklist).toEqual({ name: 'Mala', checkedCount: 1, itemCount: 5 });
    expect(overview.next).toBeNull();
    expect(overview.wish).toBeNull();
  });

  it('resume a próxima viagem com origem e destino do primeiro voo', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', {
      startDay: LISBON_START,
      endDay: LISBON_END,
      stops: [{ city: 'Lisboa', country: 'Portugal', startDay: LISBON_START, endDay: LISBON_END }],
    });
    api.addTravelReservation(trip.id, {
      type: 'flight',
      title: 'Voo',
      startAt: Date.parse('2027-03-03T22:40:00Z'),
      endAt: Date.parse('2027-03-04T00:10:00Z'),
      timeZone: 'Europe/Lisbon',
      flight: { origin: 'GRU', destination: 'LIS' },
    });

    const overview = await getTravelOverview();
    expect(overview.next?.tripId).toBe(trip.id);
    expect(overview.next?.originCode).toBe('GRU');
    expect(overview.next?.destinationCode).toBe('LIS');
    expect(overview.next?.daysUntil).toBe(110);
    expect(overview.next?.todayItems).toEqual([]);
    expect(overview.current).toBeNull();
  });

  it('sorteia um lugar de "Quero conhecer" quando não há viagem marcada', async () => {
    const api = setup();
    const place = api.addTravelPlace('Sintra', { city: 'Sintra', country: 'Portugal' });

    const overview = await getTravelOverview();
    expect(overview.next).toBeNull();
    expect(overview.wish?.id).toBe(place.id);
  });

  it('devolve o mapa da viagem com paradas, reservas e países visitados', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', { startDay: LISBON_START, endDay: LISBON_END });
    api.addTravelStop(trip.id, {
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
      startDay: LISBON_START,
      endDay: LISBON_END,
      lat: 38.7223,
      lon: -9.1393,
    });
    api.addTravelReservation(trip.id, {
      title: 'Hotel',
      startAt: Date.parse('2027-03-03T15:00:00Z'),
      endAt: Date.parse('2027-03-06T11:00:00Z'),
      timeZone: 'Europe/Lisbon',
    });
    api.addTravelPlace('Lisboa', {
      kind: 'visited',
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
      visitedDay: '2027-03-04',
      lat: 38.72,
      lon: -9.14,
    });

    const map = await getTravelMap(trip.id);
    expect(map.stops.map((stop) => stop.city)).toEqual(['Lisboa']);
    expect(map.reservations).toHaveLength(1);
    expect(map.places.map((place) => place.name)).toEqual(['Lisboa']);
    expect(map.visitedCountryCodes).toEqual(['PT']);
  });

  it('liga companheiros pessoais e lista as viagens no detalhe da pessoa', async () => {
    const api = setup();
    const helena = api.addPerson('Helena Prado');
    const trip = api.addTravelTrip('Lisboa', { startDay: LISBON_START, endDay: LISBON_END });

    const companion = await addTravelCompanion(trip.id, { personId: helena.id });
    expect(companion.person?.name).toBe('Helena Prado');

    expect((await listTravelCompanions(trip.id)).items.map((item) => item.personId)).toEqual([
      helena.id,
    ]);
    expect((await getTravelTrip(trip.id)).companions?.map((person) => person.name)).toEqual([
      'Helena Prado',
    ]);
    expect((await listPersonTravelTrips(helena.id)).items.map((item) => item.id)).toEqual([
      trip.id,
    ]);

    await expect(addTravelCompanion(trip.id, { personId: helena.id })).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      addTravelCompanion(trip.id, { personId: '00000000-0000-7000-8000-0000000000ff' }),
    ).rejects.toMatchObject({ status: 404 });

    expect(await removeTravelCompanion(trip.id, helena.id)).toEqual({ ok: true });
    expect((await listPersonTravelTrips(helena.id)).items).toEqual([]);
  });
});

describe('cliente de Viagens: checklists e modelos', () => {
  it('semeia "Mala" e "Antes de sair" uma vez e aplica o modelo na viagem', async () => {
    const api = setup();
    const first = await listTravelChecklistTemplates();
    expect(first.items.map((template) => template.name)).toEqual(['Mala', 'Antes de sair']);
    expect(first.items[0]?.items.map((item) => item.title)).toEqual([
      'Documentos',
      'Remédios',
      'Carregadores',
      'Roupas',
      'Necessaire',
    ]);
    expect(await listTravelChecklistTemplates()).toMatchObject({ items: first.items });

    const trip = api.addTravelTrip('Lisboa', { startDay: LISBON_START, endDay: LISBON_END });
    const template = first.items[1];
    if (template === undefined) throw new Error('Modelo ausente.');

    const applied = await applyTravelChecklistTemplate(trip.id, { templateId: template.id });
    expect(applied).toMatchObject({ name: 'Antes de sair', templateId: template.id });
    expect(applied.items.map((item) => item.checked)).toEqual([false, false, false, false]);
    expect(applied.itemCount).toBe(4);
    expect(applied.checkedCount).toBe(0);
  });

  it('marca item, atualiza o progresso e transforma em tarefa uma vez só', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', {
      startDay: LISBON_START,
      endDay: LISBON_END,
      seedChecklists: true,
    });
    const mala = (await listTravelChecklists(trip.id)).items.find(
      (checklist) => checklist.name === 'Mala',
    );
    if (mala === undefined) throw new Error('Checklist Mala ausente.');
    const item = mala.items[0];
    if (item === undefined) throw new Error('Item ausente.');

    const checked = await updateTravelChecklistItem(trip.id, mala.id, item.id, {
      baseRevision: item.revision,
      checked: true,
    });
    expect(checked.checked).toBe(true);

    const list = await listTravelChecklists(trip.id);
    expect(list.items[0]).toMatchObject({ checkedCount: 1, itemCount: 5 });

    const link = await travelChecklistItemToTask(trip.id, mala.id, item.id);
    expect(api.tasks.some((task) => task.id === link.taskId)).toBe(true);
    await expect(travelChecklistItemToTask(trip.id, mala.id, item.id)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('cria checklist do zero, adiciona item, renomeia e apaga', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', { startDay: LISBON_START, endDay: LISBON_END });

    const checklist = await createTravelChecklist(trip.id, { name: 'Fotografia' });
    expect(checklist.items).toEqual([]);
    const item = await addTravelChecklistItem(trip.id, checklist.id, { title: 'Cartão extra' });
    expect(item).toMatchObject({ title: 'Cartão extra', checked: false, taskId: null });

    const stored = api.travelChecklists.find((entry) => entry.id === checklist.id);
    if (stored === undefined) throw new Error('Checklist ausente no fake.');
    const renamed = await updateTravelChecklist(trip.id, checklist.id, {
      baseRevision: stored.revision,
      name: 'Câmera',
    });
    expect(renamed.name).toBe('Câmera');

    expect(await removeTravelChecklistItem(trip.id, checklist.id, item.id)).toEqual({ ok: true });
    expect(await removeTravelChecklist(trip.id, checklist.id)).toEqual({ ok: true });
    expect((await listTravelChecklists(trip.id)).items).toEqual([]);
  });
});

describe('cliente de Viagens: fotos e capa', () => {
  it('a primeira foto vira capa, a legenda e o dia são salvos e reordenar funciona', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', {
      startDay: LISBON_START,
      endDay: LISBON_END,
      createNote: true,
    });

    const first = await uploadTravelPhoto(
      trip.id,
      new File(['foto um'], 'praça.jpg', { type: 'image/jpeg' }),
    );
    expect((await getTravelTrip(trip.id)).coverFileId).toBe(first.fileId);

    const second = await uploadTravelPhoto(
      trip.id,
      new File(['foto dois'], 'rio.webp', { type: 'image/webp' }),
    );
    expect((await getTravelTrip(trip.id)).coverFileId).toBe(first.fileId);

    const updated = await updateTravelPhoto(trip.id, second.id, {
      baseRevision: second.revision,
      caption: 'Rio Douro',
      takenDay: '2027-03-07',
    });
    expect(updated).toMatchObject({ caption: 'Rio Douro', takenDay: '2027-03-07' });

    expect(await reorderTravelPhotos(trip.id, [second.id, first.id])).toEqual({ ok: true });
    const gallery = await listTravelPhotos(trip.id);
    expect(gallery.items.map((photo) => photo.id)).toEqual([second.id, first.id]);

    expect(await removeTravelPhoto(trip.id, first.id)).toEqual({ ok: true });
    expect((await getTravelTrip(trip.id)).coverFileId).toBeNull();
    expect((await listTravelPhotos(trip.id)).items.map((photo) => photo.id)).toEqual([second.id]);
  });

  it('recusa foto acima de 10 MiB e tipo fora de PNG/JPG/WEBP', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', { startDay: LISBON_START, endDay: LISBON_END });

    const big = new File([new Uint8Array(10_485_761)], 'grande.jpg', { type: 'image/jpeg' });
    await expect(uploadTravelPhoto(trip.id, big)).rejects.toMatchObject({ status: 413 });

    const svg = new File(['<svg/>'], 'desenho.svg', { type: 'image/svg+xml' });
    await expect(uploadTravelPhoto(trip.id, svg)).rejects.toMatchObject({ status: 400 });
    expect(api.callsTo('POST', '/travel/trips/' + trip.id + '/photos')).toHaveLength(2);
  });
});

describe('cliente de Viagens: lugares', () => {
  it('guarda "Quero conhecer", marca visitado com origem e volta a desejo', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', { startDay: LISBON_START, endDay: LISBON_END });
    const item = api.addTravelItineraryItem(trip.id, {
      day: '2027-03-04',
      title: 'Torre de Belém',
    });

    const place = await createTravelPlace({
      name: 'Torre de Belém',
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.6916,
      lon: -9.216,
      kind: 'wish',
    });
    expect(place.kind).toBe('wish');

    const visited = await visitTravelPlace(place.id, {
      day: '2027-03-04',
      tripId: trip.id,
      itineraryItemId: item.id,
    });
    expect(visited).toMatchObject({
      kind: 'visited',
      visitedDay: '2027-03-04',
      tripId: trip.id,
      itineraryItemId: item.id,
    });

    const timeline = await getTravelPlacesTimeline();
    expect(timeline.countryCount).toBe(1);
    expect(timeline.cityCount).toBe(1);
    expect(timeline.years).toEqual([
      {
        year: 2027,
        countries: ['PT'],
        places: [expect.objectContaining({ id: place.id, name: 'Torre de Belém' })],
      },
    ]);

    const wishAgain = await wishTravelPlace(place.id);
    expect(wishAgain).toMatchObject({
      kind: 'wish',
      visitedDay: null,
      tripId: null,
      itineraryItemId: null,
    });
    expect((await listTravelPlaces({ kind: 'wish' })).items.map((entry) => entry.id)).toEqual([
      place.id,
    ]);
    expect((await listTravelPlaces({ kind: 'visited' })).items).toEqual([]);
  });

  it('cria a viagem sonho a partir do lugar e mantém o lugar na lista', async () => {
    const api = setup();
    const place = api.addTravelPlace('Sintra', {
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.8029,
      lon: -9.3817,
    });

    const trip = await createTripFromTravelPlace(place.id, { timeZone: 'Europe/Lisbon' });
    expect(trip.name).toBe('Sintra, Portugal');
    expect(trip.status).toBe('dream');
    expect(trip.startDay).toBeNull();
    expect(trip.page?.title).toBe('Sintra, Portugal');

    expect((await listTravelPlaces({ kind: 'wish' })).items.map((item) => item.id)).toEqual([
      place.id,
    ]);
    expect(api.travelTrips.find((item) => item.id === trip.id)?.wishPlaceId).toBe(place.id);
  });

  it('busca no próprio banco de lugares e recusa id desconhecido', async () => {
    const api = setup();
    api.addTravelPlace('Sintra', { city: 'Sintra', country: 'Portugal' });
    api.addTravelPlace('Lisboa', { city: 'Lisboa', country: 'Portugal' });

    const found = await searchTravelPlaces('sintra');
    expect(found.items.map((item) => item.name)).toEqual(['Sintra']);

    await expect(removeTravelPlace('00000000-0000-7000-8000-0000000000ff')).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('cliente de Viagens: integrações', () => {
  it('a fonte travel entra no feed da agenda por padrão', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa', {
      startDay: LISBON_START,
      endDay: LISBON_END,
      timeZone: 'Europe/Lisbon',
      stops: [{ city: 'Lisboa', country: 'Portugal', startDay: LISBON_START, endDay: LISBON_END }],
    });
    const reservation = api.addTravelReservation(trip.id, {
      type: 'flight',
      title: 'Voo TP123',
      startAt: Date.parse('2027-03-03T22:40:00Z'),
      endAt: Date.parse('2027-03-04T00:10:00Z'),
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      confirmationCode: 'ABC123',
    });
    api.addTravelItineraryItem(trip.id, {
      day: '2027-03-04',
      title: 'Alfama',
      time: '09:30',
    });

    const from = Date.parse('2027-03-01T00:00:00Z');
    const to = Date.parse('2027-03-10T00:00:00Z');
    const response = await fetch(`/api/v1/agenda/feed?from=${String(from)}&to=${String(to)}`);
    const feed = (await response.json()) as {
      items: {
        kind: string;
        title: string;
        allDay: boolean;
        icon: string;
        sourceId: string;
        meta: Record<string, unknown>;
      }[];
    };
    const tripItem = feed.items.find((item) => item.kind === 'trip');
    expect(tripItem).toMatchObject({
      title: 'Lisboa',
      allDay: true,
      icon: 'plane',
      sourceId: 'travel',
      meta: { tripId: trip.id, tripName: 'Lisboa', tripStatus: 'planning' },
    });
    expect(feed.items.find((item) => item.kind === 'trip_reservation')).toMatchObject({
      icon: 'plane',
      meta: {
        tripId: trip.id,
        reservationId: reservation.id,
        reservationType: 'flight',
        place: 'Lisboa',
        confirmationCode: 'ABC123',
      },
    });
    expect(feed.items.find((item) => item.kind === 'trip_item')).toMatchObject({
      icon: 'map-pin',
      title: 'Alfama',
      meta: { tripId: trip.id },
    });
  });

  it('a busca do Ctrl+K acha viagem, reserva pelo código e lugar', async () => {
    const api = setup();
    const trip = api.addTravelTrip('Lisboa e Porto', {
      startDay: LISBON_START,
      endDay: LISBON_END,
      stops: [{ city: 'Lisboa', country: 'Portugal', startDay: LISBON_START, endDay: LISBON_END }],
    });
    const reservation = api.addTravelReservation(trip.id, {
      title: 'Hotel',
      startAt: Date.parse('2027-03-03T15:00:00Z'),
      endAt: Date.parse('2027-03-06T11:00:00Z'),
      timeZone: 'Europe/Lisbon',
      confirmationCode: 'ZXCV99',
    });
    const place = api.addTravelPlace('Sintra', { city: 'Sintra', country: 'Portugal' });

    const byTrip = (await (await fetch('/api/v1/search?q=lisboa')).json()) as {
      items: { entityType: string; entityId: string }[];
    };
    expect(byTrip.items).toContainEqual(
      expect.objectContaining({ entityType: 'travel_trip', entityId: trip.id }),
    );

    const byCode = (await (await fetch('/api/v1/search?q=ZXCV99')).json()) as {
      items: { entityType: string; entityId: string }[];
    };
    expect(byCode.items).toEqual([
      expect.objectContaining({
        entityType: 'travel_reservation',
        entityId: reservation.id,
        tripId: trip.id,
      }),
    ]);

    const byPlace = (await (await fetch('/api/v1/search?q=sintra')).json()) as {
      items: { entityType: string; entityId: string }[];
    };
    expect(byPlace.items).toContainEqual(
      expect.objectContaining({ entityType: 'travel_place', entityId: place.id }),
    );
  });

  it('grava settings.online e desliga a busca de lugar', async () => {
    setup();

    const response = await fetch('/api/v1/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Cupula-Request': '1' },
      body: JSON.stringify({ online: { enabled: false } }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ online: { enabled: false } });

    const geocode = await fetch('/api/v1/travel/geocode?q=Sintra');
    expect(geocode.status).toBe(409);
  });
});
