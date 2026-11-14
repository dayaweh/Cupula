import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type {
  EditorDoc,
  PageGraph,
  PageGraphEdge,
  PageGraphNode,
  PageGraphQuery,
  PageLink,
  PageLinkList,
  PageLinkTargetList,
} from '@cupula/contracts';
import { LIMITS, LINK_TARGET_ITEMS } from '@cupula/contracts';
import { links, newId, pages, scoped, softDelete, taggings, touch } from '@cupula/db';
import type { JsonObject, JsonValue, Link as LinkRow, Page as PageRow } from '@cupula/db';
import type { Core } from '../core.ts';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { toJsonObject } from '../registry.ts';
import { linkTitleKey } from './links.ts';

/**
 * `PageLinksService` (contrato da fase 1, seções 2.5, 2.15, 4.2, 4.4, 5.2 e 9.2 B5):
 * vínculos `[[ ]]`, backlinks, vínculos de saída e grafo.
 *
 * A regra que vale para tudo: um vínculo resolvido é por **id** e não se desfaz quando a página
 * é renomeada; só a referência ainda pendente depende do título normalizado
 * (`target_title_key`). Título ambíguo (duas páginas vivas com a mesma chave) fica pendente de
 * propósito — escolher "a primeira" seria adivinhação silenciosa.
 *
 * `reconcile` roda dentro da transação do `saveContent` (B2) e `resolvePendingLinks` dentro do
 * `create`/`update` do `PagesService` (B1); nenhuma das duas abre transação própria.
 */

/** `mentions` é a relação de `[[ ]]` (seção 2.5). */
const MENTION_RELATION = 'mentions';

/** Vínculo de origem página para destino página, na relação de menção. */
function mentionLink(ctx: Ctx): SQL | undefined {
  return and(
    scoped(links, ctx.userId),
    eq(links.sourceType, 'page'),
    eq(links.targetType, 'page'),
    eq(links.relation, MENTION_RELATION),
  );
}

export interface PageLinkQuery {
  readonly cursor?: string | undefined;
  readonly limit: number;
}

/** O que `resolvePendingLinks` precisa da página criada ou renomeada. */
export interface PendingLinkPage {
  readonly id: string;
  readonly title: string;
  /** `pages.title_key` já calculado; ausente, é derivado do título. */
  readonly titleKey?: string | undefined;
  /** Título anterior, no rename: pendentes que ficaram órfãos voltam a resolver. */
  readonly previousTitleKey?: string | undefined;
}

