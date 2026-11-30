import path from 'node:path';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decryptBlob, encryptBlob } from '@cupula/crypto';
import {
  cupolaMembers,
  cupolas,
  dreamBoardItems,
  dreamLinks,
  dreams,
  files,
  lifeAreas,
  links as linksTable,
  newId,
  pages,
  tags,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { DEFAULT_TIME_ZONE, addDays, formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createDreamBoardsService } from './dream-boards.ts';
import type { DreamBoardsService } from './dream-boards.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createDreamImagesService } from './dream-images.ts';
import type { DreamImagesService } from './dream-images.ts';
import { createGoalsService } from './goals.ts';
import { refreshReminderHorizon } from './reminder-horizon.ts';
import { createRemindersService } from './reminders.ts';
import { createSettingsService } from './settings.ts';
import { createProjectsService } from './projects.ts';
import { createFakeImageSearchClient } from '../test-support/dreams-fake-openverse.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly dreams: DreamsService;
  readonly boards: DreamBoardsService;
  readonly activity: ActivityService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-dreams-teste')),
    filesKey: Buffer.alloc(32, 91),
    dbKey: Buffer.alloc(32, 92),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    dreams: createDreamsService(core),
    boards: createDreamBoardsService(core),
    activity: createActivityService(core),
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function seedGoal(): string {
  return createGoalsService(fixture.core).create(fixture.ctx, { title: 'Meta', kind: 'boolean' })
    .id;
}

function seedProject(): string {
  return createProjectsService(fixture.core).create(fixture.ctx, { name: 'Reforma' }).id;
}

function today(): string {
  return formatDay(fixture.env.clock.now(), DEFAULT_TIME_ZONE);
}

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra', fixture.env.clock.now);
}

function seedCupola(
  owner: Ctx,
  members: readonly { readonly ctx: Ctx; readonly role: 'owner' | 'editor' | 'viewer' }[],
): string {
  const cupolaId = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(cupolas)
    .values({
      id: cupolaId,
      userId: owner.userId,
      createdAt: now,
      updatedAt: now,
      name: `Casa ${cupolaId.slice(0, 4)}`,
      isPersonal: false,
      revision: 1,
    })
    .run();
  for (const member of members) {
    fixture.handle.db
      .insert(cupolaMembers)
      .values({
        id: newId(),
        userId: member.ctx.userId,
        createdAt: now,
        updatedAt: now,
        cupolaId,
        role: member.role,
        revision: 1,
      })
      .run();
  }
  return cupolaId;
}

function seedArea(ownerId: string, name = 'Lar'): string {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(lifeAreas)
    .values({ id, userId: ownerId, name, createdAt: now, updatedAt: now, position: 0 })
    .run();
  return id;
}

