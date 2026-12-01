import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { LIMITS, PEOPLE_IMPORT_MAX_BYTES } from '@cupula/contracts';
import {
  API,
  call,
  cleanup,
  createHarness,
  PASSWORD,
  readError,
  readItems,
  readJson,
  sessionCookie,
  signedIn,
  text,
} from '../test-helpers.ts';
import { FIXED_NOW } from '../../../../test-support/clock.ts';

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';
const CRLF = '\r\n';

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

function photoForm(bytes: Buffer, baseRevision: number, mime = 'image/png'): FormData {
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(bytes)], { type: mime }), 'foto.png');
  form.set('baseRevision', String(baseRevision));
  return form;
}

function vcardForm(content: string, fileName = 'contatos.vcf'): FormData {
  const form = new FormData();
  form.set('file', new Blob([content], { type: 'text/vcard' }), fileName);
  return form;
}

function docWithMention(blockId: string, personId: string, name: string): unknown {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId },
        content: [{ type: 'personMention', attrs: { personId, name } }],
      },
    ],
  };
}

interface Foreign {
  readonly personId: string;
  readonly interactionId: string;
  readonly dateId: string;
  readonly circleId: string;
  readonly pageId: string;
  readonly photoFileId: string;
  readonly taskId: string;
  readonly tagId: string;
  readonly areaId: string;
  readonly batchId: string;
}

async function foreignWorld(): Promise<Foreign> {
  const other = createHarness();
  const grant = await other.vault.setup(PASSWORD);
  const ctx = other.vault.ctx({ userId: grant.userId }, 'teste-outro');
  const services = other.vault.services;
  const person = services.people.create(ctx, { name: 'Pessoa de outro cofre' });
  const interaction = services.people.addInteraction(ctx, person.id, {
    kind: 'call',
    occurredOn: '2026-01-02',
    summary: 'Ligação',
  });
  const date = services.people.addDate(ctx, person.id, {
    label: 'Data alheia',
    month: 3,
    day: 4,
    year: null,
    yearly: true,
  });
  const circle = services.circles.create(ctx, { name: 'Círculo alheio', palette: 'teal' });
  const page = services.pages.create(ctx, { title: 'Nota alheia' });
  const withPhoto = await services.people.setPhoto(ctx, person.id, png(256), 'a.png', 1);
  const task = services.tasks.create(ctx, { title: 'Tarefa alheia', personIds: [person.id] });
  const tag = services.tags.create(ctx, { name: 'Tag alheia' });
  const area = services.lifeAreas.create(ctx, { name: 'Área alheia' });
  const previewCtx = { ...ctx, sessionId: 'sessao-alheia' };
  const preview = services.personImport.preview(previewCtx, {
    bytes: new TextEncoder().encode(
      ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Contato alheio', 'END:VCARD'].join(CRLF),
    ),
    fileName: 'alheio.vcf',
  });
  const batch = await services.personImport.commit(previewCtx, {
    previewToken: preview.previewToken,
    rows: [{ line: 1, include: true }],
  });
  other.vault.close();
  return {
    personId: person.id,
    interactionId: interaction.id,
    dateId: date.id,
    circleId: circle.id,
    pageId: page.id,
    photoFileId: text(withPhoto.photoFileId),
    taskId: task.id,
    tagId: tag.id,
    areaId: area.id,
    batchId: batch.id,
  };
}

function mentionPageDoc(blockId: string): unknown {
  return docWithMention(blockId, MISSING_ID, 'Ninguém');
}