/** Vínculo de saída: o destino, resolvido ou ainda pendente. */
export interface PageOutgoingLink {
  readonly linkId: string;
  readonly targetId: string | null;
  readonly targetTitleKey: string | null;
  /** Título do destino (o da página, quando resolvido) ou o texto pendente digitado. */
  readonly targetTitle: string | null;
  readonly targetIcon: string | null;
  readonly pending: boolean;
  /** Preenchido quando o destino resolvido está na lixeira. */
  readonly targetDeletedAt: number | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface PageOutgoingLinkList {
  readonly items: readonly PageOutgoingLink[];
  readonly nextCursor: string | null;
}

export interface PageLinksService {
  /** Reconcilia os `[[ ]]` do documento com `links`; idempotente (seção 4.4). */
  reconcile(ctx: Ctx, pageId: string, doc: EditorDoc): { resolved: number; pending: number };
  /** Resolve as pendências de um título quando ele passa a apontar para uma página só. */
  resolvePending(ctx: Ctx, titleKey: string, pageId: string): number;
  /** Atalho de `create`/`rename`: resolve o título novo e o anterior, se mudou. */
  resolvePendingLinks(ctx: Ctx, page: PendingLinkPage): number;
  /** Páginas que mencionam esta, resolvidas e pendentes pelo título (seção 4.2). */
  backlinks(ctx: Ctx, pageId: string, query: PageLinkQuery): PageLinkList;
  /** Vínculos que esta página escreve, inclusive os pendentes. */
  outgoing(ctx: Ctx, pageId: string, query: PageLinkQuery): PageOutgoingLinkList;
  /** Nós e arestas de `mentions`, com teto de 500 nós / 2 000 arestas (seção 2.15). */
  graph(ctx: Ctx, query: PageGraphQuery): PageGraph;
  /** Autocomplete do `[[ ]]`: títulos normalizados, só páginas vivas, até 10 (seção 4.2). */
  linkTargets(ctx: Ctx, term: string): PageLinkTargetList;
}

/* ------------------------------------------------------------------------------------------------
 * Utilidades de consulta
 * ---------------------------------------------------------------------------------------------- */

const SQL_CHUNK = 400;

function chunked<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/** Normaliza um alvo de `[[ ]]` do mesmo jeito que `pages.title_key`. */
function keyOf(title: string): string {
  return linkTitleKey(title);
}

/** Meta de exibição do vínculo: guarda o texto digitado do `[[ ]]`, nunca HTML. */
function linkMeta(title: string): JsonObject {
  return { title };
}

function metaTitle(meta: JsonObject | null): string | null {
  if (meta === null) {
    return null;
  }
  const value = meta['title'];
  return typeof value === 'string' ? value : null;
}

interface DesiredRef {
  readonly title: string;
  readonly titleKey: string;
  readonly pageIdHint: string | null;
}

/** Identidade da referência no documento: título normalizado **e** dica de `pageId`. */
function desiredRefKey(titleKey: string, pageIdHint: string | null): string {
  return `${titleKey}\u0000${pageIdHint ?? ''}`;
}

/**
 * Percorre o JSON já validado e devolve uma referência por par `(titleKey, pageIdHint)`.
 *
 * O par é a unidade da reconciliação (REV-1-04): dois `[[Projeto]]` com `pageId` de páginas
 * homônimas diferentes são dois vínculos, um por destino. A regra é determinística:
 *
 * - cada par gera no máximo uma referência (o primeiro texto digitado manda no `meta`);
 * - a reconciliação agrupa pelo destino resolvido, então o mesmo destino não ganha dois
 *   vínculos (o índice único permite um por `(source, target, relation)`);
 * - título ambíguo **sem** `pageId` continua pendente, como antes; se alguma ocorrência do
 *   mesmo título resolveu, o pendente daquele título não é criado ao lado (seria a mesma
 *   referência em dois estados e colidiria com o índice único de pendências).
 */
function desiredRefs(doc: EditorDoc): DesiredRef[] {
  const refs = new Map<string, DesiredRef>();

  const visit = (value: JsonValue): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== 'object') {
      return;
    }

    if (value['type'] === 'wikilink') {
      const attrs = value['attrs'];
      if (attrs !== null && typeof attrs === 'object' && !Array.isArray(attrs)) {
        const target = attrs['target'];
        if (typeof target === 'string') {
          const titleKey = keyOf(target);
          if (titleKey.length > 0) {
            const pageId = attrs['pageId'];
            const hint = typeof pageId === 'string' && pageId.length > 0 ? pageId : null;
            const key = desiredRefKey(titleKey, hint);
            if (!refs.has(key)) {
              refs.set(key, { title: target, titleKey, pageIdHint: hint });
            }
          }
        }
      }
    }

    const content = value['content'];
    if (Array.isArray(content)) {
      visit(content);
    }
  };

  // O documento já passou pelo schema fechado; a travessia só lê `type`/`attrs`/`content`.
  visit(toJsonObject(doc));
  return [...refs.values()];
}

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

/**
 * Resolve as pendências de um título quando existe exatamente uma página viva com ele.
 * É um `UPDATE` indexado por `target_title_key`, sem varrer notas (seção 2.5).
 */
