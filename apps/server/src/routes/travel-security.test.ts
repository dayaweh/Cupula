import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cupolaMembers, newId, sessions, users } from '@cupula/db';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../../../test-support/google-fake-server.ts';
import {
  API,
  call,
  cleanup,
  readError,
  readItems,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';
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

function fileForm(bytes: Buffer, name: string, type: string): FormData {
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(bytes)], { type }), name);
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
    expect(policy).not.toMatch(/connect-src[^;]*blob:/u);
    for (const host of [
      'openfreemap.org',
      'awesomeapi',
      'frankfurter.app',
      'nominatim.openstreetmap.org',
    ]) {
      expect(policy).not.toContain(host);
    }
  });
});

describe('privacidade do que sai da máquina', () => {
  it('com recursos online desligados, cotação, busca e mapa não chamam nenhum cliente', async () => {
    harness = await openTravelHarness();
    const off = await call(current().app, `${API}/settings`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { online: { enabled: false } },
    });
    expect(off.status).toBe(200);

    const requests = [
      call(current().app, `${API}/travel/rates?currency=EUR&day=2026-11-21`, {
        cookie: current().cookie,
      }),
      call(current().app, `${API}/travel/rates/refresh`, {
        cookie: current().cookie,
        json: { currency: 'EUR' },
      }),
      call(current().app, `${API}/travel/geocode?q=Sintra`, { cookie: current().cookie }),
      call(current().app, `${API}/map/style.json`, { cookie: current().cookie }),
      call(current().app, `${API}/map/tiles/0/0/0`, { cookie: current().cookie }),
      call(current().app, `${API}/map/fonts/Noto%20Sans/0-255`, { cookie: current().cookie }),
      call(current().app, `${API}/map/sprite/basic.png`, { cookie: current().cookie }),
    ];
    for (const response of await Promise.all(requests)) {
      expect(response.status).toBe(409);
      expect(await readError(response)).toMatchObject({ code: 'invalid_state' });
    }
    expect(current().rates.callCount()).toBe(0);
    expect(current().places.callCount()).toBe(0);
    expect(current().maps.callCount()).toBe(0);
  });

  it('nenhum nome, local, código, valor, taxa, coordenada ou termo de busca vai para o log', async () => {
    harness = await openTravelHarness();
    const trip = await call(current().app, `${API}/travel/trips`, {
      cookie: current().cookie,
      json: {
        name: 'Lisboa Secreta 42',
        timeZone: 'Europe/Lisbon',
        startDay: '2027-03-03',
        endDay: '2027-03-09',
      },
    });
    const tripId = text((await readJson(trip)).id);
    await call(current().app, `${API}/travel/trips/${tripId}/itinerary`, {
      cookie: current().cookie,
      json: { day: '2027-03-04', title: 'Torre Secreta 42', place: 'Rua Secreta 42' },
    });
    await call(current().app, `${API}/travel/trips/${tripId}/reservations`, {
      cookie: current().cookie,
      json: {
        type: 'other',
        title: 'Seguro Secreto 42',
        startAt: Date.UTC(2027, 2, 3, 10, 0),
        endAt: Date.UTC(2027, 2, 3, 11, 0),
        timeZone: 'Europe/Lisbon',
        place: 'Rua Secreta 42',
        confirmationCode: 'ZZ9988',
      },
    });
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
    await call(current().app, `${API}/travel/trips/${tripId}/expenses`, {
      cookie: current().cookie,
      json: {
        category: 'food',
        description: 'Jantar Secreto 42',
        day: '2027-01-10',
        amountMinor: 4_500,
        currency: 'EUR',
        rateScaled: 612_000_000,
        accountId,
      },
    });
    await call(current().app, `${API}/travel/geocode?q=Sintra Secreta 42`, {
      cookie: current().cookie,
    });
    await call(current().app, `${API}/map/tiles/15/0/0`, { cookie: current().cookie });

    const logged = current().logs.join('\n');
    expect(logged.length).toBeGreaterThan(0);
    for (const secret of [
      'Lisboa Secreta',
      'Torre Secreta',
      'Rua Secreta',
      'Seguro Secreto',
      'Jantar Secreto',
      'Sintra Secreta',
      'ZZ9988',
      '612000000',
      '27540',
    ]) {
      expect(logged).not.toContain(secret);
    }
    expect(current().places.terms).toEqual(['Sintra Secreta 42']);
  });
});

