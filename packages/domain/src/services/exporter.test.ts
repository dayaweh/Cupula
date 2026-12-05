import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import type { EditorDoc } from '@cupula/contracts';
import { dumpTable, newId, taskFocus, weeklyReviews } from '@cupula/db';
import { DEFAULT_TIME_ZONE, addDays, formatDay, zonedDateTimeToInstant } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import {
  cleanup,
  newVault,
  openVault,
  PASSWORD,
  rawHandle,
  tempDir,
  TEST_KDF,
} from '../test-helpers.ts';
import type { OpenVault, TestClock } from '../test-helpers.ts';
import { importExport } from '../cli.ts';
import { FILES_DIR } from '../paths.ts';
import { EXPORT_DATA_FILE, exportDataSchema } from './exporter.ts';

let env: OpenVault | undefined;

afterEach(() => {
  cleanup();
  env = undefined;
});

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body) >>> 0, 0);
  return Buffer.concat([length, body, checksum]);
}

function png(width: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(width, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc(width * (1 + width * 3));
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function mentionDoc(personId: string, name: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: newId() },
        content: [
          { type: 'text', text: 'almocei com ' },
          { type: 'personMention', attrs: { personId, name } },
        ],
      },
    ],
  };
}

interface PeopleFixture {
  readonly helenaId: string;
  readonly photoFileId: string;
  readonly noteId: string;
  readonly taskId: string;
  readonly eventId: string;
  readonly batchId: string;
}

async function populatePeople(target: OpenVault): Promise<PeopleFixture> {
  const ctx = target.ctx;
  const { services } = target.vault;
  const tz = DEFAULT_TIME_ZONE;
  const today = formatDay(target.clock.now(), tz);

  const area = services.lifeAreas.list(ctx).items[0];
  if (area === undefined) {
    throw new Error('faltou a área da vida padrão');
  }
  const friendTag = services.tags.create(ctx, { name: 'Amiga' });
  const craftTag = services.tags.create(ctx, { name: 'Cerâmica' });
  const family = services.circles.list(ctx).items[0];
  if (family === undefined) {
    throw new Error('faltou o círculo padrão');
  }
  const neighborhood = services.circles.create(ctx, { name: 'Vizinhança', palette: 'teal' });
  const note = services.pages.create(ctx, { title: 'Helena' });

  const helena = services.people.create(ctx, {
    name: 'Helena Prado',
    nickname: 'Hel',
    company: 'Ateliê Prado',
    role: 'Ceramista',
    metWhere: 'Feira da praça',
    birthday: { month: 11, day: 12, year: 1992 },
    emails: [
      { label: 'Pessoal', address: 'helena@exemplo.test' },
      { label: 'Trabalho', address: 'helena@atelie.test' },
    ],
    phones: [
      { label: 'Celular', number: '+55 11 98765-4321' },
      { label: 'Casa', number: '(11) 3456-7890' },
    ],
    links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
    dates: [{ label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true }],
    circleIds: [family.id, neighborhood.id],
    tagIds: [friendTag.id, craftTag.id],
    lifeAreaId: area.id,
    pageId: note.id,
    remindDaysBefore: 5,
  });
  services.people.setCadence(ctx, helena.id, 30, helena.revision);
  const withCadence = services.people.get(ctx, helena.id);
  const withPhoto = await services.people.setPhoto(
    ctx,
    helena.id,
    png(512),
    'helena.png',
    withCadence.revision,
  );
  services.people.addInteraction(ctx, helena.id, {
    kind: 'call',
    occurredOn: addDays(today, -3),
    summary: 'Ligação rápida',
  });
  services.people.addInteraction(ctx, helena.id, {
    kind: 'meeting',
    occurredOn: addDays(today, -10),
    summary: 'Café na padaria',
  });
  services.pages.saveContent(ctx, note.id, {
    baseRevision: 1,
    doc: mentionDoc(helena.id, 'Helena Prado'),
  });

  const task = services.tasks.create(ctx, {
    title: 'Combinar o almoço',
    dueDate: addDays(today, 2),
    personIds: [helena.id],
  });
  const calendarId = services.calendars.ensureDefault(ctx).id;
  const startAt = zonedDateTimeToInstant(addDays(today, -1), '12:00', tz);
  const event = services.events.create(ctx, {
    calendarId,
    title: 'Almoço com Helena',
    allDay: false,
    startAt,
    endAt: startAt + 3_600_000,
    timeZone: tz,
    personIds: [helena.id],
  });

  const vcard = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Tomás Lima',
    'NICKNAME:Tom',
    'TEL;TYPE=CELL:+55 11 91234-5678',
    'EMAIL;TYPE=HOME:tomas@exemplo.test',
    'END:VCARD',
    '',
  ].join('\r\n');
  const importCtx = { ...ctx, sessionId: 'sessao-teste' };
  const preview = services.personImport.preview(importCtx, {
    bytes: Buffer.from(vcard, 'utf8'),
    fileName: 'contatos.vcf',
  });
  const batch = await services.personImport.commit(importCtx, {
    previewToken: preview.previewToken,
    rows: preview.rows.map((row) => ({ line: row.line, include: true })),
  });

  return {
    helenaId: helena.id,
    photoFileId: withPhoto.photoFileId ?? '',
    noteId: note.id,
    taskId: task.id,
    eventId: event.id,
    batchId: batch.id,
  };
}

interface TravelFixture {
  readonly tripId: string;
  readonly reservationId: string;
  readonly expenseId: string;
  readonly photoFileId: string;
  readonly placeId: string;
  readonly personId: string;
}

async function populateTravel(target: OpenVault): Promise<TravelFixture> {
  const ctx = target.ctx;
  const {
    financeAccounts,
    tags,
    travelTrips,
    travelItinerary,
    travelReservations,
    travelChecklists,
    travelPhotos,
    travelPlaces,
    travelCompanions,
    people,
  } = target.vault.services;
  const tz = DEFAULT_TIME_ZONE;
  const today = formatDay(target.clock.now(), tz);

  const account = financeAccounts.create(ctx, {
    name: 'Conta da viagem',
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: today,
  });
  const tag = tags.create(ctx, { name: 'Europa' });
  const trip = travelTrips.create(ctx, {
    name: 'Lisboa e Porto 2027',
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    timeZone: 'Europe/Lisbon',
    tagIds: [tag.id],
    defaultAccountId: account.id,
    stops: [
      { city: 'Lisboa', country: 'Portugal', startDay: '2027-03-03', endDay: '2027-03-06' },
      { city: 'Porto', country: 'Portugal', startDay: '2027-03-06', endDay: '2027-03-09' },
    ],
  });

  travelItinerary.create(ctx, trip.id, { day: '2027-03-04', title: 'Alfama' });

  const startAt = zonedDateTimeToInstant('2027-03-03', '22:40', 'Europe/Lisbon');
  const reservation = travelReservations.create(ctx, trip.id, {
    type: 'flight',
    title: 'Voo para Lisboa',
    startAt,
    endAt: startAt + 2 * 60 * 60_000,
    timeZone: 'Europe/Lisbon',
    place: 'Lisboa',
    confirmationCode: 'ABC123',
    airline: 'TAP',
    flightNumber: 'TP123',
    origin: 'GRU',
    destination: 'LIS',
    status: 'confirmed',
    amountMinor: 42_000,
    currency: 'BRL',
  });
  const paid = await travelReservations.setPaid(ctx, trip.id, reservation.id, true, 1);
  const expenseId = paid.paidExpenseId ?? '';
  if (expenseId === '') {
    throw new Error('faltou o gasto da reserva');
  }

  const photo = await travelPhotos.upload(ctx, trip.id, png(8), 'praça.png');
  const bag = travelChecklists.list(ctx, trip.id).items.find((item) => item.name === 'Mala');
  const firstItem = bag?.items[0];
  if (bag === undefined || firstItem === undefined) {
    throw new Error('faltou a checklist Mala');
  }
  travelChecklists.updateItem(ctx, trip.id, bag.id, firstItem.id, firstItem.revision, {
    checked: true,
  });

  const place = travelPlaces.create(ctx, {
    name: 'Sintra',
    city: 'Sintra',
    country: 'Portugal',
    countryCode: 'PT',
    lat: 38.8029,
    lon: -9.3817,
    kind: 'visited',
    visitedDay: '2027-03-05',
    tripId: trip.id,
  });
  const helena = people.create(ctx, { name: 'Helena Prado' });
  travelCompanions.add(ctx, trip.id, helena.id);

  return {
    tripId: trip.id,
    reservationId: reservation.id,
    expenseId,
    photoFileId: photo.fileId,
    placeId: place.id,
    personId: helena.id,
  };
}