function seedTag(ownerId: string, name: string): string {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(tags)
    .values({
      id,
      userId: ownerId,
      name,
      nameKey: name.toLowerCase(),
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

async function seedPair(
  ownerId: string,
  label: string,
): Promise<{ readonly fileId: string; readonly thumbFileId: string; readonly bytes: Buffer }> {
  const contents = Buffer.from(`imagem-${label}`, 'utf8');
  const fileId = newId();
  const thumbFileId = newId();
  const now = fixture.env.clock.now();
  for (const [id, bytes] of [
    [fileId, contents],
    [thumbFileId, Buffer.from(`mini-${label}`, 'utf8')],
  ] as const) {
    await fixture.core.fileStore.put(id, encryptBlob(fixture.core.filesKey, bytes, id));
    fixture.handle.db
      .insert(files)
      .values({
        id,
        userId: ownerId,
        storageKey: id,
        sha256: 'a'.repeat(64),
        mime: 'image/webp',
        size: bytes.length,
        originalName: `${label}.webp`,
        width: 2_560,
        height: 1_440,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
  return { fileId, thumbFileId, bytes: contents };
}

async function plainOf(fileId: string): Promise<Buffer> {
  const blob = await fixture.core.fileStore.get(fileId);
  return decryptBlob(fixture.core.filesKey, blob, fileId);
}

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
    return undefined;
  } catch (error) {
    return error instanceof Error && 'code' in error && typeof error.code === 'string'
      ? error.code
      : undefined;
  }
}

function seedPage(ownerId: string, title: string, cupolaId: string | null = null): string {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(pages)
    .values({
      id,
      userId: ownerId,
      title,
      titleKey: title.toLowerCase(),
      cupolaId,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function seedItemRow(boardId: string, ownerId: string, index: number): void {
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(dreamBoardItems)
    .values({
      id: newId(),
      userId: ownerId,
      createdAt: now,
      updatedAt: now,
      boardId,
      kind: 'text',
      text: `Item ${String(index)}`,
      textStyle: 'phrase',
      x: 0,
      y: 0,
      width: 240,
      height: 180,
      rotation: 0,
      z: index,
      mosaicPosition: index,
      revision: 1,
    })
    .run();
}

function seedDreamRow(ownerId: string, index: number): void {
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(dreams)
    .values({
      id: newId(),
      userId: ownerId,
      createdAt: now,
      updatedAt: now,
      title: `Sonho ${String(index)}`,
      horizonKind: 'someday',
      status: 'dreaming',
      position: index,
      revision: 1,
    })
    .run();
}

describe('DreamsService', () => {
  it('cria o sonho com escopo pessoal, tags e horizonte', () => {
    const areaId = seedArea(fixture.ctx.userId);
    const tagId = seedTag(fixture.ctx.userId, 'casa');
    const dream = fixture.dreams.create(fixture.ctx, {
      title: 'Casa de pedra com vista para o mar',
      phrase: 'Acordar com o mar ao fundo.',
      lifeAreaId: areaId,
      horizon: { kind: 'year', year: 2027 },
      tagIds: [tagId],
    });
    expect(dream.title).toBe('Casa de pedra com vista para o mar');
    expect(dream.myRole).toBeNull();
    expect(dream.cupolaId).toBeNull();
    expect(dream.status).toBe('dreaming');
    expect(dream.horizon).toEqual({ kind: 'year', year: 2027, day: null });
    expect(dream.tagIds).toEqual([tagId]);
    expect(dream.lifeAreaId).toBe(areaId);
    expect(dream.position).toBe(0);
    expect(dream.revision).toBe(1);
    expect(dream.boards).toEqual([]);
  });

  it('cria o sonho no escopo do quadro quando o cupolaId não vem', () => {
    const cupolaId = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const board = fixture.boards.create(fixture.ctx, {
      name: 'Casa',
      cupolaId,
      background: 'paper',
    });
    const dream = fixture.dreams.create(fixture.ctx, {
      title: 'Casa de pedra',
      boardId: board.id,
    });
    expect(dream.cupolaId).toBe(cupolaId);
    expect(dream.myRole).toBe('owner');
    expect(dream.boardIds).toEqual([board.id]);
    expect(fixture.boards.get(fixture.ctx, board.id).dreams.map((entry) => entry.id)).toEqual([
      dream.id,
    ]);
  });

  it('recusa o cupolaId que diverge do quadro', () => {
    const first = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const second = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const board = fixture.boards.create(fixture.ctx, {
      name: 'Casa',
      cupolaId: first,
      background: 'paper',
    });
    expect(() =>
      fixture.dreams.create(fixture.ctx, {
        title: 'Casa de pedra',
        boardId: board.id,
        cupolaId: second,
      }),
    ).toThrow(ValidationError);
    expect(fixture.dreams.list(fixture.ctx, { limit: 50 }).items).toEqual([]);
  });

  it('edita com revisão e recusa revisão vencida', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Farol' });
    const updated = fixture.dreams.update(fixture.ctx, dream.id, dream.revision, {
      title: 'Morar perto de um farol',
      horizon: { kind: 'someday' },
    });
    expect(updated.title).toBe('Morar perto de um farol');
    expect(updated.revision).toBe(2);
    expect(() =>
      fixture.dreams.update(fixture.ctx, dream.id, dream.revision, { title: 'Outro' }),
    ).toThrow(ConflictError);
  });

  it('recusa área de outro dono', () => {
    const other = syntheticUser('Outra');
    const areaId = seedArea(other.userId);
    expect(() => fixture.dreams.create(fixture.ctx, { title: 'Casa', lifeAreaId: areaId })).toThrow(
      NotFoundError,
    );
  });

  it('lista os ativos e filtra por área, tag, horizonte e busca', () => {
    const areaId = seedArea(fixture.ctx.userId, 'Viagem');
    const tagId = seedTag(fixture.ctx.userId, 'mar');
    const first = fixture.dreams.create(fixture.ctx, {
      title: 'Casa de pedra',
      phrase: 'Com vista para o mar',
      lifeAreaId: areaId,
      tagIds: [tagId],
      horizon: { kind: 'year', year: 2027 },
    });
    fixture.dreams.create(fixture.ctx, { title: 'Farol', horizon: { kind: 'someday' } });
    expect(fixture.dreams.list(fixture.ctx, { limit: 10 }).items).toHaveLength(2);
    expect(fixture.dreams.list(fixture.ctx, { limit: 10, areaId }).items.map((d) => d.id)).toEqual([
      first.id,
    ]);
    expect(fixture.dreams.list(fixture.ctx, { limit: 10, tagId }).items.map((d) => d.id)).toEqual([
      first.id,
    ]);
    expect(
      fixture.dreams.list(fixture.ctx, { limit: 10, horizon: 'year' }).items.map((d) => d.id),
    ).toEqual([first.id]);
    expect(fixture.dreams.list(fixture.ctx, { limit: 10, q: 'farol' }).items).toHaveLength(1);
    const page = fixture.dreams.list(fixture.ctx, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).not.toBeNull();
    const next = fixture.dreams.list(fixture.ctx, {
      limit: 1,
      cursor: page.nextCursor ?? undefined,
    });
    expect(next.items).toHaveLength(1);
    expect(next.items[0]?.id).not.toBe(page.items[0]?.id);
  });

  it('apaga e tira de todos os quadros', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa', boardId: board.id });
    expect(fixture.dreams.impact(fixture.ctx, dream.id)).toEqual({
      boards: 1,
      links: 0,
      mentions: 0,
    });
    expect(fixture.dreams.remove(fixture.ctx, dream.id)).toEqual({
      boards: 1,
      links: 0,
      mentions: 0,
    });
    expect(fixture.dreams.list(fixture.ctx, { limit: 10 }).items).toEqual([]);
    expect(fixture.boards.get(fixture.ctx, board.id).items).toEqual([]);
    expect(() => fixture.dreams.get(fixture.ctx, dream.id)).toThrow(NotFoundError);
  });

  it('marca realizado e leva de volta', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const day = addDays(today(), -3);
    const realized = fixture.dreams.realize(fixture.ctx, dream.id, {
      day,
      note: 'Foi lindo.',
    });
    expect(realized.status).toBe('realized');
    expect(realized.realized).toEqual({ day, note: 'Foi lindo.', photo: null });
    const timeline = fixture.dreams.realizedTimeline(fixture.ctx, {});
    expect(timeline.total).toBe(1);
    expect(timeline.years[0]?.year).toBe(Number(day.slice(0, 4)));
    expect(timeline.years[0]?.dreams[0]?.id).toBe(dream.id);
    expect(() =>
      fixture.dreams.realize(fixture.ctx, dream.id, { day: addDays(today(), 1) }),
    ).toThrow(ValidationError);
    const back = fixture.dreams.unrealize(fixture.ctx, dream.id);
    expect(back.status).toBe('dreaming');
    expect(back.realized).toBeNull();
  });

  it('leva de volta para "a caminho" quando há ligação', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const now = fixture.env.clock.now();
    fixture.handle.db
      .insert(dreamLinks)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        dreamId: dream.id,
        targetType: 'goal',
        targetId: seedGoal(),
        revision: 1,
      })
      .run();
    fixture.dreams.realize(fixture.ctx, dream.id, { day: addDays(today(), -1) });
    const back = fixture.dreams.unrealize(fixture.ctx, dream.id);
    expect(back.status).toBe('on_the_way');
  });

  it('valida o par de arquivos da imagem pelo escopo', async () => {
    const pair = await seedPair(fixture.ctx.userId, 'casa');
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const withImage = fixture.dreams.setImage(fixture.ctx, dream.id, {
      fileId: pair.fileId,
      thumbFileId: pair.thumbFileId,
      source: 'upload',
    });
    expect(withImage.image).toEqual({
      fileId: pair.fileId,
      thumbFileId: pair.thumbFileId,
      source: 'upload',
    });
    const other = syntheticUser('Outra');
    const foreign = await seedPair(other.userId, 'alheia');
    expect(() =>
      fixture.dreams.setImage(fixture.ctx, dream.id, {
        fileId: foreign.fileId,
        thumbFileId: foreign.thumbFileId,
        source: 'upload',
      }),
    ).toThrow(NotFoundError);
    const cleared = fixture.dreams.setImage(fixture.ctx, dream.id, null);
    expect(cleared.image).toBeNull();
  });

  it('devolve o sonho do dia a partir do principal pessoal', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    fixture.dreams.create(fixture.ctx, { title: 'Sem frase', boardId: board.id });
    expect(fixture.dreams.today(fixture.ctx)).toBeNull();
    const candidate = fixture.dreams.create(fixture.ctx, {
      title: 'Casa',
      phrase: 'Com vista para o mar',
      boardId: board.id,
    });
    const todayDream = fixture.dreams.today(fixture.ctx);
    expect(todayDream?.boardId).toBe(board.id);
    expect(todayDream?.dream.id).toBe(candidate.id);
  });

  it('copia entre escopos recifrando os arquivos', async () => {
    const owner = syntheticUser('Dona');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: fixture.ctx, role: 'editor' },
    ]);
    const pair = await seedPair(owner.userId, 'casa');
    const source = fixture.dreams.create(owner, {
      title: 'Casa de pedra',
      phrase: 'Com vista para o mar',
      cupolaId,
      horizon: { kind: 'year', year: 2027 },
      image: { fileId: pair.fileId, thumbFileId: pair.thumbFileId, source: 'upload' },
    });
    const copy = await fixture.dreams.copyTo(fixture.ctx, source.id, null);
    expect(copy.id).not.toBe(source.id);
    expect(copy.cupolaId).toBeNull();
    expect(copy.myRole).toBeNull();
    expect(copy.status).toBe('dreaming');
    expect(copy.title).toBe('Casa de pedra');
    expect(copy.image?.fileId).not.toBe(pair.fileId);
    expect(copy.progress).toEqual([]);
    const copiedRow = fixture.handle.db.select().from(dreams).where(eq(dreams.id, copy.id)).get();
    expect(copiedRow?.userId).toBe(fixture.ctx.userId);
    const copiedFile = fixture.handle.db
      .select()
      .from(files)
      .where(eq(files.id, copy.image?.fileId ?? ''))
      .get();
    expect(copiedFile?.userId).toBe(fixture.ctx.userId);
    const original = await plainOf(pair.fileId);
    const copied = await plainOf(copy.image?.fileId ?? '');
    expect(copied.equals(original)).toBe(true);
    const entry = fixture.activity.list(fixture.ctx, {
      limit: 10,
      entityType: 'dream_copy',
      entityId: copy.id,
    }).items[0];
    expect(entry?.undoable).toBe(true);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(
      fixture.handle.db.select().from(dreams).where(eq(dreams.id, copy.id)).get()?.deletedAt,
    ).not.toBeNull();
    const copiedFileAfter = fixture.handle.db
      .select()
      .from(files)
      .where(eq(files.id, copy.image?.fileId ?? ''))
      .get();
    expect(copiedFileAfter?.deletedAt).not.toBeNull();
  });

  it('reordena dentro do mesmo escopo', () => {
    const first = fixture.dreams.create(fixture.ctx, { title: 'Primeiro' });
    const second = fixture.dreams.create(fixture.ctx, { title: 'Segundo' });
    fixture.dreams.reorder(fixture.ctx, [second.id, first.id]);
    const list = fixture.dreams.list(fixture.ctx, { limit: 10 }).items;
    expect(list.map((dream) => dream.id)).toEqual([second.id, first.id]);
  });

  it('aplica a matriz de papel da cúpula', () => {
    const owner = syntheticUser('Dona');
    const viewer = syntheticUser('Leitora');
    const outsider = syntheticUser('Estranha');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: fixture.ctx, role: 'editor' },
      { ctx: viewer, role: 'viewer' },
    ]);
    const board = fixture.boards.create(owner, { name: 'Casa', cupolaId, background: 'paper' });
    const dream = fixture.dreams.create(owner, { title: 'Casa', cupolaId, boardId: board.id });
    expect(fixture.dreams.get(fixture.ctx, dream.id).myRole).toBe('editor');
    expect(fixture.dreams.get(viewer, dream.id).myRole).toBe('viewer');
    expect(() => fixture.dreams.get(outsider, dream.id)).toThrow(NotFoundError);
    expect(() =>
      fixture.dreams.update(viewer, dream.id, dream.revision, { title: 'Outro' }),
    ).toThrow(ForbiddenError);
    const edited = fixture.dreams.update(fixture.ctx, dream.id, dream.revision, {
      title: 'Casa na praia',
    });
    expect(edited.title).toBe('Casa na praia');
    expect(() => fixture.dreams.remove(fixture.ctx, dream.id)).toThrow(ForbiddenError);
    expect(fixture.dreams.remove(owner, dream.id).boards).toBe(1);
  });
});

