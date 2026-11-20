import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditorDoc } from '@cupula/contracts';
import {
  cupolaMembers,
  cupolas,
  DEFAULT_PROJECT_STATUSES,
  newId,
  pages,
  projectStatuses,
  projects,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';

/**
 * SEG-6-04 (fase 6, seções 2.4, 4.5 e 6.3): a busca revalida o acesso na leitura. Membro
 * removido deixa de achar a nota (com trecho do corpo) e o projeto, e o projeto apagado sai do
 * índice do criador.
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

function docWithText(text: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: newId() },
        content: [{ type: 'text', text }],
      },
    ],
  };
}

function createCupolaNote(author: Ctx, title: string, body: string): string {
  const page = services.pages.create(author, { title, doc: docWithText(body) });
  handle.db.update(pages).set({ cupolaId, parentId: null }).where(eq(pages.id, page.id)).run();
  return page.id;
}

function hitsOf(requester: Ctx, term: string): string[] {
  return services.search.query(requester, { q: term, limit: 20 }).items.map((hit) => hit.entityId);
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

describe('busca revalida o acesso (SEG-6-04)', () => {
  it('devolve `limit` resultados visíveis mesmo com itens invisíveis à frente', () => {
    const now = env.clock.now();
    for (const name of ['Relatório antigo 1', 'Relatório antigo 2', 'Relatório antigo 3']) {
      const hidden = services.projects.create(ctx, { cupolaId, name });
      handle.db.update(projects).set({ deletedAt: now }).where(eq(projects.id, hidden.id)).run();
    }
    const visible = services.projects.create(ctx, {
      cupolaId,
      name: 'Reforma da cozinha',
      description: 'Relatório da obra',
    });

    const hits = services.search.query(ctx, { q: 'relatório', limit: 1 }).items;
    expect(hits.map((hit) => hit.entityId)).toEqual([visible.id]);
  });

  it('projeto apagado sai do índice do criador e membro removido deixa de achar nota e projeto', () => {
    const member = syntheticUser('Marta');
    addMember(member, 'editor');
    const memberCtx = userCtx(member, 'req-marta', env.clock.now);

    const project = services.projects.create(memberCtx, {
      cupolaId,
      name: 'Reforma secreta',
    });
    expect(hitsOf(memberCtx, 'reforma secreta')).toContain(project.id);

    // O dono apaga o projeto: ele sai do índice do criador, não fica como resultado morto.
    services.projects.remove(ctx, project.id);
    expect(hitsOf(memberCtx, 'reforma secreta')).not.toContain(project.id);

    const note = createCupolaNote(memberCtx, 'Nota da reforma', 'segredo confidencial');
    const kept = services.projects.create(memberCtx, { cupolaId, name: 'Projeto escondido' });
    expect(hitsOf(memberCtx, 'confidencial')).toContain(note);
    expect(hitsOf(memberCtx, 'escondido')).toContain(kept.id);

    // Removido da cúpula, deixa de achar a nota (o corpo) e o projeto, embora o índice seja dele.
    services.cupolas.removeMember(ctx, cupolaId, member);
    expect(hitsOf(memberCtx, 'confidencial')).not.toContain(note);
    expect(hitsOf(memberCtx, 'escondido')).not.toContain(kept.id);
  });
});
