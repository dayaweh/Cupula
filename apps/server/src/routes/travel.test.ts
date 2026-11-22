import { afterEach, describe, expect, it } from 'vitest';
import { API, call, readError, readJson, text } from '../test-helpers.ts';
import { openTravelHarness, type TravelHarness } from '../../../../test-support/travel-harness.ts';

let harness: TravelHarness | undefined;

function current(): TravelHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

afterEach(() => {
  harness?.close();
  harness = undefined;
});

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function numberOf(value: unknown): number {
  if (typeof value !== 'number') {
    throw new Error('Esperava um número.');
  }
  return value;
}

async function readItemsFrom(response: Response): Promise<Record<string, unknown>[]> {
  const body = await readJson(response);
  const items = body.items;
  if (!Array.isArray(items)) {
    throw new Error('Esperava items.');
  }
  return items.map(record);
}

async function createTrip(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/travel/trips`, {
    cookie: current().cookie,
    json: body,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

describe('viagens: criar, listar, ler e editar', () => {
  it('cria a viagem com paradas, devolve as datas efetivas e sobe a revisão no patch', async () => {
    harness = await openTravelHarness();
    const created = await createTrip({
      name: 'Lisboa e Porto 2027',
      timeZone: 'Europe/Lisbon',
      stops: [
        {
          city: 'Lisboa',
          country: 'Portugal',
          countryCode: 'PT',
          startDay: '2027-03-03',
          endDay: '2027-03-06',
        },
        {
          city: 'Porto',
          country: 'Portugal',
          countryCode: 'PT',
          startDay: '2027-03-06',
          endDay: '2027-03-09',
        },
      ],
    });
    const id = text(created.id);
    expect(created).toMatchObject({
      id,
      name: 'Lisboa e Porto 2027',
      cupolaId: null,
      myRole: null,
      status: 'planning',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      days: 7,
      timeZone: 'Europe/Lisbon',
      revision: 1,
    });
    expect(created.counts).toMatchObject({ stops: 2, reservations: 0, expenses: 0, photos: 0 });

    const list = await call(current().app, `${API}/travel/trips?limit=50`, {
      cookie: current().cookie,
    });
    expect(list.status).toBe(200);
    const page = await readJson(list);
    expect(Array.isArray(page.items) && page.items).toHaveLength(1);
    const [listed] = Array.isArray(page.items) ? page.items.map(record) : [];
    expect(listed).toMatchObject({
      remindEnabled: true,
      destination: { city: 'Lisboa', country: 'Portugal' },
      checklist: { name: 'Mala' },
    });

    const detail = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: current().cookie,
    });
    expect(detail.status).toBe(200);
    const body = await readJson(detail);
    expect(Array.isArray(body.stops) && body.stops).toHaveLength(2);
    const budget = body.budget;
    expect(typeof budget === 'object' && budget !== null && 'categories' in budget).toBe(true);

    const updated = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, name: 'Lisboa e Porto 2027 (família)' },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({
      id,
      name: 'Lisboa e Porto 2027 (família)',
      revision: 2,
    });

    const stale = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, name: 'Outra' },
    });
    expect(stale.status).toBe(409);
    expect(await readError(stale)).toMatchObject({ code: 'conflict' });
  });
});

describe('viagens: paradas, tags, área, conta e overview', () => {
  it('substitui paradas e tags, troca área e conta e devolve o overview', async () => {
    harness = await openTravelHarness();
    const tag = await call(current().app, `${API}/tags`, {
      cookie: current().cookie,
      json: { name: 'Lazer' },
    });
    expect(tag.status).toBe(201);
    const tagId = text((await readJson(tag)).id);
    const area = await call(current().app, `${API}/life-areas`, {
      cookie: current().cookie,
      json: { name: 'Descanso' },
    });
    expect(area.status).toBe(201);
    const areaId = text((await readJson(area)).id);
    const account = await call(current().app, `${API}/finance/accounts`, {
      cookie: current().cookie,
      json: {
        name: 'Conta viagem',
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: '2027-01-01',
      },
    });
    expect(account.status).toBe(201);
    const accountId = text((await readJson(account)).id);

    const created = await createTrip({ name: 'Sonho', tagIds: [tagId] });
    const id = text(created.id);
    expect(created).toMatchObject({ status: 'dream', startDay: null, endDay: null, days: 0 });
    expect(created.tagIds).toEqual([tagId]);

    const updated = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: {
        baseRevision: 1,
        startDay: '2027-04-01',
        endDay: '2027-04-05',
        timeZone: 'America/Sao_Paulo',
        stops: [
          {
            city: 'Sintra',
            country: 'Portugal',
            countryCode: 'PT',
            startDay: '2027-04-01',
            endDay: '2027-04-03',
          },
        ],
      },
    });
    expect(updated.status).toBe(200);
    const body = await readJson(updated);
    expect(body).toMatchObject({
      status: 'planning',
      startDay: '2027-04-01',
      endDay: '2027-04-03',
      days: 3,
    });

    const withArea = await call(current().app, `${API}/travel/trips/${id}/area`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { lifeAreaId: areaId },
    });
    expect(withArea.status).toBe(200);
    expect(await readJson(withArea)).toMatchObject({ lifeAreaId: areaId });

    const withAccount = await call(current().app, `${API}/travel/trips/${id}/account`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { accountId },
    });
    expect(withAccount.status).toBe(200);
    expect(await readJson(withAccount)).toMatchObject({ defaultAccountId: accountId });

    const overview = await call(current().app, `${API}/travel/trips/overview`, {
      cookie: current().cookie,
    });
    expect(overview.status).toBe(200);
    const summary = await readJson(overview);
    expect(summary.next).toMatchObject({ tripId: id, status: 'planning' });

    const goal = await call(current().app, `${API}/goals`, {
      cookie: current().cookie,
      json: { title: 'Viagem', kind: 'numeric', startValue: 0, targetValue: 5_000 },
    });
    expect(goal.status).toBe(201);
    const goalId = text((await readJson(goal)).id);
    const withGoal = await call(current().app, `${API}/travel/trips/${id}/goal`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { goalId },
    });
    expect(withGoal.status).toBe(200);
    expect(await readJson(withGoal)).toMatchObject({ goalId });
  });
});

describe('viagens: mapa da viagem e filtros da lista', () => {
  it('junta paradas, reservas e lugares no globo e filtra por status, ano e busca', async () => {
    harness = await openTravelHarness();
    const trip = await createTrip({
      name: 'Lisboa e Porto 2027',
      timeZone: 'Europe/Lisbon',
      stops: [
        {
          city: 'Lisboa',
          country: 'Portugal',
          countryCode: 'PT',
          startDay: '2027-03-03',
          endDay: '2027-03-06',
        },
      ],
    });
    const id = text(trip.id);
    const reservation = await call(current().app, `${API}/travel/trips/${id}/reservations`, {
      cookie: current().cookie,
      json: {
        type: 'other',
        title: 'Seguro',
        startAt: Date.UTC(2027, 2, 3, 10, 0),
        endAt: Date.UTC(2027, 2, 3, 11, 0),
        timeZone: 'Europe/Lisbon',
      },
    });
    expect(reservation.status).toBe(201);
    const visited = await call(current().app, `${API}/travel/places`, {
      cookie: current().cookie,
      json: { name: 'Sintra', city: 'Sintra', country: 'Portugal', countryCode: 'PT' },
    });
    const visitedId = text((await readJson(visited)).id);
    await call(current().app, `${API}/travel/places/${visitedId}/visit`, {
      cookie: current().cookie,
      json: { day: '2027-03-04', tripId: id },
    });
    const otherWish = await call(current().app, `${API}/travel/places`, {
      cookie: current().cookie,
      json: { name: 'Kyoto', city: 'Kyoto', country: 'Japão', countryCode: 'JP' },
    });
    expect(otherWish.status).toBe(201);

    const map = await call(current().app, `${API}/travel/trips/${id}/map`, {
      cookie: current().cookie,
    });
    expect(map.status).toBe(200);
    const body = await readJson(map);
    expect(Array.isArray(body.stops) && body.stops).toHaveLength(1);
    expect(Array.isArray(body.reservations) && body.reservations).toHaveLength(1);
    const places = Array.isArray(body.places) ? body.places.map(record) : [];
    expect(places.map((place) => place.name)).toEqual(['Sintra']);
    expect(body.visitedCountryCodes).toEqual(['PT']);

    const byStatus = await call(current().app, `${API}/travel/trips?status=planning`, {
      cookie: current().cookie,
    });
    expect(await readItemsFrom(byStatus)).toHaveLength(1);
    const byYear = await call(current().app, `${API}/travel/trips?year=2027`, {
      cookie: current().cookie,
    });
    expect(await readItemsFrom(byYear)).toHaveLength(1);
    const bySearch = await call(current().app, `${API}/travel/trips?q=sintra`, {
      cookie: current().cookie,
    });
    expect(await readItemsFrom(bySearch)).toHaveLength(0);
    const byStop = await call(current().app, `${API}/travel/trips?q=lisboa`, {
      cookie: current().cookie,
    });
    expect(await readItemsFrom(byStop)).toHaveLength(1);

    const impact = await call(current().app, `${API}/travel/trips/${id}/impact`, {
      cookie: current().cookie,
    });
    expect(impact.status).toBe(200);
    expect(await readJson(impact)).toMatchObject({ stops: 1, reservations: 1, expenses: 0 });

    const second = await createTrip({ name: 'Sonho de Kyoto' });
    const order = await call(current().app, `${API}/travel/trips/order`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { ids: [text(second.id), id] },
    });
    expect(order.status).toBe(200);
    expect(await readJson(order)).toEqual({ ok: true });

    const removed = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
  });
});

describe('viagem: nota do diário pela rota', () => {
  it('desvincula sem apagar a nota e religa pelo patch da viagem', async () => {
    harness = await openTravelHarness();
    const trip = await createTrip({ name: 'Diário' });
    const id = text(trip.id);
    const pageId = text(record(trip.page).id);

    const unlinked = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, pageId: null },
    });
    expect(unlinked.status).toBe(200);
    expect(record(await readJson(unlinked)).page).toBeNull();

    const note = await call(current().app, `${API}/pages/${pageId}`, {
      cookie: current().cookie,
    });
    expect(note.status).toBe(200);

    const relinked = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 2, pageId },
    });
    expect(relinked.status).toBe(200);
    expect(record(await readJson(relinked)).page).toMatchObject({ id: pageId, title: 'Diário' });
  });
});

describe('viagem em cúpula', () => {
  it('nasce com as duas checklists dos modelos e com a nota ligada', async () => {
    harness = await openTravelHarness();
    const cupola = await call(current().app, `${API}/cupolas`, {
      cookie: current().cookie,
      json: { name: 'Casa' },
    });
    expect(cupola.status).toBe(201);
    const cupolaId = text((await readJson(cupola)).id);
    const trip = await createTrip({ name: 'Lisboa em família', cupolaId });
    expect(trip).toMatchObject({ cupolaId, myRole: 'owner' });
    expect(typeof record(trip.page).id).toBe('string');
    const checklists = Array.isArray(trip.checklists) ? trip.checklists.map(record) : [];
    expect(checklists.map((checklist) => checklist.name).sort()).toEqual(['Antes de sair', 'Mala']);
    expect(
      checklists
        .map((checklist) => ({ name: checklist.name, itemCount: checklist.itemCount }))
        .sort((left, right) => String(left.name).localeCompare(String(right.name))),
    ).toEqual([
      { name: 'Antes de sair', itemCount: 4 },
      { name: 'Mala', itemCount: 5 },
    ]);
  });
});

describe('roteiro', () => {
  it('cria, reordena, move para outro dia, manda para "Sem dia" e vira tarefa', async () => {
    harness = await openTravelHarness();
    const trip = await createTrip({
      name: 'Roteiro',
      timeZone: 'Europe/Lisbon',
      startDay: '2027-03-03',
      endDay: '2027-03-06',
    });
    const id = text(trip.id);

    const first = await call(current().app, `${API}/travel/trips/${id}/itinerary`, {
      cookie: current().cookie,
      json: { day: '2027-03-04', title: 'Belém', time: null },
    });
    expect(first.status).toBe(201);
    const firstItem = await readJson(first);
    const firstId = text(firstItem.id);

    const second = await call(current().app, `${API}/travel/trips/${id}/itinerary`, {
      cookie: current().cookie,
      json: { day: '2027-03-04', title: 'Alfama', time: null },
    });
    expect(second.status).toBe(201);
    const secondId = text((await readJson(second)).id);

    const moved = await call(
      current().app,
      `${API}/travel/trips/${id}/itinerary/${secondId}/move`,
      {
        cookie: current().cookie,
        json: { day: '2027-03-04', beforeId: firstId, baseRevision: 1 },
      },
    );
    expect(moved.status).toBe(200);
    const itinerary = await readJson(moved);
    const days: unknown[] = Array.isArray(itinerary.days) ? (itinerary.days as unknown[]) : [];
    const day = days.find((entry) => record(entry).day === '2027-03-04');
    expect(record(day).items).toMatchObject([{ id: secondId }, { id: firstId }]);

    const undated = await call(
      current().app,
      `${API}/travel/trips/${id}/itinerary/${secondId}/move`,
      {
        cookie: current().cookie,
        json: { day: null, beforeId: null, baseRevision: 2 },
      },
    );
    expect(undated.status).toBe(200);
    const undatedBody = await readJson(undated);
    expect(record(undatedBody.undated).items).toMatchObject([{ id: secondId }]);

    const task = await call(current().app, `${API}/travel/trips/${id}/itinerary/${firstId}/task`, {
      cookie: current().cookie,
      method: 'POST',
    });
    expect(task.status).toBe(200);
    expect(typeof (await readJson(task)).taskId).toBe('string');

    const removed = await call(current().app, `${API}/travel/trips/${id}/itinerary/${firstId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);
  });
});