describe('404 de outro dono na matriz de rotas de pessoa', () => {
  it('pessoa, interação, data, círculo, foto e nota de outro cofre respondem 404', async () => {
    const signed = await signedIn();
    const foreign = await foreignWorld();
    const id = foreign.personId;
    const from = FIXED_NOW - 86_400_000;
    const to = FIXED_NOW;
    const ownTask = await readJson(
      await call(signed.app, `${API}/tasks`, {
        cookie: signed.cookie,
        json: { title: 'Tarefa minha' },
      }),
    );
    const [calendar] = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    const startAt = to + 3_600_000;
    const ownEvent = await readJson(
      await call(signed.app, `${API}/events`, {
        cookie: signed.cookie,
        json: {
          calendarId: text(calendar?.id),
          title: 'Evento meu',
          allDay: false,
          startAt,
          endAt: startAt + 3_600_000,
          timeZone: 'America/Sao_Paulo',
        },
      }),
    );

    const cases: readonly (readonly [
      string,
      string,
      Record<string, unknown> | FormData | undefined,
      Record<string, string> | undefined,
    ])[] = [
      ['GET', `/people/${id}`, undefined, undefined],
      ['PATCH', `/people/${id}`, { baseRevision: 1, name: 'Roubada' }, undefined],
      ['DELETE', `/people/${id}`, undefined, undefined],
      ['GET', `/people/${id}/impact`, undefined, undefined],
      ['GET', `/people/${id}/tasks`, undefined, undefined],
      ['GET', `/people/${id}/events?from=${from}&to=${to}`, undefined, undefined],
      ['GET', `/people/${id}/notes`, undefined, undefined],
      ['GET', `/people/${id}/interactions`, undefined, undefined],
      [
        'POST',
        `/people/${id}/interactions`,
        { kind: 'call', occurredOn: '2026-01-02', summary: 'x' },
        undefined,
      ],
      [
        'PATCH',
        `/people/${id}/interactions/${foreign.interactionId}`,
        { baseRevision: 1, summary: 'x' },
        undefined,
      ],
      ['DELETE', `/people/${id}/interactions/${foreign.interactionId}`, undefined, undefined],
      ['POST', `/people/${id}/contact`, undefined, undefined],
      ['POST', `/people/${id}/snooze`, { days: 3 }, undefined],
      ['PUT', `/people/${id}/cadence`, { everyDays: 10, baseRevision: 1 }, undefined],
      ['PUT', `/people/${id}/note`, { pageId: null, baseRevision: 1 }, undefined],
      ['GET', `/people/${id}/dates`, undefined, undefined],
      ['POST', `/people/${id}/dates`, { label: 'x', month: 1, day: 1, yearly: true }, undefined],
      [
        'PATCH',
        `/people/${id}/dates/${foreign.dateId}`,
        { baseRevision: 1, label: 'x' },
        undefined,
      ],
      ['DELETE', `/people/${id}/dates/${foreign.dateId}`, undefined, undefined],
      ['PUT', `/people/${id}/photo`, photoForm(png(256), 1), undefined],
      ['DELETE', `/people/${id}/photo?baseRevision=1`, undefined, undefined],
      ['PATCH', `/circles/${foreign.circleId}`, { baseRevision: 1, name: 'x' }, undefined],
      ['DELETE', `/circles/${foreign.circleId}`, undefined, undefined],
      ['PUT', '/circles/order', { ids: [foreign.circleId] }, undefined],
      ['GET', `/pages/${foreign.pageId}/mentions`, undefined, undefined],
      ['GET', `/files/${foreign.photoFileId}`, undefined, undefined],
      ['GET', `/files/${foreign.photoFileId}/meta`, undefined, undefined],
      ['DELETE', `/people/imports/${foreign.batchId}`, undefined, undefined],
      ['GET', `/people/export.vcf?circleId=${foreign.circleId}`, undefined, undefined],
      ['GET', `/people/export.vcf?tagId=${foreign.tagId}`, undefined, undefined],
      ['GET', `/people/export.vcf?areaId=${foreign.areaId}`, undefined, undefined],
      ['PUT', '/taggings', { entityType: 'person', entityId: id, tagIds: [] }, undefined],
      ['PATCH', `/tasks/${text(ownTask.id)}`, { baseRevision: 1, personIds: [id] }, undefined],
      ['PATCH', `/events/${text(ownEvent.id)}`, { baseRevision: 1, personIds: [id] }, undefined],
    ];

    for (const [method, route, body, headers] of cases) {
      const response = await call(signed.app, `${API}${route}`, {
        method,
        cookie: signed.cookie,
        ...(body === undefined ? {} : body instanceof FormData ? { body } : { json: body }),
        ...(headers === undefined ? {} : { headers }),
      });
      expect([route, response.status]).toEqual([route, 404]);
      expect([route, (await readError(response)).code]).toEqual([route, 'not_found']);
    }

    const foreignIds = [
      { method: 'POST', route: '/tasks', json: { title: 'Tarefa', personIds: [id] } },
      {
        method: 'POST',
        route: '/events',
        json: {
          calendarId: MISSING_ID,
          title: 'Evento',
          allDay: false,
          startAt: to,
          endAt: to + 3_600_000,
          timeZone: 'America/Sao_Paulo',
          personIds: [id],
        },
      },
    ] as const;
    for (const item of foreignIds) {
      const response = await call(signed.app, `${API}${item.route}`, {
        method: item.method,
        cookie: signed.cookie,
        json: item.json,
      });
      expect([item.route, response.status]).toEqual([item.route, 404]);
    }
  });
});