export function resolvePendingLinks(
  core: Pick<Core, 'db'>,
  ctx: Ctx,
  page: PendingLinkPage,
): number {
  const { db } = core;
  const keys = new Set<string>();
  const current = page.titleKey ?? keyOf(page.title);
  if (current.length > 0) keys.add(current);
  if (page.previousTitleKey !== undefined && page.previousTitleKey.length > 0) {
    keys.add(page.previousTitleKey);
  }

  let resolved = 0;
  for (const titleKey of keys) {
    const candidates = db
      .select({ id: pages.id })
      .from(pages)
      .where(and(scoped(pages, ctx.userId), eq(pages.titleKey, titleKey)))
      .limit(2)
      .all();
    // Zero ou mais de uma página viva: continua pendente (título ambíguo não é adivinhado).
    const only = candidates.length === 1 ? candidates[0] : undefined;
    if (only === undefined) {
      continue;
    }
    // Cada pendência é resolvida por id. Se a mesma origem já tem um vínculo vivo para este
    // destino (caso de dois `[[ ]]` do mesmo título, um com `pageId` e outro pendente), a
    // pendência duplicada sai: um vínculo por (origem, destino, relação), como no REV-1-04.
    const pendingRows = db
      .select({ id: links.id, sourceId: links.sourceId })
      .from(links)
      .where(
        and(
          scoped(links, ctx.userId),
          isNull(links.targetId),
          eq(links.sourceType, 'page'),
          eq(links.targetType, 'page'),
          eq(links.relation, MENTION_RELATION),
          eq(links.targetTitleKey, titleKey),
        ),
      )
      .all();
    for (const pending of pendingRows) {
      const duplicate = db
        .select({ id: links.id })
        .from(links)
        .where(
          and(
            scoped(links, ctx.userId),
            isNull(links.deletedAt),
            eq(links.sourceType, 'page'),
            eq(links.sourceId, pending.sourceId),
            eq(links.targetType, 'page'),
            eq(links.targetId, only.id),
            eq(links.relation, MENTION_RELATION),
          ),
        )
        .get();
      if (duplicate !== undefined) {
        db.update(links)
          .set(softDelete(ctx.now()))
          .where(and(eq(links.userId, ctx.userId), eq(links.id, pending.id)))
          .run();
        continue;
      }
      db.update(links)
        .set({ targetId: only.id, ...touch(ctx.now()) })
        .where(and(eq(links.userId, ctx.userId), eq(links.id, pending.id)))
        .run();
      resolved += 1;
    }
  }
  return resolved;
}

