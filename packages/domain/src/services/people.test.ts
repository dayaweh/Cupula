import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  eventPeople,
  events,
  newId,
  people,
  personDates,
  personInteractions,
  searchDocs,
  searchIndex,
  taskPeople,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { LIMITS, PERSON_PHOTO_MAX_BYTES } from '@cupula/contracts';
import { DEFAULT_TIME_ZONE, addDays, formatDay, zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError, PayloadTooLargeError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCirclesService } from './circles.ts';
import type { CirclesService } from './circles.ts';
import { createCalendarsService } from './calendars.ts';
import type { CalendarsService } from './calendars.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { fileHasLiveReference } from './file-refs.ts';
import { createFilesService } from './files.ts';
import type { FilesService } from './files.ts';
import { createLinksService } from './links.ts';
import type { LinksService } from './links.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';
import { createLifeAreasService } from './life-areas.ts';
import type { LifeAreasService } from './life-areas.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createPeopleService } from './people.ts';
import type { PeopleService } from './people.ts';
import { createSearchService } from './search.ts';
import type { SearchService } from './search.ts';
import { createTagsService } from './tags.ts';
import type { TagsService } from './tags.ts';
import { userTimeZone } from './settings.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly people: PeopleService;
  readonly circles: CirclesService;
  readonly tags: TagsService;
  readonly areas: LifeAreasService;
  readonly pages: PagesService;
  readonly activity: ActivityService;
  readonly search: SearchService;
  readonly files: FilesService;
  readonly calendars: CalendarsService;
  readonly eventsService: EventsService;
  readonly links: LinksService;
  readonly tasksService: TasksService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-people-teste')),
    filesKey: Buffer.alloc(32, 81),
    dbKey: Buffer.alloc(32, 82),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    people: createPeopleService(core),
    circles: createCirclesService(core),
    tags: createTagsService(core),
    areas: createLifeAreasService(core),
    pages: createPagesService(core),
    activity: createActivityService(core),
    search: createSearchService(core),
    files: createFilesService(core),
    calendars: createCalendarsService(core),
    eventsService: createEventsService(core),
    links: createLinksService(core),
    tasksService: createTasksService(core),
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function today(): string {
  return formatDay(fixture.env.clock.now(), userTimeZone(fixture.core.db, fixture.ctx.userId));
}

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra', fixture.env.clock.now);
}

function createPerson(ctx: Ctx, name: string): string {
  return fixture.people.create(ctx, { name }).id;
}

describe('pessoa: CRUD, revisão e dono', () => {
  it('cria, lê e edita com revisão otimista', () => {
    const created = fixture.people.create(fixture.ctx, {
      name: 'Helena Prado',
      nickname: 'Hel',
      company: 'Ateliê',
      role: 'Ceramista',
      metWhere: 'Feira da praça',
    });

    expect(created).toMatchObject({
      name: 'Helena Prado',
      nickname: 'Hel',
      company: 'Ateliê',
      role: 'Ceramista',
      metWhere: 'Feira da praça',
      photoFileId: null,
      birthday: null,
      contactEveryDays: null,
      isDue: false,
      nextDueDay: null,
      lastContactDay: null,
      revision: 1,
    });
    expect(created.circles).toEqual([]);
    expect(created.tagIds).toEqual([]);
    expect(created.emails).toEqual([]);
    expect(created.dates).toEqual([]);
    expect(fixture.people.get(fixture.ctx, created.id)).toEqual(created);

    const updated = fixture.people.update(fixture.ctx, created.id, 1, { name: 'Helena P.' });
    expect(updated).toMatchObject({ name: 'Helena P.', revision: 2 });
  });

  it('recusa a criação acima do teto de 5 000 pessoas', () => {
    const now = fixture.env.clock.now();
    const rows = Array.from({ length: LIMITS.people }, (_, index) => ({
      id: newId(),
      userId: fixture.ctx.userId,
      createdAt: now,
      updatedAt: now,
      name: `Pessoa ${String(index)}`,
      nameKey: `pessoa ${String(index)}`,
      revision: 1,
    }));
    for (let index = 0; index < rows.length; index += 500) {
      fixture.handle.db
        .insert(people)
        .values(rows.slice(index, index + 500))
        .run();
    }

    expect(() => fixture.people.create(fixture.ctx, { name: 'Excedente' })).toThrow(ConflictError);
  });

  it('recusa a 51ª data e a 1.001ª interação', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const now = fixture.env.clock.now();
    fixture.handle.db
      .insert(personDates)
      .values(
        Array.from({ length: LIMITS.personDates }, (_, index) => ({
          id: newId(),
          userId: fixture.ctx.userId,
          createdAt: now,
          updatedAt: now,
          personId: created.id,
          label: `Data ${String(index)}`,
          month: 1,
          day: 1,
          yearly: true,
          revision: 1,
        })),
      )
      .run();
    expect(() =>
      fixture.people.addDate(fixture.ctx, created.id, {
        label: 'Data demais',
        month: 1,
        day: 1,
        yearly: true,
      }),
    ).toThrow(ConflictError);

    fixture.handle.db
      .insert(personInteractions)
      .values(
        Array.from({ length: LIMITS.personInteractions }, (_, index) => ({
          id: newId(),
          userId: fixture.ctx.userId,
          createdAt: now,
          updatedAt: now,
          personId: created.id,
          kind: 'call' as const,
          occurredOn: '2026-01-02',
          summary: `Ligação ${String(index)}`,
          revision: 1,
        })),
      )
      .run();
    expect(() =>
      fixture.people.addInteraction(fixture.ctx, created.id, {
        kind: 'call',
        occurredOn: '2026-01-02',
        summary: 'Interação demais',
      }),
    ).toThrow(ConflictError);
  });

  it('recusa revisão vencida com 409 e detalhes da revisão atual', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Tomás' });
    fixture.people.update(fixture.ctx, created.id, 1, { nickname: 'Tom' });

    let error: unknown;
    try {
      fixture.people.update(fixture.ctx, created.id, 1, { nickname: 'T' });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).details).toMatchObject({ currentRevision: 2 });
  });

  it('apaga com exclusão lógica e desfaz pelo histórico', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena Prado' });

    expect(fixture.people.remove(fixture.ctx, created.id)).toEqual({
      ok: true,
      impact: { mentions: 0, notes: 0, events: 0, tasks: 0, interactions: 0 },
    });
    expect(() => fixture.people.get(fixture.ctx, created.id)).toThrow(NotFoundError);
    expect(fixture.people.list(fixture.ctx, { sort: 'name', limit: 50 }).items).toEqual([]);

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_delete' })
      .items.find((item) => item.entityId === created.id);
    expect(entry?.undoable).toBe(true);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.people.get(fixture.ctx, created.id).name).toBe('Helena Prado');
  });

  it('responde 404 para pessoa de outro dono em toda leitura e escrita', () => {
    const other = syntheticUser('Outra Pessoa');
    const created = createPerson(other, 'Helena Prado');

    expect(() => fixture.people.get(fixture.ctx, created)).toThrow(NotFoundError);
    expect(() => fixture.people.update(fixture.ctx, created, 1, { name: 'X' })).toThrow(
      NotFoundError,
    );
    expect(() => fixture.people.remove(fixture.ctx, created)).toThrow(NotFoundError);
    expect(() => fixture.people.impact(fixture.ctx, created)).toThrow(NotFoundError);
    expect(fixture.people.list(fixture.ctx, { sort: 'name', limit: 50 }).items).toEqual([]);
    expect(fixture.people.list(other, { sort: 'name', limit: 50 }).items).toHaveLength(1);
  });

  it('limpa campo opcional com null e permite nome repetido', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena', company: 'Ateliê' });
    const cleared = fixture.people.update(fixture.ctx, created.id, 1, { company: null });
    expect(cleared.company).toBeNull();

    expect(() => fixture.people.create(fixture.ctx, { name: 'Helena' })).not.toThrow();
  });

  it('recusa nome vazio na criação', () => {
    expect(() => fixture.people.create(fixture.ctx, { name: '   ' })).toThrow(ValidationError);
  });

  it('não grava a linha de outro dono nem com id informado', () => {
    const other = syntheticUser('Outra Pessoa');
    const created = createPerson(other, 'Helena');
    const row = fixture.handle.db.select().from(people).where(eq(people.id, created)).get();
    expect(row?.userId).toBe(other.userId);
    expect(row?.deletedAt).toBeNull();
  });
});

