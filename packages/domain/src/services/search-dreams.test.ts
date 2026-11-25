import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cupolaMembers, cupolas, newId, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createDreamBoardsService } from './dream-boards.ts';
import type { DreamBoardsService } from './dream-boards.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createSearchService } from './search.ts';
import type { SearchService } from './search.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let search: SearchService;
let dreams: DreamsService;
let boards: DreamBoardsService;
let cupolaId: string;

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-membro', env.clock.now);
}

function addMember(member: Ctx, role: 'owner' | 'editor' | 'viewer', cupola = cupolaId): void {
  const now = env.clock.now();
  handle.db
    .insert(cupolaMembers)
    .values({
      id: newId(),
      userId: member.userId,
      cupolaId: cupola,
      role,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
}

function seedCupola(): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({
      id,
      userId: ctx.userId,
      name: 'Casa',
      isPersonal: false,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  cupolaId = id;
  addMember(ctx, 'owner', id);
  return id;
}

function hitsOf(requester: Ctx, term: string): string[] {
  return search.query(requester, { q: term, limit: 20 }).items.map((hit) => hit.entityId);
}

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-busca-sonhos')),
    filesKey: Buffer.alloc(32, 79),
    dbKey: Buffer.alloc(32, 80),
    logger: silentLogger,
    now: env.clock.now,
  });
  search = createSearchService(core);
  dreams = createDreamsService(core);
  boards = createDreamBoardsService(core);
  cupolaId = seedCupola();
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('busca de sonhos e quadros (2.16 e 4.7)', () => {
  it('acha o sonho pessoal pelo título, pela frase e pela tag', () => {
    const dream = dreams.create(ctx, {
      title: 'Casa de pedra com vista para o mar',
      phrase: 'Acordar com o mar ao fundo',
    });

    expect(hitsOf(ctx, 'pedra')).toContain(dream.id);
    expect(hitsOf(ctx, 'mar ao fundo')).toContain(dream.id);
  });

  it('acha o quadro pelo nome', () => {
    const board = boards.create(ctx, { name: 'Mural da família', background: 'paper' });

    expect(hitsOf(ctx, 'família')).toContain(board.id);
  });

  it('sonho de cúpula some da busca quando o membro é removido', () => {
    const member = syntheticUser('Marta');
    addMember(member, 'editor');
    const dream = dreams.create(member, { title: 'Reforma secreta da casa', cupolaId });

    expect(hitsOf(member, 'reforma secreta')).toContain(dream.id);

    handle.db
      .update(cupolaMembers)
      .set({ deletedAt: env.clock.now() })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, member.userId)))
      .run();

    expect(hitsOf(member, 'reforma secreta')).not.toContain(dream.id);
  });

  it('quadro de cúpula some da busca quando o membro é removido', () => {
    const member = syntheticUser('Marta');
    addMember(member, 'editor');
    const board = boards.create(member, {
      name: 'Mural confidencial',
      cupolaId,
      background: 'paper',
    });

    expect(hitsOf(member, 'confidencial')).toContain(board.id);

    handle.db
      .update(cupolaMembers)
      .set({ deletedAt: env.clock.now() })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, member.userId)))
      .run();

    expect(hitsOf(member, 'confidencial')).not.toContain(board.id);
  });

  it('sonho e quadro apagados saem da busca', () => {
    const dream = dreams.create(ctx, { title: 'Sonho apagado depois' });
    const board = boards.create(ctx, { name: 'Quadro apagado depois', background: 'paper' });

    dreams.remove(ctx, dream.id);
    boards.remove(ctx, board.id);

    expect(hitsOf(ctx, 'apagado depois')).toEqual([]);
  });
});
