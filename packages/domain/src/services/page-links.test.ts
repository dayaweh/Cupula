import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import { links, newId, pages, tagNameKey, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createPageLinksService, reconcilePageLinks, resolvePendingLinks } from './page-links.ts';
import type { PageLinksService } from './page-links.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createTagsService } from './tags.ts';
import type { TagsService } from './tags.ts';

/**
 * `PageLinksService` (contrato da fase 1, tarefas B5 e seções 2.5, 2.15 e 4.4):
 * `[[ ]]` resolvido em uma gravação, título ambíguo pendente, resolução ao criar/renomear,
 * backlinks, vínculos de saída, grafo com teto de 500 nós e isolamento por usuário.
 */

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let pagesService: PagesService;
let pageLinks: PageLinksService;
let tags: TagsService;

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

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-vinculos-teste')),
    filesKey: Buffer.alloc(32, 3),
    dbKey: Buffer.alloc(32, 4),
    logger: silentLogger,
    now: env.clock.now,
  });
  pagesService = createPagesService(core);
  pageLinks = createPageLinksService(core);
  tags = createTagsService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function backlinks(pageId: string) {
  return pageLinks.backlinks(ctx, pageId, { limit: 50 });
}

function outgoing(pageId: string) {
  return pageLinks.outgoing(ctx, pageId, { limit: 50 });
}

/** Semeia páginas direto na tabela, para os testes de teto do grafo não pagarem 500 mutações. */
function seedPages(count: number, prefix = 'Nó'): string[] {
  const now = env.clock.now();
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const id = newId();
    const title = `${prefix} ${index}`;
    ids.push(id);
    handle.db
      .insert(pages)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now + index,
        updatedAt: now + index,
        title,
        titleKey: tagNameKey(title),
        position: 0,
      })
      .run();
  }
  return ids;
}

function insertMention(sourceId: string, targetId: string, userId = ctx.userId): void {
  const now = env.clock.now();
  handle.db
    .insert(links)
    .values({
      id: newId(),
      userId,
      createdAt: now,
      updatedAt: now,
      sourceType: 'page',
      sourceId,
      targetType: 'page',
      targetId,
      targetTitleKey: null,
      relation: 'mentions',
    })
    .run();
}