describe('pessoa: listas, nota, área e tags', () => {
  it('cria com listas completas e devolve tudo no detalhe', () => {
    const area = fixture.areas.create(fixture.ctx, { name: 'Casa' });
    const tag = fixture.tags.create(fixture.ctx, { name: 'Vizinha' });
    const circle = fixture.circles.ensureDefaults(fixture.ctx).items[0];
    const page = fixture.pages.create(fixture.ctx, { title: 'Helena' });
    if (circle === undefined) throw new Error('faltou círculo');

    const created = fixture.people.create(fixture.ctx, {
      name: 'Helena Prado',
      birthday: { month: 11, day: 12, year: 1992 },
      emails: [
        { label: 'Pessoal', address: 'Helena@Exemplo.com' },
        { label: 'Trabalho', address: 'helena@atelie.com' },
      ],
      phones: [
        { label: 'Celular', number: '+55 (11) 98765-4321' },
        { label: 'Casa', number: '11 3456-7890' },
      ],
      links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
      dates: [{ label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true }],
      circleIds: [circle.id],
      tagIds: [tag.id],
      lifeAreaId: area.id,
      pageId: page.id,
      remindDaysBefore: 7,
    });

    expect(created.birthday).toEqual({ month: 11, day: 12, year: 1992 });
    expect(created.nextBirthday).toEqual({ day: '11-12', age: 35 });
    expect(created.emails.map((email) => email.address)).toEqual([
      'Helena@Exemplo.com',
      'helena@atelie.com',
    ]);
    expect(created.phones.map((phone) => phone.number)).toEqual([
      '+55 (11) 98765-4321',
      '11 3456-7890',
    ]);
    expect(created.links).toEqual([
      expect.objectContaining({ label: 'Instagram', url: 'https://instagram.com/helena' }),
    ]);
    expect(created.dates).toEqual([
      expect.objectContaining({ label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true }),
    ]);
    expect(created.circles).toEqual([{ id: circle.id, name: 'Família', palette: 'magenta' }]);
    expect(created.tagIds).toEqual([tag.id]);
    expect(created.lifeAreaId).toBe(area.id);
    expect(created.page).toEqual({ id: page.id, title: 'Helena', deletedAt: null });
    expect(created.remindDaysBefore).toBe(7);
    expect(fixture.people.get(fixture.ctx, created.id).remindDaysBefore).toBe(7);
    const row = fixture.handle.db.select().from(people).where(eq(people.id, created.id)).get();
    expect(row?.remindDaysBefore).toBe(7);
  });

  it('substitui as listas quando presentes e mantém as ausentes', () => {
    const first = fixture.people.create(fixture.ctx, {
      name: 'Helena',
      emails: [
        { label: 'Pessoal', address: 'a@exemplo.com' },
        { label: 'Trabalho', address: 'b@exemplo.com' },
      ],
      phones: [{ label: 'Celular', number: '11987654321' }],
    });

    const updated = fixture.people.update(fixture.ctx, first.id, 1, {
      emails: [{ label: 'Novo', address: 'c@exemplo.com' }],
    });
    expect(updated.emails.map((email) => email.address)).toEqual(['c@exemplo.com']);
    expect(updated.phones).toHaveLength(1);
    expect(updated.revision).toBe(2);

    const cleared = fixture.people.update(fixture.ctx, first.id, 2, { phones: [] });
    expect(cleared.phones).toEqual([]);
  });

  it('desfazer a edição devolve e-mails, telefones, redes, datas, tags e círculos', () => {
    const circle = fixture.circles.list(fixture.ctx).items[0];
    if (circle === undefined) throw new Error('faltou o círculo semeado');
    const tag = fixture.tags.create(fixture.ctx, { name: 'Vizinha' });
    const created = fixture.people.create(fixture.ctx, {
      name: 'Helena Prado',
      emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
      phones: [{ label: 'Celular', number: '11987654321' }],
      links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
      dates: [{ label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true }],
      circleIds: [circle.id],
      tagIds: [tag.id],
    });

    fixture.people.update(fixture.ctx, created.id, 1, {
      emails: [{ label: 'Trabalho', address: 'helena@trabalho.com' }],
      phones: [],
      links: [],
      dates: [],
      circleIds: [],
      tagIds: [],
    });

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'person' })
      .items.find((item) => item.action === 'update' && item.entityId === created.id);
    expect(entry?.id).toBeDefined();
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    const after = fixture.people.get(fixture.ctx, created.id);
    expect(after.emails.map((email) => email.address)).toEqual(['helena@exemplo.com']);
    expect(after.phones.map((phone) => phone.number)).toEqual(['11987654321']);
    expect(after.links.map((link) => link.label)).toEqual(['Instagram']);
    expect(after.dates.map((date) => date.label)).toEqual(['Casamento']);
    expect(after.circles.map((item) => item.id)).toEqual([circle.id]);
    expect(after.tagIds).toEqual([tag.id]);
  });

  it('normaliza e-mail e telefone para busca sem perder o texto digitado', () => {
    const created = fixture.people.create(fixture.ctx, {
      name: 'Helena',
      emails: [{ label: 'Pessoal', address: '  Helena@Exemplo.COM ' }],
      phones: [{ label: 'Celular', number: '(11) 98765-4321' }],
    });

    expect(created.emails[0]?.address).toBe('Helena@Exemplo.COM');
    const hits = fixture.search.query(fixture.ctx, { q: '98765', limit: 10 }).items;
    expect(hits[0]).toMatchObject({ entityType: 'person', entityId: created.id });
    const byDigits = fixture.search.query(fixture.ctx, { q: '11987654321', limit: 10 }).items;
    expect(byDigits[0]).toMatchObject({ entityType: 'person', entityId: created.id });
  });

  it('recusa e-mail inválido, telefone com menos de 8 dígitos e link perigoso', () => {
    expect(() =>
      fixture.people.create(fixture.ctx, {
        name: 'X',
        emails: [{ label: 'a', address: 'sem-arroba' }],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      fixture.people.create(fixture.ctx, { name: 'X', phones: [{ label: 'a', number: '123' }] }),
    ).toThrow(ValidationError);
    expect(() =>
      fixture.people.create(fixture.ctx, {
        name: 'X',
        links: [{ label: 'a', url: 'javascript:alert(1)' }],
      }),
    ).toThrow(ValidationError);
  });

  it('liga, desliga e recusa nota ocupada', () => {
    const page = fixture.pages.create(fixture.ctx, { title: 'Helena' });
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });

    const linked = fixture.people.linkNote(fixture.ctx, created.id, page.id, 1);
    expect(linked.page).toEqual({ id: page.id, title: 'Helena', deletedAt: null });
    expect(linked.revision).toBe(2);

    const other = fixture.people.create(fixture.ctx, { name: 'Tomás' });
    expect(() => fixture.people.linkNote(fixture.ctx, other.id, page.id, 1)).toThrow(ConflictError);

    const unlinked = fixture.people.linkNote(fixture.ctx, created.id, null, 2);
    expect(unlinked.page).toBeNull();
    expect(unlinked.revision).toBe(3);
  });

  it('recusa nota na lixeira e nota de cúpula', () => {
    const trashed = fixture.pages.create(fixture.ctx, { title: 'Velha' });
    fixture.pages.trash(fixture.ctx, trashed.id);
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    expect(() => fixture.people.linkNote(fixture.ctx, created.id, trashed.id, 1)).toThrow(
      ConflictError,
    );
  });

  it('404 para página de outro dono', () => {
    const other = syntheticUser('Outra Pessoa');
    const otherPage = fixture.pages.create(other, { title: 'Nota alheia' });
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    expect(() => fixture.people.linkNote(fixture.ctx, created.id, otherPage.id, 1)).toThrow(
      NotFoundError,
    );
  });

  it('404 para área, tag e círculo de outro dono', () => {
    const other = syntheticUser('Outra Pessoa');
    const otherArea = fixture.areas.create(other, { name: 'Casa alheia' });
    const otherTag = fixture.tags.create(other, { name: 'Alheia' });
    const otherCircle = fixture.circles.create(other, { name: 'Alheio', palette: 'blue' });

    expect(() =>
      fixture.people.create(fixture.ctx, { name: 'X', lifeAreaId: otherArea.id }),
    ).toThrow(NotFoundError);
    expect(() => fixture.people.create(fixture.ctx, { name: 'X', tagIds: [otherTag.id] })).toThrow(
      NotFoundError,
    );
    expect(() =>
      fixture.people.create(fixture.ctx, { name: 'X', circleIds: [otherCircle.id] }),
    ).toThrow(NotFoundError);
  });

  it('apagar a pessoa não apaga a nota e o desfazer religa', () => {
    const page = fixture.pages.create(fixture.ctx, { title: 'Helena' });
    const created = fixture.people.create(fixture.ctx, {
      name: 'Helena',
      birthday: { month: 2, day: 29, year: 1996 },
      pageId: page.id,
    });
    fixture.people.remove(fixture.ctx, created.id);
    expect(fixture.pages.get(fixture.ctx, page.id).title).toBe('Helena');

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_delete' })
      .items.find((item) => item.entityId === created.id);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.people.get(fixture.ctx, created.id).page).toEqual({
      id: page.id,
      title: 'Helena',
      deletedAt: null,
    });
  });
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