describe('exportação das tabelas de projeto (fase 6, I10)', () => {
  it('leva cúpulas, status, projetos, marcos e áreas por membro', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { cupolas, lifeAreas, projects, exporter } = env.vault.services;

    const cupola = cupolas.create(ctx, { name: 'Casa' });
    const area = lifeAreas.create(ctx, { name: 'Reforma' });
    const project = projects.create(ctx, {
      cupolaId: cupola.id,
      name: 'Reforma da cozinha',
      description: 'Trocar o piso e a bancada',
      palette: 'amber',
      dueDay: '2027-03-20',
      lifeAreaId: area.id,
    });
    const milestone = projects.addMilestone(ctx, project.id, {
      title: 'Demolição',
      day: '2027-02-05',
    });

    const exported = await exporter.exportAll(ctx);
    const data = exportDataSchema.parse(
      JSON.parse(readFileSync(path.join(exported.path, EXPORT_DATA_FILE), 'utf8')),
    );

    const ids = (table: string): (string | number | null)[] =>
      (data.tables[table] ?? []).map((row) => row['id'] ?? null);
    expect(ids('cupolas')).toContain(cupola.id);
    expect(
      data.tables['cupola_members']?.some(
        (row) => row['cupola_id'] === cupola.id && row['role'] === 'owner',
      ),
    ).toBe(true);
    expect(
      (data.tables['project_statuses'] ?? []).filter((row) => row['cupola_id'] === cupola.id),
    ).toHaveLength(6);
    expect(ids('projects')).toContain(project.id);
    expect(ids('project_milestones')).toContain(milestone.id);
    expect(data.tables['project_member_areas']).toEqual([
      expect.objectContaining({ project_id: project.id, life_area_id: area.id }),
    ]);
    expect(data.tables['projects']?.[0]).toMatchObject({
      name: 'Reforma da cozinha',
      remind_enabled: 1,
      closed_at: null,
    });
  });
});

describe('importação valida as 11 tabelas de Pessoas (fase 7, B7 e I11)', () => {
  it('recusa linha fora do contrato nas onze tabelas sem restaurar pela metade', async () => {
    env = await openVault();
    await populatePeople(env);
    const exported = await env.vault.services.exporter.exportAll(env.ctx);
    env.vault.close();
    const dataPath = path.join(exported.path, EXPORT_DATA_FILE);
    const original = readFileSync(dataPath, 'utf8');

    const OTHER_USER = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6a';
    const OTHER_FILE = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6b';
    const UNKNOWN = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e99';
    type Row = Record<string, string | number | null>;
    type Tables = Record<string, Row[]>;

    const first = (tables: Tables, table: string): Row => {
      const row = tables[table]?.[0];
      if (row === undefined) {
        throw new Error(`faltou a linha de ${table}`);
      }
      return row;
    };

    const cases: readonly { readonly name: string; readonly mutate: (tables: Tables) => void }[] = [
      {
        name: 'pessoa com dia inexistente no aniversário',
        mutate: (tables) => {
          const row = first(tables, 'people');
          row['birth_month'] = 2;
          row['birth_day'] = 30;
        },
      },
      {
        name: 'pessoa com revisão zero',
        mutate: (tables) => {
          first(tables, 'people')['revision'] = 0;
        },
      },
      {
        name: 'pessoa com foto de outro dono',
        mutate: (tables) => {
          tables['users'] = [
            ...(tables['users'] ?? []),
            {
              id: OTHER_USER,
              created_at: 1,
              updated_at: 1,
              deleted_at: null,
              display_name: 'Outra pessoa',
              locale: 'pt-BR',
              timezone: 'UTC',
            },
          ];
          tables['files'] = [
            ...(tables['files'] ?? []),
            {
              id: OTHER_FILE,
              user_id: OTHER_USER,
              created_at: 1,
              updated_at: 1,
              deleted_at: null,
              storage_key: OTHER_FILE,
              sha256: 'e'.repeat(64),
              mime: 'image/png',
              size: 1,
              original_name: 'alheia.png',
              extracted_text: null,
              width: 512,
              height: 512,
            },
          ];
          first(tables, 'people')['photo_file_id'] = OTHER_FILE;
        },
      },
      {
        name: 'círculo com paleta fora das oito',
        mutate: (tables) => {
          first(tables, 'circles')['palette'] = 'roxo';
        },
      },
      {
        name: 'pessoa em círculo inexistente',
        mutate: (tables) => {
          first(tables, 'person_circles')['circle_id'] = UNKNOWN;
        },
      },
      {
        name: 'interação com tipo fora da lista',
        mutate: (tables) => {
          first(tables, 'person_interactions')['kind'] = 'fax';
        },
      },
      {
        name: 'data única sem ano',
        mutate: (tables) => {
          const row = first(tables, 'person_dates');
          row['yearly'] = 0;
          row['year'] = null;
        },
      },
      {
        name: 'e-mail com chave acima do teto',
        mutate: (tables) => {
          first(tables, 'person_emails')['address_key'] = 'x'.repeat(255);
        },
      },
      {
        name: 'telefone com menos de oito dígitos',
        mutate: (tables) => {
          first(tables, 'person_phones')['number_key'] = '1234567';
        },
      },
      {
        name: 'rede fora de http ou https',
        mutate: (tables) => {
          first(tables, 'person_links')['url'] = 'javascript:alert(1)';
        },
      },
      {
        name: 'evento inexistente em event_people',
        mutate: (tables) => {
          first(tables, 'event_people')['event_id'] = UNKNOWN;
        },
      },
      {
        name: 'tarefa inexistente em task_people',
        mutate: (tables) => {
          first(tables, 'task_people')['task_id'] = UNKNOWN;
        },
      },
      {
        name: 'lote de importação sem nome de arquivo',
        mutate: (tables) => {
          first(tables, 'person_import_batches')['file_name'] = '';
        },
      },
    ];

    for (const [index, testCase] of cases.entries()) {
      const data = JSON.parse(original) as { tables: Tables };
      testCase.mutate(data.tables);
      writeFileSync(dataPath, JSON.stringify(data));
      const base = tempDir();
      const target = path.join(base, `pessoas-hostil-${String(index)}`);
      const outcome = await importExport({
        dataDir: target,
        exportDir: exported.path,
        password: PASSWORD,
        testKdf: TEST_KDF,
      }).then(
        () => null,
        (error: unknown) => error,
      );
      expect(outcome, testCase.name).toBeInstanceOf(ValidationError);
      expect(existsSync(path.join(target, 'cupula.db')), testCase.name).toBe(false);
    }

    writeFileSync(dataPath, original);
  });
});