describe('reconciliação de [[ ]]', () => {
  it('resolve o alvo existente em uma gravação e mantém o inexistente pendente', () => {
    const target = pagesService.create(ctx, { title: 'Projeto X' });
    const source = pagesService.create(ctx, { title: 'Nota que cita' });

    expect(pageLinks.reconcile(ctx, source.id, docWithLinks('Projeto X', 'Nota nova'))).toEqual({
      resolved: 1,
      pending: 1,
    });

    const inbound = backlinks(target.id);
    expect(inbound.items).toHaveLength(1);
    expect(inbound.items[0]).toMatchObject({
      pageId: source.id,
      title: 'Nota que cita',
      targetId: target.id,
      pending: false,
      deletedAt: null,
    });

    const out = outgoing(source.id);
    expect(out.items).toHaveLength(2);
    const pending = out.items.find((item) => item.pending);
    expect(pending).toMatchObject({
      targetId: null,
      targetTitleKey: tagNameKey('Nota nova'),
      targetTitle: 'Nota nova',
    });

    // Idempotente: reconciliar de novo não duplica nem apaga nada.
    expect(
      reconcilePageLinks(core, ctx, source.id, docWithLinks('Projeto X', 'Nota nova')),
    ).toEqual({ resolved: 1, pending: 1 });
    expect(outgoing(source.id).items).toHaveLength(2);

    // Sumiu do documento: o vínculo é excluído logicamente.
    expect(pageLinks.reconcile(ctx, source.id, docWithLinks('Projeto X'))).toEqual({
      resolved: 1,
      pending: 0,
    });
    expect(outgoing(source.id).items).toHaveLength(1);
    expect(backlinks(target.id).items).toHaveLength(1);
  });

  it('dois [[Título]] com pageId de homônimas mantêm um vínculo por destino (REV-1-04)', () => {
    const first = pagesService.create(ctx, { title: 'Projeto' });
    const second = pagesService.create(ctx, { title: 'Projeto' });
    const source = pagesService.create(ctx, { title: 'Fonte' });
    const doc = editorDocSchema.parse({
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: newId() },
          content: [
            { type: 'wikilink', attrs: { target: 'Projeto', pageId: first.id } },
            { type: 'wikilink', attrs: { target: 'Projeto', pageId: second.id } },
          ],
        },
      ],
    });

    expect(pageLinks.reconcile(ctx, source.id, doc)).toEqual({ resolved: 2, pending: 0 });
    expect(
      outgoing(source.id)
        .items.map((item) => item.targetId)
        .sort(),
    ).toEqual([first.id, second.id].sort());
    expect(backlinks(first.id).items).toHaveLength(1);
    expect(backlinks(second.id).items).toHaveLength(1);

    // Idempotente: gravar de novo não duplica nem apaga nenhum dos dois.
    expect(pageLinks.reconcile(ctx, source.id, doc)).toEqual({ resolved: 2, pending: 0 });
    expect(outgoing(source.id).items).toHaveLength(2);
  });

  it('título ambíguo mantém o vínculo pendente e não inventa alvo', () => {
    const first = pagesService.create(ctx, { title: 'Duplicada' });
    const second = pagesService.create(ctx, { title: 'Duplicada' });
    const source = pagesService.create(ctx, { title: 'Fonte' });

    expect(pageLinks.reconcile(ctx, source.id, docWithLinks('Duplicada'))).toEqual({
      resolved: 0,
      pending: 1,
    });

    for (const pageId of [first.id, second.id]) {
      const item = backlinks(pageId).items[0];
      expect(item).toMatchObject({
        pageId: source.id,
        targetId: null,
        targetTitleKey: tagNameKey('Duplicada'),
        pending: true,
      });
    }

    // Nem chamar a resolução "na mão" escolhe uma das duas.
    expect(
      resolvePendingLinks(core, ctx, {
        id: first.id,
        title: 'Duplicada',
        titleKey: tagNameKey('Duplicada'),
      }),
    ).toBe(0);
    expect(outgoing(source.id).items[0]?.pending).toBe(true);
  });

  it('criar a página depois resolve as pendências daquele título', () => {
    const source = pagesService.create(ctx, { title: 'Fonte' });
    pageLinks.reconcile(ctx, source.id, docWithLinks('Futura', 'Outra futura'));
    expect(outgoing(source.id).items.filter((item) => item.pending)).toHaveLength(2);

    // O `create` do `PagesService` já avisa a B5 (integração, seção 4.4).
    const future = pagesService.create(ctx, { title: 'Futura' });
    expect(backlinks(future.id).items[0]).toMatchObject({
      pageId: source.id,
      targetId: future.id,
      pending: false,
    });
    // Chamar a resolução de novo é idempotente: nada pendente sobrou com essa chave.
    expect(
      resolvePendingLinks(core, ctx, {
        id: future.id,
        title: 'Futura',
        titleKey: tagNameKey('Futura'),
      }),
    ).toBe(0);

    expect(backlinks(future.id).items[0]).toMatchObject({
      pageId: source.id,
      targetId: future.id,
      pending: false,
    });
    expect(outgoing(source.id).items.filter((item) => item.pending)).toHaveLength(1);
  });

  it('renomear não quebra vínculo resolvido e resolve o título que deixou de ser ambíguo', () => {
    const target = pagesService.create(ctx, { title: 'Alvo' });
    const source = pagesService.create(ctx, { title: 'Fonte' });
    pageLinks.reconcile(ctx, source.id, docWithLinks('Alvo'));

    pagesService.update(ctx, target.id, { title: 'Alvo renomeado' });
    expect(pageLinks.reconcile(ctx, source.id, docWithLinks('Alvo'))).toEqual({
      resolved: 1,
      pending: 0,
    });
    expect(backlinks(target.id).items[0]).toMatchObject({
      pageId: source.id,
      targetId: target.id,
      pending: false,
    });

    const first = pagesService.create(ctx, { title: 'Ambigua' });
    const second = pagesService.create(ctx, { title: 'Ambigua' });
    const citing = pagesService.create(ctx, { title: 'Cita ambígua' });
    expect(pageLinks.reconcile(ctx, citing.id, docWithLinks('Ambigua'))).toEqual({
      resolved: 0,
      pending: 1,
    });

    // O rename do `update` avisa as duas chaves: a nova ("outra") e a antiga ("ambigua").
    pagesService.update(ctx, second.id, { title: 'Outra' });
    expect(backlinks(first.id).items[0]).toMatchObject({
      pageId: citing.id,
      targetId: first.id,
      pending: false,
    });
    expect(backlinks(second.id).items).toHaveLength(0);

    // Repetir a resolução depois do rename não encontra mais nada pendente com a chave.
    expect(
      resolvePendingLinks(core, ctx, {
        id: second.id,
        title: 'Outra',
        titleKey: tagNameKey('Outra'),
        previousTitleKey: tagNameKey('Ambigua'),
      }),
    ).toBe(0);
  });

  it('resolvePending só age quando o título aponta para uma página só', () => {
    const source = pagesService.create(ctx, { title: 'Fonte' });
    pageLinks.reconcile(ctx, source.id, docWithLinks('Depois'));
    // A página é semeada direto na tabela: fora do `create` não há resolução automática, e o
    // teste exercita o `UPDATE` de `resolvePending` sozinho (seção 4.4).
    const targetId = newId();
    const now = env.clock.now();
    handle.db
      .insert(pages)
      .values({
        id: targetId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: 'Depois',
        titleKey: tagNameKey('Depois'),
        position: 0,
      })
      .run();

    expect(pageLinks.resolvePending(ctx, tagNameKey('Depois'), newId())).toBe(0);
    expect(pageLinks.resolvePending(ctx, tagNameKey('Outro título'), targetId)).toBe(0);
    expect(pageLinks.resolvePending(ctx, tagNameKey('depois'), targetId)).toBe(1);
    expect(backlinks(targetId).items[0]).toMatchObject({
      pageId: source.id,
      targetId,
      pending: false,
    });
  });

  it('backlink de página na lixeira mostra o estado da origem', () => {
    const target = pagesService.create(ctx, { title: 'Destino' });
    const source = pagesService.create(ctx, { title: 'Origem' });
    pageLinks.reconcile(ctx, source.id, docWithLinks('Destino'));

    pagesService.trash(ctx, source.id);
    const item = backlinks(target.id).items[0];
    expect(item?.pageId).toBe(source.id);
    expect(item?.deletedAt).not.toBeNull();
  });
});

