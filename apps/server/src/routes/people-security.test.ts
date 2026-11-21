import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import {
  API,
  call,
  cleanup,
  createHarness,
  PASSWORD,
  readError,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';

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

function photoForm(bytes: Buffer, baseRevision: number): FormData {
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'foto.png');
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
  other.vault.close();
  return {
    personId: person.id,
    interactionId: interaction.id,
    dateId: date.id,
    circleId: circle.id,
    pageId: page.id,
    photoFileId: text(withPhoto.photoFileId),
    taskId: task.id,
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
    const from = Date.now() - 86_400_000;
    const to = Date.now();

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
      ['GET', `/pages/${foreign.pageId}/mentions`, undefined, undefined],
      ['GET', `/files/${foreign.photoFileId}`, undefined, undefined],
      ['DELETE', `/people/imports/${MISSING_ID}`, undefined, undefined],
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
    ].join(CRLF);
    const response = await preview(hostilePhoto);
    expect(response.status).toBe(200);
    const body = await readJson(response);
    const rows = Array.isArray(body.rows) ? body.rows.map(record) : [];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.photo === 'ignored' || row.error !== null).toBe(true);
    }
    expect(rows[0]?.photo).toBe('ignored');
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

    const serialized = JSON.stringify(signed.logs);
    for (const secret of ['Helena', 'helena@exemplo.com', '98765', 'Feira secreta', 'quebrado']) {
      expect([secret, serialized.includes(secret)]).toEqual([secret, false]);
    }
  });
});
