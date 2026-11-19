import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import {
  cupolaMembers,
  cupolas,
  DEFAULT_PROJECT_STATUSES,
  newId,
  pages,
  projectStatuses,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';

/**
 * SEG-6-07 (fase 6, seções 2.2, 4.5 e 6.3): `[[ ]]` pendente e backlinks atravessam a cúpula,
 * não só o dono dos dados. Duas notas da mesma cúpula, com donos de dados diferentes: o
 * backlink aparece para os dois membros e a pendência escrita por um resolve quando o outro
 * membro dá o título.
 */

let env: OpenVault;
let handle: DatabaseHandle;
let services: Services;
let ctx: Ctx;
let cupolaId: string;

function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function addMember(userId: string, role: 'owner' | 'editor' | 'viewer', cupola = cupolaId): void {
  const now = env.clock.now();
  handle.db
    .insert(cupolaMembers)
    .values({
      id: newId(),
      userId,
      cupolaId: cupola,
      role,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
}

function seedCupola(name: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({
      id,
      userId: ctx.userId,
      name,
      isPersonal: false,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  addMember(ctx.userId, 'owner', id);
  DEFAULT_PROJECT_STATUSES.forEach((status, position) => {
    handle.db
      .insert(projectStatuses)
      .values({
        id: newId(),
        userId: ctx.userId,
        cupolaId: id,
        name: status.name,
        kind: status.kind,
        palette: status.palette,
        position,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      })
      .run();
  });
  return id;
}

function docWithLinks(...targets: readonly string[]): EditorDoc {
  return editorDocSchema.parse({
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: newId() },
        content: targets.map((target) => ({ type: 'wikilink', attrs: { target } })),
      },
    ],
  });
}

function createCupolaNote(author: Ctx, title: string): string {
  const page = services.pages.create(author, { title, doc: docWithLinks() });
  handle.db.update(pages).set({ cupolaId, parentId: null }).where(eq(pages.id, page.id)).run();
  return page.id;
}

function twoMembers(): { ctxA: Ctx; ctxB: Ctx } {
  const authorA = syntheticUser('Ana');
  const authorB = syntheticUser('Bia');
  addMember(authorA, 'editor');
  addMember(authorB, 'editor');
  return {
    ctxA: userCtx(authorA, 'req-ana', env.clock.now),
    ctxB: userCtx(authorB, 'req-bia', env.clock.now),
  };
}

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  services = env.vault.services;
  handle = await rawHandle(env.dataDir);
  cupolaId = seedCupola('Casa');
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('[[ ]] e backlinks entre membros da mesma cúpula (SEG-6-07)', () => {
  it('o backlink escrito por um membro aparece na nota do outro', () => {
    const { ctxA, ctxB } = twoMembers();
    const noteA = createCupolaNote(ctxA, 'Nota da Ana');
    const noteB = createCupolaNote(ctxB, 'Nota da Bia');

    services.pages.saveContent(ctxA, noteA, {
      baseRevision: 1,
      doc: docWithLinks('Nota da Bia'),
    });
    expect(services.pageLinks.outgoing(ctxA, noteA, { limit: 20 }).items).toMatchObject([
      { pending: false, targetId: noteB },
    ]);

    // O backlink é lido pelos dois membros, inclusive pelo dono dos dados do destino.
    expect(
      services.pageLinks.backlinks(ctxB, noteB, { limit: 20 }).items.map((item) => item.pageId),
    ).toEqual([noteA]);
    expect(
      services.pageLinks.backlinks(ctx, noteB, { limit: 20 }).items.map((item) => item.pageId),
    ).toEqual([noteA]);

    const outsiderCtx = userCtx(syntheticUser('Fora'), 'req-fora', env.clock.now);
    expect(() => services.pageLinks.backlinks(outsiderCtx, noteB, { limit: 20 })).toThrow(
      NotFoundError,
    );
  });

  it('a nota criada depois já aparece como backlink da pendência do outro membro', () => {
    const { ctxA, ctxB } = twoMembers();
    const noteA = createCupolaNote(ctxA, 'Nota da Ana');
    services.pages.saveContent(ctxA, noteA, {
      baseRevision: 1,
      doc: docWithLinks('Nota da Bia'),
    });
    const noteB = createCupolaNote(ctxB, 'Nota da Bia');

    expect(
      services.pageLinks.backlinks(ctxB, noteB, { limit: 20 }).items.map((item) => item.pageId),
    ).toEqual([noteA]);
  });

  it('a pendência resolve quando a nota é ligada a um projeto da cúpula', () => {
    const { ctxA, ctxB } = twoMembers();
    const noteA = createCupolaNote(ctxA, 'Nota da Ana');
    services.pages.saveContent(ctxA, noteA, {
      baseRevision: 1,
      doc: docWithLinks('Nota da Bia'),
    });
    expect(services.pageLinks.outgoing(ctxA, noteA, { limit: 20 }).items).toMatchObject([
      { pending: true, targetId: null },
    ]);

    // A nota da Bia nasce pessoal e vira nota de cúpula pelo vínculo do projeto (2.2).
    const noteB = services.pages.create(ctxB, {
      title: 'Nota da Bia',
      doc: docWithLinks(),
    }).id;
    services.projects.create(ctxB, { cupolaId, name: 'Projeto da Bia', pageId: noteB });

    expect(services.pageLinks.outgoing(ctxA, noteA, { limit: 20 }).items).toMatchObject([
      { pending: false, targetId: noteB },
    ]);
    expect(
      services.pageLinks.backlinks(ctxB, noteB, { limit: 20 }).items.map((item) => item.pageId),
    ).toEqual([noteA]);
  });

  it('a pendência de um membro resolve quando o outro membro dá o título', () => {
    const { ctxA, ctxB } = twoMembers();
    const noteA = createCupolaNote(ctxA, 'Nota da Ana');
    const noteB = createCupolaNote(ctxB, 'Rascunho da Bia');

    services.pages.saveContent(ctxA, noteA, {
      baseRevision: 1,
      doc: docWithLinks('Nota da Bia'),
    });
    expect(services.pageLinks.outgoing(ctxA, noteA, { limit: 20 }).items).toMatchObject([
      { pending: true, targetId: null },
    ]);

    services.pages.update(ctxB, noteB, { title: 'Nota da Bia' });

    expect(services.pageLinks.outgoing(ctxA, noteA, { limit: 20 }).items).toMatchObject([
      { pending: false, targetId: noteB },
    ]);
    expect(
      services.pageLinks.backlinks(ctxB, noteB, { limit: 20 }).items.map((item) => item.pageId),
    ).toEqual([noteA]);
  });
});
