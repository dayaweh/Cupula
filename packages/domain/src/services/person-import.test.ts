import path from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  calendars,
  circles,
  emailKey,
  eventPeople,
  events,
  lifeAreas,
  links,
  newId,
  people,
  personCircles,
  personDates,
  personEmails,
  personImportBatches,
  personInteractions,
  personLinks,
  personNameKey,
  personPhones,
  phoneDigits,
  taggings,
  tags,
  taskPeople,
  tasks,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import type {
  PeopleImportBatch,
  PeopleImportPreview,
  PeopleImportPreviewRow,
} from '@cupula/contracts';
import { LIMITS, PEOPLE_IMPORT_MAX_BYTES } from '@cupula/contracts';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { parseVCard } from '../people/vcard/parse.ts';
import {
  ConflictError,
  InvalidStateError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createFilesService } from './files.ts';
import {
  createPersonImportService,
  PERSON_IMPORT_PREVIEW_TTL_MS,
  PERSON_IMPORT_PREVIEWS_PER_SESSION,
  PERSON_IMPORT_PREVIEWS_TOTAL,
} from './person-import.ts';
import type { PersonImportCtx, PersonImportService } from './person-import.ts';

const FILE_NAME = 'contatos.vcf';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: PersonImportCtx;
let imports: PersonImportService;
let activity: ActivityService;

beforeEach(async () => {
  env = await openVault();
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-contatos-teste')),
    filesKey: Buffer.alloc(32, 91),
    dbKey: Buffer.alloc(32, 92),
    logger: silentLogger,
    now: env.clock.now,
  });
  imports = createPersonImportService(core);
  activity = createActivityService(core);
  ctx = { ...env.ctx, sessionId: 'sessao-a' };
});

afterEach(() => {
  handle.close();
  cleanup();
});

function card(lines: readonly string[], version = '3.0'): string {
  return ['BEGIN:VCARD', `VERSION:${version}`, ...lines, 'END:VCARD'].join('\r\n');
}

function fileOf(...cards: readonly string[]): string {
  return `${cards.join('\r\n')}\r\n`;
}

function bytesOf(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, 'utf8'));
}

function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

function preview(
  text: string,
  options: {
    readonly previewCtx?: PersonImportCtx;
    readonly fileName?: string;
    readonly bytes?: Uint8Array;
  } = {},
): PeopleImportPreview {
  return imports.preview(options.previewCtx ?? ctx, {
    bytes: options.bytes ?? bytesOf(text),
    fileName: options.fileName ?? FILE_NAME,
  });
}

function rowOf(result: PeopleImportPreview, line: number): PeopleImportPreviewRow {
  const row = result.rows.find((item) => item.line === line);
  if (row === undefined) {
    throw new Error(`faltou a linha ${String(line)}`);
  }
  return row;
}

function peopleRows() {
  return handle.db.select().from(people).all();
}

function batchRows() {
  return handle.db.select().from(personImportBatches).all();
}

function seedPerson(input: {
  readonly name: string;
  readonly emails?: readonly string[];
  readonly phones?: readonly string[];
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(people)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      name: input.name,
      nameKey: personNameKey(input.name),
      remindDaysBefore: 3,
      revision: 1,
    })
    .run();
  for (const address of input.emails ?? []) {
    handle.db
      .insert(personEmails)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        personId: id,
        label: 'Pessoal',
        address,
        addressKey: emailKey(address),
        revision: 1,
      })
      .run();
  }
  for (const number of input.phones ?? []) {
    handle.db
      .insert(personPhones)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        personId: id,
        label: 'Pessoal',
        number,
        numberKey: phoneDigits(number),
        revision: 1,
      })
      .run();
  }
  return id;
}

const HELENA = card([
  'FN:Helena Prado',
  'N:Prado;Helena;;;',
  'NICKNAME:Hel',
  'ORG:Prado Arquitetura',
  'TITLE:Arquiteta',
  'EMAIL;TYPE=work:helena@exemplo.com',
  'TEL;TYPE=cell:+55 (11) 98765-4321',
  'URL;TYPE=Instagram:https://instagram.com/helena',
  'BDAY:1992-11-12',
  'ANNIVERSARY:2018-05-03',
]);

