import path from 'node:path';
import Database from 'better-sqlite3';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encryptBlob } from '@cupula/crypto';
import {
  cupolaMembers,
  cupolas,
  dreamBoardItems,
  dreamBoards,
  dreamLinks,
  files,
  newId,
  settings,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createDreamBoardsService } from './dream-boards.ts';
import type { DreamBoardsService } from './dream-boards.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createGoalsService } from './goals.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createTagsService } from './tags.ts';
import type { TagsService } from './tags.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly dreams: DreamsService;
  readonly boards: DreamBoardsService;
  readonly activity: ActivityService;
  readonly tags: TagsService;
  readonly pages: PagesService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-quadros-teste')),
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
    tags: createTagsService(core),
    pages: createPagesService(core),
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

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

async function seedPair(
  ownerId: string,
  label: string,
): Promise<{ fileId: string; thumbFileId: string }> {
  const fileId = newId();
  const thumbFileId = newId();
  const now = fixture.env.clock.now();
  for (const [id, bytes] of [
    [fileId, Buffer.from(`imagem-${label}`, 'utf8')],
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
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
  return { fileId, thumbFileId };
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

function seedCupolaBoardRow(
  ownerId: string,
  cupolaId: string,
  index: number,
  isMain = false,
): void {
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(dreamBoards)
    .values({
      id: newId(),
      userId: ownerId,
      createdAt: now,
      updatedAt: now,
      cupolaId,
      name: `Quadro ${String(index)}`,
      isMain,
      background: 'paper',
      layoutRevision: 1,
      position: index,
      revision: 1,
    })
    .run();
}

function seedBoardRow(ownerId: string, index: number, isMain = false): void {
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(dreamBoards)
    .values({
      id: newId(),
      userId: ownerId,
      createdAt: now,
      updatedAt: now,
      name: `Quadro ${String(index)}`,
      isMain,
      background: 'paper',
      layoutRevision: 1,
      position: index,
      revision: 1,
    })
    .run();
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

describe('DreamBoardsService', () => {
  it('cria o principal pessoal de forma idempotente', () => {
    const first = fixture.boards.ensureMain(fixture.ctx);
    const second = fixture.boards.ensureMain(fixture.ctx);
    expect(second.id).toBe(first.id);
    expect(first.name).toBe('Meu quadro');
    expect(first.isMain).toBe(true);
    expect(first.layoutRevision).toBe(1);
    expect(first.myRole).toBeNull();
    const list = fixture.boards.list(fixture.ctx, {});
    expect(list.items).toHaveLength(1);
    expect(list.items[0]?.id).toBe(first.id);
  });

  it('cria quadros e troca o principal', () => {
    const main = fixture.boards.ensureMain(fixture.ctx);
    const second = fixture.boards.create(fixture.ctx, { name: 'Família', background: 'paper' });
    expect(second.isMain).toBe(false);
    expect(second.background).toBe('paper');
    expect(second.counts).toEqual({ dreams: 0, items: 0 });
    const changed = fixture.boards.setMain(fixture.ctx, second.id);
    expect(changed.isMain).toBe(true);
    const listed = fixture.boards.list(fixture.ctx, {}).items;
    expect(listed.find((board) => board.id === main.id)?.isMain).toBe(false);
    expect(listed.find((board) => board.id === second.id)?.isMain).toBe(true);
  });

  it('reordena os quadros do escopo e desfaz a ordem', () => {
    const main = fixture.boards.ensureMain(fixture.ctx);
    const second = fixture.boards.create(fixture.ctx, { name: 'Família', background: 'paper' });
    const third = fixture.boards.create(fixture.ctx, { name: 'Trabalho', background: 'paper' });

    fixture.boards.reorder(fixture.ctx, [third.id, main.id, second.id]);
    expect(fixture.boards.list(fixture.ctx, {}).items.map((board) => board.id)).toEqual([
      third.id,
      main.id,
      second.id,
    ]);

    const entry = fixture.activity.list(fixture.ctx, {
      limit: 10,
      entityType: 'dream_board_edit',
    }).items[0];
    expect(entry?.action).toBe('update');
    expect(entry?.undoable).toBe(true);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.boards.list(fixture.ctx, {}).items.map((board) => board.id)).toEqual([
      main.id,
      second.id,
      third.id,
    ]);
  });

  it('recusa ordem que mistura escopos e quadro inexistente', () => {
    const main = fixture.boards.ensureMain(fixture.ctx);
    const cupolaId = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const shared = fixture.boards.create(fixture.ctx, {
      name: 'Casa',
      cupolaId,
      background: 'paper',
    });
    expect(() => {
      fixture.boards.reorder(fixture.ctx, [main.id, shared.id]);
    }).toThrow(ValidationError);
    expect(() => {
      fixture.boards.reorder(fixture.ctx, [newId()]);
    }).toThrow(NotFoundError);
    expect(fixture.boards.list(fixture.ctx, {}).items[0]?.id).toBe(main.id);
  });

  it('promove o mais antigo ao apagar o principal', () => {
    const main = fixture.boards.ensureMain(fixture.ctx);
    const second = fixture.boards.create(fixture.ctx, { name: 'Família', background: 'paper' });
    fixture.boards.remove(fixture.ctx, main.id);
    const listed = fixture.boards.list(fixture.ctx, {}).items;
    expect(listed.map((board) => board.id)).toEqual([second.id]);
    expect(listed[0]?.isMain).toBe(true);
  });

  it('põe sonho só do mesmo escopo e impede duplicata', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const item = fixture.boards.addItem(fixture.ctx, board.id, {
      kind: 'dream',
      dreamId: dream.id,
    });
    expect(item.kind).toBe('dream');
    expect(item.kind === 'dream' ? item.dreamId : null).toBe(dream.id);
    expect(item.width).toBe(240);
    expect(item.height).toBe(180);
    expect(item.z).toBe(0);
    expect(() =>
      fixture.boards.addItem(fixture.ctx, board.id, { kind: 'dream', dreamId: dream.id }),
    ).toThrow(ConflictError);
    const cupolaId = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const cupolaBoard = fixture.boards.create(fixture.ctx, {
      name: 'Casa',
      cupolaId,
      background: 'paper',
    });
    expect(() =>
      fixture.boards.addItem(fixture.ctx, cupolaBoard.id, {
        kind: 'dream',
        dreamId: dream.id,
      }),
    ).toThrow(ValidationError);
    const detail = fixture.boards.get(fixture.ctx, board.id);
    expect(detail.items).toHaveLength(1);
    expect(detail.dreams.map((entry) => entry.id)).toEqual([dream.id]);
    expect(detail.dreams[0]?.boardIds).toEqual([board.id]);
    expect(detail.counts).toEqual({ dreams: 1, items: 1 });
  });

  it('cria frases e imagens decorativas', async () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const text = fixture.boards.addItem(fixture.ctx, board.id, {
      kind: 'text',
      text: '2027 é o ano da casa',
    });
    expect(text.kind === 'text' ? text.textStyle : null).toBe('phrase');
    const pair = await seedPair(fixture.ctx.userId, 'decor');
    const image = fixture.boards.addItem(fixture.ctx, board.id, {
      kind: 'image',
      upload: { fileId: pair.fileId, thumbFileId: pair.thumbFileId, source: 'app' },
    });
    expect(image.kind === 'image' ? image.image.fileId : null).toBe(pair.fileId);
    expect(image.kind === 'image' ? image.credit : undefined).toBeNull();
  });

  it('tira o sonho realizado do quadro ativo e o devolve no mesmo lugar', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const item = fixture.boards.addItem(fixture.ctx, board.id, {
      kind: 'dream',
      dreamId: dream.id,
      geometry: { x: 40, y: 60, width: 240, height: 180, rotation: 8, z: 2 },
    });
    fixture.dreams.realize(fixture.ctx, dream.id, { day: '2026-01-15' });
    const hidden = fixture.boards.get(fixture.ctx, board.id);
    expect(hidden.items).toEqual([]);
    expect(hidden.dreams).toEqual([]);
    expect(hidden.counts).toEqual({ dreams: 0, items: 0 });
    fixture.dreams.unrealize(fixture.ctx, dream.id);
    const back = fixture.boards.get(fixture.ctx, board.id);
    const restored = back.items[0];
    expect(restored?.id).toBe(item.id);
    expect(restored?.x).toBe(40);
    expect(restored?.y).toBe(60);
    expect(restored?.rotation).toBe(8);
    expect(restored?.z).toBe(2);
  });

  it('grava o layout com revisão, limite e agrupamento', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const first = fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: 'Um' });
    const second = fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: 'Dois' });
    expect(() =>
      fixture.boards.saveLayout(fixture.ctx, board.id, 9, [
        { id: first.id, x: 1, y: 1, width: 100, height: 100, rotation: 0, z: 0 },
      ]),
    ).toThrow(ConflictError);
    const saved = fixture.boards.saveLayout(fixture.ctx, board.id, board.layoutRevision, [
      { id: first.id, x: 120, y: 40, width: 10, height: 500, rotation: 8, z: 3 },
      { id: second.id, x: 4, y: 5, width: 200, height: 200, rotation: 0, z: 1 },
    ]);
    expect(saved.layoutRevision).toBe(2);
    const updated = saved.items.find((item) => item.id === first.id);
    expect(updated?.x).toBe(120);
    expect(updated?.width).toBe(40);
    expect(updated?.height).toBe(500);
    expect(updated?.rotation).toBe(8);
    expect(updated?.z).toBe(3);
    const unknown = fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: 'Três' });
    expect(() =>
      fixture.boards.saveLayout(fixture.ctx, board.id, saved.layoutRevision, [
        { id: unknown.id, x: 0, y: 0, width: 50, height: 50, rotation: 0, z: 0 },
      ]),
    ).not.toThrow();
    const entries = fixture.activity.list(fixture.ctx, {
      limit: 50,
      entityType: 'dream_board_layout',
      entityId: board.id,
    });
    expect(entries.items).toHaveLength(1);
    fixture.env.clock.advance(61_000);
    fixture.boards.saveLayout(fixture.ctx, board.id, 3, [
      { id: unknown.id, x: 9, y: 9, width: 60, height: 60, rotation: 0, z: 0 },
    ]);
    const after = fixture.activity.list(fixture.ctx, {
      limit: 50,
      entityType: 'dream_board_layout',
      entityId: board.id,
    });
    expect(after.items).toHaveLength(2);
  });

  it('recusa item de outro quadro no layout', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const other = fixture.boards.create(fixture.ctx, { name: 'Outro', background: 'paper' });
    const foreign = fixture.boards.addItem(fixture.ctx, other.id, {
      kind: 'text',
      text: 'Alheio',
    });
    expect(() =>
      fixture.boards.saveLayout(fixture.ctx, board.id, board.layoutRevision, [
        { id: foreign.id, x: 0, y: 0, width: 50, height: 50, rotation: 0, z: 0 },
      ]),
    ).toThrow(NotFoundError);
  });

  it('move no mosaico pela posição de destino', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const first = fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: 'Um' });
    const second = fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: 'Dois' });
    const third = fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: 'Três' });
    const moved = fixture.boards.moveMosaic(fixture.ctx, board.id, third.id, {
      beforeId: first.id,
      layoutRevision: board.layoutRevision,
    });
    const order = [...moved.items]
      .sort((left, right) => left.mosaicPosition - right.mosaicPosition)
      .map((item) => item.id);
    expect(order).toEqual([third.id, first.id, second.id]);
    expect(moved.layoutRevision).toBe(2);
  });

  it('marca a visita uma vez por dia', () => {
    fixture.boards.visit(fixture.ctx);
    const stored = fixture.handle.db
      .select()
      .from(settings)
      .where(and(eq(settings.userId, fixture.ctx.userId), eq(settings.key, 'dreams.lastVisitAt')))
      .get();
    expect(stored?.valueJson).toBe(fixture.env.clock.now());
    fixture.env.clock.advance(60_000);
    fixture.boards.visit(fixture.ctx);
    const again = fixture.handle.db
      .select()
      .from(settings)
      .where(and(eq(settings.userId, fixture.ctx.userId), eq(settings.key, 'dreams.lastVisitAt')))
      .get();
    expect(again?.valueJson).toBe(stored?.valueJson);
    fixture.env.clock.advance(24 * 60 * 60_000);
    fixture.boards.visit(fixture.ctx);
    const next = fixture.handle.db
      .select()
      .from(settings)
      .where(and(eq(settings.userId, fixture.ctx.userId), eq(settings.key, 'dreams.lastVisitAt')))
      .get();
    expect(next?.valueJson).toBe(fixture.env.clock.now());
  });

  it('aplica a matriz de papel do quadro', () => {
    const owner = syntheticUser('Dona');
    const viewer = syntheticUser('Leitora');
    const outsider = syntheticUser('Estranha');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: fixture.ctx, role: 'editor' },
      { ctx: viewer, role: 'viewer' },
    ]);
    const board = fixture.boards.create(owner, { name: 'Casa', cupolaId, background: 'paper' });
    expect(fixture.boards.get(viewer, board.id).myRole).toBe('viewer');
    expect(() => fixture.boards.get(outsider, board.id)).toThrow(NotFoundError);
    expect(() => fixture.boards.update(viewer, board.id, board.revision, { name: 'Nova' })).toThrow(
      ForbiddenError,
    );
    expect(() => fixture.boards.addItem(viewer, board.id, { kind: 'text', text: 'Oi' })).toThrow(
      ForbiddenError,
    );
    const edited = fixture.boards.update(fixture.ctx, board.id, board.revision, {
      name: 'Casa da praia',
    });
    expect(edited.name).toBe('Casa da praia');
    expect(() => {
      fixture.boards.remove(fixture.ctx, board.id);
    }).toThrow(ForbiddenError);
    fixture.boards.remove(owner, board.id);
    expect(() => fixture.boards.get(owner, board.id)).toThrow(NotFoundError);
  });
});