describe('404 de filho no pai errado do mesmo dono', () => {
  it('interação e data de outra pessoa respondem 404, e a nota de outra pessoa responde 409', async () => {
    const signed = await signedIn();
    const first = await readJson(
      await call(signed.app, `${API}/people`, { cookie: signed.cookie, json: { name: 'Helena' } }),
    );
    const second = await readJson(
      await call(signed.app, `${API}/people`, { cookie: signed.cookie, json: { name: 'Tomás' } }),
    );
    const firstId = text(first.id);
    const secondId = text(second.id);

    const interaction = await readJson(
      await call(signed.app, `${API}/people/${secondId}/interactions`, {
        cookie: signed.cookie,
        json: { kind: 'call', occurredOn: '2026-01-02', summary: 'Ligação' },
      }),
    );
    const date = await readJson(
      await call(signed.app, `${API}/people/${secondId}/dates`, {
        cookie: signed.cookie,
        json: { label: 'Casamento', month: 5, day: 3, yearly: true },
      }),
    );

    const cases: readonly (readonly [string, string, Record<string, unknown> | undefined])[] = [
      [
        'PATCH',
        `/people/${firstId}/interactions/${text(interaction.id)}`,
        { baseRevision: 1, summary: 'x' },
      ],
      ['DELETE', `/people/${firstId}/interactions/${text(interaction.id)}`, undefined],
      ['PATCH', `/people/${firstId}/dates/${text(date.id)}`, { baseRevision: 1, label: 'x' }],
      ['DELETE', `/people/${firstId}/dates/${text(date.id)}`, undefined],
    ];
    for (const [method, route, body] of cases) {
      const response = await call(signed.app, `${API}${route}`, {
        method,
        cookie: signed.cookie,
        ...(body === undefined ? {} : { json: body }),
      });
      expect([route, response.status]).toEqual([route, 404]);
      expect([route, (await readError(response)).code]).toEqual([route, 'not_found']);
    }

    const page = await readJson(
      await call(signed.app, `${API}/pages`, { cookie: signed.cookie, json: { title: 'Tomás' } }),
    );
    const pageId = text(page.id);

    expect(
      (
        await call(signed.app, `${API}/people/${secondId}/note`, {
          method: 'PUT',
          cookie: signed.cookie,
          json: { pageId, baseRevision: 1 },
        })
      ).status,
    ).toBe(200);

    const linked = await call(signed.app, `${API}/people/${firstId}/note`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { pageId, baseRevision: 1 },
    });
    expect(linked.status).toBe(409);
    expect((await readError(linked)).code).toBe('conflict');
    expect(
      (
        await call(signed.app, `${API}/people/${firstId}`, {
          method: 'PATCH',
          cookie: signed.cookie,
          json: { baseRevision: 1, pageId },
        })
      ).status,
    ).toBe(409);
  });
});