describe('prévia sem escrita', () => {
  it('devolve uma linha por cartão com o mapa de campos e nada é gravado', () => {
    const result = preview(fileOf(HELENA));

    expect(result.fileName).toBe(FILE_NAME);
    expect(result.totalCards).toBe(1);
    expect(result.duplicateCount).toBe(0);
    expect(result.errorCount).toBe(0);
    expect(result.ignoredPhotoCount).toBe(0);
    expect(rowOf(result, 1)).toEqual({
      line: 1,
      name: 'Helena Prado',
      nickname: 'Hel',
      company: 'Prado Arquitetura',
      emails: ['helena@exemplo.com'],
      phones: ['+55 (11) 98765-4321'],
      birthday: { month: 11, day: 12, year: 1992 },
      duplicate: 'none',
      duplicateOf: null,
      photo: 'none',
      photoReason: null,
      error: null,
      include: true,
    });
    expect(peopleRows()).toHaveLength(0);
    expect(batchRows()).toHaveLength(0);
  });
});

describe('token, TTL e limites do arquivo', () => {
  it('prévia de outra sessão ou de outro dono responde 404', async () => {
    const result = preview(fileOf(HELENA));
    const otherSession: PersonImportCtx = { ...ctx, sessionId: 'sessao-b' };
    await expect(
      imports.commit(otherSession, {
        previewToken: result.previewToken,
        rows: [{ line: 1, include: true }],
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    const otherUser: PersonImportCtx = { ...ctx, userId: 'outro-usuario' };
    await expect(
      imports.commit(otherUser, {
        previewToken: result.previewToken,
        rows: [{ line: 1, include: true }],
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('prévia expirada, consumida ou token desconhecido responde invalid_state', async () => {
    const result = preview(fileOf(HELENA));
    env.clock.advance(PERSON_IMPORT_PREVIEW_TTL_MS + 1);
    await expect(
      imports.commit(ctx, {
        previewToken: result.previewToken,
        rows: [{ line: 1, include: true }],
      }),
    ).rejects.toBeInstanceOf(InvalidStateError);
    await expect(
      imports.commit(ctx, {
        previewToken: 'token-que-nao-existe-123456', // scan-secrets: allow (token fictício de teste)
        rows: [{ line: 1, include: true }],
      }),
    ).rejects.toBeInstanceOf(InvalidStateError);
  });

  it('mantém no máximo o teto de prévias por sessão', async () => {
    const previews = Array.from({ length: PERSON_IMPORT_PREVIEWS_PER_SESSION + 1 }, () =>
      preview(fileOf(HELENA)),
    );
    const oldest = previews[0];
    if (oldest === undefined) {
      throw new Error('faltou prévia');
    }
    await expect(
      imports.commit(ctx, {
        previewToken: oldest.previewToken,
        rows: [{ line: 1, include: true }],
      }),
    ).rejects.toBeInstanceOf(InvalidStateError);
  });

  it('mantém no máximo o teto total de prévias no processo', async () => {
    const first = preview(fileOf(HELENA));
    for (let index = 0; index < PERSON_IMPORT_PREVIEWS_TOTAL; index += 1) {
      const previewCtx: PersonImportCtx = {
        ...ctx,
        sessionId: `sessao-${String(index)}`,
      };
      preview(fileOf(HELENA), { previewCtx });
    }
    await expect(
      imports.commit(ctx, {
        previewToken: first.previewToken,
        rows: [{ line: 1, include: true }],
      }),
    ).rejects.toBeInstanceOf(InvalidStateError);
  });

  it('recusa 10 MiB + 1 byte antes de decodificar (413)', () => {
    const bytes = new Uint8Array(PEOPLE_IMPORT_MAX_BYTES + 1).fill(0x61);
    expect(() => preview('', { bytes })).toThrow(PayloadTooLargeError);
    expect(peopleRows()).toHaveLength(0);
  });

  it('recusa 2 001 cartões e linha desdobrada gigante (409)', () => {
    const cards = Array.from({ length: LIMITS.peopleImportContacts + 1 }, () =>
      card(['FN:Helena Prado']),
    );
    expect(() => preview(fileOf(...cards))).toThrow(ConflictError);
    expect(() => preview(card([`FN:${'a'.repeat(10_001)}`]))).toThrow(ConflictError);
    expect(peopleRows()).toHaveLength(0);
  });

  it('recusa vCard 2.1 e arquivo sem BEGIN:VCARD (400)', () => {
    expect(() => preview(card(['FN:Helena Prado'], '2.1'))).toThrow(ValidationError);
    expect(() => preview('EMAIL:helena@exemplo.com\r\n')).toThrow(ValidationError);
    expect(preview(card(['FN:Helena Prado'], '4.0')).totalCards).toBe(1);
  });
});

describe('duplicados', () => {
  it('marca e-mail existente antes de telefone e nome, e vem desmarcado para importar', () => {
    const helenaId = seedPerson({
      name: 'Helena Prado',
      emails: ['helena@exemplo.com'],
      phones: ['+55 11 98765-4321'],
    });
    const result = preview(
      fileOf(card(['FN:Outra Pessoa', 'EMAIL;TYPE=home:HELENA@EXEMPLO.COM', 'TEL:11987654321'])),
    );
    const row = rowOf(result, 1);
    expect(row.duplicate).toBe('email');
    expect(row.duplicateOf).toEqual({ personId: helenaId, name: 'Helena Prado' });
    expect(row.include).toBe(false);
    expect(result.duplicateCount).toBe(1);
  });

  it('acha pelo telefone só com dígitos e pelo nome sem acento nem caixa', () => {
    const helenaId = seedPerson({ name: 'Helena Prado', phones: ['+55 (11) 98765-4321'] });
    const byPhone = preview(fileOf(card(['FN:Outra Pessoa', 'TEL:+55 11 98765 4321'])));
    expect(rowOf(byPhone, 1).duplicate).toBe('phone');
    expect(rowOf(byPhone, 1).duplicateOf).toEqual({ personId: helenaId, name: 'Helena Prado' });

    const byName = preview(fileOf(card(['FN:HELENA PRADO'])));
    expect(rowOf(byName, 1).duplicate).toBe('name');
    expect(rowOf(byName, 1).include).toBe(false);
  });

  it('marca o cartão repetido dentro do mesmo arquivo pela linha anterior', () => {
    const result = preview(
      fileOf(
        card(['FN:Helena Prado', 'EMAIL:helena@exemplo.com']),
        card(['FN:Helena Maria', 'EMAIL:HELENA@EXEMPLO.COM']),
      ),
    );
    expect(result.duplicateCount).toBe(1);
    expect(rowOf(result, 1).duplicate).toBe('none');
    expect(rowOf(result, 6).duplicate).toBe('email');
    expect(rowOf(result, 6).duplicateOf).toEqual({ line: 1 });
    expect(rowOf(result, 6).include).toBe(false);
  });
});

async function commit(
  result: PeopleImportPreview,
  rows: readonly { readonly line: number; readonly include: boolean }[] = result.rows.map(
    (row) => ({
      line: row.line,
      include: row.include,
    }),
  ),
): Promise<PeopleImportBatch> {
  return imports.commit(ctx, { previewToken: result.previewToken, rows: [...rows] });
}

const TOMAS = card(['FN:Tomás Alves']);

describe('confirmação', () => {
  it('cria as pessoas escolhidas, os filhos e o lote numa transação', async () => {
    const result = preview(fileOf(HELENA, TOMAS));
    const batch = await commit(result);

    expect(batch).toMatchObject({
      fileName: FILE_NAME,
      contactCount: 2,
      importedCount: 2,
      duplicateCount: 0,
      skippedCount: 0,
      createdAt: env.clock.now(),
    });
    expect(batchRows()).toHaveLength(1);
    const committed = activity
      .list(ctx, { limit: 100 })
      .items.find((item) => item.entityType === 'person_import');
    expect(committed).toMatchObject({ action: 'create', entityId: batch.id, undoable: false });

    const created = peopleRows();
    expect(created.map((row) => row.name)).toEqual(['Helena Prado', 'Tomás Alves']);
    expect(created.every((row) => row.importBatchId === batch.id)).toBe(true);
    expect(created.every((row) => row.revision === 1)).toBe(true);

    const helena = created[0];
    if (helena === undefined) {
      throw new Error('faltou a Helena');
    }
    expect(helena).toMatchObject({
      nickname: 'Hel',
      company: 'Prado Arquitetura',
      role: 'Arquiteta',
      birthMonth: 11,
      birthDay: 12,
      birthYear: 1992,
      remindDaysBefore: 3,
    });

    const emails = handle.db
      .select()
      .from(personEmails)
      .where(eq(personEmails.personId, helena.id))
      .all();
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ label: 'work', address: 'helena@exemplo.com' });
    const phones = handle.db
      .select()
      .from(personPhones)
      .where(eq(personPhones.personId, helena.id))
      .all();
    expect(phones).toHaveLength(1);
    expect(phones[0]).toMatchObject({ number: '+55 (11) 98765-4321', numberKey: '5511987654321' });
    const dates = handle.db
      .select()
      .from(personDates)
      .where(eq(personDates.personId, helena.id))
      .all();
    expect(dates).toHaveLength(1);
    expect(dates[0]).toMatchObject({
      label: 'Aniversário',
      month: 5,
      day: 3,
      year: 2018,
      yearly: true,
    });
    const links = handle.db
      .select()
      .from(personLinks)
      .where(eq(personLinks.personId, helena.id))
      .all();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      label: 'Instagram',
      url: 'https://instagram.com/helena',
    });
  });

  it('cria a linha de duplicado só com "criar mesmo assim"', async () => {
    const text = fileOf(
      card(['FN:Helena Prado', 'EMAIL:helena@exemplo.com']),
      card(['FN:Helena Maria', 'EMAIL:HELENA@EXEMPLO.COM']),
    );
    const skipped = await commit(preview(text));
    expect(skipped).toMatchObject({
      contactCount: 2,
      importedCount: 1,
      duplicateCount: 1,
      skippedCount: 1,
    });
    expect(peopleRows()).toHaveLength(1);

    const forced = preview(text);
    expect(rowOf(forced, 6).include).toBe(false);
    const batch = await commit(forced, [
      { line: 1, include: true },
      { line: 6, include: true },
    ]);
    expect(batch).toMatchObject({ importedCount: 2, duplicateCount: 2, skippedCount: 0 });
    expect(peopleRows()).toHaveLength(3);
  });

  it('recalcula o duplicado no commit e conta o do lote concorrente', async () => {
    const result = preview(fileOf(card(['FN:Helena Prado', 'EMAIL:helena@exemplo.com'])));
    expect(rowOf(result, 1).duplicate).toBe('none');
    seedPerson({ name: 'Outra Helena', emails: ['helena@exemplo.com'] });

    const batch = await commit(result);
    expect(batch).toMatchObject({ importedCount: 1, duplicateCount: 1, skippedCount: 0 });
    expect(peopleRows()).toHaveLength(2);
  });

  it('consome o token e não deixa confirmação repetida nem linha de erro entrar', async () => {
    const result = preview(fileOf(HELENA));
    await commit(result);
    await expect(
      imports.commit(ctx, {
        previewToken: result.previewToken,
        rows: [{ line: 1, include: true }],
      }),
    ).rejects.toBeInstanceOf(InvalidStateError);

    const hostile = preview(fileOf(card(['FN:Helena\u0001 Prado'])));
    expect(rowOf(hostile, 1).error).toBe('invalid_value');
    await expect(commit(hostile, [{ line: 1, include: true }])).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(peopleRows()).toHaveLength(1);
    expect(batchRows()).toHaveLength(1);
  });
});

describe('foto do vCard', () => {
  it('grava a foto raster quadrada cifrada e o vínculo na pessoa', async () => {
    const original = png(128, 128);
    const result = preview(
      fileOf(card(['FN:Com Foto', `PHOTO;ENCODING=b:${original.toString('base64')}`])),
    );
    expect(rowOf(result, 1).photo).toBe('kept');
    expect(rowOf(result, 1).photoReason).toBeNull();
    expect(result.ignoredPhotoCount).toBe(0);

    await commit(result);
    const person = peopleRows()[0];
    if (person === undefined || person.photoFileId === null) {
      throw new Error('faltou a foto da pessoa');
    }
    const content = await createFilesService(core).getContent(ctx, person.photoFileId);
    expect(content.mime).toBe('image/png');
    expect(content.disposition).toBe('inline');
    expect(Buffer.from(content.bytes)).toEqual(original);
  });

  it('aceita data URI, foto pequena sem mínimo e ignora o que não serve com motivo', async () => {
    const tiny = png(32, 32);
    const kept = preview(
      fileOf(card(['FN:Data URI', `PHOTO:data:image/png;base64,${tiny.toString('base64')}`])),
    );
    expect(rowOf(kept, 1).photo).toBe('kept');

    const result = preview(
      fileOf(
        card(['FN:Grande', `PHOTO;ENCODING=b:${png(600, 600).toString('base64')}`]),
        card(['FN:Retangular', `PHOTO;ENCODING=b:${png(128, 64).toString('base64')}`]),
        card([
          'FN:Vetor',
          `PHOTO;ENCODING=b:${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64')}`,
        ]),
      ),
    );
    expect(rowOf(result, 1)).toMatchObject({
      photo: 'ignored',
      photoReason: 'too_large',
      error: null,
    });
    expect(rowOf(result, 6)).toMatchObject({
      photo: 'ignored',
      photoReason: 'not_square',
      error: null,
    });
    expect(rowOf(result, 11)).toMatchObject({
      photo: 'ignored',
      photoReason: 'not_image',
      error: null,
    });
    expect(result.ignoredPhotoCount).toBe(3);

    const batch = await commit(result);
    expect(batch.importedCount).toBe(3);
    expect(peopleRows().every((row) => row.photoFileId === null)).toBe(true);
  });

  it('base64 inválido e data:text/html viram erro de linha, sem gravar nada', async () => {
    const invalid = preview(
      fileOf(
        card(['FN:Base64 Ruim', 'PHOTO;ENCODING=b:@@@nao-e-base64@@@']),
        card(['FN:Html', 'PHOTO:data:text/html;base64,PGgxPm9pPC9oMT4=']),
      ),
    );
    expect(rowOf(invalid, 1)).toMatchObject({ photo: 'ignored', error: 'invalid_photo' });
    expect(rowOf(invalid, 6)).toMatchObject({ photo: 'ignored', error: 'invalid_photo' });
    expect(invalid.errorCount).toBe(2);
    expect(rowOf(invalid, 1).include).toBe(false);

    await expect(commit(invalid, [{ line: 1, include: true }])).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(peopleRows()).toHaveLength(0);
    expect(batchRows()).toHaveLength(0);
  });

  it('aceita foto de ~1 MiB e ignora só a foto acima de 5 MiB, sem recusar o cartão', async () => {
    const base = png(64, 64);
    const oneMiB = Buffer.concat([base, Buffer.alloc(1024 * 1024 - base.length)]);
    const kept = preview(
      fileOf(card(['FN:Um MiB', `PHOTO;ENCODING=b:${oneMiB.toString('base64')}`])),
    );
    expect(rowOf(kept, 1)).toMatchObject({ photo: 'kept', photoReason: null, error: null });

    const huge = Buffer.concat([base, Buffer.alloc(5 * 1024 * 1024 + 1 - base.length)]);
    const ignored = preview(
      fileOf(card(['FN:Acima do Teto', `PHOTO;ENCODING=b:${huge.toString('base64')}`])),
    );
    expect(rowOf(ignored, 1)).toMatchObject({
      photo: 'ignored',
      photoReason: 'too_large',
      error: null,
      include: true,
    });
    expect(ignored.ignoredPhotoCount).toBe(1);

    const batch = await commit(ignored);
    expect(batch.importedCount).toBe(1);
    expect(peopleRows()[0]?.photoFileId ?? null).toBeNull();
  });
});

describe('desfazer o lote', () => {
  it('apaga logicamente lote, pessoas, filhos e foto, e a atividade devolve tudo', async () => {
    const original = png(64, 64);
    const result = preview(
      fileOf(
        card([
          'FN:Helena Prado',
          'EMAIL:helena@exemplo.com',
          'TEL:+55 11 98765-4321',
          `PHOTO;ENCODING=b:${original.toString('base64')}`,
        ]),
      ),
    );
    const batch = await commit(result);
    const person = peopleRows()[0];
    if (person === undefined || person.photoFileId === null) {
      throw new Error('faltou a pessoa importada');
    }
    const files = createFilesService(core);

    await imports.undoBatch(ctx, batch.id);
    const deletedPerson = peopleRows().find((row) => row.id === person.id);
    expect(deletedPerson?.deletedAt).not.toBeNull();
    expect(batchRows().find((row) => row.id === batch.id)?.deletedAt).not.toBeNull();
    expect(
      handle.db
        .select()
        .from(personEmails)
        .where(and(eq(personEmails.personId, person.id), isNull(personEmails.deletedAt)))
        .all(),
    ).toHaveLength(0);
    await expect(files.getContent(ctx, person.photoFileId)).rejects.toBeInstanceOf(NotFoundError);

    expect(() => imports.undoBatch(ctx, batch.id)).toThrow(NotFoundError);

    const entry = activity
      .list(ctx, { limit: 100 })
      .items.find((item) => item.entityType === 'person_import_undo' && item.action === 'delete');
    if (entry === undefined) {
      throw new Error('faltou a atividade do desfazer');
    }
    expect(entry.undoable).toBe(true);
    activity.undo(ctx, entry.id);

    expect(peopleRows().find((row) => row.id === person.id)?.deletedAt).toBeNull();
    expect(batchRows().find((row) => row.id === batch.id)?.deletedAt).toBeNull();
    expect(
      handle.db
        .select()
        .from(personEmails)
        .where(and(eq(personEmails.personId, person.id), isNull(personEmails.deletedAt)))
        .all(),
    ).toHaveLength(1);
    expect(Buffer.from((await files.getContent(ctx, person.photoFileId)).bytes)).toEqual(original);
  });

  it('apaga interações, círculos, tags e vínculos e o desfazer devolve', async () => {
    const result = preview(fileOf(card(['FN:Helena Prado', 'EMAIL:helena@exemplo.com'])));
    const batch = await commit(result);
    const person = peopleRows()[0];
    if (person === undefined) {
      throw new Error('faltou a pessoa importada');
    }
    const circle = handle.db.select().from(circles).get();
    const calendar = handle.db.select().from(calendars).get();
    if (circle === undefined || calendar === undefined) {
      throw new Error('faltou círculo ou calendário');
    }
    const now = ctx.now();
    const base = { userId: ctx.userId, createdAt: now, updatedAt: now, deletedAt: null };
    handle.db
      .insert(personCircles)
      .values({ ...base, id: newId(), personId: person.id, circleId: circle.id, revision: 1 })
      .run();
    handle.db
      .insert(personInteractions)
      .values({
        ...base,
        id: newId(),
        personId: person.id,
        kind: 'call',
        occurredOn: '2026-11-01',
        summary: 'Ligação',
        revision: 1,
      })
      .run();
    const tagId = newId();
    handle.db
      .insert(tags)
      .values({ ...base, id: tagId, name: 'Vizinha', nameKey: 'vizinha', color: null })
      .run();
    handle.db
      .insert(taggings)
      .values({
        ...base,
        id: newId(),
        tagId,
        entityType: 'person',
        entityId: person.id,
      })
      .run();
    const eventId = newId();
    handle.db
      .insert(events)
      .values({
        ...base,
        id: eventId,
        calendarId: calendar.id,
        title: 'Almoço',
        allDay: false,
        startAt: now - 86_400_000,
        endAt: now - 82_800_000,
        timeZone: 'America/Sao_Paulo',
        origin: 'local',
        revision: 1,
      })
      .run();
    handle.db
      .insert(eventPeople)
      .values({ ...base, id: newId(), eventId, personId: person.id, revision: 1 })
      .run();
    const taskId = newId();
    handle.db
      .insert(tasks)
      .values({ ...base, id: taskId, title: 'Ligar', revision: 1 })
      .run();
    handle.db
      .insert(taskPeople)
      .values({ ...base, id: newId(), taskId, personId: person.id, revision: 1 })
      .run();
    handle.db
      .insert(links)
      .values({
        ...base,
        id: newId(),
        sourceType: 'page',
        sourceId: newId(),
        targetType: 'person',
        targetId: person.id,
        relation: 'mentions',
        metaJson: { name: 'Helena Prado' },
      })
      .run();

    const countLive = (rows: readonly { readonly deletedAt: number | null }[]): number =>
      rows.filter((row) => row.deletedAt === null).length;

    await imports.undoBatch(ctx, batch.id);
    expect(countLive(handle.db.select().from(personCircles).all())).toBe(0);
    expect(countLive(handle.db.select().from(personInteractions).all())).toBe(0);
    expect(countLive(handle.db.select().from(taggings).all())).toBe(0);
    expect(countLive(handle.db.select().from(eventPeople).all())).toBe(0);
    expect(countLive(handle.db.select().from(taskPeople).all())).toBe(0);
    expect(countLive(handle.db.select().from(links).all())).toBe(0);

    const entry = activity
      .list(ctx, { limit: 100 })
      .items.find((item) => item.entityType === 'person_import_undo' && item.action === 'delete');
    if (entry === undefined) {
      throw new Error('faltou a atividade do desfazer');
    }
    activity.undo(ctx, entry.id);
    expect(countLive(handle.db.select().from(personCircles).all())).toBe(1);
    expect(countLive(handle.db.select().from(personInteractions).all())).toBe(1);
    expect(countLive(handle.db.select().from(taggings).all())).toBe(1);
    expect(countLive(handle.db.select().from(eventPeople).all())).toBe(1);
    expect(countLive(handle.db.select().from(taskPeople).all())).toBe(1);
    expect(countLive(handle.db.select().from(links).all())).toBe(1);
  });

  it('lote de outro dono responde 404', () => {
    const otherUserId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: otherUserId, displayName: 'Outro', createdAt: now, updatedAt: now })
      .run();
    const otherBatchId = newId();
    handle.db
      .insert(personImportBatches)
      .values({
        id: otherBatchId,
        userId: otherUserId,
        createdAt: now,
        updatedAt: now,
        fileName: 'alheio.vcf',
        contactCount: 1,
        importedCount: 1,
        duplicateCount: 0,
        skippedCount: 0,
      })
      .run();

    expect(() => imports.undoBatch(ctx, otherBatchId)).toThrow(NotFoundError);
    expect(batchRows().find((row) => row.id === otherBatchId)?.deletedAt).toBeNull();
  });
});

describe('cartão hostil', () => {
  it('recusa arquivo sem fim, fim sem começo e texto fora de cartão', () => {
    expect(() => preview('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Helena\r\n')).toThrow(ValidationError);
    expect(() => preview('END:VCARD\r\n')).toThrow(ValidationError);
    expect(() => preview(`${fileOf(HELENA)}lixo\r\n`)).toThrow(ValidationError);
    expect(peopleRows()).toHaveLength(0);
    expect(batchRows()).toHaveLength(0);
  });

  it('marca propriedades demais e nome longo como erro de linha, sem escrever', () => {
    const extra = Array.from(
      { length: LIMITS.peopleName + 150 },
      (_, index) => `X-CAMPO-${String(index)}:v`,
    );
    const result = preview(
      fileOf(
        card(['FN:Helena Prado', ...extra]),
        card([`FN:${'a'.repeat(LIMITS.peopleName + 1)}`]),
      ),
    );
    expect(rowOf(result, 1).error).toBe('too_many_properties');
    expect(rowOf(result, 1).include).toBe(false);
    expect(rowOf(result, extra.length + 5)).toMatchObject({ error: 'invalid_name' });
    const longName = rowOf(result, extra.length + 5).name ?? '';
    expect(Array.from(longName)).toHaveLength(LIMITS.peopleName);

    expect(peopleRows()).toHaveLength(0);
    expect(batchRows()).toHaveLength(0);
  });
});

describe('exportação', () => {
  it('exporta os contatos importados em vCard 3.0 que volta a ser lido', async () => {
    await commit(preview(fileOf(HELENA, TOMAS)));
    const exported = await imports.exportVCard(ctx, { photos: true });
    expect(exported.fileName).toBe('pessoas.vcf');
    expect(exported.content.startsWith('BEGIN:VCARD\r\nVERSION:3.0\r\n')).toBe(true);
    expect(exported.content.endsWith('\r\n')).toBe(true);

    const parsed = parseVCard(exported.content);
    expect(parsed.cards.map((item) => item.name)).toEqual(['Helena Prado', 'Tomás Alves']);
    const helena = parsed.cards[0];
    expect(helena).toMatchObject({
      nickname: 'Hel',
      company: 'Prado Arquitetura',
      role: 'Arquiteta',
      birthday: { month: 11, day: 12, year: 1992 },
      emails: [{ label: 'work', address: 'helena@exemplo.com' }],
      phones: [{ label: 'cell', number: '+55 (11) 98765-4321' }],
      links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
    });
  });

  it('leva a foto em base64 e a omite com photos=0', async () => {
    const original = png(64, 64);
    await commit(
      preview(fileOf(card(['FN:Com Foto', `PHOTO;ENCODING=b:${original.toString('base64')}`]))),
    );

    const without = await imports.exportVCard(ctx, { photos: false });
    expect(without.content).not.toContain('PHOTO');

    const withPhoto = await imports.exportVCard(ctx, { photos: true });
    const parsed = parseVCard(withPhoto.content);
    const photo = parsed.cards[0]?.photo;
    if (photo === null || photo === undefined) {
      throw new Error('faltou a foto exportada');
    }
    expect(photo.mime).toBe('image/png');
    expect(Buffer.from(photo.bytes)).toEqual(original);
  });

  it('filtra por círculo, tag e área com id de outro dono respondendo 404', async () => {
    await commit(
      preview(fileOf(card(['FN:Ana Lima']), card(['FN:Helena Prado']), card(['FN:Tomás Alves']))),
    );
    const rows = peopleRows();
    const helena = rows.find((row) => row.name === 'Helena Prado');
    if (helena === undefined) {
      throw new Error('faltou a Helena');
    }
    const now = env.clock.now();
    const family = env.vault.services.circles
      .list(ctx)
      .items.find((circle) => circle.name === 'Família');
    if (family === undefined) {
      throw new Error('faltou o círculo Família');
    }
    const circleId = family.id;
    handle.db
      .insert(personCircles)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        personId: helena.id,
        circleId,
        revision: 1,
      })
      .run();
    const tagId = newId();
    handle.db
      .insert(tags)
      .values({
        id: tagId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        name: 'Família',
        nameKey: personNameKey('Família'),
        color: null,
      })
      .run();
    handle.db
      .insert(taggings)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        tagId,
        entityType: 'person',
        entityId: helena.id,
      })
      .run();
    const areaId = newId();
    handle.db
      .insert(lifeAreas)
      .values({
        id: areaId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        name: 'Casa',
        color: null,
        icon: null,
        position: 0,
      })
      .run();
    handle.db.update(people).set({ lifeAreaId: areaId }).where(eq(people.id, helena.id)).run();

    for (const query of [
      { photos: false, circleId },
      { photos: false, tagId },
      { photos: false, areaId },
    ]) {
      const parsed = parseVCard((await imports.exportVCard(ctx, query)).content);
      expect(parsed.cards.map((item) => item.name)).toEqual(['Helena Prado']);
    }

    await expect(
      imports.exportVCard(ctx, { photos: false, circleId: newId() }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('recusa exportar mais de 1 000 pessoas (409)', async () => {
    const now = env.clock.now();
    handle.db
      .insert(people)
      .values(
        Array.from({ length: LIMITS.peopleExportPeople + 1 }, (_, index) => ({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          name: `Pessoa ${String(index)}`,
          nameKey: personNameKey(`Pessoa ${String(index)}`),
          remindDaysBefore: 3,
          revision: 1,
        })),
      )
      .run();
    await expect(imports.exportVCard(ctx, { photos: false })).rejects.toBeInstanceOf(ConflictError);
  });

  it('escapa quebra de linha no nome e não cria propriedade nova', async () => {
    const id = seedPerson({ name: 'Helena\r\nEMAIL:injetado@exemplo.com' });
    const exported = await imports.exportVCard(ctx, { photos: false });
    const parsed = parseVCard(exported.content);
    expect(parsed.cards).toHaveLength(1);
    expect(parsed.cards[0]?.emails).toHaveLength(0);
    expect(handle.db.select().from(people).where(eq(people.id, id)).get()?.name).toBe(
      'Helena\r\nEMAIL:injetado@exemplo.com',
    );
  });
});

describe('desempenho', () => {
  it('faz a prévia de 1 000 contatos bem abaixo da meta de 3 s', () => {
    const now = env.clock.now();
    const existing = Array.from({ length: LIMITS.people }, (_, index) => ({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      name: `Existente ${String(index)}`,
      nameKey: personNameKey(`Existente ${String(index)}`),
      remindDaysBefore: 3,
      revision: 1,
    }));
    for (let index = 0; index < existing.length; index += 500) {
      handle.db
        .insert(people)
        .values(existing.slice(index, index + 500))
        .run();
    }
    const cards = Array.from({ length: 1_000 }, (_, index) =>
      card([
        `FN:Pessoa ${String(index)}`,
        `NICKNAME:P${String(index)}`,
        `EMAIL;TYPE=work:pessoa${String(index)}@exemplo.com`,
        `TEL;TYPE=cell:+55 11 9${String(index).padStart(8, '0')}`,
        'BDAY:1992-11-12',
      ]),
    );
    const started = performance.now();
    const result = preview(fileOf(...cards));
    const elapsed = performance.now() - started;

    expect(result.totalCards).toBe(1_000);
    expect(result.duplicateCount).toBe(0);
    expect(result.errorCount).toBe(0);
    expect(elapsed).toBeLessThan(3_000);
    expect(peopleRows()).toHaveLength(LIMITS.people);
  });
});