describe('DreamsService — revisão B2', () => {
  it('desfaz a exclusão devolvendo itens com geometria, ligações, tags e menções', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const tagId = seedTag(fixture.ctx.userId, 'casa');
    const dream = fixture.dreams.create(fixture.ctx, {
      title: 'Casa',
      tagIds: [tagId],
      boardId: board.id,
      at: { x: 12, y: 34 },
    });
    const now = fixture.env.clock.now();
    fixture.handle.db
      .insert(dreamLinks)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        dreamId: dream.id,
        targetType: 'goal',
        targetId: seedGoal(),
        revision: 1,
      })
      .run();
    fixture.handle.db
      .insert(linksTable)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        sourceType: 'page',
        sourceId: newId(),
        targetType: 'dream',
        targetId: dream.id,
        relation: 'mentions',
      })
      .run();
    expect(fixture.dreams.impact(fixture.ctx, dream.id)).toEqual({
      boards: 1,
      links: 1,
      mentions: 1,
    });
    fixture.dreams.remove(fixture.ctx, dream.id);
    const entry = fixture.activity.list(fixture.ctx, {
      limit: 10,
      entityType: 'dream_delete',
      entityId: dream.id,
    }).items[0];
    expect(entry?.action).toBe('delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    const restored = fixture.dreams.get(fixture.ctx, dream.id);
    expect(restored.tagIds).toEqual([tagId]);
    expect(fixture.dreams.impact(fixture.ctx, dream.id)).toEqual({
      boards: 1,
      links: 1,
      mentions: 1,
    });
    const item = fixture.boards.get(fixture.ctx, board.id).items[0];
    expect(item?.x).toBe(12);
    expect(item?.y).toBe(34);
  });

  it('recusa dia futuro, grava a foto pelo par e agrupa os realizados por ano', async () => {
    const area = seedArea(fixture.ctx.userId, 'Lar');
    const other = seedArea(fixture.ctx.userId, 'Viagem');
    const first = fixture.dreams.create(fixture.ctx, { title: 'Um', lifeAreaId: area });
    const second = fixture.dreams.create(fixture.ctx, { title: 'Dois', lifeAreaId: area });
    const third = fixture.dreams.create(fixture.ctx, { title: 'Três', lifeAreaId: other });
    fixture.dreams.realize(fixture.ctx, first.id, { day: '2024-05-10' });
    fixture.dreams.realize(fixture.ctx, second.id, { day: '2024-06-01' });
    fixture.dreams.realize(fixture.ctx, third.id, { day: '2025-01-02' });
    const timeline = fixture.dreams.realizedTimeline(fixture.ctx, {});
    expect(timeline.total).toBe(3);
    expect(timeline.years.map((year) => year.year)).toEqual([2025, 2024]);
    expect(timeline.years[1]?.dreams.map((dream) => dream.id)).toEqual([second.id, first.id]);
    const byArea = fixture.dreams.realizedTimeline(fixture.ctx, { areaId: area });
    expect(byArea.total).toBe(2);
    expect(byArea.years).toHaveLength(1);
    const pair = await seedPair(fixture.ctx.userId, 'realizado');
    const withPhoto = fixture.dreams.create(fixture.ctx, { title: 'Quatro' });
    expect(() =>
      fixture.dreams.realize(fixture.ctx, withPhoto.id, {
        day: addDays(today(), 1),
        photo: { fileId: pair.fileId, thumbFileId: pair.thumbFileId, source: 'upload' },
      }),
    ).toThrow(ValidationError);
    const realized = fixture.dreams.realize(fixture.ctx, withPhoto.id, {
      day: '2026-02-02',
      photo: { fileId: pair.fileId, thumbFileId: pair.thumbFileId, source: 'upload' },
    });
    expect(realized.realized?.photo).toEqual({
      fileId: pair.fileId,
      thumbFileId: pair.thumbFileId,
    });
  });

  it('filtra o mural por cúpula', () => {
    const cupolaId = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const cupolaDream = fixture.dreams.create(fixture.ctx, {
      title: 'Casa da cúpula',
      cupolaId,
    });
    const personal = fixture.dreams.create(fixture.ctx, { title: 'Pessoal' });
    fixture.dreams.realize(fixture.ctx, cupolaDream.id, { day: '2024-03-04' });
    fixture.dreams.realize(fixture.ctx, personal.id, { day: '2024-03-05' });
    const filtered = fixture.dreams.realizedTimeline(fixture.ctx, { cupolaId });
    expect(filtered.total).toBe(1);
    expect(filtered.years[0]?.dreams[0]?.id).toBe(cupolaDream.id);
    expect(fixture.dreams.realizedTimeline(fixture.ctx, {}).total).toBe(2);
  });

  it('não repete o sonho do dia anterior e ignora realizado e sem imagem nem frase', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    fixture.dreams.create(fixture.ctx, { title: 'Sem frase', boardId: board.id });
    expect(fixture.dreams.today(fixture.ctx)).toBeNull();
    const first = fixture.dreams.create(fixture.ctx, {
      title: 'Casa',
      phrase: 'Com vista para o mar',
      boardId: board.id,
    });
    const second = fixture.dreams.create(fixture.ctx, {
      title: 'Farol',
      phrase: 'Morar perto do mar',
      boardId: board.id,
    });
    const dayOne = fixture.dreams.today(fixture.ctx)?.dream.id;
    expect([first.id, second.id]).toContain(dayOne);
    fixture.env.clock.advance(24 * 60 * 60_000);
    const dayTwo = fixture.dreams.today(fixture.ctx)?.dream.id;
    expect(dayTwo).not.toBe(dayOne);
    fixture.dreams.realize(fixture.ctx, dayTwo ?? '', { day: addDays(today(), -1) });
    const dayThree = fixture.dreams.today(fixture.ctx)?.dream.id;
    expect([first.id, second.id]).toContain(dayThree);
    expect(dayThree).not.toBe(dayTwo);
  });

  it('aceita o sonho do dia só com imagem', async () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const pair = await seedPair(fixture.ctx.userId, 'dia');
    const withImage = fixture.dreams.create(fixture.ctx, {
      title: 'Só imagem',
      boardId: board.id,
      image: { fileId: pair.fileId, thumbFileId: pair.thumbFileId, source: 'upload' },
    });
    expect(fixture.dreams.today(fixture.ctx)?.dream.id).toBe(withImage.id);
  });

  it('recusa mais de 20 tags e mais de 1 000 sonhos com conflito', () => {
    const tagIds = Array.from({ length: 21 }, (_, index) =>
      seedTag(fixture.ctx.userId, `tag-${String(index)}`),
    );
    expect(codeOf(() => fixture.dreams.create(fixture.ctx, { title: 'Casa', tagIds }))).toBe(
      'conflict',
    );
    fixture.core.transaction(() => {
      for (let index = 0; index < 1_000; index += 1) {
        seedDreamRow(fixture.ctx.userId, index);
      }
    });
    expect(codeOf(() => fixture.dreams.create(fixture.ctx, { title: 'Mais um' }))).toBe('conflict');
  });

  it('conta quadros, ligações e menções no impacto', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa', boardId: board.id });
    const now = fixture.env.clock.now();
    fixture.handle.db
      .insert(dreamLinks)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        dreamId: dream.id,
        targetType: 'project',
        targetId: seedProject(),
        revision: 1,
      })
      .run();
    fixture.handle.db
      .insert(linksTable)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        sourceType: 'page',
        sourceId: newId(),
        targetType: 'dream',
        targetId: dream.id,
        relation: 'mentions',
      })
      .run();
    expect(fixture.dreams.impact(fixture.ctx, dream.id)).toEqual({
      boards: 1,
      links: 1,
      mentions: 1,
    });
  });

  it('liga e desliga a nota, com uma nota por sonho', () => {
    const page = seedPage(fixture.ctx.userId, 'Casa');
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const linked = fixture.dreams.setPage(fixture.ctx, dream.id, page);
    expect(linked.page).toEqual({ id: page, title: 'Casa' });
    const other = fixture.dreams.create(fixture.ctx, { title: 'Outro' });
    expect(() => fixture.dreams.setPage(fixture.ctx, other.id, page)).toThrow(ConflictError);
    const foreign = syntheticUser('Outra');
    const foreignPage = seedPage(foreign.userId, 'Alheia');
    expect(() => fixture.dreams.setPage(fixture.ctx, other.id, foreignPage)).toThrow(NotFoundError);
    const unlinked = fixture.dreams.setPage(fixture.ctx, dream.id, null);
    expect(unlinked.page).toBeNull();
  });

  it('copia do pessoal para a cúpula e da cúpula para o pessoal com as tags', async () => {
    const tagIds = [seedTag(fixture.ctx.userId, 'casa'), seedTag(fixture.ctx.userId, 'mar')];
    const personal = fixture.dreams.create(fixture.ctx, {
      title: 'Casa',
      tagIds,
      horizon: { kind: 'year', year: 2027 },
    });
    const cupolaId = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const toCupola = await fixture.dreams.copyTo(fixture.ctx, personal.id, cupolaId);
    expect(toCupola.cupolaId).toBe(cupolaId);
    expect(toCupola.tagIds).toEqual([...tagIds].sort());
    expect(toCupola.myRole).toBe('owner');
    const back = await fixture.dreams.copyTo(fixture.ctx, toCupola.id, null);
    expect(back.cupolaId).toBeNull();
    expect(back.tagIds).toEqual([...tagIds].sort());
    expect(back.horizon).toEqual({ kind: 'year', year: 2027, day: null });
  });

  it('viewer da cúpula não copia para a cúpula, mas copia para o pessoal', async () => {
    const owner = syntheticUser('Dona');
    const viewer = syntheticUser('Leitora');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: viewer, role: 'viewer' },
    ]);
    const dream = fixture.dreams.create(owner, { title: 'Casa', cupolaId });
    await expect(fixture.dreams.copyTo(viewer, dream.id, cupolaId)).rejects.toThrow(ForbiddenError);
    const personal = await fixture.dreams.copyTo(viewer, dream.id, null);
    expect(personal.cupolaId).toBeNull();
    expect(personal.myRole).toBeNull();
  });
});