describe('pessoa: foto', () => {
  it('sobe uma imagem raster quadrada e sobe a revisão', async () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const bytes = png(512);
    const updated = await fixture.people.setPhoto(fixture.ctx, created.id, bytes, 'helena.png', 1);

    expect(updated.revision).toBe(2);
    expect(updated.photoFileId).not.toBeNull();
    expect(fileHasLiveReference(fixture.core.db, updated.photoFileId ?? '')).toBe(true);
    const content = await fixture.files.getContent(fixture.ctx, updated.photoFileId ?? '');
    expect(content.mime).toBe('image/png');
    expect(content.bytes.equals(bytes)).toBe(true);
  });

  it('troca a foto, apaga a antiga com exclusão lógica e o desfazer devolve', async () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const first = await fixture.people.setPhoto(fixture.ctx, created.id, png(512), 'a.png', 1);
    const second = await fixture.people.setPhoto(fixture.ctx, created.id, png(256), 'b.png', 2);

    expect(second.photoFileId).not.toBe(first.photoFileId);
    await expect(fixture.files.getContent(fixture.ctx, first.photoFileId ?? '')).rejects.toThrow(
      NotFoundError,
    );

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_photo' })
      .items.find((item) => item.entityId === created.id);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.people.get(fixture.ctx, created.id).photoFileId).toBe(first.photoFileId);
    expect(fileHasLiveReference(fixture.core.db, first.photoFileId ?? '')).toBe(true);
    await expect(fixture.files.getContent(fixture.ctx, second.photoFileId ?? '')).rejects.toThrow(
      NotFoundError,
    );
  });

  it('remove a foto e o desfazer devolve o arquivo e o vínculo', async () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const withPhoto = await fixture.people.setPhoto(fixture.ctx, created.id, png(512), 'a.png', 1);
    const removed = fixture.people.removePhoto(fixture.ctx, created.id, 2);
    expect(removed.photoFileId).toBeNull();
    expect(fileHasLiveReference(fixture.core.db, withPhoto.photoFileId ?? '')).toBe(false);

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_photo' })
      .items.find((item) => item.entityId === created.id && item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.people.get(fixture.ctx, created.id).photoFileId).toBe(withPhoto.photoFileId);
  });

  it('recusa foto não quadrada, acima de 512 px, poliglota e não imagem', async () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    await expect(
      fixture.people.setPhoto(fixture.ctx, created.id, png(512, 256), 'b.png', 1),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.people.setPhoto(fixture.ctx, created.id, png(1024), 'c.png', 1),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.people.setPhoto(
        fixture.ctx,
        created.id,
        png(512, 512, Buffer.from('<!doctype html><script>alert(1)</script>', 'latin1')),
        'd.png',
        1,
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.people.setPhoto(
        fixture.ctx,
        created.id,
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8'),
        'e.svg',
        1,
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.people.setPhoto(fixture.ctx, created.id, Buffer.from('<html></html>'), 'f.html', 1),
    ).rejects.toThrow(ValidationError);
    expect(fixture.people.get(fixture.ctx, created.id).photoFileId).toBeNull();
  });

  it('recusa foto acima de 5 MiB com 413', async () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const tooLarge = Buffer.alloc(PERSON_PHOTO_MAX_BYTES + 1, 0x41);
    PNG_SIGNATURE.copy(tooLarge);
    await expect(
      fixture.people.setPhoto(fixture.ctx, created.id, tooLarge, 'bomb.png', 1),
    ).rejects.toThrow(PayloadTooLargeError);
  });

  it('recusa revisão vencida, pessoa alheia e remover sem foto', async () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    await expect(
      fixture.people.setPhoto(fixture.ctx, created.id, png(512), 'a.png', 9),
    ).rejects.toThrow(ConflictError);
    expect(() => fixture.people.removePhoto(fixture.ctx, created.id, 1)).toThrow(NotFoundError);

    const other = syntheticUser('Outra Pessoa');
    const otherPerson = fixture.people.create(other, { name: 'Alheia' });
    await expect(
      fixture.people.setPhoto(fixture.ctx, otherPerson.id, png(512), 'a.png', 1),
    ).rejects.toThrow(NotFoundError);
  });

  it('a foto conta como referência viva na limpeza de órfãos', async () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const withPhoto = await fixture.people.setPhoto(fixture.ctx, created.id, png(512), 'a.png', 1);
    expect(fileHasLiveReference(fixture.core.db, withPhoto.photoFileId ?? '')).toBe(true);
    fixture.people.remove(fixture.ctx, created.id);
    expect(fileHasLiveReference(fixture.core.db, withPhoto.photoFileId ?? '')).toBe(false);
  });
});

