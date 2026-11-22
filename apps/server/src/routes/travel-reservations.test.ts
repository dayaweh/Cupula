import { afterEach, describe, expect, it } from 'vitest';
import { API, call, readError, readItems, readJson, text } from '../test-helpers.ts';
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

const START = Date.UTC(2027, 2, 3, 22, 40);
const END = Date.UTC(2027, 2, 4, 2, 30);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');

async function setupTrip(): Promise<{ id: string; accountId: string }> {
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
  const trip = await call(current().app, `${API}/travel/trips`, {
    cookie: current().cookie,
    json: {
      name: 'Lisboa e Porto 2027',
      timeZone: 'Europe/Lisbon',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      defaultAccountId: accountId,
    },
  });
  expect(trip.status).toBe(201);
  return { id: text((await readJson(trip)).id), accountId };
}

async function createFlight(tripId: string): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/travel/trips/${tripId}/reservations`, {
    cookie: current().cookie,
    json: {
      type: 'flight',
      title: 'Voo TP123',
      startAt: START,
      endAt: END,
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      confirmationCode: 'ABC123',
      amountMinor: 42_000,
      currency: 'EUR',
      status: 'confirmed',
      airline: 'TAP',
      flightNumber: 'TP123',
      origin: 'GRU',
      destination: 'LIS',
    },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

function multipart(bytes: Buffer, name: string): FormData {
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), name);
  return form;
}

describe('reservas', () => {
  it('cria o voo, recusa campo de outro tipo e faz a viagem virar reservada', async () => {
    harness = await openTravelHarness();
    const { id } = await setupTrip();
    const created = await createFlight(id);
    expect(created).toMatchObject({
      type: 'flight',
      title: 'Voo TP123',
      startAt: START,
      endAt: END,
      timeZone: 'Europe/Lisbon',
      confirmationCode: 'ABC123',
      amountMinor: 42_000,
      currency: 'EUR',
      status: 'confirmed',
      paid: false,
      flight: { airline: 'TAP', number: 'TP123', origin: 'GRU', destination: 'LIS' },
      stay: null,
    });

    const invalid = await call(current().app, `${API}/travel/trips/${id}/reservations`, {
      cookie: current().cookie,
      json: {
        type: 'stay',
        title: 'Hotel',
        startAt: START,
        endAt: END,
        timeZone: 'Europe/Lisbon',
        airline: 'TAP',
      },
    });
    expect(invalid.status).toBe(400);

    const paidOnCreate = await call(current().app, `${API}/travel/trips/${id}/reservations`, {
      cookie: current().cookie,
      json: {
        type: 'other',
        title: 'Seguro',
        startAt: START,
        endAt: END,
        timeZone: 'Europe/Lisbon',
        paid: true,
      },
    });
    expect(paidOnCreate.status).toBe(400);

    const trip = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: current().cookie,
    });
    expect(await readJson(trip)).toMatchObject({ status: 'booked' });

    const list = await call(current().app, `${API}/travel/trips/${id}/reservations`, {
      cookie: current().cookie,
    });
    expect(await readItems(list)).toMatchObject([{ title: 'Voo TP123' }]);
  });
});

describe('reserva paga vira gasto e lançamento', () => {
  it('marca como paga, cria o lançamento no Finanças e desfaz ao desmarcar', async () => {
    harness = await openTravelHarness();
    const { id } = await setupTrip();
    const reservation = await createFlight(id);
    const reservationId = text(reservation.id);

    const paid = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}/paid`,
      { cookie: current().cookie, method: 'PUT', json: { paid: true, baseRevision: 1 } },
    );
    expect(paid.status).toBe(200);
    const paidBody = await readJson(paid);
    expect(paidBody).toMatchObject({
      paid: true,
      amountMinor: 42_000,
      currency: 'EUR',
      amountBrlCents: 257_040,
    });
    expect(typeof paidBody.paidExpenseId).toBe('string');

    const transactions = await call(
      current().app,
      `${API}/finance/transactions?from=2027-01-01&to=2027-12-31&travel=1&limit=20`,
      { cookie: current().cookie },
    );
    expect(transactions.status).toBe(200);
    const items = await readItems(transactions);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      amountCents: 257_040,
      travelExpenseId: paidBody.paidExpenseId,
      travel: { tripId: id, tripName: 'Lisboa e Porto 2027' },
    });
    expect(items[0]?.day).toBe(new Date(current().env.clock.now()).toISOString().slice(0, 10));

    const expenses = await readItems(
      await call(current().app, `${API}/travel/trips/${id}/expenses`, {
        cookie: current().cookie,
      }),
    );
    expect(expenses[0]?.day).toBe(new Date(current().env.clock.now()).toISOString().slice(0, 10));

    const edit = await call(current().app, `${API}/finance/transactions/${text(items[0]?.id)}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, note: 'x' },
    });
    expect(edit.status).toBe(409);
    expect(await readError(edit)).toMatchObject({ code: 'conflict' });

    const unpaid = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}/paid`,
      { cookie: current().cookie, method: 'PUT', json: { paid: false, baseRevision: 2 } },
    );
    expect(unpaid.status).toBe(200);
    expect(await readJson(unpaid)).toMatchObject({ paid: false, paidExpenseId: null });

    const after = await call(
      current().app,
      `${API}/finance/transactions?from=2027-01-01&to=2027-12-31&travel=1&limit=20`,
      { cookie: current().cookie },
    );
    expect(await readItems(after)).toHaveLength(0);
  });
});