describe('companheiros e viagens da pessoa', () => {
  it('liga e desliga a pessoa e lista as viagens no detalhe dela', async () => {
    harness = await openTravelHarness();
    const person = await call(current().app, `${API}/people`, {
      cookie: current().cookie,
      json: { name: 'Helena' },
    });
    expect(person.status).toBe(201);
    const personId = text((await readJson(person)).id);
    const trip = await createTrip({ name: 'Com Helena' });
    const id = text(trip.id);

    const added = await call(current().app, `${API}/travel/trips/${id}/companions`, {
      cookie: current().cookie,
      json: { personId },
    });
    expect(added.status).toBe(201);
    expect(await readJson(added)).toMatchObject({
      personId,
      person: { id: personId, name: 'Helena' },
    });

    const list = await call(current().app, `${API}/travel/trips/${id}/companions`, {
      cookie: current().cookie,
    });
    expect(list.status).toBe(200);
    const items = await readItemsFrom(list);
    expect(items).toMatchObject([{ personId }]);

    const personTrips = await call(current().app, `${API}/people/${personId}/trips`, {
      cookie: current().cookie,
    });
    expect(personTrips.status).toBe(200);
    expect(await readItemsFrom(personTrips)).toMatchObject([{ id, name: 'Com Helena' }]);

    const detail = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: current().cookie,
    });
    expect((await readJson(detail)).companions).toMatchObject([{ id: personId, name: 'Helena' }]);

    const removed = await call(current().app, `${API}/travel/trips/${id}/companions/${personId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
  });
});

describe('checklists', () => {
  it('semeia os modelos, aplica na viagem e transforma item em tarefa', async () => {
    harness = await openTravelHarness();
    const trip = await createTrip({ name: 'Mala' });
    const id = text(trip.id);

    const templates = await call(current().app, `${API}/travel/checklist-templates`, {
      cookie: current().cookie,
    });
    expect(templates.status).toBe(200);
    const seeded = await readItemsFrom(templates);
    expect(seeded.map((item) => record(item).name)).toEqual(['Mala', 'Antes de sair']);
    const templateId = text(seeded[0]?.id);

    const applied = await call(current().app, `${API}/travel/trips/${id}/checklists/apply`, {
      cookie: current().cookie,
      json: { templateId },
    });
    expect(applied.status).toBe(201);
    const checklist = await readJson(applied);
    expect(checklist).toMatchObject({ name: 'Mala', templateId, itemCount: 5, checkedCount: 0 });
    const checklistId = text(checklist.id);

    const items = Array.isArray(checklist.items) ? checklist.items.map(record) : [];
    const itemId = text(items[0]?.id);
    const checked = await call(
      current().app,
      `${API}/travel/trips/${id}/checklists/${checklistId}/items/${itemId}`,
      {
        cookie: current().cookie,
        method: 'PATCH',
        json: { baseRevision: numberOf(items[0]?.revision), checked: true },
      },
    );
    expect(checked.status).toBe(200);
    expect(await readJson(checked)).toMatchObject({ checked: true });

    const task = await call(
      current().app,
      `${API}/travel/trips/${id}/checklists/${checklistId}/items/${itemId}/task`,
      { cookie: current().cookie, method: 'POST' },
    );
    expect(task.status).toBe(200);
    expect(typeof (await readJson(task)).taskId).toBe('string');

    const list = await call(current().app, `${API}/travel/trips/${id}/checklists`, {
      cookie: current().cookie,
    });
    const listed = await readItemsFrom(list);
    expect(listed.find((entry) => entry.id === checklistId)).toMatchObject({
      checkedCount: 1,
      itemCount: 5,
    });

    const created = await call(current().app, `${API}/travel/trips/${id}/checklists`, {
      cookie: current().cookie,
      json: { name: 'Antes de sair', templateId: text(seeded[1]?.id) },
    });
    expect(created.status).toBe(201);
    const createdChecklist = await readJson(created);
    const createdId = text(createdChecklist.id);

    const renamed = await call(current().app, `${API}/travel/trips/${id}/checklists/${createdId}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, name: 'Saída' },
    });
    expect(renamed.status).toBe(200);
    expect(await readJson(renamed)).toMatchObject({ name: 'Saída' });

    const removedChecklist = await call(
      current().app,
      `${API}/travel/trips/${id}/checklists/${createdId}`,
      { cookie: current().cookie, method: 'DELETE' },
    );
    expect(removedChecklist.status).toBe(200);

    const template = await call(current().app, `${API}/travel/checklist-templates`, {
      cookie: current().cookie,
      json: { name: 'Praia', items: [{ title: 'Protetor' }, { title: 'Toalha' }] },
    });
    expect(template.status).toBe(201);
    const templateBody = await readJson(template);
    const templateId2 = text(templateBody.id);
    expect(templateBody).toMatchObject({ position: 2, revision: 1 });

    const templateUpdated = await call(
      current().app,
      `${API}/travel/checklist-templates/${templateId2}`,
      {
        cookie: current().cookie,
        method: 'PATCH',
        json: { baseRevision: 1, name: 'Praia e piscina', items: [{ title: 'Protetor' }] },
      },
    );
    expect(templateUpdated.status).toBe(200);
    expect(await readJson(templateUpdated)).toMatchObject({
      name: 'Praia e piscina',
      items: [{ title: 'Protetor' }],
      revision: 2,
    });

    const templateRemoved = await call(
      current().app,
      `${API}/travel/checklist-templates/${templateId2}`,
      { cookie: current().cookie, method: 'DELETE' },
    );
    expect(templateRemoved.status).toBe(200);
  });
});