function linkEvent(
  personId: string,
  options: {
    title?: string;
    day: string;
    origin?: 'local' | 'google';
    rrule?: string | null;
    status?: 'confirmed' | 'cancelled';
  },
): string {
  const calendarId = fixture.calendars.ensureDefault(fixture.ctx).id;
  const now = fixture.env.clock.now();
  const startAt = zonedDateTimeToInstant(options.day, '12:00', DEFAULT_TIME_ZONE);
  const id = newId();
  fixture.handle.db
    .insert(events)
    .values({
      id,
      userId: fixture.ctx.userId,
      createdAt: now,
      updatedAt: now,
      calendarId,
      title: options.title ?? 'Almoço',
      allDay: false,
      startAt,
      endAt: startAt + 3_600_000,
      timeZone: DEFAULT_TIME_ZONE,
      origin: options.origin ?? 'local',
      rrule: options.rrule ?? null,
      status: options.status ?? 'confirmed',
    })
    .run();
  fixture.handle.db
    .insert(eventPeople)
    .values({
      id: newId(),
      userId: fixture.ctx.userId,
      createdAt: now,
      updatedAt: now,
      eventId: id,
      personId,
      revision: 1,
    })
    .run();
  return id;
}

function linkTask(
  personId: string,
  title: string,
  parentId: string | null = null,
): { id: string; revision: number } {
  const task = fixture.tasksService.create(fixture.ctx, {
    title,
    ...(parentId === null ? {} : { parentId }),
  });
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(taskPeople)
    .values({
      id: newId(),
      userId: fixture.ctx.userId,
      createdAt: now,
      updatedAt: now,
      taskId: task.id,
      personId,
      revision: 1,
    })
    .run();
  return { id: task.id, revision: task.revision };
}

describe('pessoa: interações e encontro derivado', () => {
  it('cria, edita e apaga interação com revisão e desfazer', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const interaction = fixture.people.addInteraction(fixture.ctx, created.id, {
      kind: 'call',
      occurredOn: addDays(today(), -1),
      summary: 'Ligação rápida',
    });
    expect(interaction).toMatchObject({
      kind: 'call',
      occurredOn: addDays(today(), -1),
      summary: 'Ligação rápida',
      derived: false,
      revision: 1,
    });

    const edited = fixture.people.updateInteraction(fixture.ctx, created.id, interaction.id, 1, {
      summary: 'Ligação longa',
    });
    expect(edited).toMatchObject({ summary: 'Ligação longa', revision: 2 });

    fixture.people.removeInteraction(fixture.ctx, created.id, interaction.id);
    expect(fixture.people.interactions(fixture.ctx, created.id, { limit: 10 }).items).toEqual([]);

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_interaction_delete' })
      .items.find((item) => item.entityId === interaction.id);
    expect(entry?.undoable).toBe(true);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.people.interactions(fixture.ctx, created.id, { limit: 10 }).items).toHaveLength(
      1,
    );
  });

  it('recusa data futura e interação de outra pessoa', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const other = fixture.people.create(fixture.ctx, { name: 'Tomás' });
    expect(() =>
      fixture.people.addInteraction(fixture.ctx, created.id, {
        kind: 'email',
        occurredOn: addDays(today(), 1),
        summary: 'Ainda não aconteceu',
      }),
    ).toThrow(ValidationError);

    const interaction = fixture.people.addInteraction(fixture.ctx, created.id, {
      kind: 'email',
      occurredOn: today(),
      summary: 'Oi',
    });
    expect(() => {
      fixture.people.removeInteraction(fixture.ctx, other.id, interaction.id);
    }).toThrow(NotFoundError);
  });

  it('evento local passado vira encontro derivado sem gravar duplicado', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const eventId = linkEvent(created.id, {
      title: 'Almoço com Helena',
      day: addDays(today(), -2),
    });

    const items = fixture.people.interactions(fixture.ctx, created.id, { limit: 10 }).items;
    expect(items).toEqual([
      {
        id: eventId,
        derived: true,
        eventId,
        kind: 'meeting',
        occurredOn: addDays(today(), -2),
        summary: 'Almoço com Helena',
      },
    ]);
    expect(fixture.people.get(fixture.ctx, created.id).counters.interactions).toBe(0);
    expect(fixture.people.get(fixture.ctx, created.id).lastContactDay).toBe(addDays(today(), -2));
  });

  it('evento futuro, do Google, cancelado ou recorrente não conta', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    linkEvent(created.id, { day: addDays(today(), 1) });
    linkEvent(created.id, { day: addDays(today(), -1), origin: 'google' });
    linkEvent(created.id, { day: addDays(today(), -1), status: 'cancelled' });
    linkEvent(created.id, { day: addDays(today(), -1), rrule: 'FREQ=WEEKLY' });

    expect(fixture.people.interactions(fixture.ctx, created.id, { limit: 10 }).items).toEqual([]);
    expect(fixture.people.get(fixture.ctx, created.id).lastContactDay).toBeNull();
  });

  it('último contato é o mais recente entre interação e evento', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    fixture.people.addInteraction(fixture.ctx, created.id, {
      kind: 'message',
      occurredOn: addDays(today(), -5),
      summary: 'Mensagem',
    });
    linkEvent(created.id, { title: 'Café', day: addDays(today(), -3) });
    expect(fixture.people.get(fixture.ctx, created.id).lastContactDay).toBe(addDays(today(), -3));

    fixture.people.addInteraction(fixture.ctx, created.id, {
      kind: 'call',
      occurredOn: addDays(today(), -1),
      summary: 'Ligação',
    });
    expect(fixture.people.get(fixture.ctx, created.id).lastContactDay).toBe(addDays(today(), -1));
  });

  it('pagina as interações por cursor, manuais e derivadas juntas', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    for (const offset of [6, 4, 2]) {
      fixture.people.addInteraction(fixture.ctx, created.id, {
        kind: 'call',
        occurredOn: addDays(today(), -offset),
        summary: `Ligação ${String(offset)}`,
      });
    }
    linkEvent(created.id, { title: 'Encontro', day: addDays(today(), -5) });

    const first = fixture.people.interactions(fixture.ctx, created.id, { limit: 2 });
    expect(first.items.map((item) => item.occurredOn)).toEqual([
      addDays(today(), -2),
      addDays(today(), -4),
    ]);
    expect(first.nextCursor).not.toBeNull();
    const second = fixture.people.interactions(fixture.ctx, created.id, {
      limit: 2,
      cursor: first.nextCursor ?? '',
    });
    expect(second.items.map((item) => item.occurredOn)).toEqual([
      addDays(today(), -5),
      addDays(today(), -6),
    ]);
    expect(second.nextCursor).toBeNull();
  });
});

