import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newId, searchIndex } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createSearchService } from './search.ts';
import type { SearchService } from './search.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let ctx: Ctx;
let search: SearchService;
let pages: PagesService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-busca-teste')),
    filesKey: Buffer.alloc(32, 41),
    dbKey: Buffer.alloc(32, 42),
    logger: silentLogger,
    now: env.clock.now,
  });
  search = createSearchService(core);
  pages = createPagesService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function countStatements(run: () => void): number {
  const spy = vi.spyOn(handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
}

function orphanPageDocs(term: string, total: number): void {
  for (let index = 0; index < total; index += 1) {
    searchIndex.upsert(handle, {
      userId: ctx.userId,
      entityType: 'page',
      entityId: newId(),
      title: `${term} ${String(index)}`,
      body: '',
    });
  }
}

describe('busca: leitura em lote (fase 10, 9.6, B11)', () => {
  it('o número de consultas não cresce com o número de resultados', () => {
    for (let index = 0; index < 3; index += 1) {
      pages.create(ctx, { title: `Rascunho ${String(index)} do orçamento` });
    }
    const few = countStatements(() => search.query(ctx, { q: 'orçamento', limit: 50 }));

    for (let index = 0; index < 47; index += 1) {
      pages.create(ctx, { title: `Rascunho extra ${String(index)} do orçamento` });
    }
    const many = countStatements(() => search.query(ctx, { q: 'orçamento', limit: 50 }));

    expect(many).toBe(few);
    expect(search.query(ctx, { q: 'orçamento', limit: 50 }).items).toHaveLength(50);
  });

  it('não reavalia os resultados já conferidos a cada rodada', () => {
    for (let index = 0; index < 50; index += 1) {
      pages.create(ctx, { title: `Betoneira ${String(index)}` });
    }
    const singleRound = countStatements(() => search.query(ctx, { q: 'betoneira', limit: 50 }));

    for (let index = 0; index < 10; index += 1) {
      pages.create(ctx, { title: `Guindaste ${String(index)}` });
    }
    orphanPageDocs('guindaste', 40);

    const rounds = countStatements(() => search.query(ctx, { q: 'guindaste', limit: 50 }));

    expect(rounds - singleRound).toBe(1);
    expect(search.query(ctx, { q: 'guindaste', limit: 50 }).items).toHaveLength(10);
  });
});
