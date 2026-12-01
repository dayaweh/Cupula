import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDay } from '@cupula/domain';
import {
  PERSON_PHOTO_MAX_BYTES,
  peopleListSchema,
  personDetailSchema,
  personInteractionSchema,
} from '@cupula/contracts';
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
import { FIXED_NOW } from '../../../../test-support/clock.ts';

afterEach(cleanup);

const TIME_ZONE = 'America/Sao_Paulo';

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function numeric(value: unknown): number {
  if (typeof value !== 'number') {
    throw new Error('Esperava um número.');
  }
  return value;
}

function today(): string {
  return formatDay(FIXED_NOW, TIME_ZONE);
}

function daysAgo(days: number): string {
  return formatDay(FIXED_NOW - days * 86_400_000, TIME_ZONE);
}

function daysAhead(days: number): string {
  return formatDay(FIXED_NOW + days * 86_400_000, TIME_ZONE);
}

function docWithMention(blockId: string, personId: string, name: string): unknown {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId },
        content: [
          { type: 'text', text: 'almocei com ' },
          { type: 'personMention', attrs: { personId, name } },
        ],
      },
    ],
  };
}

function detailOf(body: Record<string, unknown>): Record<string, unknown> {
  const parsed = personDetailSchema.safeParse(body);
  if (!parsed.success) {
    throw new Error(`Fora do contrato: ${JSON.stringify(parsed.error.issues)}`);
  }
  return record(parsed.data);
}

