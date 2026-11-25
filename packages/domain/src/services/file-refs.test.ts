import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dreamBoardItems, dreamBoards, dreams, files, newId } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { fileHasLiveReference } from './file-refs.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
}

let fixture: Fixture;

beforeEach(async () => {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  fixture = { env, handle };
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function seedFile(): string {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(files)
    .values({
      id,
      userId: fixture.env.ctx.userId,
      storageKey: path.join('files', id),
      sha256: 'b'.repeat(64),
      mime: 'image/webp',
      size: 4,
      originalName: 'arquivo.webp',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

describe('fileHasLiveReference', () => {
  it('conta os oito campos de arquivo das tabelas de sonhos', () => {
    const ids = {
      image: seedFile(),
      imageThumb: seedFile(),
      realized: seedFile(),
      realizedThumb: seedFile(),
      background: seedFile(),
      backgroundThumb: seedFile(),
      item: seedFile(),
      itemThumb: seedFile(),
    };
    const now = fixture.env.clock.now();
    const dreamId = newId();
    fixture.handle.db
      .insert(dreams)
      .values({
        id: dreamId,
        userId: fixture.env.ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: 'Casa',
        imageFileId: ids.image,
        imageThumbFileId: ids.imageThumb,
        imageSource: 'upload',
        horizonKind: 'someday',
        status: 'dreaming',
        realizedFileId: ids.realized,
        realizedThumbFileId: ids.realizedThumb,
        position: 0,
        revision: 1,
      })
      .run();
    const boardId = newId();
    fixture.handle.db
      .insert(dreamBoards)
      .values({
        id: boardId,
        userId: fixture.env.ctx.userId,
        createdAt: now,
        updatedAt: now,
        name: 'Meu quadro',
        isMain: true,
        background: 'image',
        backgroundFileId: ids.background,
        backgroundThumbFileId: ids.backgroundThumb,
        layoutRevision: 1,
        position: 0,
        revision: 1,
      })
      .run();
    const itemId = newId();
    fixture.handle.db
      .insert(dreamBoardItems)
      .values({
        id: itemId,
        userId: fixture.env.ctx.userId,
        createdAt: now,
        updatedAt: now,
        boardId,
        kind: 'image',
        imageFileId: ids.item,
        imageThumbFileId: ids.itemThumb,
        imageSource: 'upload',
        x: 0,
        y: 0,
        width: 240,
        height: 180,
        rotation: 0,
        z: 0,
        mosaicPosition: 0,
        revision: 1,
      })
      .run();
    for (const fileId of Object.values(ids)) {
      expect(fileHasLiveReference(fixture.handle.db, fileId)).toBe(true);
    }
    fixture.handle.db.update(dreams).set({ deletedAt: now }).where(eq(dreams.id, dreamId)).run();
    fixture.handle.db
      .update(dreamBoards)
      .set({ deletedAt: now })
      .where(eq(dreamBoards.id, boardId))
      .run();
    fixture.handle.db
      .update(dreamBoardItems)
      .set({ deletedAt: now })
      .where(eq(dreamBoardItems.id, itemId))
      .run();
    for (const fileId of Object.values(ids)) {
      expect(fileHasLiveReference(fixture.handle.db, fileId)).toBe(false);
    }
  });
});