describe('ida e volta das tabelas de Pessoas (fase 7, I11)', () => {
  it('leva pessoa, foto, datas, interações, círculos, menção, tarefa, evento e lote, e reindexa a busca', async () => {
    env = await openVault();
    const original = env;
    const fixture = await populatePeople(original);
    const photo = await original.vault.services.files.getContent(original.ctx, fixture.photoFileId);
    const originalPeople = original.vault.services.people.get(original.ctx, fixture.helenaId);
    const exported = await original.vault.services.exporter.exportAll(original.ctx);
    original.vault.close();

    const targetDir = path.join(tempDir(), 'pessoas-importadas');
    const newPassword = 'senha do cofre de pessoas';
    const result = await importExport({
      dataDir: targetDir,
      exportDir: exported.path,
      password: newPassword,
      now: original.clock.now,
      testKdf: TEST_KDF,
    });
    expect(result.missingFiles).toBe(0);

    const pristine = await rawHandle(targetDir, newPassword);
    try {
      expect(dumpTable(pristine, 'sessions')).toEqual([]);
    } finally {
      pristine.close();
    }

    const imported = newVault(targetDir, original.clock);
    const grant = await imported.login(newPassword);
    expect(grant.userId).toBe(original.grant.userId);
    const ctx = imported.ctx(grant, 'req-importado');
    const { services } = imported;

    const helena = services.people.get(ctx, fixture.helenaId);
    expect(helena).toMatchObject({
      name: 'Helena Prado',
      nickname: 'Hel',
      company: 'Ateliê Prado',
      role: 'Ceramista',
      metWhere: 'Feira da praça',
      birthday: { month: 11, day: 12, year: 1992 },
      contactEveryDays: 30,
      photoFileId: fixture.photoFileId,
      page: { id: fixture.noteId, title: 'Helena', deletedAt: null },
      counters: { interactions: 2, mentions: 1, notes: 1, events: 1, tasks: 1 },
      cadence: { startedDay: originalPeople.cadence.startedDay, snoozedUntil: null },
      lastContactDay: originalPeople.lastContactDay,
      nextDueDay: originalPeople.nextDueDay,
      isDue: false,
    });
    expect(helena.emails.map((item) => item.address).sort()).toEqual([
      'helena@atelie.test',
      'helena@exemplo.test',
    ]);
    expect(helena.phones.map((item) => item.number).sort()).toEqual([
      '(11) 3456-7890',
      '+55 11 98765-4321',
    ]);
    expect(helena.links).toMatchObject([
      { label: 'Instagram', url: 'https://instagram.com/helena' },
    ]);
    expect(helena.dates).toMatchObject([
      { label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true },
    ]);
    expect(helena.circles.map((circle) => [circle.name, circle.palette])).toEqual([
      ['Família', 'magenta'],
      ['Vizinhança', 'teal'],
    ]);
    expect(helena.tagIds).toHaveLength(2);
    expect(helena.lifeAreaId).not.toBeNull();

    const storedPhoto = await services.files.getContent(ctx, fixture.photoFileId);
    expect(storedPhoto.mime).toBe('image/png');
    expect(storedPhoto.bytes.equals(photo.bytes)).toBe(true);

    const interactions = services.people.interactions(ctx, fixture.helenaId, { limit: 20 }).items;
    expect(interactions.map((item) => [item.derived, item.summary])).toEqual([
      [true, 'Almoço com Helena'],
      [false, 'Ligação rápida'],
      [false, 'Café na padaria'],
    ]);

    expect(services.personMentions.mentions(ctx, fixture.noteId).items).toEqual([
      {
        personId: fixture.helenaId,
        name: 'Helena Prado',
        photoFileId: fixture.photoFileId,
        deleted: false,
      },
    ]);
    expect(services.personMentions.notes(ctx, fixture.helenaId, { limit: 10 }).items).toMatchObject(
      [{ pageId: fixture.noteId, title: 'Helena' }],
    );

    expect(services.tasks.get(ctx, fixture.taskId).people).toMatchObject([
      { id: fixture.helenaId },
    ]);
    expect(services.events.get(ctx, fixture.eventId).people).toMatchObject([
      { id: fixture.helenaId },
    ]);

    const importedCircles = services.circles.list(ctx).items;
    expect(importedCircles.map((circle) => circle.name)).toEqual([
      'Família',
      'Amigos',
      'Trabalho',
      'Conhecidos',
      'Vizinhança',
    ]);
    expect(importedCircles.find((circle) => circle.name === 'Vizinhança')).toMatchObject({
      personCount: 1,
    });

    const tomas = services.people.list(ctx, { q: 'Tomás', sort: 'name', limit: 10 }).items;
    expect(tomas).toMatchObject([{ name: 'Tomás Lima' }]);
    const tomasId = tomas[0]?.id ?? '';
    expect(services.people.get(ctx, tomasId).importBatchId).toBe(fixture.batchId);

    expect(services.search.query(ctx, { q: 'helena', limit: 10 }).items).toContainEqual(
      expect.objectContaining({
        entityType: 'person',
        entityId: fixture.helenaId,
        title: 'Helena Prado',
      }),
    );
    expect(services.search.query(ctx, { q: '5511987654321', limit: 10 }).items).toContainEqual(
      expect.objectContaining({ entityType: 'person', entityId: fixture.helenaId }),
    );
  });

  it('exportação anterior à fase 7, sem círculos, semeia os quatro uma vez', async () => {
    env = await openVault();
    const original = env;
    await populatePeople(original);
    const exported = await original.vault.services.exporter.exportAll(original.ctx);
    original.vault.close();

    const dataPath = path.join(exported.path, EXPORT_DATA_FILE);
    const data = JSON.parse(readFileSync(dataPath, 'utf8')) as {
      tables: Record<string, unknown[]>;
    };
    const legacy = new Set([
      'people',
      'circles',
      'person_circles',
      'person_interactions',
      'person_dates',
      'person_emails',
      'person_phones',
      'person_links',
      'event_people',
      'task_people',
      'person_import_batches',
    ]);
    data.tables = Object.fromEntries(
      Object.entries(data.tables).filter(([table]) => !legacy.has(table)),
    );
    writeFileSync(dataPath, JSON.stringify(data));

    const targetDir = path.join(tempDir(), 'cofre-anterior-a-pessoas');
    await importExport({
      dataDir: targetDir,
      exportDir: exported.path,
      password: PASSWORD,
      now: original.clock.now,
      testKdf: TEST_KDF,
    });

    const imported = newVault(targetDir, original.clock);
    const grant = await imported.login(PASSWORD);
    const ctx = imported.ctx(grant, 'req-legado');
    expect(imported.services.circles.list(ctx).items.map((circle) => circle.name)).toEqual([
      'Família',
      'Amigos',
      'Trabalho',
      'Conhecidos',
    ]);
    expect(imported.services.people.list(ctx, { sort: 'name', limit: 10 }).items).toEqual([]);

    imported.close();
    const secondDir = path.join(tempDir(), 'cofre-anterior-a-pessoas-2');
    await importExport({
      dataDir: secondDir,
      exportDir: exported.path,
      password: PASSWORD,
      now: original.clock.now,
      testKdf: TEST_KDF,
    });
    const second = newVault(secondDir, original.clock);
    const secondGrant = await second.login(PASSWORD);
    expect(
      second.services.circles.list(second.ctx(secondGrant, 'req-legado-2')).items,
    ).toHaveLength(4);
  });
});

