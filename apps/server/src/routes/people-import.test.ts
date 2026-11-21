import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { PEOPLE_IMPORT_MAX_BYTES } from '@cupula/contracts';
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

afterEach(cleanup);

const CRLF = '\r\n';

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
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

function png(width: number, height = width): Buffer {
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
  ]);
}

const HELENA_CARD = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Helena Prado',
  'NICKNAME:Hel',
  'BDAY:1992-11-12',
  'EMAIL;TYPE=Pessoal:helena@exemplo.com',
  'TEL;TYPE=Celular:+55 11 98765-4321',
  'ORG:Ateliê',
  'TITLE:Ceramista',
  'URL:https://instagram.com/helena',
  'NOTE:conheci na feira',
  'END:VCARD',
].join(CRLF);

const TOMAS_CARD = [
  'BEGIN:VCARD',
  'VERSION:4.0',
  'FN:Tomás Lima',
  'BDAY:--0203',
  'EMAIL:thomas@exemplo.com',
  'END:VCARD',
].join(CRLF);

function fileForm(content: string | Uint8Array, fileName = 'contatos.vcf'): FormData {
  const form = new FormData();
  const blob =
    typeof content === 'string'
      ? new Blob([content], { type: 'text/vcard' })
      : new Blob([new Uint8Array(content)], { type: 'text/vcard' });
  form.set('file', blob, fileName);
  return form;
}

async function preview(
  signed: Signed,
  content: string | Uint8Array,
): Promise<{ response: Response; body: Record<string, unknown> }> {
  const response = await call(signed.app, `${API}/people/imports/preview`, {
    method: 'POST',
    cookie: signed.cookie,
    body: fileForm(content),
  });
  return { response, body: response.status === 200 ? await readJson(response) : {} };
}

function rowsOf(body: Record<string, unknown>): Record<string, unknown>[] {
  const { rows } = body;
  return Array.isArray(rows) ? rows.map(record) : [];
}

async function commit(
  signed: Signed,
  body: Record<string, unknown>,
  include: Readonly<Record<number, boolean>> = {},
): Promise<Response> {
  const rows = rowsOf(body).map((row) => ({
    line: row.line,
    include: include[Number(row.line)] ?? false,
  }));
  return call(signed.app, `${API}/people/imports`, {
    cookie: signed.cookie,
    json: { previewToken: body.previewToken, rows },
  });
}

async function people(signed: Signed): Promise<Record<string, unknown>[]> {
  return readItems(await call(signed.app, `${API}/people`, { cookie: signed.cookie }));
}