describe('biblioteca: sonhos em nenhum quadro (2.5)', () => {
  it('devolve só os sonhos sem item vivo em quadro algum', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const onBoard = fixture.dreams.create(fixture.ctx, {
      title: 'Casa de pedra',
      boardId: board.id,
    });
    const loose = fixture.dreams.create(fixture.ctx, { title: 'Morar perto de um farol' });

    const idsOfNone = () =>
      fixture.dreams.list(fixture.ctx, { boardId: 'none', limit: 50 }).items.map((item) => item.id);
    expect(idsOfNone()).toEqual([loose.id]);
    expect(
      fixture.dreams
        .list(fixture.ctx, { boardId: board.id, limit: 50 })
        .items.map((item) => item.id),
    ).toEqual([onBoard.id]);

    fixture.boards.remove(fixture.ctx, board.id);
    expect(idsOfNone().sort()).toEqual([onBoard.id, loose.id].sort());
  });
});
describe('copiar entre escopos pelo serviço de imagens (2.12)', () => {
  it('usa o copyPair injetado para recifrar o par no destino', async () => {
    const pair = await seedPair(fixture.ctx.userId, 'casa');
    const personal = fixture.dreams.create(fixture.ctx, {
      title: 'Casa',
      image: { fileId: pair.fileId, thumbFileId: pair.thumbFileId, source: 'upload' },
    });
    const cupolaId = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const real = createDreamImagesService(fixture.core, {
      client: createFakeImageSearchClient().client,
    });
    const calls: { readonly cupolaId: string | null }[] = [];
    const spy: DreamImagesService = {
      ...real,
      copyPair: (servicoCtx, filePair, scope) => {
        calls.push(scope);
        return real.copyPair(servicoCtx, filePair, scope);
      },
    };

    const copied = await createDreamsService(fixture.core, { images: spy }).copyTo(
      fixture.ctx,
      personal.id,
      cupolaId,
    );

    expect(calls).toEqual([{ cupolaId }]);
    expect(copied.image?.fileId).not.toBe(pair.fileId);
    const copyId = copied.image?.fileId ?? '';
    const source = decryptBlob(
      fixture.core.filesKey,
      await fixture.core.fileStore.get(pair.fileId),
      pair.fileId,
    );
    const destination = decryptBlob(
      fixture.core.filesKey,
      await fixture.core.fileStore.get(copyId),
      copyId,
    );
    expect(destination.equals(source)).toBe(true);
  });
});