describe('importação valida as 14 tabelas de Viagens (fase 8, 3.3)', () => {
  it('recusa linha fora do contrato nas tabelas de Viagens sem restaurar pela metade', async () => {
    env = await openVault();
    await populateTravel(env);
    const exported = await env.vault.services.exporter.exportAll(env.ctx);
    env.vault.close();
    const dataPath = path.join(exported.path, EXPORT_DATA_FILE);
    let original = readFileSync(dataPath, 'utf8');

    type Row = Record<string, string | number | null>;
    type Tables = Record<string, Row[]>;

    const seeded = JSON.parse(original) as { tables: Tables };
    if ((seeded.tables['travel_rates'] ?? []).length === 0) {
      const now = env.clock.now();
      seeded.tables['travel_rates'] = [
        {
          id: '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e70',
          user_id: env.grant.userId,
          created_at: now,
          updated_at: now,
          deleted_at: null,
          currency: 'EUR',
          day: '2027-03-01',
          rate_scaled: 612_000_000,
          source: 'manual',
          fetched_at: now,
        },
      ];
      original = JSON.stringify(seeded);
    }

    const first = (tables: Tables, table: string): Row => {
      const row = tables[table]?.[0];
      if (row === undefined) {
        throw new Error(`faltou a linha de ${table}`);
      }
      return row;
    };

    const cases: readonly { readonly name: string; readonly mutate: (tables: Tables) => void }[] = [
      {
        name: 'viagem com status derivado gravado',
        mutate: (tables) => {
          first(tables, 'travel_trips')['status'] = 'booked';
        },
      },
      {
        name: 'viagem com data invertida',
        mutate: (tables) => {
          const row = first(tables, 'travel_trips');
          row['start_day'] = '2027-03-09';
          row['end_day'] = '2027-03-03';
        },
      },
      {
        name: 'parada com fim antes do início',
        mutate: (tables) => {
          const row = first(tables, 'travel_stops');
          row['end_day'] = '2027-03-01';
        },
      },
      {
        name: 'parada com latitude fora da faixa',
        mutate: (tables) => {
          first(tables, 'travel_stops')['lat_e6'] = 91_000_000;
        },
      },
      {
        name: 'item de roteiro com dia inexistente',
        mutate: (tables) => {
          first(tables, 'travel_itinerary_items')['day'] = '2027-02-30';
        },
      },
      {
        name: 'reserva com tipo fora da lista',
        mutate: (tables) => {
          first(tables, 'travel_reservations')['type'] = 'boat';
        },
      },
      {
        name: 'reserva com fim antes do início',
        mutate: (tables) => {
          const row = first(tables, 'travel_reservations');
          row['end_at'] = row['start_at'] ?? null;
        },
      },
      {
        name: 'reserva com moeda fora da lista',
        mutate: (tables) => {
          first(tables, 'travel_reservations')['currency'] = 'XYZ';
        },
      },
      {
        name: 'gasto com taxa zero',
        mutate: (tables) => {
          first(tables, 'travel_expenses')['rate_scaled'] = 0;
        },
      },
      {
        name: 'gasto com categoria fora da lista',
        mutate: (tables) => {
          first(tables, 'travel_expenses')['category'] = 'pets';
        },
      },
      {
        name: 'orçamento com categoria fora da lista',
        mutate: (tables) => {
          first(tables, 'travel_budgets')['category'] = 'pets';
        },
      },
      {
        name: 'cotação com dia inexistente',
        mutate: (tables) => {
          first(tables, 'travel_rates')['day'] = '2027-13-01';
        },
      },
      {
        name: 'checklist com nome vazio',
        mutate: (tables) => {
          first(tables, 'travel_checklists')['name'] = '';
        },
      },
      {
        name: 'item de checklist com marcação fora de 0 e 1',
        mutate: (tables) => {
          first(tables, 'travel_checklist_items')['checked'] = 2;
        },
      },
      {
        name: 'foto com posição negativa',
        mutate: (tables) => {
          first(tables, 'travel_photos')['position'] = -1;
        },
      },
      {
        name: 'lugar visitado sem o dia',
        mutate: (tables) => {
          first(tables, 'travel_places')['visited_day'] = null;
        },
      },
      {
        name: 'lugar com país fora da lista',
        mutate: (tables) => {
          first(tables, 'travel_places')['country_code'] = 'XX';
        },
      },
      {
        name: 'companheiro com revisão zero',
        mutate: (tables) => {
          first(tables, 'travel_companions')['revision'] = 0;
        },
      },
      {
        name: 'lançamento com vínculo de gasto inválido',
        mutate: (tables) => {
          first(tables, 'finance_transactions')['travel_expense_id'] = 'nao-e-um-id';
        },
      },
    ];

    for (const [index, testCase] of cases.entries()) {
      const data = JSON.parse(original) as { tables: Tables };
      testCase.mutate(data.tables);
      writeFileSync(dataPath, JSON.stringify(data));
      const base = tempDir();
      const target = path.join(base, `viagens-hostil-${String(index)}`);
      const outcome = await importExport({
        dataDir: target,
        exportDir: exported.path,
        password: PASSWORD,
        testKdf: TEST_KDF,
      }).then(
        () => null,
        (error: unknown) => error,
      );
      expect(outcome, testCase.name).toBeInstanceOf(ValidationError);
      expect(existsSync(path.join(target, 'cupula.db')), testCase.name).toBe(false);
    }

    writeFileSync(dataPath, original);
  });
});

