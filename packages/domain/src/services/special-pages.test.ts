import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import type { DatabaseHandle } from '@cupula/db';
import { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { silentLogger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createSpecialPagesService } from './special-pages.ts';
import type { SpecialPagesService } from './special-pages.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let ctx: Ctx;
let pages: PagesService;
let specialPages: SpecialPagesService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-colecoes-teste')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  pages = createPagesService(core);
  specialPages = createSpecialPagesService(core, { pages });
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('página-mãe das coleções (2.3, 2.6)', () => {
  it('cria a coleção "Diário" na primeira vez', () => {
    const { pageId } = specialPages.ensure(ctx, 'journal');
    expect(pages.get(ctx, pageId)).toMatchObject({
      title: 'Diário',
      parentId: null,
      cupolaId: null,
    });
  });

  it('a coleção "Revisões" é outra página', () => {
    const journal = specialPages.ensure(ctx, 'journal');
    const reviews = specialPages.ensure(ctx, 'reviews');
    expect(pages.get(ctx, reviews.pageId).title).toBe('Revisões');
    expect(reviews.pageId).not.toBe(journal.pageId);
  });

  it('na segunda vez devolve a mesma página, sem criar outra', () => {
    const first = specialPages.ensure(ctx, 'journal');
    const second = specialPages.ensure(ctx, 'journal');
    expect(second.pageId).toBe(first.pageId);
  });

  it('renomear a página-mãe não faz a coleção ser criada de novo', () => {
    const first = specialPages.ensure(ctx, 'journal');
    pages.update(ctx, first.pageId, { title: 'Meu diário' });
    expect(specialPages.ensure(ctx, 'journal').pageId).toBe(first.pageId);
  });

  it('recria a página-mãe quando ela foi apagada', () => {
    const first = specialPages.ensure(ctx, 'journal');
    pages.trash(ctx, first.pageId);
    const second = specialPages.ensure(ctx, 'journal');
    expect(second.pageId).not.toBe(first.pageId);
    expect(pages.get(ctx, second.pageId).title).toBe('Diário');
  });
});