describe('menção de pessoa é sempre pessoal', () => {
  it('a nota de cúpula recusa a menção com 400 e não resolve menções', async () => {
    const signed = await signedIn();
    const person = await readJson(
      await call(signed.app, `${API}/people`, {
        cookie: signed.cookie,
        json: { name: 'Helena Prado' },
      }),
    );
    const cupola = await readJson(
      await call(signed.app, `${API}/cupolas`, { cookie: signed.cookie, json: { name: 'Casa' } }),
    );
    const page = await readJson(
      await call(signed.app, `${API}/pages`, { cookie: signed.cookie, json: { title: 'Projeto' } }),
    );
    const project = await call(signed.app, `${API}/projects`, {
      cookie: signed.cookie,
      json: { cupolaId: text(cupola.id), name: 'Reforma', pageId: text(page.id) },
    });
    expect(project.status).toBe(201);
    const pageId = text(page.id);

    const saved = await call(signed.app, `${API}/pages/${pageId}/content`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: {
        baseRevision: numeric(page.revision),
        doc: docWithMention(pageId, text(person.id), 'Helena Prado'),
      },
    });
    expect(saved.status).toBe(400);
    expect((await readError(saved)).code).toBe('validation_error');

    const mentions = await readJson(
      await call(signed.app, `${API}/pages/${pageId}/mentions`, { cookie: signed.cookie }),
    );
    expect(mentions).toEqual({ items: [] });
  });

  it('vínculo de menção numa nota de cúpula não entra nas notas, nos contadores nem no impacto', async () => {
    const signed = await signedIn();
    const person = await readJson(
      await call(signed.app, `${API}/people`, {
        cookie: signed.cookie,
        json: { name: 'Helena Prado' },
      }),
    );
    const personId = text(person.id);
    const cupola = await readJson(
      await call(signed.app, `${API}/cupolas`, {
        cookie: signed.cookie,
        json: { name: 'Casa' },
      }),
    );
    const page = await readJson(
      await call(signed.app, `${API}/pages`, {
        cookie: signed.cookie,
        json: { title: 'Nota compartilhada' },
      }),
    );
    const pageId = text(page.id);
    const project = await call(signed.app, `${API}/projects`, {
      cookie: signed.cookie,
      json: { cupolaId: text(cupola.id), name: 'Reforma', pageId },
    });
    expect(project.status).toBe(201);

    const link = await call(signed.app, `${API}/links`, {
      cookie: signed.cookie,
      json: {
        sourceType: 'page',
        sourceId: pageId,
        targetType: 'person',
        targetId: personId,
        relation: 'mentions',
        meta: { name: 'Helena Prado' },
      },
    });
    expect(link.status).toBe(400);
    expect((await readError(link)).code).toBe('validation_error');

    const related = await call(signed.app, `${API}/links`, {
      cookie: signed.cookie,
      json: {
        sourceType: 'page',
        sourceId: pageId,
        targetType: 'person',
        targetId: personId,
        relation: 'related',
      },
    });
    expect(related.status).toBe(201);

    const otherPage = await readJson(
      await call(signed.app, `${API}/pages`, {
        cookie: signed.cookie,
        json: { title: 'Outra nota' },
      }),
    );
    const pageMention = await call(signed.app, `${API}/links`, {
      cookie: signed.cookie,
      json: {
        sourceType: 'page',
        sourceId: pageId,
        targetType: 'page',
        targetId: text(otherPage.id),
        relation: 'mentions',
      },
    });
    expect(pageMention.status).toBe(201);

    const fromPerson = await call(signed.app, `${API}/links`, {
      cookie: signed.cookie,
      json: {
        sourceType: 'person',
        sourceId: personId,
        targetType: 'page',
        targetId: pageId,
        relation: 'mentions',
      },
    });
    expect(fromPerson.status).toBe(400);
    expect((await readError(fromPerson)).code).toBe('validation_error');

    const notes = await readJson(
      await call(signed.app, `${API}/people/${personId}/notes`, { cookie: signed.cookie }),
    );
    expect(notes).toEqual({ items: [], nextCursor: null });

    const detail = await readJson(
      await call(signed.app, `${API}/people/${personId}`, { cookie: signed.cookie }),
    );
    expect(detail).toMatchObject({ counters: { mentions: 0, notes: 0 } });

    const impact = await readJson(
      await call(signed.app, `${API}/people/${personId}/impact`, { cookie: signed.cookie }),
    );
    expect(impact).toMatchObject({ mentions: 0, notes: 0 });
  });

  it('POST /links recusa menção de pessoa também em nota pessoal, e o saveContent continua criando', async () => {
    const signed = await signedIn();
    const person = await readJson(
      await call(signed.app, `${API}/people`, {
        cookie: signed.cookie,
        json: { name: 'Helena Prado' },
      }),
    );
    const page = await readJson(
      await call(signed.app, `${API}/pages`, {
        cookie: signed.cookie,
        json: { title: 'Nota pessoal' },
      }),
    );
    const pageId = text(page.id);
    const personId = text(person.id);

    const link = await call(signed.app, `${API}/links`, {
      cookie: signed.cookie,
      json: {
        sourceType: 'page',
        sourceId: pageId,
        targetType: 'person',
        targetId: personId,
        relation: 'mentions',
        meta: { name: 'Helena Prado' },
      },
    });
    expect(link.status).toBe(400);
    expect((await readError(link)).code).toBe('validation_error');

    const saved = await call(signed.app, `${API}/pages/${pageId}/content`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: {
        baseRevision: numeric(page.revision),
        doc: docWithMention(pageId, personId, 'Helena Prado'),
      },
    });
    expect(saved.status).toBe(200);

    const notes = await readJson(
      await call(signed.app, `${API}/people/${personId}/notes`, { cookie: signed.cookie }),
    );
    expect(notes).toMatchObject({
      items: [{ pageId, title: 'Nota pessoal' }],
      nextCursor: null,
    });
  });

  it('menção a id forjado responde 400 e a id de outro cofre vira texto sem link', async () => {
    const signed = await signedIn();
    const page = await readJson(
      await call(signed.app, `${API}/pages`, { cookie: signed.cookie, json: { title: 'Nota' } }),
    );
    const pageId = text(page.id);

    const forged = await call(signed.app, `${API}/pages/${pageId}/content`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: {
        baseRevision: numeric(page.revision),
        doc: docWithMention(pageId, 'nao-e-um-uuid', 'Forjada'),
      },
    });
    expect(forged.status).toBe(400);
    expect((await readError(forged)).code).toBe('validation_error');

    const foreign = await foreignWorld();
    const saved = await call(signed.app, `${API}/pages/${pageId}/content`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: {
        baseRevision: numeric(page.revision),
        doc: docWithMention(pageId, foreign.personId, 'Helena Disfarçada'),
      },
    });
    expect(saved.status).toBe(200);

    const mentions = await readJson(
      await call(signed.app, `${API}/pages/${pageId}/mentions`, { cookie: signed.cookie }),
    );
    expect(mentions).toEqual({
      items: [
        {
          personId: foreign.personId,
          name: 'Helena Disfarçada',
          photoFileId: null,
          deleted: true,
        },
      ],
    });
    expect(
      (
        await call(signed.app, `${API}/people/${foreign.personId}/notes`, {
          cookie: signed.cookie,
        })
      ).status,
    ).toBe(404);
    const content = await readJson(
      await call(signed.app, `${API}/pages/${pageId}`, { cookie: signed.cookie }),
    );
    expect(JSON.stringify(content.doc)).toContain('Helena Disfarçada');
  });

  it('apagar a pessoa deixa a menção como texto e a nota continua salvável', async () => {
    const signed = await signedIn();
    const person = await readJson(
      await call(signed.app, `${API}/people`, { cookie: signed.cookie, json: { name: 'Helena' } }),
    );
    const page = await readJson(
      await call(signed.app, `${API}/pages`, { cookie: signed.cookie, json: { title: 'Nota' } }),
    );
    const pageId = text(page.id);
    const doc = docWithMention(pageId, text(person.id), 'Helena');

    const saved = await call(signed.app, `${API}/pages/${pageId}/content`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: numeric(page.revision), doc },
    });
    expect(saved.status).toBe(200);
    const baseRevision = numeric((await readJson(saved)).revision);

    expect(
      (
        await call(signed.app, `${API}/people/${text(person.id)}`, {
          method: 'DELETE',
          cookie: signed.cookie,
        })
      ).status,
    ).toBe(200);

    const mentions = await readJson(
      await call(signed.app, `${API}/pages/${pageId}/mentions`, { cookie: signed.cookie }),
    );
    expect(mentions).toEqual({
      items: [{ personId: text(person.id), name: 'Helena', photoFileId: null, deleted: true }],
    });

    const resaved = await call(signed.app, `${API}/pages/${pageId}/content`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision, doc },
    });
    expect(resaved.status).toBe(200);
  });

  it('menção a id desconhecido não cria link e a nota continua salvável', async () => {
    const signed = await signedIn();
    const page = await readJson(
      await call(signed.app, `${API}/pages`, { cookie: signed.cookie, json: { title: 'Nota' } }),
    );
    const pageId = text(page.id);
    const saved = await call(signed.app, `${API}/pages/${pageId}/content`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: numeric(page.revision), doc: mentionPageDoc(pageId) },
    });
    expect(saved.status).toBe(200);
    const mentions = await readJson(
      await call(signed.app, `${API}/pages/${pageId}/mentions`, { cookie: signed.cookie }),
    );
    expect(mentions).toMatchObject({
      items: [{ personId: MISSING_ID, name: 'Ninguém', photoFileId: null, deleted: true }],
    });
  });
});