describe('DreamBoardsService — revisão B2', () => {
  it('tem um principal por escopo e lista só o escopo pedido', () => {
    const personal = fixture.boards.ensureMain(fixture.ctx);
    expect(fixture.boards.ensureMain(fixture.ctx).id).toBe(personal.id);
    const cupolaId = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const first = fixture.boards.create(fixture.ctx, {
      name: 'Casa',
      cupolaId,
      background: 'paper',
    });
    const second = fixture.boards.create(fixture.ctx, {
      name: 'Família',
      cupolaId,
      background: 'paper',
    });
    expect(first.isMain).toBe(true);
    expect(second.isMain).toBe(false);
    expect(first.myRole).toBe('owner');
    const scoped = fixture.boards.list(fixture.ctx, { cupolaId }).items;
    expect(scoped.map((board) => board.id)).toEqual([first.id, second.id]);
    expect(scoped.some((board) => board.id === personal.id)).toBe(false);
    expect(fixture.boards.list(fixture.ctx, {}).items).toHaveLength(3);
    expect(fixture.boards.ensureMain(fixture.ctx).id).toBe(personal.id);
    expect(fixture.boards.list(fixture.ctx, { cupolaId }).items[0]?.isMain).toBe(true);
  });

  it('exige o par de arquivos no fundo com imagem e desfaz a troca', async () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    expect(() =>
      fixture.boards.setBackground(fixture.ctx, board.id, { background: 'image' }),
    ).toThrow(ValidationError);
    const pair = await seedPair(fixture.ctx.userId, 'fundo');
    const withImage = fixture.boards.setBackground(fixture.ctx, board.id, {
      background: 'image',
      upload: { fileId: pair.fileId, thumbFileId: pair.thumbFileId },
    });
    expect(withImage.background).toBe('image');
    expect(withImage.backgroundImage).toEqual({
      fileId: pair.fileId,
      thumbFileId: pair.thumbFileId,
    });
    const other = syntheticUser('Outra');
    const foreign = await seedPair(other.userId, 'alheio');
    expect(() =>
      fixture.boards.setBackground(fixture.ctx, board.id, {
        background: 'image',
        upload: { fileId: foreign.fileId, thumbFileId: foreign.thumbFileId },
      }),
    ).toThrow(NotFoundError);
    const night = fixture.boards.setBackground(fixture.ctx, board.id, { background: 'night' });
    expect(night.background).toBe('night');
    expect(night.backgroundImage).toBeNull();
    const entry = fixture.activity.list(fixture.ctx, {
      limit: 10,
      entityType: 'dream_board_edit',
      entityId: board.id,
    }).items[0];
    expect(entry?.action).toBe('update');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    const restored = fixture.boards.get(fixture.ctx, board.id);
    expect(restored.background).toBe('image');
    expect(restored.backgroundImage).toEqual({
      fileId: pair.fileId,
      thumbFileId: pair.thumbFileId,
    });
  });

  it('edita e apaga item de texto, com revisão e desfazer', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const item = fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: 'Um' });
    expect(() =>
      fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: 'x'.repeat(281) }),
    ).toThrow(ValidationError);
    expect(() => fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: '' })).toThrow(
      ValidationError,
    );
    const updated = fixture.boards.updateItem(fixture.ctx, board.id, item.id, item.revision, {
      text: 'Dois',
      textStyle: 'title',
    });
    expect(updated.kind === 'text' ? updated.text : null).toBe('Dois');
    expect(updated.kind === 'text' ? updated.textStyle : null).toBe('title');
    expect(updated.revision).toBe(2);
    expect(() =>
      fixture.boards.updateItem(fixture.ctx, board.id, item.id, item.revision, { text: 'Três' }),
    ).toThrow(ConflictError);
    expect(() =>
      fixture.boards.updateItem(fixture.ctx, board.id, item.id, 2, { text: 'x'.repeat(281) }),
    ).toThrow(ValidationError);
    fixture.boards.removeItem(fixture.ctx, board.id, item.id);
    expect(fixture.boards.get(fixture.ctx, board.id).items).toEqual([]);
    const entry = fixture.activity.list(fixture.ctx, {
      limit: 10,
      entityType: 'dream_board_item_delete',
      entityId: item.id,
    }).items[0];
    expect(entry?.action).toBe('delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    const restored = fixture.boards.get(fixture.ctx, board.id).items[0];
    expect(restored?.id).toBe(item.id);
    expect(restored?.kind === 'text' ? restored.text : null).toBe('Dois');
  });

  it('prende a geometria fora da faixa ao criar o item', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const clamped = fixture.boards.addItem(fixture.ctx, board.id, {
      kind: 'text',
      text: 'Fora',
      geometry: { x: 30_000, y: -30_000, width: 10, height: 5_000, rotation: 200, z: 0 },
    });
    expect(clamped.x).toBe(20_000);
    expect(clamped.y).toBe(-20_000);
    expect(clamped.width).toBe(40);
    expect(clamped.height).toBe(4_000);
    expect(clamped.rotation).toBe(180);
  });

  it('desfaz o layout devolvendo a geometria anterior', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const item = fixture.boards.addItem(fixture.ctx, board.id, {
      kind: 'text',
      text: 'Um',
      geometry: { x: 10, y: 20, width: 100, height: 100, rotation: 0, z: 0 },
    });
    const saved = fixture.boards.saveLayout(fixture.ctx, board.id, board.layoutRevision, [
      { id: item.id, x: 200, y: 300, width: 120, height: 120, rotation: 15, z: 1 },
    ]);
    expect(saved.items[0]?.x).toBe(200);
    const entry = fixture.activity.list(fixture.ctx, {
      limit: 10,
      entityType: 'dream_board_layout',
      entityId: board.id,
    }).items[0];
    expect(entry?.undoable).toBe(true);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    const restored = fixture.boards.get(fixture.ctx, board.id).items[0];
    expect(restored?.x).toBe(10);
    expect(restored?.y).toBe(20);
    expect(restored?.width).toBe(100);
    expect(restored?.rotation).toBe(0);
    expect(restored?.z).toBe(0);
  });

  it('desfaz a exclusão do quadro devolvendo itens e o principal anterior', () => {
    const main = fixture.boards.ensureMain(fixture.ctx);
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const item = fixture.boards.addItem(fixture.ctx, main.id, {
      kind: 'dream',
      dreamId: dream.id,
      geometry: { x: 7, y: 8, width: 240, height: 180, rotation: 0, z: 0 },
    });
    const second = fixture.boards.create(fixture.ctx, { name: 'Família', background: 'paper' });
    fixture.boards.remove(fixture.ctx, main.id);
    expect(fixture.boards.list(fixture.ctx, {}).items.find((b) => b.id === second.id)?.isMain).toBe(
      true,
    );
    const entry = fixture.activity.list(fixture.ctx, {
      limit: 10,
      entityType: 'dream_board_delete',
      entityId: main.id,
    }).items[0];
    expect(entry?.action).toBe('delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    const listed = fixture.boards.list(fixture.ctx, {}).items;
    expect(listed.find((board) => board.id === main.id)?.isMain).toBe(true);
    expect(listed.find((board) => board.id === second.id)?.isMain).toBe(false);
    const restored = fixture.boards.get(fixture.ctx, main.id).items[0];
    expect(restored?.id).toBe(item.id);
    expect(restored?.x).toBe(7);
    expect(restored?.y).toBe(8);
  });

  it('recusa mais de 50 quadros e mais de 300 itens com conflito', () => {
    fixture.core.transaction(() => {
      for (let index = 0; index < 50; index += 1) {
        seedBoardRow(fixture.ctx.userId, index, index === 0);
      }
    });
    expect(
      codeOf(() => fixture.boards.create(fixture.ctx, { name: 'Extra', background: 'paper' })),
    ).toBe('conflict');
    const board = fixture.boards.ensureMain(fixture.ctx);
    fixture.core.transaction(() => {
      for (let index = 0; index < 299; index += 1) {
        seedItemRow(board.id, fixture.ctx.userId, index);
      }
    });
    expect(
      fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: 'Item 300' }).kind,
    ).toBe('text');
    expect(
      codeOf(() =>
        fixture.boards.addItem(fixture.ctx, board.id, { kind: 'text', text: 'Item 301' }),
      ),
    ).toBe('conflict');
  });

  it('viewer lê mas não escreve, e não membro recebe 404 no item', () => {
    const owner = syntheticUser('Dona');
    const viewer = syntheticUser('Leitora');
    const outsider = syntheticUser('Estranha');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: viewer, role: 'viewer' },
    ]);
    const board = fixture.boards.create(owner, { name: 'Casa', cupolaId, background: 'paper' });
    const item = fixture.boards.addItem(owner, board.id, { kind: 'text', text: 'Compartilhado' });
    const dream = fixture.dreams.create(owner, { title: 'Casa', cupolaId, boardId: board.id });
    const seen = fixture.boards.get(viewer, board.id);
    expect(seen.items.map((entry) => entry.id)).toContain(item.id);
    expect(seen.items).toHaveLength(2);
    expect(seen.dreams.map((entry) => entry.id)).toEqual([dream.id]);
    expect(() =>
      fixture.boards.updateItem(viewer, board.id, item.id, item.revision, { text: 'Nova' }),
    ).toThrow(ForbiddenError);
    expect(() => {
      fixture.boards.removeItem(viewer, board.id, item.id);
    }).toThrow(ForbiddenError);
    expect(() => fixture.boards.setBackground(viewer, board.id, { background: 'night' })).toThrow(
      ForbiddenError,
    );
    expect(() => fixture.boards.get(outsider, board.id)).toThrow(NotFoundError);
    expect(() =>
      fixture.boards.updateItem(outsider, board.id, item.id, item.revision, { text: 'Nova' }),
    ).toThrow(NotFoundError);
    expect(() => {
      fixture.boards.removeItem(outsider, board.id, item.id);
    }).toThrow(NotFoundError);
    expect(() =>
      fixture.boards.addItem(outsider, board.id, { kind: 'text', text: 'Nova' }),
    ).toThrow(NotFoundError);
    expect(() => fixture.dreams.get(outsider, dream.id)).toThrow(NotFoundError);
  });
});

