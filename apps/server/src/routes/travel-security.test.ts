import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { cupolaMembers, newId, sessions, users } from '@cupula/db';
import { API, call, readError, readItems, readJson, text } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';
import { openTravelHarness, type TravelHarness } from './travel-test-helpers.ts';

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

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

interface Synthetic {
  readonly userId: string;
  readonly cookie: string;
}

function syntheticUser(displayName: string): Synthetic {
  const userId = newId();
  const now = current().env.clock.now();
  current()
    .core.db.insert(users)
    .values({ id: userId, displayName, createdAt: now, updatedAt: now })
    .run();
  const token = `synthetic-${userId}`;
  current()
    .core.db.insert(sessions)
    .values({
      userId,
      tokenHash: createHash('sha256').update(token, 'utf8').digest('hex'),
      expiresAt: now + 86_400_000,
      lastSeenAt: now,
      lockedAt: null,
      userAgent: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return { userId, cookie: `${SESSION_COOKIE}=${token}` };
}

function addMember(userId: string, cupolaId: string, role: 'owner' | 'editor' | 'viewer'): void {
  const now = current().env.clock.now();
  current()
    .core.db.insert(cupolaMembers)
    .values({
      id: newId(),
      userId,
      cupolaId,
      role,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
}

async function createCupola(cookie: string): Promise<string> {
  const response = await call(current().app, `${API}/cupolas`, {
    cookie,
    json: { name: 'Casa' },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

async function createTrip(cookie: string, cupolaId: string): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/travel/trips`, {
    cookie,
    json: {
      name: 'Lisboa em família',
      cupolaId,
      timeZone: 'Europe/Lisbon',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

function photoForm(bytes: Buffer, name: string): FormData {
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), name);
  return form;
}

describe('CSP do globo', () => {
  it('libera o worker da própria origem e mantém o connect-src fechado', async () => {
    harness = await openTravelHarness();
    const response = await call(current().app, `${API}/travel/world`, {
      cookie: current().cookie,
    });
    const policy = response.headers.get('content-security-policy') ?? '';
    expect(policy).toContain("worker-src 'self'");
    expect(policy).not.toContain("worker-src 'self' blob:");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).not.toContain('openfreemap.org');
    expect(policy).not.toContain('awesomeapi');
  });
});

describe('matriz 404/403 com usuário sintético e cúpula', () => {
  it('viewer lê, não escreve e não apaga; editor escreve mas não apaga a viagem', async () => {
    harness = await openTravelHarness();
    const cupolaId = await createCupola(current().cookie);
    const viewer = syntheticUser('Vera');
    const editor = syntheticUser('Edu');
    addMember(viewer.userId, cupolaId, 'viewer');
    addMember(editor.userId, cupolaId, 'editor');
    const trip = await createTrip(current().cookie, cupolaId);
    const id = text(trip.id);

    const read = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: viewer.cookie,
    });
    expect(read.status).toBe(200);
    expect(await readJson(read)).toMatchObject({ id, myRole: 'viewer' });

    const viewerWrites = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: viewer.cookie,
      method: 'PATCH',
      json: { baseRevision: 1, name: 'Outra' },
    });
    expect(viewerWrites.status).toBe(403);
    expect(await readError(viewerWrites)).toMatchObject({ code: 'forbidden' });

    const viewerItinerary = await call(current().app, `${API}/travel/trips/${id}/itinerary`, {
      cookie: viewer.cookie,
      json: { day: '2027-03-04', title: 'Belém' },
    });
    expect(viewerItinerary.status).toBe(403);

    const viewerDelete = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: viewer.cookie,
      method: 'DELETE',
    });
    expect(viewerDelete.status).toBe(403);

    const editorUpdate = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: editor.cookie,
      method: 'PATCH',
      json: { baseRevision: 1, name: 'Lisboa com Edu' },
    });
    expect(editorUpdate.status).toBe(200);

    const editorDelete = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: editor.cookie,
      method: 'DELETE',
    });
    expect(editorDelete.status).toBe(403);
  });

  it('companheiro de outro membro não aparece e o lançamento fica no Finanças de quem pagou', async () => {
    harness = await openTravelHarness();
    const cupolaId = await createCupola(current().cookie);
    const viewer = syntheticUser('Vera');
    const editor = syntheticUser('Edu');
    addMember(viewer.userId, cupolaId, 'viewer');
    addMember(editor.userId, cupolaId, 'editor');
    const trip = await createTrip(current().cookie, cupolaId);
    const id = text(trip.id);

    const person = await call(current().app, `${API}/people`, {
      cookie: viewer.cookie,
      json: { name: 'Helena' },
    });
    expect(person.status).toBe(201);
    const personId = text((await readJson(person)).id);
    const companion = await call(current().app, `${API}/travel/trips/${id}/companions`, {
      cookie: viewer.cookie,
      json: { personId },
    });
    expect(companion.status).toBe(201);

    const ownerDetail = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: current().cookie,
    });
    const ownerBody = await readJson(ownerDetail);
    expect(Array.isArray(ownerBody.companions) ? ownerBody.companions : []).toHaveLength(0);
    const viewerList = await call(current().app, `${API}/travel/trips/${id}/companions`, {
      cookie: viewer.cookie,
    });
    expect(await readItems(viewerList)).toMatchObject([{ personId }]);

    const account = await call(current().app, `${API}/finance/accounts`, {
      cookie: editor.cookie,
      json: {
        name: 'Conta do Edu',
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: '2027-01-01',
      },
    });
    expect(account.status).toBe(201);
    const accountId = text((await readJson(account)).id);
    const expense = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: editor.cookie,
      json: {
        category: 'food',
        description: 'Jantar',
        day: '2027-01-10',
        amountMinor: 1_500,
        currency: 'BRL',
        rateScaled: 100_000_000,
        rateSource: 'api',
        accountId,
      },
    });
    expect(expense.status).toBe(201);

    const ownerExpenses = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: current().cookie,
    });
    expect(await readItems(ownerExpenses)).toMatchObject([{ paidByName: 'Edu' }]);

    const ownerFinance = await call(
      current().app,
      `${API}/finance/transactions?from=2027-01-01&to=2027-12-31&travel=1&limit=20`,
      { cookie: current().cookie },
    );
    expect(await readItems(ownerFinance)).toHaveLength(0);

    const editorFinance = await call(
      current().app,
      `${API}/finance/transactions?from=2027-01-01&to=2027-12-31&travel=1&limit=20`,
      { cookie: editor.cookie },
    );
    expect(await readItems(editorFinance)).toHaveLength(1);

    const budget = await call(current().app, `${API}/travel/trips/${id}/budget`, {
      cookie: current().cookie,
    });
    expect(await readJson(budget)).toMatchObject({
      realizedCents: 1_500,
      payers: [{ userId: editor.userId, name: 'Edu', brlCents: 1_500 }],
    });
  });

  it('a foto da viagem de cúpula é servida ao membro com leitura e apagar exige o dono', async () => {
    harness = await openTravelHarness();
    const cupolaId = await createCupola(current().cookie);
    const viewer = syntheticUser('Vera');
    const editor = syntheticUser('Edu');
    addMember(viewer.userId, cupolaId, 'viewer');
    addMember(editor.userId, cupolaId, 'editor');
    const trip = await createTrip(current().cookie, cupolaId);
    const id = text(trip.id);

    const uploaded = await call(current().app, `${API}/travel/trips/${id}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: photoForm(PNG, 'lisboa.png'),
    });
    expect(uploaded.status).toBe(201);
    const photo = await readJson(uploaded);
    const photoId = text(photo.id);
    const fileId = text(photo.fileId);

    const viewerFile = await call(current().app, `${API}/files/${fileId}`, {
      cookie: viewer.cookie,
    });
    expect(viewerFile.status).toBe(200);
    expect(viewerFile.headers.get('content-type')).toBe('image/png');

    const outsider = syntheticUser('Otto');
    const outsiderFile = await call(current().app, `${API}/files/${fileId}`, {
      cookie: outsider.cookie,
    });
    expect(outsiderFile.status).toBe(404);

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
    const reservationId = text((await readJson(reservation)).id);
    const form = new FormData();
    form.set(
      'file',
      new Blob([new Uint8Array(Buffer.from('%PDF-1.4\n%%EOF\n'))], { type: 'application/pdf' }),
      'bilhete.pdf',
    );
    const attachment = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}/files`,
      { cookie: current().cookie, method: 'POST', body: form },
    );
    expect(attachment.status).toBe(201);
    const files = record(await readJson(attachment)).files;
    const attachmentId = text((Array.isArray(files) ? files.map(record) : [])[0]?.id);
    const viewerAttachment = await call(current().app, `${API}/files/${attachmentId}`, {
      cookie: viewer.cookie,
    });
    expect(viewerAttachment.status).toBe(200);
    expect(viewerAttachment.headers.get('content-type')).toBe('application/pdf');

    const editorDelete = await call(current().app, `${API}/travel/trips/${id}/photos/${photoId}`, {
      cookie: editor.cookie,
      method: 'DELETE',
    });
    expect(editorDelete.status).toBe(403);
  });

  it('id de outro dono responde 404 em viagem, roteiro, reserva, gasto, foto, lugar, modelo e checklist', async () => {
    harness = await openTravelHarness();
    const trip = await createTrip(current().cookie, await createCupola(current().cookie));
    const id = text(trip.id);
    const outsider = syntheticUser('Otto');

    const itinerary = await call(current().app, `${API}/travel/trips/${id}/itinerary`, {
      cookie: current().cookie,
      json: { day: '2027-03-04', title: 'Belém' },
    });
    const itemId = text((await readJson(itinerary)).id);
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
    const reservationId = text((await readJson(reservation)).id);
    const account = await call(current().app, `${API}/finance/accounts`, {
      cookie: current().cookie,
      json: {
        name: 'Conta',
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: '2027-01-01',
      },
    });
    const accountId = text((await readJson(account)).id);
    const expense = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: current().cookie,
      json: {
        category: 'food',
        description: 'Café',
        day: '2027-01-10',
        amountMinor: 500,
        currency: 'BRL',
        rateScaled: 100_000_000,
        rateSource: 'api',
        accountId,
      },
    });
    expect(expense.status).toBe(201);
    const expenseId = text((await readJson(expense)).id);
    const photo = await call(current().app, `${API}/travel/trips/${id}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: photoForm(PNG, 'lisboa.png'),
    });
    const photoId = text((await readJson(photo)).id);
    const place = await call(current().app, `${API}/travel/places`, {
      cookie: current().cookie,
      json: { name: 'Sintra', city: 'Sintra', country: 'Portugal', countryCode: 'PT' },
    });
    const placeId = text((await readJson(place)).id);
    const templates = await call(current().app, `${API}/travel/checklist-templates`, {
      cookie: current().cookie,
    });
    const templateId = text((await readItems(templates))[0]?.id);
    const checklistCreated = await call(current().app, `${API}/travel/trips/${id}/checklists`, {
      cookie: current().cookie,
      json: { name: 'Mala da cúpula' },
    });
    expect(checklistCreated.status).toBe(201);
    const checklistId = text((await readJson(checklistCreated)).id);

    const attempts: Promise<Response>[] = [
      call(current().app, `${API}/travel/trips/${id}`, { cookie: outsider.cookie }),
      call(current().app, `${API}/travel/trips/${id}/itinerary/${itemId}`, {
        cookie: outsider.cookie,
        method: 'DELETE',
      }),
      call(current().app, `${API}/travel/trips/${id}/reservations/${reservationId}`, {
        cookie: outsider.cookie,
      }),
      call(current().app, `${API}/travel/trips/${id}/expenses/${expenseId}`, {
        cookie: outsider.cookie,
        method: 'DELETE',
      }),
      call(current().app, `${API}/travel/trips/${id}/photos/${photoId}`, {
        cookie: outsider.cookie,
        method: 'DELETE',
      }),
      call(current().app, `${API}/travel/places/${placeId}`, {
        cookie: outsider.cookie,
        method: 'PATCH',
        json: { baseRevision: 1, name: 'Outro' },
      }),
      call(current().app, `${API}/travel/checklist-templates/${templateId}`, {
        cookie: outsider.cookie,
        method: 'PATCH',
        json: { baseRevision: 1, name: 'Outro' },
      }),
      call(current().app, `${API}/travel/trips/${id}/checklists/${checklistId}`, {
        cookie: outsider.cookie,
        method: 'PATCH',
        json: { baseRevision: 1, name: 'Outra' },
      }),
    ];
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(404);
      expect(record(await readJson(response))).toMatchObject({ error: { code: 'not_found' } });
    }
  });

  it('membro removido volta a 404', async () => {
    harness = await openTravelHarness();
    const cupolaId = await createCupola(current().cookie);
    const viewer = syntheticUser('Vera');
    addMember(viewer.userId, cupolaId, 'viewer');
    const trip = await createTrip(current().cookie, cupolaId);
    const id = text(trip.id);
    expect(
      (await call(current().app, `${API}/travel/trips/${id}`, { cookie: viewer.cookie })).status,
    ).toBe(200);

    current().core.db.update(cupolaMembers).set({ deletedAt: current().env.clock.now() }).run();

    const denied = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: viewer.cookie,
    });
    expect(denied.status).toBe(404);
  });
});