describe('desfazer revalidado na cúpula', () => {
  it('desfazer a reserva depois de removido da cúpula responde 409 e nada volta', async () => {
    harness = await openTravelHarness();
    const cupolaId = await createCupola(current().cookie);
    const editor = syntheticUser('Edu');
    addMember(editor.userId, cupolaId, 'editor');
    const trip = await createTrip(current().cookie, cupolaId);
    const tripId = text(trip.id);

    const reservation = await call(current().app, `${API}/travel/trips/${tripId}/reservations`, {
      cookie: editor.cookie,
      json: {
        type: 'other',
        title: 'Seguro',
        startAt: Date.UTC(2027, 2, 3, 10, 0),
        endAt: Date.UTC(2027, 2, 3, 11, 0),
        timeZone: 'Europe/Lisbon',
      },
    });
    expect(reservation.status).toBe(201);
    const reservationId = text((await readJson(reservation)).id);
    const deleted = await call(
      current().app,
      `${API}/travel/trips/${tripId}/reservations/${reservationId}`,
      { cookie: editor.cookie, method: 'DELETE' },
    );
    expect(deleted.status).toBe(200);

    const entry = (
      await readItems(
        await call(current().app, `${API}/activity?limit=20`, { cookie: editor.cookie }),
      )
    ).find((row) => row.entityType === 'travel_reservation_delete');
    expect(entry).toBeDefined();
    const entryId = text(entry?.id);

    const memberId = editor.userId;
    const removed = await call(current().app, `${API}/cupolas/${cupolaId}/members/${memberId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);

    const undo = await call(current().app, `${API}/activity/${entryId}/undo`, {
      cookie: editor.cookie,
      method: 'POST',
    });
    expect(undo.status).toBe(409);
    expect(await readError(undo)).toMatchObject({ code: 'conflict' });

    const stillDeleted = await call(
      current().app,
      `${API}/travel/trips/${tripId}/reservations/${reservationId}`,
      { cookie: current().cookie },
    );
    expect(stillDeleted.status).toBe(404);
  });
});

describe('busca não confirma item apagado', () => {
  it('viagem, reserva e lugar apagados saem do resultado do Ctrl+K', async () => {
    harness = await openTravelHarness();
    const trip = await call(current().app, `${API}/travel/trips`, {
      cookie: current().cookie,
      json: {
        name: 'Atlântida Secreta 77',
        timeZone: 'Europe/Lisbon',
        startDay: '2027-03-03',
        endDay: '2027-03-09',
      },
    });
    const tripId = text((await readJson(trip)).id);
    const reservation = await call(current().app, `${API}/travel/trips/${tripId}/reservations`, {
      cookie: current().cookie,
      json: {
        type: 'other',
        title: 'Seguro Atlântida 77',
        startAt: Date.UTC(2027, 2, 3, 10, 0),
        endAt: Date.UTC(2027, 2, 3, 11, 0),
        timeZone: 'Europe/Lisbon',
        confirmationCode: 'AT77',
      },
    });
    const reservationId = text((await readJson(reservation)).id);
    const place = await call(current().app, `${API}/travel/places`, {
      cookie: current().cookie,
      json: { name: 'Atlântida Secreta 77', city: 'Atlântida', country: 'Portugal' },
    });
    const placeId = text((await readJson(place)).id);

    const search = async (term: string): Promise<string[]> => {
      const response = await call(current().app, `${API}/search?q=${encodeURIComponent(term)}`, {
        cookie: current().cookie,
      });
      return (await readItems(response)).map((hit) => text(hit.entityId));
    };

    expect(await search('Atlântida')).toEqual(expect.arrayContaining([tripId, placeId]));
    expect(await search('AT77')).toContain(reservationId);

    for (const target of [
      `${API}/travel/trips/${tripId}/reservations/${reservationId}`,
      `${API}/travel/places/${placeId}`,
      `${API}/travel/trips/${tripId}`,
    ]) {
      const response = await call(current().app, target, {
        cookie: current().cookie,
        method: 'DELETE',
      });
      expect(response.status).toBe(200);
    }

    expect(await search('Atlântida')).not.toContain(tripId);
    expect(await search('Atlântida')).not.toContain(placeId);
    expect(await search('AT77')).not.toContain(reservationId);
  });
});

describe('arquivos de viagem', () => {
  it('anexo SVG, HTML e poliglota sai como download com nosniff e CSP sandbox, e o sexto anexo é 409', async () => {
    harness = await openTravelHarness();
    const trip = await createTrip(current().cookie, await createCupola(current().cookie));
    const tripId = text(trip.id);
    const reservation = await call(current().app, `${API}/travel/trips/${tripId}/reservations`, {
      cookie: current().cookie,
      json: {
        type: 'other',
        title: 'Documentos',
        startAt: Date.UTC(2027, 2, 3, 10, 0),
        endAt: Date.UTC(2027, 2, 3, 11, 0),
        timeZone: 'Europe/Lisbon',
      },
    });
    const reservationId = text((await readJson(reservation)).id);
    const base = `${API}/travel/trips/${tripId}/reservations/${reservationId}/files`;

    const svg = await call(current().app, base, {
      cookie: current().cookie,
      method: 'POST',
      body: fileForm(
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
        'mapa.png',
        'image/png',
      ),
    });
    expect(svg.status).toBe(201);

    const html = await call(current().app, base, {
      cookie: current().cookie,
      method: 'POST',
      body: fileForm(
        Buffer.from('<!doctype html><html><script>alert(1)</script></html>'),
        'bilhete.png',
        'image/png',
      ),
    });
    expect(html.status).toBe(201);

    const polyglot = await call(current().app, base, {
      cookie: current().cookie,
      method: 'POST',
      body: fileForm(
        Buffer.concat([PNG, Buffer.from('<!doctype html><html></html>')]),
        'foto.png',
        'image/png',
      ),
    });
    expect(polyglot.status).toBe(201);

    const filesOf = async (response: Response): Promise<Record<string, unknown>> => {
      const body = record(await readJson(response));
      const files = Array.isArray(body.files) ? body.files.map(record) : [];
      const last = files.at(-1);
      if (last === undefined) {
        throw new Error('Esperava um anexo na reserva.');
      }
      return last;
    };
    const svgFile = await filesOf(svg);
    const htmlFile = await filesOf(html);
    const polyglotFile = await filesOf(polyglot);
    expect(svgFile).toMatchObject({ mime: 'image/svg+xml' });
    expect(htmlFile).toMatchObject({ mime: 'text/html' });
    expect(polyglotFile).toMatchObject({ mime: 'application/octet-stream' });

    for (const meta of [svgFile, htmlFile, polyglotFile]) {
      const response = await call(current().app, `${API}/files/${text(meta.id)}`, {
        cookie: current().cookie,
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-disposition')).toMatch(/^attachment;/u);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('content-security-policy')).toContain('sandbox');
      expect(response.headers.get('content-type')).toBe(text(meta.mime));
    }

    for (let index = 0; index < 2; index += 1) {
      const extra = await call(current().app, base, {
        cookie: current().cookie,
        method: 'POST',
        body: fileForm(
          Buffer.from('%PDF-1.4\n%%EOF\n'),
          `extra-${String(index)}.pdf`,
          'application/pdf',
        ),
      });
      expect(extra.status).toBe(201);
    }
    const sixth = await call(current().app, base, {
      cookie: current().cookie,
      method: 'POST',
      body: fileForm(Buffer.from('%PDF-1.4\n%%EOF\n'), 'sexto.pdf', 'application/pdf'),
    });
    expect(sixth.status).toBe(409);

    const photoPolyglot = await call(current().app, `${API}/travel/trips/${tripId}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: fileForm(
        Buffer.concat([PNG, Buffer.from('<!doctype html><html></html>')]),
        'foto.png',
        'image/png',
      ),
    });
    expect(photoPolyglot.status).toBe(400);
  });
});