describe('vínculos de saída', () => {
  it('mostra destino resolvido e pendente, paginando por cursor', () => {
    const first = pagesService.create(ctx, { title: 'Primeira' });
    const second = pagesService.create(ctx, { title: 'Segunda' });
    const source = pagesService.create(ctx, { title: 'Fonte' });

    env.clock.advance(1);
    pageLinks.reconcile(ctx, source.id, docWithLinks('Primeira'));
    env.clock.advance(1);
    pageLinks.reconcile(ctx, source.id, docWithLinks('Primeira', 'Segunda'));
    env.clock.advance(1);
    pageLinks.reconcile(ctx, source.id, docWithLinks('Primeira', 'Segunda', 'Pendente'));

    const all = outgoing(source.id);
    expect(all.items.map((item) => item.targetTitle)).toEqual(['Primeira', 'Segunda', 'Pendente']);
    expect(all.items.map((item) => item.targetIcon)).toEqual([null, null, null]);
    expect(all.items[0]?.targetId).toBe(first.id);
    expect(all.items[1]?.targetId).toBe(second.id);
    expect(all.items[2]).toMatchObject({ targetId: null, pending: true });

    const page = pageLinks.outgoing(ctx, source.id, { limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).not.toBeNull();
    if (page.nextCursor === null) {
      throw new Error('faltou o cursor da segunda página');
    }
    const next = pageLinks.outgoing(ctx, source.id, { limit: 2, cursor: page.nextCursor });
    expect(next.items.map((item) => item.targetTitle)).toEqual(['Pendente']);
    expect(next.nextCursor).toBeNull();
  });
});

describe('grafo', () => {
  it('filtra a vizinhança em 1 e 2 saltos e não cria aresta de vínculo pendente', () => {
    const a = pagesService.create(ctx, { title: 'A' });
    const b = pagesService.create(ctx, { title: 'B' });
    const c = pagesService.create(ctx, { title: 'C' });
    pageLinks.reconcile(ctx, a.id, docWithLinks('B', 'Pendente'));
    pageLinks.reconcile(ctx, b.id, docWithLinks('C'));

    const one = pageLinks.graph(ctx, { pageId: a.id, depth: 1 });
    expect(one.nodes.map((node) => node.id).sort()).toEqual([a.id, b.id].sort());
    expect(one.edges).toEqual([{ sourceId: a.id, targetId: b.id }]);
    expect(one.truncated).toBe(false);

    const two = pageLinks.graph(ctx, { pageId: a.id, depth: 2 });
    expect(two.nodes.map((node) => node.id).sort()).toEqual([a.id, b.id, c.id].sort());
    expect(two.edges.map((edge) => `${edge.sourceId}>${edge.targetId}`).sort()).toEqual(
      [`${a.id}>${b.id}`, `${b.id}>${c.id}`].sort(),
    );
  });

  it('filtra por tag', () => {
    const a = pagesService.create(ctx, { title: 'Com tag A' });
    const b = pagesService.create(ctx, { title: 'Com tag B' });
    const c = pagesService.create(ctx, { title: 'Sem tag' });
    pageLinks.reconcile(ctx, a.id, docWithLinks('Com tag B'));
    pageLinks.reconcile(ctx, c.id, docWithLinks('Com tag A'));

    const tag = tags.create(ctx, { name: 'grafo' });
    tags.setTaggings(ctx, { entityType: 'page', entityId: a.id, tagIds: [tag.id] });
    tags.setTaggings(ctx, { entityType: 'page', entityId: b.id, tagIds: [tag.id] });

    const graph = pageLinks.graph(ctx, { tagId: tag.id, depth: 1 });
    expect(graph.nodes.map((node) => node.id).sort()).toEqual([a.id, b.id].sort());
    expect(graph.edges).toEqual([{ sourceId: a.id, targetId: b.id }]);
    expect(graph.truncated).toBe(false);
  });

  it('respeita 500 nós e 2 000 arestas, devolvendo truncated', () => {
    const ids = seedPages(501);
    // 2 100 arestas distintas entre os 500 primeiros nós (anel com 5 vizinhos cada).
    let inserted = 0;
    outer: for (let source = 0; source < 500; source += 1) {
      for (let offset = 1; offset <= 5; offset += 1) {
        const from = ids[source];
        const to = ids[(source + offset) % 500];
        if (from === undefined || to === undefined) {
          throw new Error('semente do grafo incompleta');
        }
        insertMention(from, to);
        inserted += 1;
        if (inserted >= 2_100) break outer;
      }
    }
    expect(inserted).toBe(2_100);

    const graph = pageLinks.graph(ctx, { depth: 1 });
    expect(graph.nodes).toHaveLength(500);
    expect(graph.edges).toHaveLength(2_000);
    expect(graph.truncated).toBe(true);
  });

  it('limita a consulta de vizinhos e marca truncated quando o teto de arestas é atingido (SEG-1-07)', () => {
    const hub = pagesService.create(ctx, { title: 'Hub' });
    // 2 000 alvos apagados vêm antes (ids crescentes) e 100 vivos depois: sem o `LIMIT` da
    // consulta de vizinhos, tudo seria lido e os 100 vivos apareceriam; com o teto de
    // 2 000 arestas, a leitura para no limite e a resposta avisa que truncou.
    const dead = seedPages(2_000, 'Alvo apagado');
    const live = seedPages(100, 'Alvo vivo');
    const now = env.clock.now();
    handle.db.update(pages).set({ deletedAt: now }).where(inArray(pages.id, dead)).run();
    for (const id of dead) insertMention(hub.id, id);
    for (const id of live) insertMention(hub.id, id);

    const graph = pageLinks.graph(ctx, { pageId: hub.id, depth: 1 });
    expect(graph.truncated).toBe(true);
    expect(graph.nodes.length).toBeGreaterThan(0);
    expect(graph.nodes.length).toBeLessThanOrEqual(500);
    expect(graph.edges.length).toBeLessThanOrEqual(2_000);
  });

  it('página inexistente é 404 e o grafo vazio não quebra', () => {
    expect(() => pageLinks.graph(ctx, { pageId: newId(), depth: 1 })).toThrow(NotFoundError);
    expect(pageLinks.graph(ctx, { depth: 1 })).toEqual({ nodes: [], edges: [], truncated: false });
  });
});

describe('autocomplete de títulos (SEG-1-06)', () => {
  it('busca por título normalizado e devolve id, título e ícone', () => {
    const alfa = pagesService.create(ctx, { title: 'Projeto Alfa', icon: '🚀' });
    const beta = pagesService.create(ctx, { title: 'Projeto Beta' });
    pagesService.create(ctx, { title: 'Viagem' });

    expect(pageLinks.linkTargets(ctx, 'projeto')).toEqual({
      items: [
        { id: alfa.id, title: 'Projeto Alfa', icon: '🚀' },
        { id: beta.id, title: 'Projeto Beta', icon: null },
      ],
    });
    // Termo vazio (só espaços) não devolve a lista inteira.
    expect(pageLinks.linkTargets(ctx, '   ')).toEqual({ items: [] });
  });

  it('respeita o teto de 10 itens e ignora página na lixeira', () => {
    for (let index = 0; index < 12; index += 1) {
      pagesService.create(ctx, { title: `Alvo ${String(index).padStart(2, '0')}` });
    }
    const removed = pagesService.create(ctx, { title: 'Alvo apagado' });
    pagesService.trash(ctx, removed.id);

    const result = pageLinks.linkTargets(ctx, 'alvo');
    expect(result.items).toHaveLength(10);
    expect(result.items.map((item) => item.title)).not.toContain('Alvo apagado');
  });

  it('não devolve título de outro usuário', () => {
    const otherUser = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: otherUser, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(pages)
      .values({
        id: newId(),
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        title: 'Projeto Alheio',
        titleKey: tagNameKey('Projeto Alheio'),
        position: 0,
      })
      .run();

    expect(pageLinks.linkTargets(ctx, 'projeto')).toEqual({ items: [] });
  });
});

describe('isolamento por usuário', () => {
  it('não enxerga páginas, vínculos nem pendências de outro usuário', () => {
    const otherUser = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: otherUser, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
      .run();

    const otherTarget = newId();
    const otherSource = newId();
    handle.db
      .insert(pages)
      .values({
        id: otherTarget,
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        title: 'Projeto',
        titleKey: tagNameKey('Projeto'),
        position: 0,
      })
      .run();
    handle.db
      .insert(pages)
      .values({
        id: otherSource,
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        title: 'Alheia',
        titleKey: tagNameKey('Alheia'),
        position: 0,
      })
      .run();
    const otherLinkId = newId();
    handle.db
      .insert(links)
      .values({
        id: otherLinkId,
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        sourceType: 'page',
        sourceId: otherSource,
        targetType: 'page',
        targetId: null,
        targetTitleKey: tagNameKey('Projeto'),
        relation: 'mentions',
      })
      .run();

    const target = pagesService.create(ctx, { title: 'Projeto' });
    const source = pagesService.create(ctx, { title: 'Minha fonte' });
    pageLinks.reconcile(ctx, source.id, docWithLinks('Projeto'));

    expect(backlinks(target.id).items.map((item) => item.pageId)).toEqual([source.id]);
    expect(() => backlinks(otherTarget)).toThrow(NotFoundError);
    expect(() => outgoing(otherSource)).toThrow(NotFoundError);

    // A criação da minha página "Projeto" não pode resolver a pendência do outro usuário.
    resolvePendingLinks(core, ctx, {
      id: target.id,
      title: 'Projeto',
      titleKey: tagNameKey('Projeto'),
    });
    const other = handle.db
      .select({ targetId: links.targetId })
      .from(links)
      .where(eq(links.id, otherLinkId))
      .get();
    expect(other?.targetId).toBeNull();

    const graph = pageLinks.graph(ctx, { depth: 2 });
    expect(graph.nodes.map((node) => node.id).sort()).toEqual([target.id, source.id].sort());
    expect(graph.edges).toEqual([{ sourceId: source.id, targetId: target.id }]);
  });
});