describe('prévia de vCard presa ao dono e à sessão', () => {
  it('token de outra sessão do mesmo cofre responde 404', async () => {
    const signed = await signedIn();
    const preview = await call(signed.app, `${API}/people/imports/preview`, {
      method: 'POST',
      cookie: signed.cookie,
      body: vcardForm(['BEGIN:VCARD', 'VERSION:3.0', 'FN:Helena Prado', 'END:VCARD'].join(CRLF)),
    });
    expect(preview.status).toBe(200);
    const token = text((await readJson(preview)).previewToken);

    const login = await call(signed.app, `${API}/auth/login`, {
      json: { password: PASSWORD },
    });
    expect(login.status).toBe(200);
    const otherCookie = sessionCookie(login);
    expect(otherCookie).not.toBe(signed.cookie);

    const commit = await call(signed.app, `${API}/people/imports`, {
      cookie: otherCookie,
      json: { previewToken: token, rows: [{ line: 1, include: true }] },
    });
    expect(commit.status).toBe(404);
    expect((await readError(commit)).code).toBe('not_found');
  });
});

describe('filtros e busca não confirmam pessoa, círculo, tag ou área de outro dono', () => {
  it('devolvem lista vazia sem expor o item alheio', async () => {
    const signed = await signedIn();
    const foreign = await foreignWorld();
    for (const query of [
      `circleId=${foreign.circleId}`,
      `tagId=${foreign.tagId}`,
      `areaId=${foreign.areaId}`,
      `q=${encodeURIComponent('Pessoa de outro cofre')}`,
    ]) {
      const response = await call(signed.app, `${API}/people?${query}`, {
        cookie: signed.cookie,
      });
      expect([query, response.status]).toEqual([query, 200]);
      expect([query, (await readJson(response)).items]).toEqual([query, []]);
    }
    const targets = await call(
      signed.app,
      `${API}/people/mention-targets?q=${encodeURIComponent('Pessoa de outro cofre')}`,
      { cookie: signed.cookie },
    );
    expect(targets.status).toBe(200);
    expect(await readJson(targets)).toEqual({ items: [] });
  });
});

