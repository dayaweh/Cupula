import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import type { EditorDoc } from '@cupula/contracts';
import { dumpTable, newId } from '@cupula/db';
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
import type { OpenVault } from '../test-helpers.ts';
import { importExport } from '../cli.ts';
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