describe('correções da revisão: escopo, tetos, nota e cursor', () => {
  it('recusa criar o sonho já no quadro com 300 itens', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    fixture.core.transaction(() => {
      for (let index = 0; index < 300; index += 1) {
        seedItemRow(board.id, fixture.ctx.userId, index);
      }
    });
    expect(
      codeOf(() => fixture.dreams.create(fixture.ctx, { title: 'Sonho 301', boardId: board.id })),
    ).toBe('conflict');
    expect(fixture.boards.get(fixture.ctx, board.id).items).toHaveLength(300);
    expect(fixture.dreams.list(fixture.ctx, { limit: 50 }).items).toEqual([]);
  });

  it('recusa copiar o sonho acima de 1 000 sonhos', async () => {
    const cupolaId = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const source = fixture.dreams.create(fixture.ctx, { title: 'Casa', cupolaId });
    fixture.core.transaction(() => {
      for (let index = 0; index < 999; index += 1) {
        seedDreamRow(fixture.ctx.userId, index);
      }
    });
    await expect(fixture.dreams.copyTo(fixture.ctx, source.id, null)).rejects.toThrow(
      ConflictError,
    );
  });

  it('não herda a área da vida de outro membro ao copiar para o pessoal', async () => {
    const owner = syntheticUser('Dona');
    const editor = syntheticUser('Editora');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: editor, role: 'editor' },
    ]);
    const areaId = seedArea(owner.userId);
    const dream = fixture.dreams.create(owner, {
      title: 'Casa de pedra',
      cupolaId,
      lifeAreaId: areaId,
    });
    const copy = await fixture.dreams.copyTo(editor, dream.id, null);
    expect(copy.lifeAreaId).toBeNull();
  });

  it('cria o sonho já ligado à nota na mesma transação', () => {
    const pageId = seedPage(fixture.ctx.userId, 'A casa');
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa de pedra', pageId });
    expect(dream.page).toEqual({ id: pageId, title: 'A casa' });
    expect(fixture.dreams.get(fixture.ctx, dream.id).page?.id).toBe(pageId);
  });

  it('pagina por nome na mesma ordem de bytes do SQLite', () => {
    const replacement = fixture.dreams.create(fixture.ctx, { title: '\uFFFD' });
    const emoji = fixture.dreams.create(fixture.ctx, { title: '😀' });
    const first = fixture.dreams.list(fixture.ctx, { sort: 'name', limit: 1 });
    expect(first.items.map((item) => item.id)).toEqual([replacement.id]);
    const second = fixture.dreams.list(fixture.ctx, {
      sort: 'name',
      limit: 1,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.items.map((item) => item.id)).toEqual([emoji.id]);
  });

  it('recusa na criação a nota de outro escopo', () => {
    const other = syntheticUser('Outra');
    const pageId = seedPage(other.userId, 'Nota alheia');
    expect(() => fixture.dreams.create(fixture.ctx, { title: 'Casa de pedra', pageId })).toThrow(
      NotFoundError,
    );
    expect(fixture.dreams.list(fixture.ctx, { limit: 50 }).items).toEqual([]);
  });

  it('mantém a área do próprio sonho ao copiar para o pessoal', async () => {
    const cupolaId = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const areaId = seedArea(fixture.ctx.userId);
    const dream = fixture.dreams.create(fixture.ctx, {
      title: 'Casa de pedra',
      cupolaId,
      lifeAreaId: areaId,
    });
    const copy = await fixture.dreams.copyTo(fixture.ctx, dream.id, null);
    expect(copy.lifeAreaId).toBe(areaId);
  });

  it('apaga o sonho e limpa na hora o aviso de realizado', () => {
    const goals = createGoalsService(fixture.core);
    const goal = goals.create(fixture.ctx, { title: 'Juntar a entrada', kind: 'boolean' });
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa de pedra' });
    goals.complete(fixture.ctx, goal.id);
    const now = fixture.env.clock.now();
    fixture.handle.db
      .insert(dreamLinks)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        dreamId: dream.id,
        targetType: 'goal',
        targetId: goal.id,
        revision: 1,
      })
      .run();
    createSettingsService(fixture.core).patch(fixture.ctx, {
      review: { reminder: { enabled: false, weekday: 0, time: '18:00' } },
    });
    refreshReminderHorizon(fixture.core, fixture.ctx);
    const reminders = createRemindersService(fixture.core);
    expect(reminders.list(fixture.ctx, { limit: 100 }).items.map((row) => row.entityType)).toEqual([
      'dream_realized',
    ]);
    fixture.dreams.remove(fixture.ctx, dream.id);
    expect(reminders.list(fixture.ctx, { limit: 100 }).items).toEqual([]);
  });
});