describe('pessoa: cadência e "a contatar"', () => {
  it('liga a cadência, vence, "já falei" zera e adiar empurra', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const cadenced = fixture.people.setCadence(fixture.ctx, created.id, 30, 1);
    expect(cadenced.contactEveryDays).toBe(30);
    expect(cadenced.cadence.startedDay).toBe(today());
    expect(cadenced.nextDueDay).toBe(addDays(today(), 30));
    expect(cadenced.isDue).toBe(false);

    fixture.env.clock.advance(30 * 24 * 60 * 60_000);
    expect(fixture.people.get(fixture.ctx, created.id).isDue).toBe(true);

    const contacted = fixture.people.markContacted(fixture.ctx, created.id);
    expect(contacted.isDue).toBe(false);
    expect(contacted.nextDueDay).toBe(addDays(today(), 30));
    expect(contacted.cadence.snoozedUntil).toBeNull();
    const interactions = fixture.people.interactions(fixture.ctx, created.id, { limit: 10 }).items;
    expect(interactions[0]).toMatchObject({
      kind: 'other',
      occurredOn: today(),
      summary: 'Já falei',
      derived: false,
    });

    const snoozed = fixture.people.snooze(fixture.ctx, created.id, 7);
    expect(snoozed.cadence.snoozedUntil).toBe(addDays(today(), 30));
    expect(snoozed.isDue).toBe(false);
    expect(fixture.people.interactions(fixture.ctx, created.id, { limit: 10 }).items).toHaveLength(
      1,
    );
  });

  it('desfaz pelo histórico um contato gravado com o texto antigo "Falei com ela"', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    fixture.people.setCadence(fixture.ctx, created.id, 30, 1);
    fixture.env.clock.advance(31 * 24 * 60 * 60_000);
    fixture.people.markContacted(fixture.ctx, created.id);
    fixture.handle.db
      .update(personInteractions)
      .set({ summary: 'Falei com ela' })
      .where(eq(personInteractions.personId, created.id))
      .run();

    const contact = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_contact' })
      .items.find((item) => item.entityId === created.id && item.undoneAt === null);
    expect(contact?.undoable).toBe(true);
    fixture.activity.undo(fixture.ctx, contact?.id ?? '');

    expect(fixture.people.get(fixture.ctx, created.id).lastContactDay).toBeNull();
    expect(fixture.people.interactions(fixture.ctx, created.id, { limit: 10 }).items).toHaveLength(
      0,
    );
  });

  it('desfaz "já falei" e o adiamento pelo histórico', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    fixture.people.setCadence(fixture.ctx, created.id, 30, 1);
    fixture.env.clock.advance(31 * 24 * 60 * 60_000);

    fixture.people.markContacted(fixture.ctx, created.id);
    const contact = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_contact' })
      .items.find((item) => item.entityId === created.id && item.undoneAt === null);
    expect(contact?.undoable).toBe(true);
    fixture.activity.undo(fixture.ctx, contact?.id ?? '');
    const restored = fixture.people.get(fixture.ctx, created.id);
    expect(restored.lastContactDay).toBeNull();
    expect(restored.isDue).toBe(true);

    fixture.people.snooze(fixture.ctx, created.id, 7);
    const snooze = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_cadence' })
      .items.find(
        (item) =>
          item.entityId === created.id &&
          item.undoneAt === null &&
          item.summary === 'Prazo de contato adiado',
      );
    expect(snooze?.undoable).toBe(true);
    fixture.activity.undo(fixture.ctx, snooze?.id ?? '');
    const resnoozed = fixture.people.get(fixture.ctx, created.id);
    expect(resnoozed.cadence.snoozedUntil).toBeNull();
    expect(resnoozed.isDue).toBe(true);
  });

  it('adiar usa a base da cadência quando ela é maior que hoje + dias', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    fixture.people.setCadence(fixture.ctx, created.id, 30, 1);
    const snoozed = fixture.people.snooze(fixture.ctx, created.id, 1);
    expect(snoozed.cadence.snoozedUntil).toBe(addDays(today(), 30));
    expect(snoozed.isDue).toBe(false);

    const overdue = fixture.people.create(fixture.ctx, { name: 'Tomás', contactEveryDays: 1 });
    fixture.env.clock.advance(3 * 24 * 60 * 60_000);
    const pushed = fixture.people.snooze(fixture.ctx, overdue.id, 7);
    expect(pushed.cadence.snoozedUntil).toBe(addDays(today(), 7));
    expect(pushed.isDue).toBe(false);
    expect(pushed.lastContactDay).toBeNull();
  });

  it('adiar exige a cadência ligada', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    expect(() => fixture.people.snooze(fixture.ctx, created.id, 3)).toThrow(ConflictError);
  });

  it('ligar a cadência zera o adiamento antigo, por setCadence e por PATCH', () => {
    const first = fixture.people.create(fixture.ctx, { name: 'Helena' });
    fixture.handle.db
      .update(people)
      .set({ contactSnoozedUntil: addDays(today(), 7) })
      .where(eq(people.id, first.id))
      .run();
    const cadenced = fixture.people.setCadence(fixture.ctx, first.id, 1, 1);
    expect(cadenced.cadence.snoozedUntil).toBeNull();
    expect(cadenced.nextDueDay).toBe(addDays(today(), 1));

    const second = fixture.people.create(fixture.ctx, { name: 'Tomás' });
    fixture.handle.db
      .update(people)
      .set({ contactSnoozedUntil: addDays(today(), 7) })
      .where(eq(people.id, second.id))
      .run();
    const patched = fixture.people.update(fixture.ctx, second.id, 1, { contactEveryDays: 1 });
    expect(patched.cadence.snoozedUntil).toBeNull();
    expect(patched.nextDueDay).toBe(addDays(today(), 1));
  });

  it('desligar a cadência limpa o prazo e mantém as interações', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    fixture.people.setCadence(fixture.ctx, created.id, 5, 1);
    fixture.people.addInteraction(fixture.ctx, created.id, {
      kind: 'call',
      occurredOn: today(),
      summary: 'Ligação',
    });
    const off = fixture.people.setCadence(fixture.ctx, created.id, null, 2);
    expect(off.contactEveryDays).toBeNull();
    expect(off.nextDueDay).toBeNull();
    expect(off.cadence.startedDay).toBeNull();
    expect(fixture.people.interactions(fixture.ctx, created.id, { limit: 10 }).items).toHaveLength(
      1,
    );
  });

  it('"a contatar" lista as vencidas pela mais antiga', () => {
    fixture.people.create(fixture.ctx, { name: 'Ana', contactEveryDays: 1 });
    fixture.env.clock.advance(2 * 24 * 60 * 60_000);
    fixture.people.create(fixture.ctx, { name: 'Bia', contactEveryDays: 1 });
    fixture.env.clock.advance(3 * 24 * 60 * 60_000);

    const list = fixture.people.toContact(fixture.ctx);
    expect(list.items.map((item) => item.name)).toEqual(['Ana', 'Bia']);
    expect(list.items[0]?.nextDueDay).toBe(addDays(today(), -4));
    expect(list.items[1]?.nextDueDay).toBe(addDays(today(), -2));
    expect(list.nextCursor).toBeNull();
  });

  it('"a contatar" traz círculos, tags e último contato de quem venceu', () => {
    const circle = fixture.circles.list(fixture.ctx).items[0];
    const tag = fixture.tags.create(fixture.ctx, { name: 'Bairro' });
    const created = fixture.people.create(fixture.ctx, {
      name: 'Ana',
      contactEveryDays: 3,
      circleIds: circle === undefined ? [] : [circle.id],
      tagIds: [tag.id],
    });
    fixture.people.addInteraction(fixture.ctx, created.id, {
      kind: 'call',
      occurredOn: addDays(today(), -10),
      summary: 'Ligação',
    });

    const items = fixture.people.toContact(fixture.ctx).items;
    expect(items.map((item) => item.id)).toEqual([created.id]);
    expect(items[0]?.circles.map((item) => item.name)).toEqual(
      circle === undefined ? [] : [circle.name],
    );
    expect(items[0]?.tagIds).toEqual([tag.id]);
    expect(items[0]?.lastContactDay).toBe(addDays(today(), -10));
    expect(items[0]?.nextDueDay).toBe(addDays(today(), -7));
  });
});