describe('matriz 404/403 nas rotas de viagem', () => {
  it('viagem pessoal de outro dono responde 404 em todas as rotas com id', async () => {
    harness = await openTravelHarness();
    const created = await call(current().app, `${API}/travel/trips`, {
      cookie: current().cookie,
      json: {
        name: 'Viagem pessoal',
        timeZone: 'Europe/Lisbon',
        startDay: '2027-03-03',
        endDay: '2027-03-09',
      },
    });
    expect(created.status).toBe(201);
    const id = text((await readJson(created)).id);
    const outsider = syntheticUser('Otto');

    const attempts: Promise<Response>[] = [
      call(current().app, `${API}/travel/trips/${id}`, { cookie: outsider.cookie }),
      call(current().app, `${API}/travel/trips/${id}/impact`, { cookie: outsider.cookie }),
      call(current().app, `${API}/travel/trips/${id}/map`, { cookie: outsider.cookie }),
      call(current().app, `${API}/travel/trips/${id}/itinerary`, { cookie: outsider.cookie }),
      call(current().app, `${API}/travel/trips/${id}/itinerary`, {
        cookie: outsider.cookie,
        json: { day: '2027-03-04', title: 'Belém' },
      }),
      call(current().app, `${API}/travel/trips/${id}/reservations`, { cookie: outsider.cookie }),
      call(current().app, `${API}/travel/trips/${id}/reservations`, {
        cookie: outsider.cookie,
        json: {
          type: 'other',
          title: 'Seguro',
          startAt: Date.UTC(2027, 2, 3, 10, 0),
          endAt: Date.UTC(2027, 2, 3, 11, 0),
          timeZone: 'Europe/Lisbon',
        },
      }),
      call(current().app, `${API}/travel/trips/${id}/expenses`, { cookie: outsider.cookie }),
      call(current().app, `${API}/travel/trips/${id}/photos`, { cookie: outsider.cookie }),
      call(current().app, `${API}/travel/trips/${id}/checklists`, { cookie: outsider.cookie }),
      call(current().app, `${API}/travel/trips/${id}/companions`, { cookie: outsider.cookie }),
      call(current().app, `${API}/travel/trips/${id}/budget`, { cookie: outsider.cookie }),
    ];
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(404);
      expect(record(await readJson(response))).toMatchObject({ error: { code: 'not_found' } });
    }

    const list = await call(current().app, `${API}/travel/trips?limit=50`, {
      cookie: outsider.cookie,
    });
    expect(await readItems(list)).toHaveLength(0);
  });

  it('companheiros são pessoais: o outro membro não vê, não remove e não liga pessoa alheia', async () => {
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
    const personId = text((await readJson(person)).id);
    const linked = await call(current().app, `${API}/travel/trips/${id}/companions`, {
      cookie: viewer.cookie,
      json: { personId },
    });
    expect(linked.status).toBe(201);

    const viewerDetail = await readJson(
      await call(current().app, `${API}/travel/trips/${id}`, { cookie: viewer.cookie }),
    );
    expect(viewerDetail.companions).toMatchObject([{ id: personId, name: 'Helena' }]);
    const editorDetail = await readJson(
      await call(current().app, `${API}/travel/trips/${id}`, { cookie: editor.cookie }),
    );
    expect(editorDetail.companions).toEqual([]);
    expect(
      await readItems(
        await call(current().app, `${API}/travel/trips/${id}/companions`, {
          cookie: editor.cookie,
        }),
      ),
    ).toEqual([]);

    const editorRemoves = await call(
      current().app,
      `${API}/travel/trips/${id}/companions/${personId}`,
      { cookie: editor.cookie, method: 'DELETE' },
    );
    expect(editorRemoves.status).toBe(404);
    const ownerRemoves = await call(
      current().app,
      `${API}/travel/trips/${id}/companions/${personId}`,
      { cookie: current().cookie, method: 'DELETE' },
    );
    expect(ownerRemoves.status).toBe(404);

    const editorAddsViewerPerson = await call(
      current().app,
      `${API}/travel/trips/${id}/companions`,
      { cookie: editor.cookie, json: { personId } },
    );
    expect(editorAddsViewerPerson.status).toBe(404);

    const viewerList = await call(current().app, `${API}/travel/trips/${id}/companions`, {
      cookie: viewer.cookie,
    });
    expect(await readItems(viewerList)).toMatchObject([{ personId }]);
  });

  it('arquivo da viagem de cúpula não abre arquivo de outra viagem nem de outra área', async () => {
    harness = await openTravelHarness();
    const cupolaId = await createCupola(current().cookie);
    const viewer = syntheticUser('Vera');
    addMember(viewer.userId, cupolaId, 'viewer');
    const shared = await createTrip(current().cookie, cupolaId);
    const sharedId = text(shared.id);
    const sharedPhoto = await call(current().app, `${API}/travel/trips/${sharedId}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: photoForm(PNG, 'lisboa.png'),
    });
    const sharedFileId = text((await readJson(sharedPhoto)).fileId);

    const allowed = await call(current().app, `${API}/files/${sharedFileId}`, {
      cookie: viewer.cookie,
    });
    expect(allowed.status).toBe(200);

    const personal = await call(current().app, `${API}/travel/trips`, {
      cookie: current().cookie,
      json: {
        name: 'Viagem pessoal',
        timeZone: 'Europe/Lisbon',
        startDay: '2027-03-03',
        endDay: '2027-03-09',
      },
    });
    const personalId = text((await readJson(personal)).id);
    const personalPhoto = await call(current().app, `${API}/travel/trips/${personalId}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: photoForm(PNG, 'particular.png'),
    });
    const personalFileId = text((await readJson(personalPhoto)).fileId);

    const otherCupolaId = await createCupola(current().cookie);
    const otherTrip = await createTrip(current().cookie, otherCupolaId);
    const otherTripId = text(otherTrip.id);
    const otherPhoto = await call(current().app, `${API}/travel/trips/${otherTripId}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: photoForm(PNG, 'outra-casa.png'),
    });
    const otherFileId = text((await readJson(otherPhoto)).fileId);

    const page = await call(current().app, `${API}/pages`, {
      cookie: current().cookie,
      json: { title: 'Nota secreta' },
    });
    expect(page.status).toBe(201);
    const pageId = text((await readJson(page)).id);
    const noteForm = new FormData();
    noteForm.set(
      'file',
      new Blob([new Uint8Array(Buffer.from('%PDF-1.4\n%%EOF\n'))], { type: 'application/pdf' }),
      'nota.pdf',
    );
    noteForm.set('pageId', pageId);
    const noteFile = await call(current().app, `${API}/files`, {
      cookie: current().cookie,
      method: 'POST',
      body: noteForm,
    });
    expect(noteFile.status).toBe(201);
    const noteFileId = text((await readJson(noteFile)).id);
    expect(
      (await call(current().app, `${API}/files/${noteFileId}`, { cookie: current().cookie }))
        .status,
    ).toBe(200);

    for (const fileId of [personalFileId, otherFileId, noteFileId]) {
      const denied = await call(current().app, `${API}/files/${fileId}`, {
        cookie: viewer.cookie,
      });
      expect(denied.status).toBe(404);
    }
  });

  it('papel abaixo do exigido: viewer não escreve e editor não apaga a viagem nem troca a conta', async () => {
    harness = await openTravelHarness();
    const cupolaId = await createCupola(current().cookie);
    const viewer = syntheticUser('Vera');
    const editor = syntheticUser('Edu');
    addMember(viewer.userId, cupolaId, 'viewer');
    addMember(editor.userId, cupolaId, 'editor');
    const trip = await createTrip(current().cookie, cupolaId);
    const id = text(trip.id);

    const viewerAttempts: Promise<Response>[] = [
      call(current().app, `${API}/travel/trips/${id}/reservations`, {
        cookie: viewer.cookie,
        json: {
          type: 'other',
          title: 'Seguro',
          startAt: Date.UTC(2027, 2, 3, 10, 0),
          endAt: Date.UTC(2027, 2, 3, 11, 0),
          timeZone: 'Europe/Lisbon',
        },
      }),
      call(current().app, `${API}/travel/trips/${id}/expenses`, {
        cookie: viewer.cookie,
        json: {
          category: 'food',
          description: 'Jantar',
          day: '2027-01-10',
          amountMinor: 1_000,
          currency: 'BRL',
        },
      }),
      call(current().app, `${API}/travel/trips/${id}/photos`, {
        cookie: viewer.cookie,
        method: 'POST',
        body: photoForm(PNG, 'a.png'),
      }),
      call(current().app, `${API}/travel/trips/${id}/checklists`, {
        cookie: viewer.cookie,
        json: { name: 'Mala' },
      }),
      call(current().app, `${API}/travel/trips/${id}/cover`, {
        cookie: viewer.cookie,
        method: 'PUT',
        json: { photoId: newId(), baseRevision: 1 },
      }),
      call(current().app, `${API}/travel/trips/${id}/account`, {
        cookie: viewer.cookie,
        method: 'PUT',
        json: { accountId: null },
      }),
      call(current().app, `${API}/travel/trips/${id}/area`, {
        cookie: viewer.cookie,
        method: 'PUT',
        json: { lifeAreaId: null },
      }),
    ];
    for (const response of await Promise.all(viewerAttempts)) {
      expect(response.status).toBe(403);
      expect(record(await readJson(response))).toMatchObject({ error: { code: 'forbidden' } });
    }

    const editorAccount = await call(current().app, `${API}/travel/trips/${id}/account`, {
      cookie: editor.cookie,
      method: 'PUT',
      json: { accountId: null },
    });
    expect(editorAccount.status).toBe(403);

    const viewerCreatesInCupola = await call(current().app, `${API}/travel/trips`, {
      cookie: viewer.cookie,
      json: {
        name: 'Viagem da Vera',
        cupolaId,
        timeZone: 'Europe/Lisbon',
        startDay: '2027-04-01',
        endDay: '2027-04-03',
      },
    });
    expect(viewerCreatesInCupola.status).toBe(403);

    const ownerAccount = await call(current().app, `${API}/finance/accounts`, {
      cookie: current().cookie,
      json: {
        name: 'Conta do dono',
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: '2027-01-01',
      },
    });
    const ownerAccountId = text((await readJson(ownerAccount)).id);

    const editorMovesCupola = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: editor.cookie,
      method: 'PATCH',
      json: { baseRevision: 1, cupolaId: null },
    });
    expect(editorMovesCupola.status).toBe(409);

    const editorChangesAccount = await call(current().app, `${API}/travel/trips/${id}`, {
      cookie: editor.cookie,
      method: 'PATCH',
      json: { baseRevision: 1, defaultAccountId: ownerAccountId },
    });
    expect(editorChangesAccount.status).toBe(403);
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

describe('nada de viagem vai ao Google', () => {
  const saved = new Map<string, string | undefined>();
  let fake: GoogleFakeServer;
  let signed: Signed;

  function setEnv(name: string, value: string): void {
    if (!saved.has(name)) {
      saved.set(name, process.env[name]);
    }
    process.env[name] = value;
  }

  beforeEach(async () => {
    fake = await startGoogleFakeServer();
    fake.addCalendar({ id: 'ana@example.com', summary: 'Ana', primary: true });
    setEnv('CUPULA_E2E', '1');
    setEnv('CUPULA_GOOGLE_TEST_ENDPOINTS', fake.url);
    setEnv('GOOGLE_CLIENT_ID', FAKE_GOOGLE_CLIENT_ID);
    setEnv('GOOGLE_CLIENT_SECRET', FAKE_GOOGLE_CLIENT_SECRET); // scan-secrets: allow (valor fictício do servidor falso)
  });

  afterEach(async () => {
    await fake.close();
    cleanup();
    for (const [name, value] of saved) {
      if (value === undefined) {
        Reflect.deleteProperty(process.env, name);
      } else {
        process.env[name] = value;
      }
    }
    saved.clear();
  });

  async function connect(): Promise<void> {
    const started = await call(signed.app, `${API}/integrations/google/connect`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(started.status).toBe(200);
    const { authorizationUrl } = await readJson(started);
    const authorization = await fetch(text(authorizationUrl), { redirect: 'manual' });
    const location = authorization.headers.get('location');
    if (location === null) {
      throw new Error('o servidor falso não devolveu o Location do callback.');
    }
    const target = new URL(location);
    const code = target.searchParams.get('code');
    const state = target.searchParams.get('state');
    if (code === null || state === null) {
      throw new Error('o servidor falso não devolveu code e state.');
    }
    await signed.vault.services.googleAccounts.completeConnect({ code, state });
    const selected = await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { items: [{ googleCalendarId: 'ana@example.com', isSelected: true }] },
    });
    expect(selected.status).toBe(200);
  }

  it('viagem, reserva e item do mesmo dia não entram no envio nem geram requisição', async () => {
    signed = await signedIn();
    await connect();
    const calendars = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    const mirror = calendars.find((calendar) => calendar.origin === 'google');
    if (mirror === undefined) {
      throw new Error('Esperava o calendário espelho do Google.');
    }

    const startAt = Date.UTC(2027, 2, 4, 15, 0);
    const event = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: {
        calendarId: text(mirror.id),
        title: 'Consulta',
        allDay: false,
        startAt,
        endAt: startAt + 3_600_000,
        timeZone: 'Europe/Lisbon',
      },
    });
    expect(event.status).toBe(201);

    fake.clearRequests();
    const trip = await call(signed.app, `${API}/travel/trips`, {
      cookie: signed.cookie,
      json: {
        name: 'Lisboa Secreta 42',
        timeZone: 'Europe/Lisbon',
        startDay: '2027-03-03',
        endDay: '2027-03-09',
      },
    });
    expect(trip.status).toBe(201);
    const tripId = text((await readJson(trip)).id);
    const itinerary = await call(signed.app, `${API}/travel/trips/${tripId}/itinerary`, {
      cookie: signed.cookie,
      json: {
        day: '2027-03-04',
        time: '16:00',
        title: 'Torre Secreta 42',
        place: 'Rua Secreta 42',
      },
    });
    expect(itinerary.status).toBe(201);
    const reservation = await call(signed.app, `${API}/travel/trips/${tripId}/reservations`, {
      cookie: signed.cookie,
      json: {
        type: 'flight',
        title: 'Voo Secreto 42',
        startAt,
        endAt: startAt + 3_600_000,
        timeZone: 'Europe/Lisbon',
        place: 'Rua Secreta 42',
        confirmationCode: 'ZZ9988',
        airline: 'TAP',
        flightNumber: 'TP9988',
        origin: 'GRU',
        destination: 'LIS',
      },
    });
    expect(reservation.status).toBe(201);
    expect(fake.countRequests()).toBe(0);

    const sync = await call(signed.app, `${API}/integrations/google/sync`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(sync.status).toBe(200);

    for (const request of fake.requests) {
      expect(request.path).not.toContain('travel');
      const body = request.body;
      for (const secret of [
        'Lisboa Secreta',
        'Torre Secreta',
        'Rua Secreta',
        'Voo Secreto',
        'ZZ9988',
        'TP9988',
        'travelId',
      ]) {
        expect(body).not.toContain(secret);
      }
    }
    const remote = fake.listEvents('ana@example.com');
    expect(remote).toHaveLength(1);
    expect(remote[0]?.['summary']).toBe('Consulta');
  });
});