describe('foto poliglota', () => {
  it('recusa PNG com HTML, SVG, HTML e não serve inline o que não é raster', async () => {
    const signed = await signedIn();
    const person = await readJson(
      await call(signed.app, `${API}/people`, { cookie: signed.cookie, json: { name: 'Helena' } }),
    );
    const id = text(person.id);
    const polyglot = png(512, 512, Buffer.from('<!doctype html><script>alert(1)</script>'));
    for (const bytes of [
      polyglot,
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      Buffer.from('<html><body>oi</body></html>'),
      png(600),
    ]) {
      const response = await call(signed.app, `${API}/people/${id}/photo`, {
        method: 'PUT',
        cookie: signed.cookie,
        body: photoForm(bytes, 1),
      });
      expect(response.status).toBe(400);
      expect((await readError(response)).code).toBe('validation_error');
    }
  });

  it('decide o tipo pelos magic bytes e recusa GIF, AVIF e MIME mentiroso', async () => {
    const signed = await signedIn();
    const person = await readJson(
      await call(signed.app, `${API}/people`, { cookie: signed.cookie, json: { name: 'Tomás' } }),
    );
    const id = text(person.id);
    const cases: readonly (readonly [Buffer, string])[] = [
      [Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.alloc(32)]), 'image/png'],
      [
        Buffer.concat([
          Buffer.from([0x00, 0x00, 0x00, 0x20]),
          Buffer.from('ftypavif', 'latin1'),
          Buffer.alloc(16),
        ]),
        'image/png',
      ],
      [Buffer.from('<html><script>alert(1)</script></html>'), 'image/jpeg'],
      [png(63), 'image/png'],
    ];
    for (const [bytes, mime] of cases) {
      const response = await call(signed.app, `${API}/people/${id}/photo`, {
        method: 'PUT',
        cookie: signed.cookie,
        body: photoForm(bytes, 1, mime),
      });
      expect([mime, bytes.length, response.status]).toEqual([mime, bytes.length, 400]);
      expect((await readError(response)).code).toBe('validation_error');
    }

    const validWithWrongMime = await call(signed.app, `${API}/people/${id}/photo`, {
      method: 'PUT',
      cookie: signed.cookie,
      body: photoForm(png(64), 1, 'application/octet-stream'),
    });
    expect(validWithWrongMime.status).toBe(200);
  });

  it('não aceita multipart em rota humana de JSON', async () => {
    const signed = await signedIn();
    const response = await call(signed.app, `${API}/people`, {
      method: 'POST',
      cookie: signed.cookie,
      body: photoForm(png(64), 1),
    });
    expect(response.status).toBe(415);
  });
});