describe('importação de vCard: prévia', () => {
  it('lê os cartões 3.0 e 4.0 sem gravar nada e marca foto mantida', async () => {
    const signed = await signedIn();
    const photo = png(512).toString('base64');
    const withPhoto = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana Foto',
      `PHOTO;ENCODING=b;TYPE=PNG:${photo}`,
      'END:VCARD',
    ].join(CRLF);

    const { response, body } = await preview(
      signed,
      [HELENA_CARD, TOMAS_CARD, withPhoto].join(CRLF),
    );
    expect(response.status).toBe(200);
    expect(await people(signed)).toHaveLength(0);

    const rows = rowsOf(body);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      name: 'Helena Prado',
      nickname: 'Hel',
      company: 'Ateliê',
      emails: ['helena@exemplo.com'],
      phones: ['+55 11 98765-4321'],
      birthday: { month: 11, day: 12, year: 1992 },
      duplicate: 'none',
      duplicateOf: null,
      photo: 'none',
      photoReason: null,
      error: null,
      include: true,
    });
    expect(rows[1]).toMatchObject({
      name: 'Tomás Lima',
      birthday: { month: 2, day: 3, year: null },
    });
    expect(rows[2]).toMatchObject({ name: 'Ana Foto', photo: 'kept', photoReason: null });
    expect(body).toMatchObject({
      totalCards: 3,
      duplicateCount: 0,
      errorCount: 0,
      ignoredPhotoCount: 0,
      fileName: 'contatos.vcf',
    });
    expect(text(body.previewToken).length).toBeGreaterThanOrEqual(16);
  });

  it('marca duplicado por e-mail, telefone e nome e vem com "pular"', async () => {
    const signed = await signedIn();
    const created = await readJson(
      await call(signed.app, `${API}/people`, {
        cookie: signed.cookie,
        json: {
          name: 'Helena Prado',
          emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
        },
      }),
    );
    const emailCard = HELENA_CARD;
    const phoneCard = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Outra Pessoa',
      'TEL;TYPE=Celular:+55 11 98765-4321',
      'END:VCARD',
    ].join(CRLF);
    const nameCard = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:helena prado', 'END:VCARD'].join(CRLF);

    const { response, body } = await preview(signed, [emailCard, phoneCard, nameCard].join(CRLF));
    expect(response.status).toBe(200);
    const rows = rowsOf(body);
    expect(rows[0]).toMatchObject({
      duplicate: 'email',
      duplicateOf: { personId: text(created.id), name: 'Helena Prado' },
      include: false,
    });
    expect(rows[1]).toMatchObject({ duplicate: 'phone' });
    expect(rows[2]).toMatchObject({ duplicate: 'name' });
    expect(body.duplicateCount).toBe(3);
  });

  it('recusa 2.1, linha gigante, cartões demais e arquivo acima do teto', async () => {
    const signed = await signedIn();
    const v21 = ['BEGIN:VCARD', 'VERSION:2.1', 'FN:Velho', 'END:VCARD'].join(CRLF);
    expect((await preview(signed, v21)).response.status).toBe(400);

    const giant = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${'a'.repeat(10_001)}`, 'END:VCARD'].join(
      CRLF,
    );
    expect((await preview(signed, giant)).response.status).toBe(409);

    const cards = Array.from({ length: 2_001 }, (_, index) =>
      ['BEGIN:VCARD', 'VERSION:3.0', `FN:Pessoa ${String(index)}`, 'END:VCARD'].join(CRLF),
    );
    expect((await preview(signed, cards.join(CRLF))).response.status).toBe(409);

    const huge = await call(signed.app, `${API}/people/imports/preview`, {
      method: 'POST',
      cookie: signed.cookie,
      body: fileForm(new Uint8Array(PEOPLE_IMPORT_MAX_BYTES + 1).fill(0x61), 'grande.vcf'),
    });
    expect(huge.status).toBe(413);
    expect((await readError(huge)).code).toBe('payload_too_large');
  });
});

describe('importação de vCard: commit e desfazer', () => {
  it('cria só as linhas escolhidas num lote e o desfazer apaga as pessoas', async () => {
    const signed = await signedIn();
    const { body } = await preview(signed, [HELENA_CARD, TOMAS_CARD].join(CRLF));
    const rows = rowsOf(body);

    const committed = await commit(
      signed,
      body,
      Object.fromEntries(rows.map((row) => [Number(row.line), true])),
    );
    expect(committed.status).toBe(201);
    const batch = await readJson(committed);
    expect(batch).toMatchObject({
      fileName: 'contatos.vcf',
      contactCount: 2,
      importedCount: 2,
      duplicateCount: 0,
      skippedCount: 0,
    });

    const created = await people(signed);
    expect(created.map((person) => person.name).sort()).toEqual(['Helena Prado', 'Tomás Lima']);
    const helena = created.find((person) => person.name === 'Helena Prado');
    expect(helena).toMatchObject({
      nickname: 'Hel',
      company: 'Ateliê',
      role: 'Ceramista',
      birthday: { month: 11, day: 12, year: 1992 },
    });
    const helenaDetail = await readJson(
      await call(signed.app, `${API}/people/${text(helena?.id)}`, { cookie: signed.cookie }),
    );
    expect(helenaDetail).toMatchObject({
      importBatchId: text(batch.id),
      metWhere: null,
    });

    const undo = await call(signed.app, `${API}/people/imports/${text(batch.id)}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(undo.status).toBe(200);
    expect(await people(signed)).toHaveLength(0);

    const again = await call(signed.app, `${API}/people/imports/${text(batch.id)}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(again.status).toBe(404);
    expect((await readError(again)).code).toBe('not_found');
  });

  it('recalcula o duplicado na hora e "criar mesmo assim" cria a segunda pessoa', async () => {
    const signed = await signedIn();
    await call(signed.app, `${API}/people`, {
      cookie: signed.cookie,
      json: {
        name: 'Helena Prado',
        emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
      },
    });
    const { body } = await preview(signed, HELENA_CARD);
    const [row] = rowsOf(body);
    expect(row).toMatchObject({ duplicate: 'email', include: false });

    const skipped = await call(signed.app, `${API}/people/imports`, {
      cookie: signed.cookie,
      json: {
        previewToken: body.previewToken,
        rows: [{ line: row?.line, include: false }],
      },
    });
    expect(skipped.status).toBe(400);

    const forced = await commit(signed, body, { [Number(row?.line)]: true });
    expect(forced.status).toBe(201);
    expect(await readJson(forced)).toMatchObject({ importedCount: 1, duplicateCount: 1 });
    expect(await people(signed)).toHaveLength(2);
  });

  it('a foto do cartão é gravada cifrada como a foto da pessoa', async () => {
    const signed = await signedIn();
    const photo = png(256).toString('base64');
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana Foto',
      `PHOTO;ENCODING=b;TYPE=PNG:${photo}`,
      'END:VCARD',
    ].join(CRLF);
    const { body } = await preview(signed, card);
    const [row] = rowsOf(body);
    expect(row).toMatchObject({ photo: 'kept' });

    const committed = await commit(signed, body, { [Number(row?.line)]: true });
    expect(committed.status).toBe(201);
    const [person] = await people(signed);
    expect(person?.photoFileId).not.toBeNull();
    const content = await call(signed.app, `${API}/files/${text(person?.photoFileId)}`, {
      cookie: signed.cookie,
    });
    expect(content.status).toBe(200);
    expect(content.headers.get('content-type')).toContain('image/png');
  });

  it('foto não raster, não quadrada ou gigante é ignorada com motivo', async () => {
    const signed = await signedIn();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64');
    const wide = png(512, 256).toString('base64');
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Sem Foto',
      `PHOTO;ENCODING=b;TYPE=SVG:${svg}`,
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Larga',
      `PHOTO;ENCODING=b;TYPE=PNG:${wide}`,
      'END:VCARD',
    ].join(CRLF);

    const { body } = await preview(signed, card);
    const rows = rowsOf(body);
    expect(rows[0]).toMatchObject({ photo: 'ignored', photoReason: 'not_image' });
    expect(rows[1]).toMatchObject({ photo: 'ignored', photoReason: 'not_square' });
    expect(body.ignoredPhotoCount).toBe(2);
  });
});

describe('exportação de vCard', () => {
  it('exporta 3.0 em CRLF, com anexo, nota e data sem ano', async () => {
    const signed = await signedIn();
    await call(signed.app, `${API}/people`, {
      cookie: signed.cookie,
      json: {
        name: 'Helena Prado',
        nickname: 'Hel',
        metWhere: 'Feira da praça',
        birthday: { month: 11, day: 12, year: 1992 },
        emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
        phones: [{ label: 'Celular', number: '+55 11 98765-4321' }],
        company: 'Ateliê',
        role: 'Ceramista',
        links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
      },
    });
    await call(signed.app, `${API}/people`, {
      cookie: signed.cookie,
      json: { name: 'Tomás Lima', birthday: { month: 2, day: 3, year: null } },
    });

    const response = await call(signed.app, `${API}/people/export.vcf?photos=0`, {
      cookie: signed.cookie,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/vcard');
    expect(response.headers.get('content-disposition')).toContain('attachment');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toContain('sandbox');

    const raw = await response.text();
    expect(raw.startsWith('\uFEFF')).toBe(false);
    expect(raw).toContain('BEGIN:VCARD\r\n');
    expect(raw).toContain('VERSION:3.0');
    expect(raw).toContain('FN:Helena Prado');
    expect(raw).toContain('N:;Helena Prado;;;');
    expect(raw).toContain('NICKNAME:Hel');
    expect(raw).toContain('BDAY:1992-11-12');
    expect(raw).toContain('BDAY:--02-03');
    expect(raw).toContain('EMAIL;TYPE=Pessoal:helena@exemplo.com');
    expect(raw).toContain('TEL;TYPE=Celular:+55 11 98765-4321');
    expect(raw).toContain('ORG:Ateliê');
    expect(raw).toContain('TITLE:Ceramista');
    expect(raw).toContain('URL;TYPE=Instagram:https://instagram.com/helena');
    expect(raw).toContain('NOTE:Feira da praça');
    expect(raw.endsWith('END:VCARD\r\n')).toBe(true);
  });
});