export function createPageLinksService(core: Pick<Core, 'db'>): PageLinksService {
  const { db } = core;

  function findLivePage(ctx: Ctx, id: string): PageRow {
    const row = db
      .select()
      .from(pages)
      .where(and(scoped(pages, ctx.userId), eq(pages.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Página não encontrada.');
    }
    return row;
  }

  /** Página do usuário, inclusive na lixeira; `undefined` se não existir. */
  function anyPage(ctx: Ctx, id: string): PageRow | undefined {
    return db
      .select()
      .from(pages)
      .where(and(eq(pages.userId, ctx.userId), eq(pages.id, id)))
      .get();
  }

  function uniqueLivePageByKey(ctx: Ctx, titleKey: string, excludeId?: string): PageRow | null {
    if (titleKey.length === 0) {
      return null;
    }
    const rows = db
      .select()
      .from(pages)
      .where(
        and(
          scoped(pages, ctx.userId),
          eq(pages.titleKey, titleKey),
          excludeId === undefined ? undefined : ne(pages.id, excludeId),
        ),
      )
      .limit(2)
      .all();
    return rows.length === 1 ? (rows[0] ?? null) : null;
  }

  /** Páginas por id, vivas ou não, indexadas para montar as respostas. */
  function pagesByIds(ctx: Ctx, ids: readonly string[]): Map<string, PageRow> {
    const result = new Map<string, PageRow>();
    for (const chunk of chunked(ids, SQL_CHUNK)) {
      if (chunk.length === 0) continue;
      const rows = db
        .select()
        .from(pages)
        .where(and(eq(pages.userId, ctx.userId), inArray(pages.id, chunk)))
        .all();
      for (const row of rows) result.set(row.id, row);
    }
    return result;
  }

  /** Só páginas vivas, ordenadas de forma determinística (usado pelo grafo). */
  function livePagesByIds(ctx: Ctx, ids: readonly string[]): PageRow[] {
    const byId = pagesByIds(ctx, ids);
    return [...byId.values()]
      .filter((row) => row.deletedAt === null)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }

  function toPageLink(row: LinkRow, source: PageRow): PageLink {
    return {
      linkId: row.id,
      pageId: source.id,
      title: source.title,
      icon: source.icon,
      targetId: row.targetId,
      targetTitleKey: row.targetTitleKey,
      pending: row.targetId === null,
      deletedAt: source.deletedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  function resolveTargetId(
    ctx: Ctx,
    sourceId: string,
    ref: DesiredRef,
    existingResolvedByKey: ReadonlyMap<string, LinkRow>,
  ): string | null {
    // 1. O editor já sabe o id (link resolvido): é a pista mais forte e sobrevive a rename.
    //    A página pode estar na lixeira — o backlink mostra "na lixeira" (seção 2.5).
    if (ref.pageIdHint !== null && ref.pageIdHint !== sourceId) {
      const hinted = db
        .select({ id: pages.id })
        .from(pages)
        .where(and(eq(pages.userId, ctx.userId), eq(pages.id, ref.pageIdHint)))
        .get();
      if (hinted !== undefined) {
        return hinted.id;
      }
    }
    // 2. Já havia vínculo resolvido para este título: mantém o alvo por id (seção 2.5).
    const existing = existingResolvedByKey.get(ref.titleKey);
    if (existing !== undefined && existing.targetId !== null && existing.targetId !== sourceId) {
      const target = anyPage(ctx, existing.targetId);
      if (target !== undefined) {
        return existing.targetId;
      }
    }
    // 3. Exatamente uma página viva com o título: resolve; ambíguo fica pendente.
    return uniqueLivePageByKey(ctx, ref.titleKey, sourceId)?.id ?? null;
  }

  return {
    reconcile(ctx, pageId, doc) {
      findLivePage(ctx, pageId);
      const refs = desiredRefs(doc);
      const existing = db
        .select()
        .from(links)
        .where(and(mentionLink(ctx), eq(links.sourceId, pageId)))
        .all();

      const existingResolvedByKey = new Map<string, LinkRow>();
      const existingPendingByKey = new Map<string, LinkRow>();
      const existingByTarget = new Map<string, LinkRow>();
      for (const row of existing) {
        if (row.targetId !== null) {
          if (row.targetTitleKey !== null && !existingResolvedByKey.has(row.targetTitleKey)) {
            existingResolvedByKey.set(row.targetTitleKey, row);
          }
          if (!existingByTarget.has(row.targetId)) {
            existingByTarget.set(row.targetId, row);
          }
        } else if (row.targetTitleKey !== null && !existingPendingByKey.has(row.targetTitleKey)) {
          existingPendingByKey.set(row.targetTitleKey, row);
        }
      }

      // Resolve cada referência (par título + dica) e agrupa pelo destino: o índice único
      // permite um vínculo por destino, então dois `[[Título]]` para a mesma página continuam
      // sendo um vínculo; para páginas homônimas diferentes são dois (REV-1-04).
      const desiredByTarget = new Map<string, DesiredRef>();
      const desiredPending = new Map<string, DesiredRef>();
      const resolvedTitleKeys = new Set<string>();
      for (const ref of refs) {
        const targetId = resolveTargetId(ctx, pageId, ref, existingResolvedByKey);
        if (targetId === null) {
          if (!desiredPending.has(ref.titleKey)) {
            desiredPending.set(ref.titleKey, ref);
          }
        } else {
          resolvedTitleKeys.add(ref.titleKey);
          if (!desiredByTarget.has(targetId)) {
            desiredByTarget.set(targetId, ref);
          }
        }
      }
      // Regra determinística: um título com ocorrência resolvida não ganha pendência ao lado
      // (o índice único guarda uma pendência por título de origem).
      for (const titleKey of resolvedTitleKeys) {
        desiredPending.delete(titleKey);
      }

      const now = ctx.now();
      const kept = new Set<string>();
      let resolved = 0;

      for (const [targetId, ref] of desiredByTarget) {
        const current = existingByTarget.get(targetId);
        if (current !== undefined) {
          kept.add(current.id);
          if (current.targetTitleKey !== ref.titleKey) {
            db.update(links)
              .set({
                targetTitleKey: ref.titleKey,
                metaJson: linkMeta(ref.title),
                ...touch(now),
              })
              .where(and(eq(links.userId, ctx.userId), eq(links.id, current.id)))
              .run();
          }
          resolved += 1;
          continue;
        }
        const pending = existingPendingByKey.get(ref.titleKey);
        if (pending !== undefined && !kept.has(pending.id)) {
          db.update(links)
            .set({
              targetId,
              metaJson: linkMeta(ref.title),
              ...touch(now),
            })
            .where(and(eq(links.userId, ctx.userId), eq(links.id, pending.id)))
            .run();
          kept.add(pending.id);
          existingByTarget.set(targetId, pending);
          resolved += 1;
          continue;
        }
        const id = newId();
        db.insert(links)
          .values({
            id,
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            sourceType: 'page',
            sourceId: pageId,
            targetType: 'page',
            targetId,
            targetTitleKey: ref.titleKey,
            relation: MENTION_RELATION,
            metaJson: linkMeta(ref.title),
          })
          .run();
        kept.add(id);
        resolved += 1;
      }

      let pending = 0;
      for (const [titleKey, ref] of desiredPending) {
        const current = existingPendingByKey.get(titleKey);
        if (current !== undefined) {
          kept.add(current.id);
          pending += 1;
          continue;
        }
        const id = newId();
        db.insert(links)
          .values({
            id,
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            sourceType: 'page',
            sourceId: pageId,
            targetType: 'page',
            targetId: null,
            targetTitleKey: titleKey,
            relation: MENTION_RELATION,
            metaJson: linkMeta(ref.title),
          })
          .run();
        kept.add(id);
        pending += 1;
      }

      for (const row of existing) {
        if (!kept.has(row.id)) {
          db.update(links)
            .set(softDelete(now))
            .where(and(eq(links.userId, ctx.userId), eq(links.id, row.id)))
            .run();
        }
      }

      return { resolved, pending };
    },

    resolvePending(ctx, titleKey, pageId) {
      const unique = uniqueLivePageByKey(ctx, titleKey);
      if (unique === null || unique.id !== pageId) {
        return 0;
      }
      return resolvePendingLinks(core, ctx, { id: pageId, title: unique.title, titleKey });
    },

    resolvePendingLinks(ctx, page) {
      return resolvePendingLinks(core, ctx, page);
    },

    backlinks(ctx, pageId, query) {
      const page = findLivePage(ctx, pageId);
      const resolvedSide = eq(links.targetId, pageId);
      // Pendentes cujo título digitado é o desta página: quem escreveu antes de ela existir.
      const pendingSide =
        page.titleKey.length === 0
          ? undefined
          : and(isNull(links.targetId), eq(links.targetTitleKey, page.titleKey));
      const relation = page.titleKey.length === 0 ? resolvedSide : or(resolvedSide, pendingSide);

      const rows = db
        .select()
        .from(links)
        .where(
          and(
            mentionLink(ctx),
            relation,
            afterKeyCursor(links.createdAt, links.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(links.createdAt), asc(links.id))
        .limit(query.limit + 1)
        .all();

      const sources = pagesByIds(
        ctx,
        rows.map((row) => row.sourceId),
      );
      const usable = rows.filter((row) => sources.has(row.sourceId));
      return toKeyPage(
        usable,
        query.limit,
        (row) => row.createdAt,
        (row) => {
          const source = sources.get(row.sourceId);
          if (source === undefined) {
            throw new NotFoundError('Página não encontrada.');
          }
          return toPageLink(row, source);
        },
      );
    },

    outgoing(ctx, pageId, query) {
      findLivePage(ctx, pageId);
      const rows = db
        .select()
        .from(links)
        .where(
          and(
            mentionLink(ctx),
            eq(links.sourceId, pageId),
            afterKeyCursor(links.createdAt, links.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(links.createdAt), asc(links.id))
        .limit(query.limit + 1)
        .all();

      const targets = pagesByIds(
        ctx,
        rows.map((row) => row.targetId).filter((id): id is string => id !== null),
      );
      return toKeyPage(
        rows,
        query.limit,
        (row) => row.createdAt,
        (row): PageOutgoingLink => {
          const target = row.targetId === null ? undefined : targets.get(row.targetId);
          return {
            linkId: row.id,
            targetId: row.targetId,
            targetTitleKey: row.targetTitleKey,
            targetTitle: target?.title ?? metaTitle(row.metaJson) ?? row.targetTitleKey ?? null,
            targetIcon: target?.icon ?? null,
            pending: row.targetId === null,
            targetDeletedAt: target?.deletedAt ?? null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          };
        },
      );
    },

    graph(ctx, query) {
      let truncated = false;

      // Filtro por tag: ids das páginas marcadas, em ordem estável.
      let taggedIds: string[] | null = null;
      if (query.tagId !== undefined) {
        const tagged = db
          .select({ entityId: taggings.entityId })
          .from(taggings)
          .where(
            and(
              scoped(taggings, ctx.userId),
              eq(taggings.tagId, query.tagId),
              eq(taggings.entityType, 'page'),
            ),
          )
          .orderBy(asc(taggings.createdAt), asc(taggings.id))
          .limit(LIMITS.graphNodes + 1)
          .all();
        if (tagged.length > LIMITS.graphNodes) {
          truncated = true;
        }
        taggedIds = tagged.slice(0, LIMITS.graphNodes).map((row) => row.entityId);
      }

      let nodeRows: PageRow[];

      if (query.pageId !== undefined) {
        const start = findLivePage(ctx, query.pageId);
        const found = new Map<string, PageRow>([[start.id, start]]);
        let frontier: string[] = [start.id];
        let incomplete = false;

        for (let hop = 0; hop < query.depth && frontier.length > 0; hop += 1) {
          const neighbours = new Set<string>();
          for (const chunk of chunked(frontier, SQL_CHUNK)) {
            const inChunk = new Set(chunk);
            const rows = db
              .select({ sourceId: links.sourceId, targetId: links.targetId })
              .from(links)
              .where(
                and(
                  mentionLink(ctx),
                  isNotNull(links.targetId),
                  or(inArray(links.sourceId, chunk), inArray(links.targetId, chunk)),
                ),
              )
              .orderBy(asc(links.createdAt), asc(links.id))
              // Teto proporcional ao contrato: sem ele, um hub com dezenas de milhares de
              // vínculos carregava tudo antes de cortar em 500 nós (SEG-1-07).
              .limit(LIMITS.graphEdges + 1)
              .all();
            if (rows.length > LIMITS.graphEdges) {
              truncated = true;
            }
            for (const row of rows) {
              if (row.targetId === null) continue;
              if (inChunk.has(row.sourceId)) neighbours.add(row.targetId);
              if (inChunk.has(row.targetId)) neighbours.add(row.sourceId);
            }
          }

          const fresh = livePagesByIds(
            ctx,
            [...neighbours].filter((id) => !found.has(id)),
          );
          const next: string[] = [];
          for (const row of fresh) {
            if (found.size >= LIMITS.graphNodes) {
              incomplete = true;
              break;
            }
            found.set(row.id, row);
            next.push(row.id);
          }
          frontier = next;
          if (incomplete) break;
        }

        if (incomplete) truncated = true;
        const selected = [...found.values()].sort(
          (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
        );
        if (taggedIds === null) {
          nodeRows = selected;
        } else {
          const allowed = new Set(taggedIds);
          nodeRows = selected.filter((row) => allowed.has(row.id));
        }
      } else if (taggedIds !== null) {
        nodeRows = livePagesByIds(ctx, taggedIds);
      } else {
        const rows = db
          .select()
          .from(pages)
          .where(scoped(pages, ctx.userId))
          .orderBy(asc(pages.createdAt), asc(pages.id))
          .limit(LIMITS.graphNodes + 1)
          .all();
        if (rows.length > LIMITS.graphNodes) {
          truncated = true;
        }
        nodeRows = rows.slice(0, LIMITS.graphNodes);
      }

      if (nodeRows.length > LIMITS.graphNodes) {
        truncated = true;
        nodeRows = nodeRows.slice(0, LIMITS.graphNodes);
      }

      const nodes: PageGraphNode[] = nodeRows.map((row) => ({
        id: row.id,
        title: row.title,
        icon: row.icon,
      }));

      // Arestas: só entre os nós escolhidos, resolvidas e sem laço da página consigo mesma.
      const selected = new Set(nodeRows.map((row) => row.id));
      const edges: PageGraphEdge[] = [];
      const seen = new Set<string>();

      for (const chunk of chunked([...selected], SQL_CHUNK)) {
        const rows = db
          .select({ sourceId: links.sourceId, targetId: links.targetId })
          .from(links)
          .where(and(mentionLink(ctx), isNotNull(links.targetId), inArray(links.sourceId, chunk)))
          .orderBy(asc(links.createdAt), asc(links.id))
          .limit(LIMITS.graphEdges + 1)
          .all();
        for (const row of rows) {
          if (row.targetId === null) continue;
          if (!selected.has(row.targetId) || row.sourceId === row.targetId) continue;
          const key = `${row.sourceId}|${row.targetId}`;
          if (seen.has(key)) continue;
          if (edges.length >= LIMITS.graphEdges) {
            truncated = true;
            break;
          }
          seen.add(key);
          edges.push({ sourceId: row.sourceId, targetId: row.targetId });
        }
        if (edges.length >= LIMITS.graphEdges) {
          break;
        }
      }

      return { nodes, edges, truncated };
    },

    linkTargets(ctx, term) {
      const titleKey = keyOf(term);
      if (titleKey.length === 0) {
        return { items: [] };
      }
      // `instr` compara o título normalizado sem curinga: `%` e `_` digitados são texto.
      const rows = db
        .select({ id: pages.id, title: pages.title, icon: pages.icon })
        .from(pages)
        .where(and(scoped(pages, ctx.userId), sql`instr(${pages.titleKey}, ${titleKey}) > 0`))
        .orderBy(asc(pages.titleKey), asc(pages.id))
        .limit(LINK_TARGET_ITEMS)
        .all();
      return { items: rows };
    },
  };
}

/**
 * Atalho para o `saveContent` (B2): reconcilia os `[[ ]]` de uma gravação sem manter uma
 * instância do serviço. Roda dentro da transação de quem chama, como `reconcile`.
 */
export function reconcilePageLinks(
  core: Pick<Core, 'db'>,
  ctx: Ctx,
  pageId: string,
  doc: EditorDoc,
): { resolved: number; pending: number } {
  return createPageLinksService(core).reconcile(ctx, pageId, doc);
}