describe('ida e volta das tabelas de Viagens (fase 8, I13)', () => {
  it('leva viagem, paradas, reserva paga, gasto, lançamento, checklist, foto, lugar e companheiro, recalcula contadores e reindexa a busca', async () => {
    env = await openVault();
    const original = env;
    const fixture = await populateTravel(original);
    const photo = await original.vault.services.files.getContent(original.ctx, fixture.photoFileId);
    const exported = await original.vault.services.exporter.exportAll(original.ctx);
    original.vault.close();

    const dataPath = path.join(exported.path, EXPORT_DATA_FILE);
    const data = JSON.parse(readFileSync(dataPath, 'utf8')) as {
      tables: Record<string, Record<string, string | number | null>[]>;
    };
    const bagRow = data.tables['travel_checklists']?.find((row) => row['name'] === 'Mala');
    if (bagRow === undefined) {
      throw new Error('faltou a checklist Mala na exportação');
    }
    bagRow['checked_count'] = 9;
    bagRow['item_count'] = 9;
    writeFileSync(dataPath, JSON.stringify(data));

    const targetDir = path.join(tempDir(), 'viagens-importadas');
    const newPassword = 'senha do cofre de viagens';
    const result = await importExport({
      dataDir: targetDir,
      exportDir: exported.path,
      password: newPassword,
      now: original.clock.now,
      testKdf: TEST_KDF,
    });
    expect(result.missingFiles).toBe(0);

    const imported = newVault(targetDir, original.clock);
    const grant = await imported.login(newPassword);
    const ctx = imported.ctx(grant, 'req-importado');
    const { services } = imported;

    const trip = services.travelTrips.get(ctx, fixture.tripId);
    expect(trip).toMatchObject({
      name: 'Lisboa e Porto 2027',
      status: 'booked',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      coverFileId: fixture.photoFileId,
    });
    expect(trip.stops.map((stop) => stop.city)).toEqual(['Lisboa', 'Porto']);
    expect(trip.tagIds).toHaveLength(1);

    const checklists = services.travelChecklists.list(ctx, fixture.tripId).items;
    expect(checklists.find((item) => item.name === 'Mala')).toMatchObject({
      checkedCount: 1,
      itemCount: 5,
    });

    const reservation = services.travelReservations.get(ctx, fixture.tripId, fixture.reservationId);
    expect(reservation).toMatchObject({
      confirmationCode: 'ABC123',
      status: 'confirmed',
      paid: true,
      amountMinor: 42_000,
      paidExpenseId: fixture.expenseId,
    });

    const expenses = services.travelMoney.listExpenses(ctx, fixture.tripId, { limit: 20 }).items;
    expect(expenses.map((item) => [item.id, item.brlCents, item.description])).toEqual([
      [fixture.expenseId, 42_000, 'Voo para Lisboa'],
    ]);
    const transactions = services.financeTransactions.list(ctx, {
      from: '2027-01-01',
      to: '2027-12-31',
      limit: 50,
      travel: true,
    }).items;
    const badge = transactions.find((item) => item.travel !== null)?.travel;
    expect(badge).toMatchObject({
      tripId: fixture.tripId,
      tripName: 'Lisboa e Porto 2027',
    });

    const storedPhoto = await services.files.getContent(ctx, fixture.photoFileId);
    expect(storedPhoto.mime).toBe('image/png');
    expect(storedPhoto.bytes.equals(photo.bytes)).toBe(true);

    expect(services.travelPlaces.visited(ctx).items.map((item) => item.name)).toContain('Sintra');
    expect(
      services.travelCompanions.list(ctx, fixture.tripId).items.map((item) => item.personId),
    ).toEqual([fixture.personId]);

    expect(services.search.query(ctx, { q: 'Lisboa', limit: 10 }).items).toContainEqual(
      expect.objectContaining({ entityType: 'travel_trip', entityId: fixture.tripId }),
    );
    expect(services.search.query(ctx, { q: 'ABC123', limit: 10 }).items).toContainEqual(
      expect.objectContaining({
        entityType: 'travel_reservation',
        entityId: fixture.reservationId,
      }),
    );
    expect(services.search.query(ctx, { q: 'Sintra', limit: 10 }).items).toContainEqual(
      expect.objectContaining({ entityType: 'travel_place', entityId: fixture.placeId }),
    );
  });

  it('exportação anterior à fase 8, sem modelos, semeia os dois uma vez', async () => {
    env = await openVault();
    const original = env;
    const exported = await original.vault.services.exporter.exportAll(original.ctx);
    original.vault.close();

    const dataPath = path.join(exported.path, EXPORT_DATA_FILE);
    const data = JSON.parse(readFileSync(dataPath, 'utf8')) as {
      tables: Record<string, unknown[]>;
    };
    const travelTables = new Set([
      'travel_trips',
      'travel_stops',
      'travel_itinerary_items',
      'travel_reservations',
      'travel_expenses',
      'travel_budgets',
      'travel_rates',
      'travel_checklist_templates',
      'travel_checklist_template_items',
      'travel_checklists',
      'travel_checklist_items',
      'travel_photos',
      'travel_places',
      'travel_companions',
    ]);
    data.tables = Object.fromEntries(
      Object.entries(data.tables).filter(([table]) => !travelTables.has(table)),
    );
    writeFileSync(dataPath, JSON.stringify(data));

    for (const suffix of ['a', 'b'] as const) {
      const targetDir = path.join(tempDir(), `cofre-anterior-a-viagens-${suffix}`);
      await importExport({
        dataDir: targetDir,
        exportDir: exported.path,
        password: PASSWORD,
        now: original.clock.now,
        testKdf: TEST_KDF,
      });
      const handle = await rawHandle(targetDir, PASSWORD);
      try {
        expect(dumpTable(handle, 'travel_checklist_templates')).toHaveLength(2);
        expect(dumpTable(handle, 'travel_checklist_template_items')).toHaveLength(9);
      } finally {
        handle.close();
      }
    }
  });
});

interface DreamExportFixture {
  readonly dreamId: string;
  readonly boardId: string;
  readonly itemId: string;
  readonly goalId: string;
  readonly imageFileId: string;
}

async function populateDreams(target: OpenVault): Promise<DreamExportFixture> {
  const ctx = target.ctx;
  const { services } = target.vault;
  const goal = services.goals.create(ctx, { title: 'Juntar a entrada', kind: 'boolean' });
  const pair = await services.dreamImages.upload(
    ctx,
    { cupolaId: null },
    png(24),
    png(12),
    'upload',
  );
  const dream = services.dreams.create(ctx, {
    title: 'Casa de pedra',
    phrase: 'Acordar com o mar ao fundo',
    horizon: { kind: 'year', year: 2027 },
    image: { ...pair, source: 'upload' },
  });
  const board = services.dreamBoards.ensureMain(ctx);
  const item = services.dreamBoards.addItem(ctx, board.id, { kind: 'dream', dreamId: dream.id });
  services.dreamLinks.link(ctx, dream.id, { targetType: 'goal', targetId: goal.id });
  return {
    dreamId: dream.id,
    boardId: board.id,
    itemId: item.id,
    goalId: goal.id,
    imageFileId: pair.fileId,
  };
}

interface MutatedExport {
  readonly path: string;
  readonly clock: TestClock;
}

interface TodayFixture {
  readonly day: string;
  readonly journalPageId: string;
  readonly motherId: string;
  readonly reviewPageId: string;
  readonly cupolaId: string;
}

