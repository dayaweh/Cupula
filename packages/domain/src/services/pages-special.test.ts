import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import { newId, users, weeklyReviews } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { Core } from '../core.ts';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { silentLogger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createAgendaService } from './agenda.ts';
import { createCupolasService } from './cupolas.ts';
import { createJournalService } from './journal.ts';
import { SpecialPagePersonalError, createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createSpecialPagesService } from './special-pages.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let pages: PagesService;
let cupolaId: string;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-cupula-teste')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  pages = createPagesService(core);
  cupolaId = createCupolasService(core).create(ctx, { name: 'Casa' }).id;
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('diário e revisões são sempre pessoais (2.10, 6.2)', () => {
  it('a nota do diário recusa ir para a cúpula ao atualizar', () => {
    const journal = createJournalService(core, { pages, agenda: createAgendaService(core) });
    const opened = journal.open(ctx, '2026-11-10');

    expect(() => pages.update(ctx, opened.pageId, { cupolaId })).toThrow(SpecialPagePersonalError);
    expect(() => pages.update(ctx, opened.pageId, { cupolaId })).toThrow(
      'Diário e revisões são sempre pessoais.',
    );
    expect(pages.get(ctx, opened.pageId).cupolaId).toBeNull();
  });

  it('a nota da revisão recusa ir para a cúpula ao atualizar', () => {
    const page = pages.create(ctx, { title: 'Revisão: semana 48' });
    const now = env.clock.now();
    handle.db
      .insert(weeklyReviews)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        weekStart: '2026-11-23',
        status: 'done',
        pageId: page.id,
        answersJson: {},
        revision: 1,
      })
      .run();

    expect(() => pages.update(ctx, page.id, { cupolaId })).toThrow(SpecialPagePersonalError);
    expect(pages.get(ctx, page.id).cupolaId).toBeNull();
  });

  it('a página-mãe da coleção recusa ir para a cúpula ao atualizar', () => {
    const mother = createSpecialPagesService(core, { pages }).ensure(ctx, 'journal');

    expect(() => pages.update(ctx, mother.pageId, { cupolaId })).toThrow(SpecialPagePersonalError);
    expect(pages.get(ctx, mother.pageId).cupolaId).toBeNull();
  });

  it('mover a nota do diário para a cúpula também é recusado', () => {
    const journal = createJournalService(core, { pages, agenda: createAgendaService(core) });
    const opened = journal.open(ctx, '2026-11-10');

    expect(() => pages.move(ctx, opened.pageId, { parentId: null, position: 0, cupolaId })).toThrow(
      SpecialPagePersonalError,
    );
    expect(pages.get(ctx, opened.pageId).cupolaId).toBeNull();
  });

  it('uma nota comum continua podendo ir para a cúpula', () => {
    const note = pages.create(ctx, { title: 'Reforma da cozinha' });

    pages.update(ctx, note.id, { cupolaId });
    expect(pages.get(ctx, note.id)).toMatchObject({ cupolaId, myRole: 'owner' });
  });

  it('quem não é membro da cúpula não move a própria nota para ela', () => {
    const otherId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: otherId, displayName: 'De fora', createdAt: now, updatedAt: now })
      .run();
    const otherCtx = userCtx(otherId, 'req-fora', env.clock.now);
    const note = pages.create(otherCtx, { title: 'Nota da pessoa de fora' });

    expect(() => pages.update(otherCtx, note.id, { cupolaId })).toThrow(NotFoundError);
    expect(pages.get(otherCtx, note.id).cupolaId).toBeNull();
  });
});