describe('vCard hostil', () => {
  it('recusa 2.1, linha gigante, cartões demais e foto em data URI ativo', async () => {
    const signed = await signedIn();
    const preview = (content: string): Promise<Response> =>
      call(signed.app, `${API}/people/imports/preview`, {
        method: 'POST',
        cookie: signed.cookie,
        body: vcardForm(content),
      });

    expect(
      (await preview(['BEGIN:VCARD', 'VERSION:2.1', 'FN:Velho', 'END:VCARD'].join(CRLF))).status,
    ).toBe(400);
    expect(
      (
        await preview(
          ['BEGIN:VCARD', 'VERSION:3.0', `FN:${'a'.repeat(10_001)}`, 'END:VCARD'].join(CRLF),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await preview(
          Array.from({ length: 2_001 }, (_, index) =>
            ['BEGIN:VCARD', 'VERSION:3.0', `FN:P ${String(index)}`, 'END:VCARD'].join(CRLF),
          ).join(CRLF),
        )
      ).status,
    ).toBe(409);

    const hostilePhoto = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ativa',
      'PHOTO;VALUE=uri:data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Base64 Ruim',
      'PHOTO;ENCODING=b:%%%nao-e-base64%%%',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Vetor',
      `PHOTO;VALUE=uri:data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64')}`,
      'END:VCARD',
    ].join(CRLF);
    const response = await preview(hostilePhoto);
    expect(response.status).toBe(200);
    const body = await readJson(response);
    const rows = Array.isArray(body.rows) ? body.rows.map(record) : [];
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.photo === 'ignored' || row.error !== null).toBe(true);
    }
    expect(rows[0]?.photo).toBe('ignored');
    expect(rows[2]?.photo).toBe('ignored');
    expect(rows[2]?.photoReason).toBe('not_image');
  });

  it('recusa dobra infinita e 10 MiB + 1, e lê QP/charset malformados sem quebrar', async () => {
    const signed = await signedIn();
    const preview = (content: string): Promise<Response> =>
      call(signed.app, `${API}/people/imports/preview`, {
        method: 'POST',
        cookie: signed.cookie,
        body: vcardForm(content),
      });

    const folded = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Helena',
      ...Array.from({ length: 150 }, () => ` ${'x'.repeat(80)}`),
      'END:VCARD',
    ].join(CRLF);
    expect((await preview(folded)).status).toBe(409);

    const hugeForm = new FormData();
    hugeForm.set(
      'file',
      new Blob([new Uint8Array(PEOPLE_IMPORT_MAX_BYTES + 1).fill(0x61)], {
        type: 'text/vcard',
      }),
      'grande.vcf',
    );
    const huge = await call(signed.app, `${API}/people/imports/preview`, {
      method: 'POST',
      cookie: signed.cookie,
      body: hugeForm,
    });
    expect(huge.status).toBe(413);

    const malformed = await preview(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN;ENCODING=QUOTED-PRINTABLE;CHARSET=:Helena=ZZPrado=',
        'EMAIL;ENCODING=QUOTED-PRINTABLE;CHARSET=X-NADA:helena@exemplo.com',
        'END:VCARD',
      ].join(CRLF),
    );
    expect(malformed.status).toBe(200);
    const malformedBody = await readJson(malformed);
    const malformedRows = Array.isArray(malformedBody.rows) ? malformedBody.rows.map(record) : [];
    expect(malformedRows[0]).toMatchObject({
      name: 'Helena=ZZPrado=',
      error: null,
      emails: ['helena@exemplo.com'],
    });

    const literalBreak = await preview(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN;ENCODING=QUOTED-PRINTABLE:Helena=0APrado',
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Helena\u0001Prado',
        'END:VCARD',
      ].join(CRLF),
    );
    expect(literalBreak.status).toBe(200);
    const breakBody = await readJson(literalBreak);
    const breakRows = Array.isArray(breakBody.rows) ? breakBody.rows.map(record) : [];
    expect(breakRows).toHaveLength(2);
    for (const row of breakRows) {
      expect(row.error).toBe('invalid_value');
      expect(row.include).toBe(false);
    }
    expect(breakRows[0]?.name).toBe('Helena Prado');
  });

  it('a exportação escapa `;`, `,` e `\\` e não cria propriedade nova', async () => {
    const signed = await signedIn();
    const created = await call(signed.app, `${API}/people`, {
      cookie: signed.cookie,
      json: { name: 'Helena; Prado, Filha', company: 'Ateliê \\ Prado' },
    });
    expect(created.status).toBe(201);

    const response = await call(signed.app, `${API}/people/export.vcf?photos=0`, {
      cookie: signed.cookie,
    });
    const raw = await response.text();
    expect(raw).toContain('FN:Helena\\; Prado\\, Filha');
    expect(raw).toContain('ORG:Ateliê \\\\ Prado');
    expect(raw.split(CRLF).filter((line) => line.startsWith('FN:'))).toHaveLength(1);

    const injected = await call(signed.app, `${API}/people`, {
      cookie: signed.cookie,
      json: { name: 'Helena\r\nEMAIL:malicioso@exemplo.com' },
    });
    expect(injected.status).toBe(400);
  });

  it('exporta fórmula como texto literal, com anexo, nosniff e CSP sandbox', async () => {
    const signed = await signedIn();
    const created = await call(signed.app, `${API}/people`, {
      cookie: signed.cookie,
      json: { name: '=1+1', company: '+55', metWhere: '@soma' },
    });
    expect(created.status).toBe(201);

    const response = await call(signed.app, `${API}/people/export.vcf?photos=0`, {
      cookie: signed.cookie,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toMatch(
      /^attachment; filename="pessoas\.vcf"$/,
    );
    expect(response.headers.get('content-security-policy')).toContain('sandbox');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');

    const raw = await response.text();
    expect(raw).toContain('FN:=1+1');
    expect(raw).toContain('ORG:+55');
    expect(raw).toContain('NOTE:@soma');
    expect(raw.split(CRLF).filter((line) => line.startsWith('FN:'))).toHaveLength(1);
  });
});