const STATEMENT_PATTERN = /^\s*(?:select|insert|update|delete|with)\b/iu;

function countQueries(run: () => void): number {
  const prototype: object = Database.prototype;
  const original: unknown = Reflect.get(prototype, 'prepare');
  if (typeof original !== 'function') {
    throw new Error('O driver SQLite não expõe o prepare.');
  }
  let count = 0;
  const counted = function countedPrepare(this: unknown, source: string): unknown {
    if (STATEMENT_PATTERN.test(source)) {
      count += 1;
    }
    return Reflect.apply(original, this, [source]);
  };
  if (!Reflect.set(prototype, 'prepare', counted)) {
    throw new Error('Não foi possível instrumentar o prepare do driver.');
  }
  try {
    run();
  } finally {
    Reflect.set(prototype, 'prepare', original);
  }
  return count;
}

function linkGoal(dreamId: string, goalId: string): void {
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(dreamLinks)
    .values({
      id: newId(),
      userId: fixture.ctx.userId,
      createdAt: now,
      updatedAt: now,
      dreamId,
      targetType: 'goal',
      targetId: goalId,
      revision: 1,
    })
    .run();
}

describe('leitura em lote da biblioteca e do sonho do dia (fase 9, 6.9)', () => {
  it('lê o quadro principal e os candidatos do dia numa consulta só', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    for (let index = 0; index < 6; index += 1) {
      fixture.dreams.create(fixture.ctx, {
        title: `Sonho ${String(index)}`,
        phrase: 'Uma frase.',
        boardId: board.id,
        at: { x: index, y: index },
      });
    }
    const queries = countQueries(() => {
      fixture.dreams.today(fixture.ctx);
    });
    expect(queries).toBe(3);
  });

  it('lista a biblioteca com o mesmo número de consultas em qualquer página', () => {
    const goals = createGoalsService(fixture.core);
    for (let index = 0; index < 12; index += 1) {
      const dream = fixture.dreams.create(fixture.ctx, {
        title: `Sonho ${String(index)}`,
        phrase: 'Uma frase.',
      });
      if (index < 6) {
        const goal = goals.create(fixture.ctx, {
          title: `Meta ${String(index)}`,
          kind: 'boolean',
        });
        linkGoal(dream.id, goal.id);
      }
    }
    const shortPage = countQueries(() => {
      fixture.dreams.list(fixture.ctx, { limit: 2 });
    });
    const longPage = countQueries(() => {
      fixture.dreams.list(fixture.ctx, { limit: 12 });
    });
    expect(longPage).toBe(shortPage);
  });
});