describe('escopo de cúpula: principal, promoção e teto', () => {
  it('reordena os quadros da cúpula inteira e o desfazer devolve a ordem da cúpula', () => {
    const owner = syntheticUser('Dona');
    const editor = syntheticUser('Editora');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: editor, role: 'editor' },
    ]);
    const mine = fixture.boards.create(owner, { name: 'Casa A', cupolaId, background: 'paper' });
    const theirs = fixture.boards.create(editor, { name: 'Casa B', cupolaId, background: 'paper' });

    fixture.boards.reorder(owner, [theirs.id, mine.id]);
    const reordered = fixture.boards.list(owner, { cupolaId }).items;
    expect(reordered.map((board) => board.id)).toEqual([theirs.id, mine.id]);
    expect(reordered.find((board) => board.id === theirs.id)?.position).toBe(0);
    expect(reordered.find((board) => board.id === mine.id)?.position).toBe(1);

    const entry = fixture.activity.list(owner, {
      limit: 10,
      entityType: 'dream_board_edit',
      entityId: cupolaId,
    }).items[0];
    expect(entry?.action).toBe('update');
    expect(entry?.undoable).toBe(true);
    fixture.activity.undo(owner, entry?.id ?? '');
    const restored = fixture.boards.list(owner, { cupolaId }).items;
    expect(restored.map((board) => board.id)).toEqual([mine.id, theirs.id]);
    expect(restored.find((board) => board.id === mine.id)?.position).toBe(0);
    expect(restored.find((board) => board.id === theirs.id)?.position).toBe(1);
  });

  it('o membro editor reordena os quadros da cúpula feitos por outro membro', () => {
    const owner = syntheticUser('Dona');
    const editor = syntheticUser('Editora');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: editor, role: 'editor' },
    ]);
    const mine = fixture.boards.create(owner, { name: 'Casa A', cupolaId, background: 'paper' });
    const theirs = fixture.boards.create(editor, { name: 'Casa B', cupolaId, background: 'paper' });

    fixture.boards.reorder(editor, [theirs.id, mine.id]);
    const reordered = fixture.boards.list(owner, { cupolaId }).items;
    expect(reordered.map((board) => board.id)).toEqual([theirs.id, mine.id]);
    expect(reordered.find((board) => board.id === mine.id)?.position).toBe(1);
  });

  it('o desfazer da ordem pessoal não mexe na ordem da cúpula', () => {
    const personal = fixture.boards.ensureMain(fixture.ctx);
    const second = fixture.boards.create(fixture.ctx, { name: 'Família', background: 'paper' });
    const cupolaId = seedCupola(fixture.ctx, [{ ctx: fixture.ctx, role: 'owner' }]);
    const first = fixture.boards.create(fixture.ctx, {
      name: 'Casa',
      cupolaId,
      background: 'paper',
    });
    const later = fixture.boards.create(fixture.ctx, {
      name: 'Praia',
      cupolaId,
      background: 'paper',
    });

    fixture.boards.reorder(fixture.ctx, [second.id, personal.id]);
    fixture.boards.reorder(fixture.ctx, [later.id, first.id]);
    const entry = fixture.activity.list(fixture.ctx, {
      limit: 10,
      entityType: 'dream_board_edit',
      entityId: fixture.ctx.userId,
    }).items[0];
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    expect(
      fixture.boards
        .list(fixture.ctx, {})
        .items.filter((board) => board.cupolaId === null)
        .map((board) => board.id),
    ).toEqual([personal.id, second.id]);
    expect(fixture.boards.list(fixture.ctx, { cupolaId }).items.map((board) => board.id)).toEqual([
      later.id,
      first.id,
    ]);
  });

  it('torna principal o quadro do dono quando o principal é de outro membro', () => {
    const owner = syntheticUser('Dona');
    const editor = syntheticUser('Editora');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: editor, role: 'editor' },
    ]);
    const theirs = fixture.boards.create(editor, { name: 'Casa B', cupolaId, background: 'paper' });
    const mine = fixture.boards.create(owner, { name: 'Casa A', cupolaId, background: 'paper' });
    expect(theirs.isMain).toBe(true);
    expect(mine.isMain).toBe(false);
    fixture.boards.setMain(owner, mine.id);
    expect(
      fixture.boards
        .list(owner, { cupolaId })
        .items.filter((board) => board.isMain)
        .map((board) => board.id),
    ).toEqual([mine.id]);
    const entry = fixture.activity.list(owner, {
      limit: 10,
      entityType: 'dream_board_main',
      entityId: mine.id,
    }).items[0];
    fixture.activity.undo(owner, entry?.id ?? '');
    expect(
      fixture.boards
        .list(owner, { cupolaId })
        .items.filter((board) => board.isMain)
        .map((board) => board.id),
    ).toEqual([theirs.id]);
  });

  it('apaga o principal e promove o mais antigo vivo, dizendo qual virou principal', () => {
    const owner = syntheticUser('Dona');
    const editor = syntheticUser('Editora');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: editor, role: 'editor' },
    ]);
    const mine = fixture.boards.create(owner, { name: 'Casa A', cupolaId, background: 'paper' });
    const theirs = fixture.boards.create(editor, { name: 'Casa B', cupolaId, background: 'paper' });
    const settled = fixture.boards.remove(owner, mine.id);
    expect(settled.mainBoardId).toBe(theirs.id);
    expect(
      fixture.boards.list(owner, { cupolaId }).items.find((board) => board.id === theirs.id)
        ?.isMain,
    ).toBe(true);
  });

  it('apaga o único quadro do escopo sem promover ninguém', () => {
    const main = fixture.boards.ensureMain(fixture.ctx);
    expect(fixture.boards.remove(fixture.ctx, main.id).mainBoardId).toBeNull();
    expect(fixture.boards.ensureMain(fixture.ctx).id).not.toBe(main.id);
  });

  it('conta os 50 quadros por cúpula e não por membro', () => {
    const owner = syntheticUser('Dona');
    const editor = syntheticUser('Editora');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: editor, role: 'editor' },
    ]);
    fixture.core.transaction(() => {
      for (let index = 0; index < 50; index += 1) {
        seedCupolaBoardRow(owner.userId, cupolaId, index, index === 0);
      }
    });
    expect(
      codeOf(() => fixture.boards.create(editor, { name: 'Extra', cupolaId, background: 'paper' })),
    ).toBe('conflict');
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