describe('pessoa: datas e aniversários', () => {
  it('aceita 29/02 anual e recusa data única inválida', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const yearly = fixture.people.addDate(fixture.ctx, created.id, {
      label: 'Aniversário de casamento',
      month: 2,
      day: 29,
      yearly: true,
    });
    expect(yearly).toMatchObject({ month: 2, day: 29, year: null, yearly: true, revision: 1 });

    expect(() =>
      fixture.people.addDate(fixture.ctx, created.id, {
        label: 'Impossível',
        month: 4,
        day: 31,
        yearly: true,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      fixture.people.addDate(fixture.ctx, created.id, {
        label: 'Sem ano',
        month: 5,
        day: 3,
        yearly: false,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      fixture.people.addDate(fixture.ctx, created.id, {
        label: '29 em ano comum',
        month: 2,
        day: 29,
        year: 2027,
        yearly: false,
      }),
    ).toThrow(ValidationError);
  });

  it('edita, apaga e desfaz uma data', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const date = fixture.people.addDate(fixture.ctx, created.id, {
      label: 'Casamento',
      month: 5,
      day: 3,
      year: 2018,
      yearly: true,
    });
    const edited = fixture.people.updateDate(fixture.ctx, created.id, date.id, 1, {
      label: 'Casório',
    });
    expect(edited).toMatchObject({ label: 'Casório', revision: 2 });

    fixture.people.removeDate(fixture.ctx, created.id, date.id);
    expect(fixture.people.dates(fixture.ctx, created.id).items).toEqual([]);
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_date_delete' })
      .items.find((item) => item.entityId === date.id);
    expect(entry?.undoable).toBe(true);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.people.dates(fixture.ctx, created.id).items).toHaveLength(1);
  });

  it('aniversários do mês trazem o dia e a idade, com 29/02 em 28/02', () => {
    fixture.people.create(fixture.ctx, {
      name: 'Helena',
      birthday: { month: 1, day: 12, year: 1992 },
    });
    fixture.people.create(fixture.ctx, {
      name: 'Tomás',
      birthday: { month: 1, day: 5, year: 1996 },
    });
    fixture.people.create(fixture.ctx, {
      name: 'Bissexta',
      birthday: { month: 2, day: 29, year: 1996 },
    });

    const january = fixture.people.birthdays(fixture.ctx, 1);
    expect(january.month).toBe(1);
    expect(january.items.map((item) => [item.name, item.day, item.age])).toEqual([
      ['Tomás', '01-05', 31],
      ['Helena', '01-12', 35],
    ]);
    const february = fixture.people.birthdays(fixture.ctx, 2);
    expect(february.items.map((item) => [item.name, item.day, item.age])).toEqual([
      ['Bissexta', '02-28', 31],
    ]);
  });
});

describe('pessoa: cartão da Início', () => {
  it('devolve até 3 aniversários dos próximos 30 dias', () => {
    fixture.people.create(fixture.ctx, { name: 'D', birthday: { month: 2, day: 20 } });
    fixture.people.create(fixture.ctx, { name: 'B', birthday: { month: 1, day: 25 } });
    fixture.people.create(fixture.ctx, { name: 'A', birthday: { month: 1, day: 20 } });
    fixture.people.create(fixture.ctx, { name: 'C', birthday: { month: 2, day: 10 } });

    const overview = fixture.people.overview(fixture.ctx);
    expect(overview.birthdays.map((item) => item.name)).toEqual(['A', 'B', 'C']);
    expect(overview.birthdays.map((item) => item.daysUntil)).toEqual([5, 10, 26]);
    expect(overview.birthdays[0]?.day).toBe('01-20');
    expect(overview.toContact).toEqual([]);
  });

  it('devolve até 3 pessoas em atraso, a mais antiga primeiro', () => {
    fixture.people.create(fixture.ctx, { name: 'A', contactEveryDays: 1 });
    fixture.env.clock.advance(2 * 24 * 60 * 60_000);
    fixture.people.create(fixture.ctx, { name: 'B', contactEveryDays: 1 });
    fixture.env.clock.advance(2 * 24 * 60 * 60_000);
    fixture.people.create(fixture.ctx, { name: 'C', contactEveryDays: 1 });
    fixture.people.create(fixture.ctx, { name: 'D', contactEveryDays: 1 });
    fixture.env.clock.advance(2 * 24 * 60 * 60_000);

    const overview = fixture.people.overview(fixture.ctx);
    expect(overview.toContact.map((item) => item.name)).toEqual(['A', 'B', 'C']);
  });
});

describe('pessoa: impacto, vínculos e exclusão', () => {
  it('conta menções, notas, eventos, tarefas e interações no impacto', async () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const page = fixture.pages.create(fixture.ctx, { title: 'Sobre a Helena' });
    fixture.links.create(fixture.ctx, {
      sourceType: 'page',
      sourceId: page.id,
      targetType: 'person',
      targetId: created.id,
      relation: 'mentions',
      meta: { name: 'Helena' },
    });
    linkEvent(created.id, { day: addDays(today(), -1) });
    linkTask(created.id, 'Comprar flores');
    fixture.people.addInteraction(fixture.ctx, created.id, {
      kind: 'call',
      occurredOn: today(),
      summary: 'Ligação',
    });
    await fixture.people.setPhoto(fixture.ctx, created.id, png(512), 'a.png', 1);

    expect(fixture.people.impact(fixture.ctx, created.id)).toEqual({
      mentions: 1,
      notes: 1,
      events: 1,
      tasks: 1,
      interactions: 1,
    });
  });

  it('apaga pessoa com filhos, vínculos e foto, e o desfazer restaura tudo', async () => {
    const area = fixture.areas.create(fixture.ctx, { name: 'Casa' });
    const tag = fixture.tags.create(fixture.ctx, { name: 'Vizinha' });
    const circle = fixture.circles.create(fixture.ctx, { name: 'Vizinhança', palette: 'violet' });
    const page = fixture.pages.create(fixture.ctx, { title: 'Helena' });
    const created = fixture.people.create(fixture.ctx, {
      name: 'Helena',
      birthday: { month: 11, day: 12, year: 1992 },
      emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
      phones: [{ label: 'Celular', number: '11987654321' }],
      dates: [{ label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true }],
      circleIds: [circle.id],
      tagIds: [tag.id],
      lifeAreaId: area.id,
      pageId: page.id,
      contactEveryDays: 10,
    });
    const withPhoto = await fixture.people.setPhoto(fixture.ctx, created.id, png(512), 'a.png', 1);
    fixture.people.addInteraction(fixture.ctx, created.id, {
      kind: 'call',
      occurredOn: today(),
      summary: 'Ligação',
    });
    linkEvent(created.id, { day: addDays(today(), -1) });
    linkTask(created.id, 'Comprar flores');
    fixture.links.create(fixture.ctx, {
      sourceType: 'page',
      sourceId: page.id,
      targetType: 'person',
      targetId: created.id,
      relation: 'mentions',
      meta: { name: 'Helena' },
    });

    const result = fixture.people.remove(fixture.ctx, created.id);
    expect(result.impact).toEqual({
      mentions: 1,
      notes: 1,
      events: 1,
      tasks: 1,
      interactions: 1,
    });
    expect(() => fixture.people.get(fixture.ctx, created.id)).toThrow(NotFoundError);
    expect(fixture.pages.get(fixture.ctx, page.id).title).toBe('Helena');
    expect(fixture.circles.list(fixture.ctx).items[0]?.personCount).toBe(0);
    expect(fileHasLiveReference(fixture.core.db, withPhoto.photoFileId ?? '')).toBe(false);

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_delete' })
      .items.find((item) => item.entityId === created.id);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    const restored = fixture.people.get(fixture.ctx, created.id);
    expect(restored.emails.map((email) => email.address)).toEqual(['helena@exemplo.com']);
    expect(restored.phones).toHaveLength(1);
    expect(restored.dates).toHaveLength(1);
    expect(restored.circles).toEqual([{ id: circle.id, name: 'Vizinhança', palette: 'violet' }]);
    expect(restored.tagIds).toEqual([tag.id]);
    expect(restored.lifeAreaId).toBe(area.id);
    expect(restored.page?.id).toBe(page.id);
    expect(restored.photoFileId).toBe(withPhoto.photoFileId);
    expect(restored.counters).toMatchObject({ interactions: 1, mentions: 1, events: 1, tasks: 1 });
    expect(fileHasLiveReference(fixture.core.db, withPhoto.photoFileId ?? '')).toBe(true);
  });

  it('lista as tarefas da pessoa com o título do pai', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const parent = linkTask(created.id, 'Organizar a festa');
    linkTask(created.id, 'Comprar flores', parent.id);

    const all = fixture.people.tasks(fixture.ctx, created.id, { status: 'all', limit: 10 });
    expect(all.items).toHaveLength(2);
    const subtask = all.items.find((item) => item.parentId === parent.id);
    expect(subtask?.parentTitle).toBe('Organizar a festa');
    expect(all.nextCursor).toBeNull();

    fixture.tasksService.complete(fixture.ctx, parent.id, { baseRevision: parent.revision });
    const open = fixture.people.tasks(fixture.ctx, created.id, { status: 'open', limit: 10 });
    expect(open.items.map((item) => item.title)).toEqual(['Comprar flores']);
  });

  it('lista os eventos da pessoa na janela de 62 dias', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const eventId = linkEvent(created.id, { title: 'Aniversário dela', day: today() });
    const from = zonedDateTimeToInstant(addDays(today(), -1), '00:00', DEFAULT_TIME_ZONE);
    const to = zonedDateTimeToInstant(addDays(today(), 5), '00:00', DEFAULT_TIME_ZONE);
    const list = fixture.people.events(fixture.ctx, created.id, { from, to });
    expect(list.items.map((item) => item.id)).toEqual([eventId]);

    expect(() =>
      fixture.people.events(fixture.ctx, created.id, { from, to: from + 63 * 24 * 60 * 60_000 }),
    ).toThrow(ValidationError);
  });
});