async function createPerson(
  signed: Signed,
  body: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/people`, {
    cookie: signed.cookie,
    json: { name: 'Helena Prado', ...body },
  });
  expect(response.status).toBe(201);
  return detailOf(await readJson(response));
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let crcTable: Uint32Array | null = null;

function crc32(bytes: Buffer): number {
  if (crcTable === null) {
    crcTable = new Uint32Array(256);
    for (let index = 0; index < 256; index += 1) {
      let value = index;
      for (let bit = 0; bit < 8; bit += 1) {
        value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }
      crcTable[index] = value >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (crcTable[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, checksum]);
}

function png(width: number, height = width, trailer?: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc(height * (1 + width * 3));
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
    trailer ?? Buffer.alloc(0),
  ]);
}

function photoForm(bytes: Buffer, baseRevision: number): FormData {
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'helena.png');
  form.set('baseRevision', String(baseRevision));
  return form;
}

async function setPhoto(
  signed: Signed,
  id: string,
  bytes: Buffer,
  baseRevision: number,
): Promise<Response> {
  return call(signed.app, `${API}/people/${id}/photo`, {
    method: 'PUT',
    cookie: signed.cookie,
    body: photoForm(bytes, baseRevision),
  });
}

async function calendarId(signed: Signed): Promise<string> {
  const [calendar] = await readItems(
    await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
  );
  return text(calendar?.id);
}

describe('pessoa: criar, ler, editar e apagar', () => {
  it('cria com listas, lê, edita com revisão e apaga com desfazer', async () => {
    const signed = await signedIn();
    const created = await createPerson(signed, {
      nickname: 'Hel',
      birthday: { month: 11, day: 12, year: 1992 },
      emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
      phones: [{ label: 'Celular', number: '+55 (11) 98765-4321' }],
      company: 'Ateliê',
      role: 'Ceramista',
      metWhere: 'Feira da praça',
      remindDaysBefore: 5,
    });
    expect(created).toMatchObject({
      name: 'Helena Prado',
      nickname: 'Hel',
      company: 'Ateliê',
      role: 'Ceramista',
      metWhere: 'Feira da praça',
      birthday: { month: 11, day: 12, year: 1992 },
      revision: 1,
      contactEveryDays: null,
      isDue: false,
      photoFileId: null,
    });
    expect(created.emails).toMatchObject([{ label: 'Pessoal', address: 'helena@exemplo.com' }]);
    expect(created.phones).toMatchObject([{ label: 'Celular', number: '+55 (11) 98765-4321' }]);

    const id = text(created.id);
    const read = await call(signed.app, `${API}/people/${id}`, { cookie: signed.cookie });
    expect(read.status).toBe(200);
    expect(detailOf(await readJson(read))).toEqual(created);

    const updated = await call(signed.app, `${API}/people/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, company: 'Ateliê Novo', nickname: null },
    });
    expect(updated.status).toBe(200);
    expect(detailOf(await readJson(updated))).toMatchObject({
      company: 'Ateliê Novo',
      nickname: null,
      revision: 2,
    });

    const listed = peopleListSchema.safeParse(
      await readJson(await call(signed.app, `${API}/people?q=helena`, { cookie: signed.cookie })),
    );
    expect(listed.success).toBe(true);
    expect(listed.success ? listed.data.items : []).toMatchObject([{ id, name: 'Helena Prado' }]);

    const removed = await call(signed.app, `${API}/people/${id}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({
      ok: true,
      impact: { mentions: 0, notes: 0, events: 0, tasks: 0, interactions: 0 },
    });
    expect((await call(signed.app, `${API}/people/${id}`, { cookie: signed.cookie })).status).toBe(
      404,
    );

    const entry = (
      await readItems(
        await call(signed.app, `${API}/activity?entityType=person_delete&limit=1`, {
          cookie: signed.cookie,
        }),
      )
    )[0];
    const undo = await call(signed.app, `${API}/activity/${text(entry?.id)}/undo`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(undo.status).toBe(200);
    expect(
      detailOf(
        await readJson(await call(signed.app, `${API}/people/${id}`, { cookie: signed.cookie })),
      ),
    ).toMatchObject({ id, name: 'Helena Prado', company: 'Ateliê Novo', nickname: null });
  });

  it('revisão vencida responde 409 com a revisão atual e nada muda', async () => {
    const signed = await signedIn();
    const created = await createPerson(signed);
    const id = text(created.id);
    const conflict = await call(signed.app, `${API}/people/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 9, role: 'Ceramista' },
    });
    expect(conflict.status).toBe(409);
    const error = await readError(conflict);
    expect(error.code).toBe('conflict');
    expect(error.details).toMatchObject({ currentRevision: 1 });
    expect(
      detailOf(
        await readJson(await call(signed.app, `${API}/people/${id}`, { cookie: signed.cookie })),
      ),
    ).toMatchObject({ role: null, revision: 1 });
  });

  it('recusa corpo inválido, campo calculado e limite fora da faixa', async () => {
    const signed = await signedIn();
    for (const body of [
      { name: '   ' },
      { name: 'Helena', isDue: true },
      { name: 'Helena', birthday: { month: 13, day: 1 } },
      { name: 'Helena', phones: [{ label: 'Cel', number: '123' }] },
    ]) {
      const response = await call(signed.app, `${API}/people`, {
        cookie: signed.cookie,
        json: body,
      });
      expect(response.status).toBe(400);
      expect((await readError(response)).code).toBe('validation_error');
    }
    const created = await createPerson(signed);
    const empty = await call(signed.app, `${API}/people/${text(created.id)}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1 },
    });
    expect(empty.status).toBe(400);
    expect(
      (await call(signed.app, `${API}/people?limit=0`, { cookie: signed.cookie })).status,
    ).toBe(400);
  });

  it('lista com filtros de círculo, tag, área e cadência', async () => {
    const signed = await signedIn();
    const [circle] = await readItems(
      await call(signed.app, `${API}/circles`, { cookie: signed.cookie }),
    );
    const tag = await readJson(
      await call(signed.app, `${API}/tags`, { cookie: signed.cookie, json: { name: 'Família' } }),
    );
    const [area] = await readItems(
      await call(signed.app, `${API}/life-areas`, { cookie: signed.cookie }),
    );

    const due = await createPerson(signed, {
      name: 'Helena Prado',
      circleIds: [text(circle?.id)],
      tagIds: [text(tag.id)],
      lifeAreaId: text(area?.id),
      contactEveryDays: 30,
    });
    await call(signed.app, `${API}/people/${text(due.id)}/interactions`, {
      cookie: signed.cookie,
      json: { kind: 'call', occurredOn: daysAgo(40), summary: 'Ligação' },
    });
    const off = await createPerson(signed, { name: 'Tomás Lima' });
    const on = await createPerson(signed, { name: 'Ana Reis', contactEveryDays: 30 });

    const find = async (query: string): Promise<string[]> => {
      const page = peopleListSchema.parse(
        await readJson(await call(signed.app, `${API}/people?${query}`, { cookie: signed.cookie })),
      );
      return page.items.map((item) => item.id);
    };

    expect(await find(`circleId=${text(circle?.id)}`)).toEqual([text(due.id)]);
    expect(await find(`tagId=${text(tag.id)}`)).toEqual([text(due.id)]);
    expect(await find(`areaId=${text(area?.id)}`)).toEqual([text(due.id)]);
    expect(await find('cadence=due')).toEqual([text(due.id)]);
    expect(await find('cadence=off')).toEqual([text(off.id)]);
    expect((await find('cadence=on')).sort()).toEqual([text(due.id), text(on.id)].sort());
  });
});

describe('pessoa: listas, nota, área, tags e círculos', () => {
  it('substitui as listas quando presentes e mantém as ausentes', async () => {
    const signed = await signedIn();
    const [firstCircle, secondCircle] = await readItems(
      await call(signed.app, `${API}/circles`, { cookie: signed.cookie }),
    );
    const tag = await readJson(
      await call(signed.app, `${API}/tags`, {
        cookie: signed.cookie,
        json: { name: 'Família' },
      }),
    );
    const [area] = await readItems(
      await call(signed.app, `${API}/life-areas`, { cookie: signed.cookie }),
    );

    const created = await createPerson(signed, {
      emails: [
        { label: 'Pessoal', address: 'helena@exemplo.com' },
        { label: 'Trabalho', address: 'helena@atelie.com' },
      ],
      phones: [{ label: 'Celular', number: '(11) 98765-4321' }],
      links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
      dates: [
        { label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true },
        { label: 'Mudança', month: 2, day: 10, year: 2020, yearly: false },
      ],
      circleIds: [text(firstCircle?.id), text(secondCircle?.id)],
      tagIds: [text(tag.id)],
      lifeAreaId: text(area?.id),
    });
    const id = text(created.id);
    expect(created.dates).toMatchObject([
      { label: 'Mudança', month: 2, day: 10, year: 2020, yearly: false },
      { label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true },
    ]);
    expect((created.circles as unknown[]).length).toBe(2);
    expect(created.tagIds).toEqual([text(tag.id)]);
    expect(created.lifeAreaId).toBe(text(area?.id));

    const patched = await call(signed.app, `${API}/people/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: {
        baseRevision: 1,
        emails: [{ label: 'Pessoal', address: 'helena@novo.com' }],
        circleIds: [text(firstCircle?.id)],
      },
    });
    expect(patched.status).toBe(200);
    const updated = detailOf(await readJson(patched));
    expect(updated.emails).toMatchObject([{ address: 'helena@novo.com' }]);
    expect((updated.circles as unknown[]).length).toBe(1);
    expect(updated.phones).toMatchObject([{ number: '(11) 98765-4321' }]);
    expect(updated.dates).toHaveLength(2);

    const taggings = await call(signed.app, `${API}/taggings?entityType=person&entityId=${id}`, {
      cookie: signed.cookie,
    });
    expect(taggings.status).toBe(200);
    expect(await readJson(taggings)).toMatchObject({ tagIds: [text(tag.id)] });
  });

  it('liga a nota pessoal, recusa nota de outra pessoa e desliga sem apagar', async () => {
    const signed = await signedIn();
    const helena = await createPerson(signed, { name: 'Helena Prado' });
    const tomas = await createPerson(signed, { name: 'Tomás' });
    const page = await readJson(
      await call(signed.app, `${API}/pages`, {
        cookie: signed.cookie,
        json: { title: 'Helena' },
      }),
    );
    const pageId = text(page.id);

    const linked = await call(signed.app, `${API}/people/${text(helena.id)}/note`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { pageId, baseRevision: 1 },
    });
    expect(linked.status).toBe(200);
    expect(detailOf(await readJson(linked))).toMatchObject({
      page: { id: pageId, title: 'Helena' },
    });

    const attached = await readJson(
      await call(signed.app, `${API}/pages/${pageId}/attached`, { cookie: signed.cookie }),
    );
    expect(attached.person).toMatchObject({ id: text(helena.id), name: 'Helena Prado' });

    const taken = await call(signed.app, `${API}/people/${text(tomas.id)}/note`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { pageId, baseRevision: 1 },
    });
    expect(taken.status).toBe(409);
    expect((await readError(taken)).code).toBe('conflict');

    const unlinked = await call(signed.app, `${API}/people/${text(helena.id)}/note`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { pageId: null, baseRevision: 2 },
    });
    expect(unlinked.status).toBe(200);
    expect(detailOf(await readJson(unlinked)).page).toBeNull();
    expect(
      (await call(signed.app, `${API}/pages/${pageId}`, { cookie: signed.cookie })).status,
    ).toBe(200);
  });
});