async function populateToday(target: OpenVault): Promise<TodayFixture> {
  const ctx = target.ctx;
  const { services } = target.vault;
  const now = target.clock.now();
  const day = formatDay(now, DEFAULT_TIME_ZONE);
  const opened = services.journal.open(ctx, day);
  services.journal.update(ctx, day, { mood: 4, starred: true, highlight: 'Dia de sol' });
  const mother = services.specialPages.ensure(ctx, 'journal');
  const reviewPage = services.pages.create(ctx, { title: 'Revisão da semana 48' });
  const task = services.tasks.create(ctx, { title: 'Focar na mudança' });
  const cupola = services.cupolas.create(ctx, { name: 'Casa' });
  services.search.recents.add(ctx, 'farol');
  services.quotes.create(ctx, { text: 'A persistência é o caminho', author: 'Provérbio' });

  const handle = await rawHandle(target.dataDir);
  try {
    handle.db
      .insert(weeklyReviews)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        weekStart: '2027-01-11',
        status: 'done',
        pageId: reviewPage.id,
        completedAt: now,
      })
      .run();
    handle.db
      .insert(taskFocus)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        taskId: task.id,
        weekStart: '2027-01-11',
      })
      .run();
  } finally {
    handle.close();
  }

  return {
    day,
    journalPageId: opened.pageId,
    motherId: mother.pageId,
    reviewPageId: reviewPage.id,
    cupolaId: cupola.id,
  };
}

async function exportTodayMutated(
  mutate: (data: { tables: Record<string, unknown[]> }, fixture: TodayFixture) => void,
) {
  const original = await openVault();
  env = original;
  const fixture = await populateToday(original);
  const exported = await original.vault.services.exporter.exportAll(original.ctx);
  original.vault.close();
  const dataPath = path.join(exported.path, EXPORT_DATA_FILE);
  const data = JSON.parse(readFileSync(dataPath, 'utf8')) as {
    tables: Record<string, unknown[]>;
  };
  mutate(data, fixture);
  writeFileSync(dataPath, JSON.stringify(data));
  return { target: { path: exported.path, clock: original.clock }, fixture };
}

function rowById(rows: readonly unknown[] | undefined, id: string): Record<string, unknown> {
  const row = (rows ?? []).find((entry) => (entry as Record<string, unknown>)['id'] === id);
  if (row === undefined) {
    throw new Error(`linha ${id} ausente na exportação`);
  }
  return row as Record<string, unknown>;
}

async function exportMutated(mutate: (data: { tables: Record<string, unknown[]> }) => void) {
  const original = await openVault();
  env = original;
  const fixture = await populateDreams(original);
  const exported = await original.vault.services.exporter.exportAll(original.ctx);
  original.vault.close();
  const dataPath = path.join(exported.path, EXPORT_DATA_FILE);
  const data = JSON.parse(readFileSync(dataPath, 'utf8')) as {
    tables: Record<string, unknown[]>;
  };
  mutate(data);
  writeFileSync(dataPath, JSON.stringify(data));
  const target: MutatedExport = { path: exported.path, clock: original.clock };
  return { target, fixture };
}