describe('pessoa: lista, busca e cursor', () => {
  it('filtra por círculo, tag e área', () => {
    const seeded = fixture.circles.list(fixture.ctx).items;
    const first = seeded.find((circle) => circle.name === 'Família');
    const second = seeded.find((circle) => circle.name === 'Amigos');
    if (first === undefined || second === undefined) {
      throw new Error('faltaram os círculos padrão');
    }
    const tag = fixture.tags.create(fixture.ctx, { name: 'Vizinha' });
    const area = fixture.areas.create(fixture.ctx, { name: 'Casa' });

    const helena = fixture.people.create(fixture.ctx, {
      name: 'Helena',
      circleIds: [first.id],
      tagIds: [tag.id],
      lifeAreaId: area.id,
    });
    fixture.people.create(fixture.ctx, { name: 'Tomás', circleIds: [second.id] });

    expect(
      fixture.people
        .list(fixture.ctx, { circleId: first.id, sort: 'name', limit: 50 })
        .items.map((item) => item.id),
    ).toEqual([helena.id]);
    expect(
      fixture.people
        .list(fixture.ctx, { tagId: tag.id, sort: 'name', limit: 50 })
        .items.map((item) => item.id),
    ).toEqual([helena.id]);
    expect(
      fixture.people
        .list(fixture.ctx, { areaId: area.id, sort: 'name', limit: 50 })
        .items.map((item) => item.id),
    ).toEqual([helena.id]);
  });

  it('filtra por cadência ligada, desligada e vencida', () => {
    const off = fixture.people.create(fixture.ctx, { name: 'Sem cadência' });
    const on = fixture.people.create(fixture.ctx, { name: 'Com cadência', contactEveryDays: 30 });
    const due = fixture.people.create(fixture.ctx, { name: 'Vencida', contactEveryDays: 1 });
    fixture.env.clock.advance(3 * 24 * 60 * 60_000);

    expect(
      fixture.people
        .list(fixture.ctx, { cadence: 'off', sort: 'name', limit: 50 })
        .items.map((item) => item.id),
    ).toEqual([off.id]);
    expect(
      fixture.people
        .list(fixture.ctx, { cadence: 'on', sort: 'name', limit: 50 })
        .items.map((item) => item.id),
    ).toEqual([on.id, due.id]);
    expect(
      fixture.people
        .list(fixture.ctx, { cadence: 'due', sort: 'name', limit: 50 })
        .items.map((item) => item.id),
    ).toEqual([due.id]);
  });

  it('ordena por nome, último contato e prazo', () => {
    const bruno = fixture.people.create(fixture.ctx, { name: 'Bruno' });
    const ana = fixture.people.create(fixture.ctx, { name: 'Ana' });
    expect(
      fixture.people.list(fixture.ctx, { sort: 'name', limit: 50 }).items.map((item) => item.name),
    ).toEqual(['Ana', 'Bruno']);

    fixture.people.addInteraction(fixture.ctx, bruno.id, {
      kind: 'call',
      occurredOn: addDays(today(), -2),
      summary: 'Ligação',
    });
    fixture.people.addInteraction(fixture.ctx, ana.id, {
      kind: 'call',
      occurredOn: addDays(today(), -5),
      summary: 'Ligação',
    });
    expect(
      fixture.people
        .list(fixture.ctx, { sort: 'lastContact', limit: 50 })
        .items.map((item) => item.name),
    ).toEqual(['Bruno', 'Ana']);

    fixture.people.setCadence(fixture.ctx, ana.id, 3, 1);
    fixture.people.setCadence(fixture.ctx, bruno.id, 10, 1);
    expect(
      fixture.people.list(fixture.ctx, { sort: 'due', limit: 50 }).items.map((item) => item.name),
    ).toEqual(['Ana', 'Bruno']);
  });

  it('busca por nome, apelido, empresa, e-mail e dígitos do telefone', () => {
    fixture.people.create(fixture.ctx, {
      name: 'Helena Prado',
      nickname: 'Lena',
      company: 'Ateliê Prado',
      emails: [{ label: 'Pessoal', address: 'helena@atelie.com' }],
      phones: [{ label: 'Celular', number: '(11) 98765-4321' }],
    });
    fixture.people.create(fixture.ctx, { name: 'Tomás Andrade' });

    const ids = (query: string) =>
      fixture.people
        .list(fixture.ctx, { q: query, sort: 'name', limit: 50 })
        .items.map((item) => item.name);
    expect(ids('helena')).toEqual(['Helena Prado']);
    expect(ids('prado')).toEqual(['Helena Prado']);
    expect(ids('lena')).toEqual(['Helena Prado']);
    expect(ids('atelie')).toEqual(['Helena Prado']);
    expect(ids('helena@atelie')).toEqual(['Helena Prado']);
    expect(ids('98765')).toEqual(['Helena Prado']);
    expect(ids('11987654321')).toEqual(['Helena Prado']);
    expect(ids('andrade')).toEqual(['Tomás Andrade']);
  });

  it('pagina por cursor sem repetir nem perder ninguém', () => {
    fixture.people.create(fixture.ctx, { name: 'Ana' });
    fixture.people.create(fixture.ctx, { name: 'Bruno' });
    fixture.people.create(fixture.ctx, { name: 'Carla' });

    const names: string[] = [];
    let cursor: string | undefined;
    for (let round = 0; round < 5; round += 1) {
      const page = fixture.people.list(fixture.ctx, {
        sort: 'name',
        limit: 1,
        ...(cursor === undefined ? {} : { cursor }),
      });
      names.push(...page.items.map((item) => item.name));
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
    }
    expect(names).toEqual(['Ana', 'Bruno', 'Carla']);
  });

  it('recusa cursor inválido', () => {
    expect(() =>
      fixture.people.list(fixture.ctx, { sort: 'name', limit: 10, cursor: 'xx' }),
    ).toThrow(ValidationError);
  });

  it('autocomplete da menção filtra por nome ou apelido e respeita o teto', () => {
    fixture.people.create(fixture.ctx, { name: 'Helena Prado', nickname: 'Lena' });
    fixture.people.create(fixture.ctx, { name: 'Heloísa Lima' });
    fixture.people.create(fixture.ctx, { name: 'Tomás Andrade', nickname: 'Hel' });

    const byName = fixture.people.mentionTargets(fixture.ctx, 'hel', 8);
    expect(byName.map((item) => item.name)).toEqual([
      'Helena Prado',
      'Heloísa Lima',
      'Tomás Andrade',
    ]);
    expect(fixture.people.mentionTargets(fixture.ctx, 'hel', 2)).toHaveLength(2);
    expect(fixture.people.mentionTargets(fixture.ctx, 'lena', 8).map((item) => item.name)).toEqual([
      'Helena Prado',
    ]);
  });

  it('lista as notas que mencionam a pessoa por atualização', () => {
    const person = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const older = fixture.pages.create(fixture.ctx, { title: 'Nota antiga' });
    fixture.links.create(fixture.ctx, {
      sourceType: 'page',
      sourceId: older.id,
      targetType: 'person',
      targetId: person.id,
      relation: 'mentions',
      meta: { name: 'Helena' },
    });
    fixture.env.clock.advance(1_000);
    const newer = fixture.pages.create(fixture.ctx, { title: 'Nota nova' });
    fixture.links.create(fixture.ctx, {
      sourceType: 'page',
      sourceId: newer.id,
      targetType: 'person',
      targetId: person.id,
      relation: 'mentions',
      meta: { name: 'Helena' },
    });

    const notes = fixture.people.notes(fixture.ctx, person.id, { limit: 10 });
    expect(notes.items.map((item) => item.title)).toEqual(['Nota nova', 'Nota antiga']);
    expect(notes.nextCursor).toBeNull();

    const first = fixture.people.notes(fixture.ctx, person.id, { limit: 1 });
    expect(first.items.map((item) => item.title)).toEqual(['Nota nova']);
    expect(first.nextCursor).not.toBeNull();
    const second = fixture.people.notes(fixture.ctx, person.id, {
      limit: 1,
      cursor: first.nextCursor ?? '',
    });
    expect(second.items.map((item) => item.title)).toEqual(['Nota antiga']);
  });

  it('nota de menção de outro dono não aparece, e pessoa alheia responde 404', () => {
    const other = syntheticUser('Outra Pessoa');
    const otherPerson = fixture.people.create(other, { name: 'Alheia' });
    const otherPage = fixture.pages.create(other, { title: 'Nota alheia' });
    fixture.links.create(other, {
      sourceType: 'page',
      sourceId: otherPage.id,
      targetType: 'person',
      targetId: otherPerson.id,
      relation: 'mentions',
      meta: { name: 'Alheia' },
    });
    expect(() => fixture.people.notes(fixture.ctx, otherPerson.id, { limit: 10 })).toThrow(
      NotFoundError,
    );
    expect(fixture.people.notes(other, otherPerson.id, { limit: 10 }).items).toHaveLength(1);
  });
});