describe('tetos e log', () => {
  it('recusa listas e números acima do contrato com 400 ou 409', async () => {
    const signed = await signedIn();
    const emails = Array.from({ length: LIMITS.personEmails + 1 }, (_, index) => ({
      label: 'Pessoal',
      address: `helena${String(index)}@exemplo.com`,
    }));
    const tooManyEmails = await call(signed.app, `${API}/people`, {
      cookie: signed.cookie,
      json: { name: 'Helena', emails },
    });
    expect(tooManyEmails.status).toBe(400);

    const person = await readJson(
      await call(signed.app, `${API}/people`, { cookie: signed.cookie, json: { name: 'Helena' } }),
    );
    const cadence = await call(signed.app, `${API}/people/${text(person.id)}/cadence`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { everyDays: LIMITS.personContactEveryDaysMax + 1, baseRevision: 1 },
    });
    expect(cadence.status).toBe(400);

    const tooManyPeople = await call(signed.app, `${API}/tasks`, {
      cookie: signed.cookie,
      json: {
        title: 'Tarefa',
        personIds: Array.from({ length: LIMITS.taskPeople + 1 }, () => text(person.id)),
      },
    });
    expect(tooManyPeople.status).toBe(400);

    const tooManyEventPeople = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: {
        calendarId: '01234567-89ab-7def-8123-456789abcdef',
        title: 'Evento',
        allDay: false,
        startAt: FIXED_NOW + 3_600_000,
        endAt: FIXED_NOW + 7_200_000,
        timeZone: 'America/Sao_Paulo',
        personIds: Array.from({ length: LIMITS.eventPeople + 1 }, () => text(person.id)),
      },
    });
    expect(tooManyEventPeople.status).toBe(400);

    const tooManyDates = await call(signed.app, `${API}/people`, {
      cookie: signed.cookie,
      json: {
        name: 'Datas demais',
        dates: Array.from({ length: LIMITS.personDates + 1 }, () => ({
          label: 'Data',
          month: 1,
          day: 1,
          yearly: true,
        })),
      },
    });
    expect(tooManyDates.status).toBe(400);

    const tooManyCircles = await call(signed.app, `${API}/people`, {
      cookie: signed.cookie,
      json: {
        name: 'Helena',
        circleIds: Array.from({ length: LIMITS.circlesPerPerson + 1 }, () => text(person.id)),
      },
    });
    expect(tooManyCircles.status).toBe(400);

    const hugeList = await call(signed.app, `${API}/people?limit=${LIMITS.pageSize + 1}`, {
      cookie: signed.cookie,
    });
    expect(hugeList.status).toBe(400);
  });

  it('nenhum nome, e-mail, telefone ou nota vai para o log', async () => {
    const signed = await signedIn();
    const person = await readJson(
      await call(signed.app, `${API}/people`, {
        cookie: signed.cookie,
        json: {
          name: 'Helena Prado',
          emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
          phones: [{ label: 'Celular', number: '(11) 98765-4321' }],
          metWhere: 'Feira secreta',
        },
      }),
    );
    const rejection = await call(signed.app, `${API}/people`, {
      cookie: signed.cookie,
      json: { name: 'Helena', emails: [{ label: 'x', address: 'quebrado' }] },
    });
    expect(rejection.status).toBe(400);
    await call(signed.app, `${API}/people/${text(person.id)}/contact`, {
      method: 'POST',
      cookie: signed.cookie,
    });

    const circle = await readJson(
      await call(signed.app, `${API}/circles`, {
        cookie: signed.cookie,
        json: { name: 'Círculo Secreto', palette: 'teal' },
      }),
    );
    await call(signed.app, `${API}/circles/${text(circle.id)}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    const preview = await call(signed.app, `${API}/people/imports/preview`, {
      method: 'POST',
      cookie: signed.cookie,
      body: vcardForm(
        [
          'BEGIN:VCARD',
          'VERSION:3.0',
          'FN:Segredo Vazado',
          'EMAIL:segredo@exemplo.com',
          'END:VCARD',
        ].join(CRLF),
      ),
    });
    expect(preview.status).toBe(200);

    const serialized = JSON.stringify(signed.logs);
    for (const secret of [
      'Helena',
      'helena@exemplo.com',
      '98765',
      'Feira secreta',
      'quebrado',
      'Círculo Secreto',
      'Segredo Vazado',
      'segredo@exemplo.com',
    ]) {
      expect([secret, serialized.includes(secret)]).toEqual([secret, false]);
    }
  });
});