describe('reserva paga apagada deixa o gasto de pé', () => {
  it('edita a reserva paga, filtra por pago e apaga a reserva sem apagar o gasto', async () => {
    harness = await openTravelHarness();
    const { id } = await setupTrip();
    const reservation = await createFlight(id);
    const reservationId = text(reservation.id);
    const paid = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}/paid`,
      { cookie: current().cookie, method: 'PUT', json: { paid: true, baseRevision: 1 } },
    );
    expect(paid.status).toBe(200);

    const paidList = await call(current().app, `${API}/travel/trips/${id}/reservations?paid=1`, {
      cookie: current().cookie,
    });
    expect(await readItems(paidList)).toHaveLength(1);

    const edited = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}`,
      { cookie: current().cookie, method: 'PATCH', json: { baseRevision: 2, title: 'Voo TAP' } },
    );
    expect(edited.status).toBe(200);
    expect(await readJson(edited)).toMatchObject({ title: 'Voo TAP', paid: true, revision: 3 });

    const detail = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}`,
      { cookie: current().cookie },
    );
    expect(await readJson(detail)).toMatchObject({ title: 'Voo TAP' });

    const removed = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}`,
      { cookie: current().cookie, method: 'DELETE' },
    );
    expect(removed.status).toBe(200);

    const expenses = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: current().cookie,
    });
    expect(await readItems(expenses)).toHaveLength(1);
    const finance = await call(
      current().app,
      `${API}/finance/transactions?from=2027-01-01&to=2027-12-31&travel=1&limit=20`,
      { cookie: current().cookie },
    );
    expect(await readItems(finance)).toHaveLength(1);
  });
});

describe('teto de anexos da reserva', () => {
  it('recusa o sexto anexo com 409', async () => {
    harness = await openTravelHarness();
    const { id } = await setupTrip();
    const reservation = await createFlight(id);
    const reservationId = text(reservation.id);
    for (let index = 0; index < 5; index += 1) {
      const uploaded = await call(
        current().app,
        `${API}/travel/trips/${id}/reservations/${reservationId}/files`,
        {
          cookie: current().cookie,
          method: 'POST',
          body: multipart(PDF, `anexo-${String(index)}.pdf`),
        },
      );
      expect(uploaded.status).toBe(201);
    }
    const sixth = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}/files`,
      { cookie: current().cookie, method: 'POST', body: multipart(PDF, 'sexto.pdf') },
    );
    expect(sixth.status).toBe(409);
    expect(await readError(sixth)).toMatchObject({ code: 'conflict' });
  });
});

describe('anexos da reserva', () => {
  it('envia e apaga o PDF com a reserva de volta na resposta', async () => {
    harness = await openTravelHarness();
    const { id } = await setupTrip();
    const reservation = await createFlight(id);
    const reservationId = text(reservation.id);

    const uploaded = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}/files`,
      { cookie: current().cookie, method: 'POST', body: multipart(PDF, 'bilhete.pdf') },
    );
    expect(uploaded.status).toBe(201);
    const withFile = await readJson(uploaded);
    const files = Array.isArray(withFile.files) ? withFile.files.map(record) : [];
    expect(files).toMatchObject([{ name: 'bilhete.pdf', mime: 'application/pdf' }]);
    const fileId = text(files[0]?.id);

    const downloaded = await call(current().app, `${API}/files/${fileId}`, {
      cookie: current().cookie,
    });
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers.get('content-type')).toBe('application/pdf');
    expect(downloaded.headers.get('x-content-type-options')).toBe('nosniff');

    const removed = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}/files/${fileId}`,
      { cookie: current().cookie, method: 'DELETE' },
    );
    expect(removed.status).toBe(200);
    expect(record(await readJson(removed)).files).toEqual([]);
  });
});