describe('busca: pessoa viva e do dono', () => {
  function hits(term: string) {
    return fixture.search.query(fixture.ctx, { q: term, limit: 10 }).items;
  }

  it('acha a pessoa e some da busca quando ela é apagada, voltando no desfazer', () => {
    const created = fixture.people.create(fixture.ctx, { name: 'Helena Prado' });
    expect(hits('helena')[0]).toMatchObject({ entityType: 'person', entityId: created.id });
    const docOf = () =>
      fixture.handle.db
        .select()
        .from(searchDocs)
        .where(
          and(
            eq(searchDocs.userId, fixture.ctx.userId),
            eq(searchDocs.entityType, 'person'),
            eq(searchDocs.entityId, created.id),
          ),
        )
        .get();
    expect(docOf()).toBeDefined();

    fixture.people.remove(fixture.ctx, created.id);
    expect(hits('helena')).toEqual([]);
    expect(docOf()).toBeUndefined();

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'person_delete' })
      .items.find((item) => item.entityId === created.id);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(hits('helena')[0]).toMatchObject({ entityType: 'person', entityId: created.id });
    expect(docOf()).toBeDefined();
  });

  it('não devolve entrada de índice que aponta para pessoa de outro dono', () => {
    const other = syntheticUser('Outra Pessoa');
    const otherPerson = fixture.people.create(other, { name: 'Fantasma' });
    searchIndex.upsert(
      fixture.handle,
      {
        userId: fixture.ctx.userId,
        entityType: 'person',
        entityId: otherPerson.id,
        title: 'Fantasma',
        body: '',
      },
      fixture.env.clock.now(),
    );

    expect(hits('fantasma')).toEqual([]);
    expect(
      fixture.search.query(other, { q: 'fantasma', limit: 10 }).items.map((item) => item.entityId),
    ).toEqual([otherPerson.id]);
  });
});