describe('pessoa: interações, "falei com ela", adiar e cadência', () => {
  it('lista manual e derivada, conta o último contato e zera o prazo ao contatar', async () => {
    const signed = await signedIn();
    const created = await createPerson(signed, { name: 'Helena Prado', contactEveryDays: 30 });
    const id = text(created.id);

    const added = await call(signed.app, `${API}/people/${id}/interactions`, {
      cookie: signed.cookie,
      json: { kind: 'call', occurredOn: daysAgo(40), summary: 'Ligação longa' },
    });
    expect(added.status).toBe(201);
    const interaction = personInteractionSchema.parse(await readJson(added));
    expect(interaction).toMatchObject({ kind: 'call', occurredOn: daysAgo(40), derived: false });

    const listed = await readJson(
      await call(signed.app, `${API}/people/${id}/interactions`, { cookie: signed.cookie }),
    );
    expect(listed.items).toMatchObject([
      { kind: 'call', occurredOn: daysAgo(40), derived: false, summary: 'Ligação longa' },
    ]);

    const due = detailOf(
      await readJson(await call(signed.app, `${API}/people/${id}`, { cookie: signed.cookie })),
    );
    expect(due).toMatchObject({
      lastContactDay: daysAgo(40),
      contactEveryDays: 30,
      nextDueDay: daysAgo(10),
      isDue: true,
    });
    const toContact = peopleListSchema.parse(
      await readJson(await call(signed.app, `${API}/people/to-contact`, { cookie: signed.cookie })),
    );
    expect(toContact.items).toMatchObject([{ id, isDue: true }]);

    const snoozed = await call(signed.app, `${API}/people/${id}/snooze`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { days: 3 },
    });
    expect(snoozed.status).toBe(200);
    expect(detailOf(await readJson(snoozed))).toMatchObject({
      nextDueDay: daysAhead(3),
      isDue: false,
      cadence: { snoozedUntil: daysAhead(3) },
    });

    const contacted = await call(signed.app, `${API}/people/${id}/contact`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(contacted.status).toBe(200);
    const contactedBody = detailOf(await readJson(contacted));
    expect(contactedBody).toMatchObject({
      lastContactDay: today(),
      nextDueDay: daysAhead(30),
      isDue: false,
      cadence: { snoozedUntil: null },
    });
    const interactions = await readJson(
      await call(signed.app, `${API}/people/${id}/interactions`, { cookie: signed.cookie }),
    );
    expect(interactions.items).toMatchObject([
      { kind: 'other', occurredOn: today(), summary: 'Falei com ela', derived: false },
      { kind: 'call', occurredOn: daysAgo(40), derived: false },
    ]);

    const off = await call(signed.app, `${API}/people/${id}/cadence`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: {
        everyDays: null,
        baseRevision: numeric(contactedBody.revision),
      },
    });
    expect(off.status).toBe(200);
    expect(detailOf(await readJson(off))).toMatchObject({
      contactEveryDays: null,
      nextDueDay: null,
      isDue: false,
    });
  });

  it('um evento local passado vira encontro derivado, sem gravar interação', async () => {
    const signed = await signedIn();
    const created = await createPerson(signed, { name: 'Helena Prado' });
    const id = text(created.id);
    const calendar = await calendarId(signed);
    const endAt = FIXED_NOW - 3_600_000;
    const startAt = endAt - 3_600_000;

    const event = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: {
        calendarId: calendar,
        title: 'Almoço com Helena',
        allDay: false,
        startAt,
        endAt,
        timeZone: TIME_ZONE,
        personIds: [id],
      },
    });
    expect(event.status).toBe(201);
    const eventId = text((await readJson(event)).id);

    const interactions = await readJson(
      await call(signed.app, `${API}/people/${id}/interactions`, { cookie: signed.cookie }),
    );
    expect(interactions.items).toMatchObject([
      {
        id: eventId,
        derived: true,
        eventId,
        kind: 'meeting',
        occurredOn: formatDay(startAt, TIME_ZONE),
      },
    ]);
    expect(
      detailOf(
        await readJson(await call(signed.app, `${API}/people/${id}`, { cookie: signed.cookie })),
      ).lastContactDay,
    ).toBe(formatDay(startAt, TIME_ZONE));
  });

  it('recusa tipo fora da lista, data futura e revisão vencida', async () => {
    const signed = await signedIn();
    const created = await createPerson(signed);
    const id = text(created.id);
    const badKind = await call(signed.app, `${API}/people/${id}/interactions`, {
      cookie: signed.cookie,
      json: { kind: 'jantar', occurredOn: today(), summary: 'x' },
    });
    expect(badKind.status).toBe(400);
    const future = await call(signed.app, `${API}/people/${id}/interactions`, {
      cookie: signed.cookie,
      json: { kind: 'call', occurredOn: daysAhead(1), summary: 'x' },
    });
    expect(future.status).toBe(400);

    const createdInteraction = await call(signed.app, `${API}/people/${id}/interactions`, {
      cookie: signed.cookie,
      json: { kind: 'message', occurredOn: today(), summary: 'Oi' },
    });
    const interactionId = text((await readJson(createdInteraction)).id);
    const stale = await call(signed.app, `${API}/people/${id}/interactions/${interactionId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 9, summary: 'Outra' },
    });
    expect(stale.status).toBe(409);

    const removed = await call(signed.app, `${API}/people/${id}/interactions/${interactionId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(200);
    expect(
      await readJson(
        await call(signed.app, `${API}/people/${id}/interactions`, { cookie: signed.cookie }),
      ),
    ).toMatchObject({ items: [] });
  });
});