describe('leitura e gravação do quadro em lote (fase 9, 9.6 e 6.9)', () => {
  it('lê o quadro, os itens, os sonhos e as ligações em quatro consultas', () => {
    const tagA = fixture.tags.create(fixture.ctx, { name: 'Casa' });
    const tagB = fixture.tags.create(fixture.ctx, { name: 'Mar' });
    const note = fixture.pages.create(fixture.ctx, { title: 'A casa' });
    const main = fixture.boards.ensureMain(fixture.ctx);
    const family = fixture.boards.create(fixture.ctx, { name: 'Família', background: 'paper' });
    const first = fixture.dreams.create(fixture.ctx, {
      title: 'Casa de pedra',
      phrase: 'Com vista para o mar.',
      tagIds: [tagA.id, tagB.id],
      boardId: main.id,
      pageId: note.id,
      at: { x: 10, y: 20 },
    });
    fixture.dreams.create(fixture.ctx, {
      title: 'Fogão a lenha',
      tagIds: [tagB.id],
      boardId: main.id,
      at: { x: 30, y: 40 },
    });
    fixture.boards.addItem(fixture.ctx, family.id, {
      kind: 'dream',
      dreamId: first.id,
    });
    fixture.boards.addItem(fixture.ctx, main.id, { kind: 'text', text: 'Seção' });

    const queries = countQueries(() => {
      fixture.boards.get(fixture.ctx, main.id);
    });
    expect(queries).toBe(4);
  });

  it('não repete a leitura de metas a cada meta ligada ao quadro', () => {
    const goals = createGoalsService(fixture.core);
    const board = fixture.boards.ensureMain(fixture.ctx);
    const countWith = (links: number): number => {
      const previous = fixture.boards.get(fixture.ctx, board.id);
      const created: string[] = [];
      for (let index = 0; index < links; index += 1) {
        const goal = goals.create(fixture.ctx, {
          title: `Meta ${String(index)}`,
          kind: 'numeric',
          startValue: 0,
          targetValue: 100,
        });
        const dream = fixture.dreams.create(fixture.ctx, {
          title: `Sonho ${String(index)}`,
          boardId: board.id,
          at: { x: index, y: index },
        });
        fixture.handle.db
          .insert(dreamLinks)
          .values({
            id: newId(),
            userId: fixture.ctx.userId,
            createdAt: fixture.env.clock.now(),
            updatedAt: fixture.env.clock.now(),
            dreamId: dream.id,
            targetType: 'goal',
            targetId: goal.id,
            revision: 1,
          })
          .run();
        created.push(dream.id);
      }
      expect(created).toHaveLength(links);
      expect(previous.id).toBe(board.id);
      return countQueries(() => {
        fixture.boards.get(fixture.ctx, board.id);
      });
    };
    const few = countWith(1);
    const many = countWith(4);
    expect(many).toBe(few);
  });

  it('grava o layout de 300 itens numa chamada, sem uma consulta por item', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    fixture.core.transaction(() => {
      for (let index = 0; index < 300; index += 1) {
        seedItemRow(board.id, fixture.ctx.userId, index);
      }
    });
    const detail = fixture.boards.get(fixture.ctx, board.id);
    expect(detail.items).toHaveLength(300);
    const items = detail.items.map((item) => ({
      id: item.id,
      x: item.x + 25,
      y: item.y,
      width: item.width,
      height: item.height,
      rotation: item.rotation,
      z: item.z,
    }));
    let saved: ReturnType<DreamBoardsService['saveLayout']> | undefined;
    const queries = countQueries(() => {
      saved = fixture.boards.saveLayout(fixture.ctx, board.id, detail.layoutRevision, items);
    });
    expect(queries).toBeLessThan(30);
    expect(saved?.layoutRevision).toBe(detail.layoutRevision + 1);
    expect(saved?.items).toHaveLength(300);
    expect(saved?.items.every((item) => item.x === 25)).toBe(true);
    const entries = fixture.activity.list(fixture.ctx, {
      limit: 10,
      entityType: 'dream_board_layout',
      entityId: board.id,
    });
    expect(entries.items).toHaveLength(1);
    const stored = fixture.handle.db
      .select({ revision: dreamBoardItems.revision, x: dreamBoardItems.x })
      .from(dreamBoardItems)
      .where(and(eq(dreamBoardItems.boardId, board.id), eq(dreamBoardItems.x, 25)))
      .all();
    expect(stored).toHaveLength(300);
    expect(stored.every((row) => row.revision === 2)).toBe(true);
  });
});