describe('importação valida as quatro tabelas dos Sonhos (fase 9, B6)', () => {
  it('recusa sonho fora do contrato', async () => {
    const { target } = await exportMutated((data) => {
      const row = (data.tables['dreams'] ?? [])[0] as Record<string, unknown>;
      row['title'] = '';
    });
    await expect(
      importExport({
        dataDir: path.join(tempDir(), 'sonho-invalido'),
        exportDir: target.path,
        password: PASSWORD,
        now: target.clock.now,
        testKdf: TEST_KDF,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('recusa quadro fora do contrato', async () => {
    const { target } = await exportMutated((data) => {
      const row = (data.tables['dream_boards'] ?? [])[0] as Record<string, unknown>;
      row['name'] = 'a'.repeat(81);
    });
    await expect(
      importExport({
        dataDir: path.join(tempDir(), 'quadro-invalido'),
        exportDir: target.path,
        password: PASSWORD,
        now: target.clock.now,
        testKdf: TEST_KDF,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('recusa item de quadro fora do contrato', async () => {
    const { target } = await exportMutated((data) => {
      const row = (data.tables['dream_board_items'] ?? [])[0] as Record<string, unknown>;
      row['kind'] = 'nave';
    });
    await expect(
      importExport({
        dataDir: path.join(tempDir(), 'item-invalido'),
        exportDir: target.path,
        password: PASSWORD,
        now: target.clock.now,
        testKdf: TEST_KDF,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('recusa ligação fora do contrato', async () => {
    const { target } = await exportMutated((data) => {
      const row = (data.tables['dream_links'] ?? [])[0] as Record<string, unknown>;
      row['target_type'] = 'nave';
    });
    await expect(
      importExport({
        dataDir: path.join(tempDir(), 'ligacao-invalida'),
        exportDir: target.path,
        password: PASSWORD,
        now: target.clock.now,
        testKdf: TEST_KDF,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('ida e volta das tabelas dos Sonhos (fase 9, B6)', () => {
  it('leva sonho, quadro, item, ligação e imagem, e reindexa a busca', async () => {
    env = await openVault();
    const original = env;
    const fixture = await populateDreams(original);
    const image = await original.vault.services.files.getContent(original.ctx, fixture.imageFileId);
    const exported = await original.vault.services.exporter.exportAll(original.ctx);
    original.vault.close();

    const targetDir = path.join(tempDir(), 'sonhos-importados');
    const newPassword = 'senha do cofre de sonhos';
    const result = await importExport({
      dataDir: targetDir,
      exportDir: exported.path,
      password: newPassword,
      now: original.clock.now,
      testKdf: TEST_KDF,
    });
    expect(result.missingFiles).toBe(0);

    const imported = newVault(targetDir, original.clock);
    const grant = await imported.login(newPassword);
    const ctx = imported.ctx(grant, 'req-importado');
    const { services } = imported;

    const dream = services.dreams.get(ctx, fixture.dreamId);
    expect(dream).toMatchObject({
      title: 'Casa de pedra',
      phrase: 'Acordar com o mar ao fundo',
      status: 'on_the_way',
      horizon: { kind: 'year', year: 2027, day: null },
    });
    expect(dream.image).toMatchObject({ fileId: fixture.imageFileId, source: 'upload' });
    expect(dream.progress).toMatchObject([
      { targetType: 'goal', targetId: fixture.goalId, label: 'meta 0%' },
    ]);

    const board = services.dreamBoards.get(ctx, fixture.boardId);
    expect(board).toMatchObject({ name: 'Meu quadro', isMain: true });
    expect(board.items.map((item) => item.id)).toEqual([fixture.itemId]);

    const stored = await services.files.getContent(ctx, fixture.imageFileId);
    expect(stored.bytes.equals(image.bytes)).toBe(true);

    expect(services.search.query(ctx, { q: 'Casa de pedra', limit: 10 }).items).toContainEqual(
      expect.objectContaining({ entityType: 'dream', entityId: fixture.dreamId }),
    );
    expect(services.search.query(ctx, { q: 'Meu quadro', limit: 10 }).items).toContainEqual(
      expect.objectContaining({ entityType: 'dream_board', entityId: fixture.boardId }),
    );
  });

  it('descarta a ligação órfã e avisa na importação', async () => {
    const { target, fixture } = await exportMutated((data) => {
      data.tables['goals'] = [];
    });
    const warnings: { message: string; fields?: Record<string, string | number | boolean> }[] = [];
    const targetDir = path.join(tempDir(), 'sonhos-com-orfa');
    const result = await importExport({
      dataDir: targetDir,
      exportDir: target.path,
      password: PASSWORD,
      now: target.clock.now,
      testKdf: TEST_KDF,
      logger: {
        info: () => undefined,
        warn: (message, fields) => {
          warnings.push({ message, ...(fields === undefined ? {} : { fields }) });
        },
        error: () => undefined,
      },
    });
    expect(result.missingFiles).toBe(0);
    expect(warnings.some((entry) => entry.fields?.['droppedLinks'] === 1)).toBe(true);

    const imported = newVault(targetDir, target.clock);
    const grant = await imported.login(PASSWORD);
    const ctx = imported.ctx(grant, 'req-importado');
    expect(imported.services.dreams.get(ctx, fixture.dreamId).progress).toEqual([]);
  });

  it('exportação anterior à fase 9 importa sem quadro', async () => {
    env = await openVault();
    const original = env;
    const exported = await original.vault.services.exporter.exportAll(original.ctx);
    original.vault.close();

    const dataPath = path.join(exported.path, EXPORT_DATA_FILE);
    const data = JSON.parse(readFileSync(dataPath, 'utf8')) as {
      tables: Record<string, unknown[]>;
    };
    const dreamTables = new Set(['dreams', 'dream_boards', 'dream_board_items', 'dream_links']);
    data.tables = Object.fromEntries(
      Object.entries(data.tables).filter(([table]) => !dreamTables.has(table)),
    );
    writeFileSync(dataPath, JSON.stringify(data));

    const targetDir = path.join(tempDir(), 'cofre-anterior-a-sonhos');
    await importExport({
      dataDir: targetDir,
      exportDir: exported.path,
      password: PASSWORD,
      now: original.clock.now,
      testKdf: TEST_KDF,
    });
    const imported = newVault(targetDir, original.clock);
    const grant = await imported.login(PASSWORD);
    const ctx = imported.ctx(grant, 'req-importado');
    expect(imported.services.dreams.today(ctx)).toBeNull();
    expect(imported.services.dreams.list(ctx, { limit: 10 }).items).toEqual([]);
  });
});

describe('ida e volta das tabelas da fase 10 (B5)', () => {
  it('leva o diário, a revisão, o foco, a página-mãe, as recentes e as frases', async () => {
    env = await openVault();
    const original = env;
    const fixture = await populateToday(original);
    const exported = await original.vault.services.exporter.exportAll(original.ctx);
    original.vault.close();

    const targetDir = path.join(tempDir(), 'hoje-importado');
    const result = await importExport({
      dataDir: targetDir,
      exportDir: exported.path,
      password: PASSWORD,
      now: original.clock.now,
      testKdf: TEST_KDF,
    });
    expect(result.missingFiles).toBe(0);

    const imported = newVault(targetDir, original.clock);
    const grant = await imported.login(PASSWORD);
    const ctx = imported.ctx(grant, 'req-importado');
    const { services } = imported;

    expect(services.journal.get(ctx, fixture.day)).toMatchObject({
      pageId: fixture.journalPageId,
      mood: 4,
      starred: true,
      highlight: 'Dia de sol',
    });
    expect(services.pages.get(ctx, fixture.motherId).title).toBe('Diário');
    expect(services.pages.get(ctx, fixture.reviewPageId).title).toBe('Revisão da semana 48');
    expect(services.search.recents.list(ctx).items.map((item) => item.query)).toEqual(['farol']);
    expect(services.quotes.list(ctx).items.map((quote) => quote.text)).toEqual([
      'A persistência é o caminho',
    ]);

    const handle = await rawHandle(targetDir, PASSWORD);
    try {
      expect(dumpTable(handle, 'journal_days')).toHaveLength(1);
      expect(dumpTable(handle, 'weekly_reviews')).toHaveLength(1);
      expect(dumpTable(handle, 'task_focus')).toHaveLength(1);
      expect(dumpTable(handle, 'special_pages')).toHaveLength(1);
      expect(dumpTable(handle, 'search_recents')).toHaveLength(1);
      expect(dumpTable(handle, 'quotes')).toHaveLength(1);
    } finally {
      handle.close();
    }
  });

  it('recusa nota de diário marcada em cúpula na importação', async () => {
    const { target, fixture } = await exportTodayMutated((data, fixed) => {
      const row = rowById(data.tables['pages'], fixed.journalPageId);
      row['cupola_id'] = fixed.cupolaId;
    });

    await expect(
      importExport({
        dataDir: path.join(tempDir(), 'diario-em-cupula'),
        exportDir: target.path,
        password: PASSWORD,
        now: target.clock.now,
        testKdf: TEST_KDF,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(fixture.journalPageId).not.toBe('');
  });

  it('recusa página-mãe em cúpula na importação', async () => {
    const { target } = await exportTodayMutated((data, fixed) => {
      const row = rowById(data.tables['pages'], fixed.motherId);
      row['cupola_id'] = fixed.cupolaId;
    });

    await expect(
      importExport({
        dataDir: path.join(tempDir(), 'mae-em-cupula'),
        exportDir: target.path,
        password: PASSWORD,
        now: target.clock.now,
        testKdf: TEST_KDF,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('recusa nota de revisão marcada em cúpula na importação', async () => {
    const { target } = await exportTodayMutated((data, fixed) => {
      const row = rowById(data.tables['pages'], fixed.reviewPageId);
      row['cupola_id'] = fixed.cupolaId;
    });

    await expect(
      importExport({
        dataDir: path.join(tempDir(), 'revisao-em-cupula'),
        exportDir: target.path,
        password: PASSWORD,
        now: target.clock.now,
        testKdf: TEST_KDF,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('ignora weather_cache forjado na importação', async () => {
    const { target } = await exportTodayMutated((data) => {
      const firstDay = (data.tables['journal_days'] ?? [])[0] as
        Record<string, unknown> | undefined;
      const owner = firstDay?.['user_id'];
      data.tables['weather_cache'] = [
        {
          id: newId(),
          user_id: owner,
          created_at: 1,
          updated_at: 1,
          latitude: -2355,
          longitude: -4663,
          payload_json: JSON.stringify({
            current: { temperatureC: 30, code: 0 },
            days: [{ day: '2027-01-15', code: 0, minC: 20, maxC: 31 }],
          }),
          fetched_at: 1,
        },
      ];
    });

    const targetDir = path.join(tempDir(), 'clima-forjado');
    await importExport({
      dataDir: targetDir,
      exportDir: target.path,
      password: PASSWORD,
      now: target.clock.now,
      testKdf: TEST_KDF,
    });

    const handle = await rawHandle(targetDir, PASSWORD);
    try {
      const row = handle.sqlite.prepare('SELECT count(*) AS n FROM weather_cache').get() as {
        n: number;
      };
      expect(row.n).toBe(0);
    } finally {
      handle.close();
    }
  });

  it('anula a página do diário que não veio e avisa', async () => {
    const { target, fixture } = await exportTodayMutated((data) => {
      const row = (data.tables['journal_days'] ?? [])[0] as Record<string, unknown>;
      row['page_id'] = newId();
    });
    const warnings: { message: string; fields?: Record<string, string | number | boolean> }[] = [];
    const targetDir = path.join(tempDir(), 'diario-sem-pagina');
    await importExport({
      dataDir: targetDir,
      exportDir: target.path,
      password: PASSWORD,
      now: target.clock.now,
      testKdf: TEST_KDF,
      logger: {
        info: () => undefined,
        warn: (message, fields) => {
          warnings.push({ message, ...(fields === undefined ? {} : { fields }) });
        },
        error: () => undefined,
      },
    });

    expect(warnings.some((entry) => entry.fields?.['detachedJournalDays'] === 1)).toBe(true);
    const imported = newVault(targetDir, target.clock);
    const grant = await imported.login(PASSWORD);
    const ctx = imported.ctx(grant, 'req-importado');
    expect(imported.services.journal.get(ctx, fixture.day)).toMatchObject({
      pageId: null,
      mood: 4,
    });
  });

  it('descarta o foco de tarefa que não veio e avisa', async () => {
    const { target } = await exportTodayMutated((data) => {
      const row = (data.tables['task_focus'] ?? [])[0] as Record<string, unknown>;
      row['task_id'] = newId();
    });
    const warnings: { message: string; fields?: Record<string, string | number | boolean> }[] = [];
    const targetDir = path.join(tempDir(), 'foco-sem-tarefa');
    await importExport({
      dataDir: targetDir,
      exportDir: target.path,
      password: PASSWORD,
      now: target.clock.now,
      testKdf: TEST_KDF,
      logger: {
        info: () => undefined,
        warn: (message, fields) => {
          warnings.push({ message, ...(fields === undefined ? {} : { fields }) });
        },
        error: () => undefined,
      },
    });

    expect(warnings.some((entry) => entry.fields?.['droppedTaskFocus'] === 1)).toBe(true);
    const handle = await rawHandle(targetDir, PASSWORD);
    try {
      expect(dumpTable(handle, 'task_focus')).toEqual([]);
    } finally {
      handle.close();
    }
  });
});

describe('exportação em claro protege os arquivos', () => {
  it('grava data.json e anexos sem permissão de leitura para outros usuários', async () => {
    const env = await openVault();
    const file = await env.vault.services.files.upload(env.ctx, {
      bytes: Buffer.from('anexo em claro'),
      originalName: 'anexo.txt',
    });
    const exported = await env.vault.services.exporter.exportAll(env.ctx);
    const dataPath = path.join(exported.path, EXPORT_DATA_FILE);
    const attachmentPath = path.join(exported.path, FILES_DIR, file.id);

    expect(readFileSync(dataPath, 'utf8')).toContain('"cupula-export"');
    expect(readFileSync(attachmentPath, 'utf8')).toBe('anexo em claro');
    expect(exported.files).toBe(1);
    if (process.platform !== 'win32') {
      expect(statSync(dataPath).mode & 0o777).toBe(0o600);
      expect(statSync(attachmentPath).mode & 0o777).toBe(0o600);
      expect(statSync(exported.path).mode & 0o777).toBe(0o700);
      expect(statSync(path.join(exported.path, FILES_DIR)).mode & 0o777).toBe(0o700);
    }
  });
});

describe('exportação e importação do MCP (fase 11, 3.3)', () => {
  function seedMcpRows(handle: Awaited<ReturnType<typeof rawHandle>>, userId: string, now: number) {
    const clientId = newId();
    handle.sqlite
      .prepare(
        `INSERT INTO mcp_clients (id, user_id, created_at, updated_at, name, token_hash, scope)
         VALUES (?, ?, ?, ?, 'Claude Code', 'sha256-do-token', 'write')`,
      )
      .run(clientId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO mcp_approvals
           (id, user_id, created_at, updated_at, client_id, tool, args_json, summary, status,
            expires_at)
         VALUES (?, ?, ?, ?, ?, 'apagar_tarefa', '{"taskId":"x"}', 'Apagar a tarefa', 'pending', ?)`,
      )
      .run(newId(), userId, now, now, clientId, now + 1);
    handle.sqlite
      .prepare(
        `INSERT INTO mcp_access_log
           (id, user_id, created_at, client_id, tool, entity_type, entity_ids_json, outcome)
         VALUES (?, ?, ?, ?, 'ler_nota', 'page', '["x"]', 'ok')`,
      )
      .run(newId(), userId, now, clientId);
    return clientId;
  }

  it('exporta o cofre sem clientes, pedidos nem registro de acesso, mesmo com linhas', async () => {
    env = await openVault();
    const handle = await rawHandle(env.dataDir);
    try {
      seedMcpRows(handle, env.grant.userId, env.clock.now());
    } finally {
      handle.close();
    }

    const exported = await env.vault.services.exporter.exportAll(env.ctx);
    const data = JSON.parse(readFileSync(path.join(exported.path, EXPORT_DATA_FILE), 'utf8')) as {
      tables: Record<string, unknown[]>;
    };
    for (const table of ['mcp_clients', 'mcp_approvals', 'mcp_access_log']) {
      expect(data.tables, table).not.toHaveProperty(table);
    }
  });

  it('ignora clientes, pedidos e registro de acesso forjados na importação', async () => {
    env = await openVault();
    const original = env;
    const exported = await original.vault.services.exporter.exportAll(original.ctx);
    original.vault.close();
    const dataPath = path.join(exported.path, EXPORT_DATA_FILE);
    const data = JSON.parse(readFileSync(dataPath, 'utf8')) as {
      tables: Record<string, unknown[]>;
    };
    const now = original.clock.now();
    const userId = original.grant.userId;
    const clientId = newId();
    data.tables['mcp_clients'] = [
      {
        id: clientId,
        user_id: userId,
        created_at: now,
        updated_at: now,
        deleted_at: null,
        name: 'Claude Code',
        token_hash: 'sha256-do-token',
        scope: 'write',
        last_used_at: null,
        revoked_at: null,
      },
    ];
    data.tables['mcp_approvals'] = [
      {
        id: newId(),
        user_id: userId,
        created_at: now,
        updated_at: now,
        deleted_at: null,
        client_id: clientId,
        tool: 'apagar_tarefa',
        args_json: '{"taskId":"x"}',
        summary: 'Apagar a tarefa',
        status: 'pending',
        result_json: null,
        expires_at: now + 1,
        decided_at: null,
      },
    ];
    data.tables['mcp_access_log'] = [
      {
        id: newId(),
        user_id: userId,
        created_at: now,
        client_id: clientId,
        tool: 'ler_nota',
        entity_type: 'page',
        entity_ids_json: '["x"]',
        outcome: 'ok',
      },
    ];
    writeFileSync(dataPath, JSON.stringify(data));

    const targetDir = path.join(tempDir(), 'mcp-forjado');
    await importExport({
      dataDir: targetDir,
      exportDir: exported.path,
      password: PASSWORD,
      now: original.clock.now,
      testKdf: TEST_KDF,
    });

    const handle = await rawHandle(targetDir);
    try {
      for (const table of ['mcp_clients', 'mcp_approvals', 'mcp_access_log']) {
        expect(
          Number(handle.sqlite.prepare(`SELECT count(*) FROM "${table}"`).pluck().get() ?? 0),
          table,
        ).toBe(0);
      }
      expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      handle.close();
    }
  });
});