describe('pessoa: datas e aniversários', () => {
  it('cria, edita e apaga datas anuais e únicas com validação', async () => {
    const signed = await signedIn();
    const created = await createPerson(signed);
    const id = text(created.id);

    const added = await call(signed.app, `${API}/people/${id}/dates`, {
      cookie: signed.cookie,
      json: { label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true },
    });
    expect(added.status).toBe(201);
    const date = await readJson(added);
    expect(date).toMatchObject({ label: 'Casamento', yearly: true, revision: 1 });

    for (const body of [
      { label: 'Impossível', month: 4, day: 31, yearly: true },
      { label: 'Sem ano', month: 5, day: 3, yearly: false },
    ]) {
      const invalid = await call(signed.app, `${API}/people/${id}/dates`, {
        cookie: signed.cookie,
        json: body,
      });
      expect(invalid.status).toBe(400);
    }

    const list = await readJson(
      await call(signed.app, `${API}/people/${id}/dates`, { cookie: signed.cookie }),
    );
    expect(list.items).toHaveLength(1);

    const updated = await call(signed.app, `${API}/people/${id}/dates/${text(date.id)}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, label: 'Aniversário de casamento' },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({
      label: 'Aniversário de casamento',
      revision: 2,
    });

    const removed = await call(signed.app, `${API}/people/${id}/dates/${text(date.id)}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(200);
  });

  it('o cartão da Início e a visão do mês trazem idade e dias que faltam', async () => {
    const signed = await signedIn();
    const month = Number(today().slice(5, 7));
    const day = Number(today().slice(8, 10));
    const year = Number(today().slice(0, 4));
    await createPerson(signed, {
      name: 'Helena Prado',
      birthday: { month, day, year: year - 36 },
    });

    const overview = await readJson(
      await call(signed.app, `${API}/people/overview`, { cookie: signed.cookie }),
    );
    expect(overview.birthdays).toMatchObject([
      {
        name: 'Helena Prado',
        day: `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        age: 36,
        daysUntil: 0,
      },
    ]);

    const birthdays = await readJson(
      await call(signed.app, `${API}/people/birthdays?month=${month}`, { cookie: signed.cookie }),
    );
    expect(birthdays).toMatchObject({
      month,
      items: [{ name: 'Helena Prado', age: 36 }],
    });
    expect(
      (await call(signed.app, `${API}/people/birthdays?month=13`, { cookie: signed.cookie }))
        .status,
    ).toBe(400);
  });
});

describe('pessoa: foto', () => {
  it('sobe a foto validada, serve pelo arquivo e apaga com revisão', async () => {
    const signed = await signedIn();
    const created = await createPerson(signed);
    const id = text(created.id);

    const uploaded = await setPhoto(signed, id, png(512), 1);
    expect(uploaded.status).toBe(200);
    const withPhoto = detailOf(await readJson(uploaded));
    expect(withPhoto.revision).toBe(2);
    expect(withPhoto.photoFileId).not.toBeNull();

    const content = await call(signed.app, `${API}/files/${text(withPhoto.photoFileId)}`, {
      cookie: signed.cookie,
    });
    expect(content.status).toBe(200);
    expect(content.headers.get('content-type')).toContain('image/png');
    expect(content.headers.get('x-content-type-options')).toBe('nosniff');

    expect((await setPhoto(signed, id, png(512, 256), 2)).status).toBe(400);
    expect(
      (
        await setPhoto(
          signed,
          id,
          png(512, 512, Buffer.from('<!doctype html><script>alert(1)</script>', 'latin1')),
          2,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await setPhoto(
          signed,
          id,
          Buffer.concat([PNG_SIGNATURE, Buffer.alloc(PERSON_PHOTO_MAX_BYTES)]),
          2,
        )
      ).status,
    ).toBe(413);
    expect((await setPhoto(signed, id, png(512), 9)).status).toBe(409);

    const deleted = await call(signed.app, `${API}/people/${id}/photo?baseRevision=2`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(deleted.status).toBe(200);
    expect(detailOf(await readJson(deleted))).toMatchObject({ photoFileId: null, revision: 3 });
    expect(
      (
        await call(signed.app, `${API}/people/${id}/photo?baseRevision=2`, {
          method: 'DELETE',
          cookie: signed.cookie,
        })
      ).status,
    ).toBe(409);
  });
});

describe('pessoa: tarefas, eventos, impacto, notas e menções', () => {
  it('liga tarefa e evento, lista os dois e conta o impacto', async () => {
    const signed = await signedIn();
    const created = await createPerson(signed, { name: 'Helena Prado' });
    const id = text(created.id);
    const calendar = await calendarId(signed);

    const task = await call(signed.app, `${API}/tasks`, {
      cookie: signed.cookie,
      json: { title: 'Comprar flores', personIds: [id] },
    });
    expect(task.status).toBe(201);
    expect((await readJson(task)).people).toMatchObject([{ id, name: 'Helena Prado' }]);

    const startAt = FIXED_NOW - 86_400_000;
    const event = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: {
        calendarId: calendar,
        title: 'Jantar',
        allDay: false,
        startAt,
        endAt: startAt + 3_600_000,
        timeZone: TIME_ZONE,
        personIds: [id],
      },
    });
    expect(event.status).toBe(201);
    const eventBody = await readJson(event);
    expect(eventBody.people).toMatchObject([{ id, name: 'Helena Prado' }]);
    const eventId = text(eventBody.id);

    const tasks = await readJson(
      await call(signed.app, `${API}/people/${id}/tasks?status=open`, { cookie: signed.cookie }),
    );
    expect(tasks.items).toMatchObject([{ title: 'Comprar flores', parentTitle: null }]);

    const events = await readJson(
      await call(
        signed.app,
        `${API}/people/${id}/events?from=${startAt - 86_400_000}&to=${FIXED_NOW}`,
        { cookie: signed.cookie },
      ),
    );
    expect(events.items).toMatchObject([{ id: eventId, title: 'Jantar' }]);

    const page = await readJson(
      await call(signed.app, `${API}/pages`, { cookie: signed.cookie, json: { title: 'Helena' } }),
    );
    const saved = await call(signed.app, `${API}/pages/${text(page.id)}/content`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: {
        baseRevision: numeric(page.revision),
        doc: docWithMention(text(page.id), id, 'Helena Prado'),
      },
    });
    expect(saved.status).toBe(200);

    const notes = await readJson(
      await call(signed.app, `${API}/people/${id}/notes`, { cookie: signed.cookie }),
    );
    expect(notes.items).toMatchObject([{ pageId: text(page.id), title: 'Helena' }]);

    const mentions = await readJson(
      await call(signed.app, `${API}/pages/${text(page.id)}/mentions`, { cookie: signed.cookie }),
    );
    expect(mentions.items).toMatchObject([
      { personId: id, name: 'Helena Prado', photoFileId: null, deleted: false },
    ]);

    const targetsResponse = await call(signed.app, `${API}/people/mention-targets?q=Hel&limit=8`, {
      cookie: signed.cookie,
    });
    expect(targetsResponse.status).toBe(200);
    const targets = await readJson(targetsResponse);
    expect(targets.items).toMatchObject([{ id, name: 'Helena Prado' }]);

    const impact = await readJson(
      await call(signed.app, `${API}/people/${id}/impact`, { cookie: signed.cookie }),
    );
    expect(impact).toMatchObject({ mentions: 1, notes: 1, events: 1, tasks: 1, interactions: 0 });
  });
});

describe('pessoa: interação no fuso do usuário', () => {
  it('aceita a data de hoje local mesmo quando o UTC ainda está no dia anterior', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 10, 21, 10, 30) });
    try {
      const signed = await signedIn();
      const settings = await call(signed.app, `${API}/settings`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json: { calendar: { timeZone: 'Pacific/Kiritimati' } },
      });
      expect(settings.status).toBe(200);
      const created = await createPerson(signed, { name: 'Helena Prado' });
      const id = text(created.id);

      const interaction = await call(signed.app, `${API}/people/${id}/interactions`, {
        cookie: signed.cookie,
        json: { kind: 'call', occurredOn: '2026-11-22', summary: 'Ligação de hoje' },
      });
      expect(interaction.status).toBe(201);
      expect(await readJson(interaction)).toMatchObject({ occurredOn: '2026-11-22' });
    } finally {
      vi.useRealTimers();
    }
  });
});
