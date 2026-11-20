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
import { cupolaRoleOf, resolvePageAccess, type PageAccess } from './page-access.ts';

const MENTION_RELATION = 'mentions';

function mentionLink(userId: string): SQL | undefined {
  return and(
    scoped(links, userId),
    eq(links.sourceType, 'page'),
    eq(links.targetType, 'page'),
    eq(links.relation, MENTION_RELATION),
  );
}

function sameClassPages(access: PageAccess): SQL | undefined {
  return access.cupolaId === null
    ? and(eq(pages.userId, access.dataOwnerId), isNull(pages.cupolaId))
    : eq(pages.cupolaId, access.cupolaId);
}

export interface PageLinkQuery {
  readonly cursor?: string | undefined;
  readonly limit: number;
}

export interface PendingLinkPage {
  readonly id: string;
  readonly title: string;
  readonly titleKey?: string | undefined;
  readonly previousTitleKey?: string | undefined;
}

export interface PageOutgoingLink {
  readonly linkId: string;
  readonly targetId: string | null;
  readonly targetTitleKey: string | null;
  readonly targetTitle: string | null;
  readonly targetIcon: string | null;
  readonly pending: boolean;
  readonly targetDeletedAt: number | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface PageOutgoingLinkList {
  readonly items: readonly PageOutgoingLink[];
  readonly nextCursor: string | null;
}

export interface PageLinksService {
  reconcile(ctx: Ctx, pageId: string, doc: EditorDoc): { resolved: number; pending: number };
  resolvePending(ctx: Ctx, titleKey: string, pageId: string): number;
  resolvePendingLinks(ctx: Ctx, page: PendingLinkPage): number;
  backlinks(ctx: Ctx, pageId: string, query: PageLinkQuery): PageLinkList;
  outgoing(ctx: Ctx, pageId: string, query: PageLinkQuery): PageOutgoingLinkList;
  graph(ctx: Ctx, query: PageGraphQuery): PageGraph;
  linkTargets(ctx: Ctx, term: string, cupolaId?: string | null): PageLinkTargetList;
}

const SQL_CHUNK = 400;

function chunked<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function keyOf(title: string): string {
  return linkTitleKey(title);
}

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

function desiredRefKey(titleKey: string, pageIdHint: string | null): string {
  return `${titleKey}\u0000${pageIdHint ?? ''}`;
}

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

  visit(toJsonObject(doc));
  return [...refs.values()];
}

export function resolvePendingLinks(
  core: Pick<Core, 'db'>,
  ctx: Ctx,
  page: PendingLinkPage,
): number {
  const { db } = core;
  const source = db.select().from(pages).where(eq(pages.id, page.id)).get();
  if (source === undefined) {
    return 0;
  }
  const userId = source.userId;
  const access: PageAccess = {
    page: source,
    dataOwnerId: userId,
    cupolaId: source.cupolaId,
    role: null,
  };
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
      .where(and(sameClassPages(access), isNull(pages.deletedAt), eq(pages.titleKey, titleKey)))
      .limit(2)
      .all();
    const only = candidates.length === 1 ? candidates[0] : undefined;
    if (only === undefined) {
      continue;
    }
    const pendingRows = db
      .select({ id: links.id, sourceId: links.sourceId, userId: links.userId })
      .from(links)
      .where(
        and(
          isNull(links.deletedAt),
          isNull(links.targetId),
          eq(links.sourceType, 'page'),
          eq(links.targetType, 'page'),
          eq(links.relation, MENTION_RELATION),
          eq(links.targetTitleKey, titleKey),
        ),
      )
      .all();
    if (pendingRows.length === 0) {
      continue;
    }
    const sourceIds = new Set(pendingRows.map((pending) => pending.sourceId));
    const inClass = new Set(
      db
        .select({ id: pages.id })
        .from(pages)
        .where(and(sameClassPages(access), inArray(pages.id, [...sourceIds])))
        .all()
        .map((row) => row.id),
    );
    for (const pending of pendingRows) {
      if (!inClass.has(pending.sourceId)) {
        continue;
      }
      const duplicate = db
        .select({ id: links.id })
        .from(links)
        .where(
          and(
            eq(links.userId, pending.userId),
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
          .where(and(eq(links.userId, pending.userId), eq(links.id, pending.id)))
          .run();
        continue;
      }
      db.update(links)
        .set({ targetId: only.id, ...touch(ctx.now()) })
        .where(and(eq(links.userId, pending.userId), eq(links.id, pending.id)))
        .run();
      resolved += 1;
    }
  }
  return resolved;
}

export function createPageLinksService(core: Pick<Core, 'db'>): PageLinksService {
  const { db } = core;

  function accessOf(ctx: Ctx, pageId: string, minimum: 'read' | 'write' = 'read'): PageAccess {
    return resolvePageAccess(db, ctx.userId, pageId, minimum);
  }

  function pageInClass(access: PageAccess, pageId: string): PageRow | undefined {
    return db
      .select()
      .from(pages)
      .where(and(eq(pages.id, pageId), sameClassPages(access)))
      .get();
  }

  function uniqueLivePageInClass(
    access: PageAccess,
    titleKey: string,
    excludeId?: string,
  ): PageRow | null {
    if (titleKey.length === 0) {
      return null;
    }
    const rows = db
      .select()
      .from(pages)
      .where(
        and(
          sameClassPages(access),
          isNull(pages.deletedAt),
          eq(pages.titleKey, titleKey),
          excludeId === undefined ? undefined : ne(pages.id, excludeId),
        ),
      )
      .limit(2)
      .all();
    return rows.length === 1 ? (rows[0] ?? null) : null;
  }

  function pagesByIds(access: PageAccess, ids: readonly string[]): Map<string, PageRow> {
    const result = new Map<string, PageRow>();
    for (const chunk of chunked(ids, SQL_CHUNK)) {
      if (chunk.length === 0) continue;
      const rows = db
        .select()
        .from(pages)
        .where(and(sameClassPages(access), inArray(pages.id, chunk)))
        .all();
      for (const row of rows) result.set(row.id, row);
    }
    return result;
  }

  function livePagesByIds(userId: string, ids: readonly string[]): PageRow[] {
    const byId = new Map<string, PageRow>();
    for (const chunk of chunked(ids, SQL_CHUNK)) {
      if (chunk.length === 0) continue;
      const rows = db
        .select()
        .from(pages)
        .where(and(scoped(pages, userId), isNull(pages.cupolaId), inArray(pages.id, chunk)))
        .all();
      for (const row of rows) byId.set(row.id, row);
    }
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
    access: PageAccess,
    sourceId: string,
    ref: DesiredRef,
    existingResolvedByKey: ReadonlyMap<string, LinkRow>,
  ): string | null {
    if (ref.pageIdHint !== null && ref.pageIdHint !== sourceId) {
      const hinted = pageInClass(access, ref.pageIdHint);
      if (hinted !== undefined) {
        return hinted.id;
      }
    }
    const existing = existingResolvedByKey.get(ref.titleKey);
    if (existing !== undefined && existing.targetId !== null && existing.targetId !== sourceId) {
      const target = pageInClass(access, existing.targetId);
      if (target !== undefined) {
        return existing.targetId;
      }
    }
    return uniqueLivePageInClass(access, ref.titleKey, sourceId)?.id ?? null;
  }

  return {
    reconcile(ctx, pageId, doc) {
      const access = accessOf(ctx, pageId, 'write');
      const userId = access.dataOwnerId;
      const refs = desiredRefs(doc);
      const existing = db
        .select()
        .from(links)
        .where(and(mentionLink(userId), eq(links.sourceId, pageId)))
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

      const desiredByTarget = new Map<string, DesiredRef>();
      const desiredPending = new Map<string, DesiredRef>();
      const resolvedTitleKeys = new Set<string>();
      for (const ref of refs) {
        const targetId = resolveTargetId(access, pageId, ref, existingResolvedByKey);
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
              .where(and(eq(links.userId, userId), eq(links.id, current.id)))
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
            .where(and(eq(links.userId, userId), eq(links.id, pending.id)))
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
            userId,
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
            userId,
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
            .where(and(eq(links.userId, userId), eq(links.id, row.id)))
            .run();
        }
      }

      return { resolved, pending };
    },

    resolvePending(ctx, titleKey, pageId) {
      const row = db.select().from(pages).where(eq(pages.id, pageId)).get();
      if (row === undefined) {
        return 0;
      }
      const access: PageAccess = {
        page: row,
        dataOwnerId: row.userId,
        cupolaId: row.cupolaId,
        role: null,
      };
      const unique = uniqueLivePageInClass(access, titleKey);
      if (unique === null || unique.id !== pageId) {
        return 0;
      }
      return resolvePendingLinks(core, ctx, { id: pageId, title: unique.title, titleKey });
    },

    resolvePendingLinks(ctx, page) {
      return resolvePendingLinks(core, ctx, page);
    },

    backlinks(ctx, pageId, query) {
      const access = accessOf(ctx, pageId, 'read');
      const page = access.page;
      const resolvedSide = eq(links.targetId, pageId);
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
            isNull(links.deletedAt),
            eq(links.sourceType, 'page'),
            eq(links.targetType, 'page'),
            eq(links.relation, MENTION_RELATION),
            relation,
            afterKeyCursor(links.createdAt, links.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(links.createdAt), asc(links.id))
        .limit(query.limit + 1)
        .all();

      const sources = pagesByIds(
        access,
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
      const access = accessOf(ctx, pageId, 'read');
      const userId = access.dataOwnerId;
      const rows = db
        .select()
        .from(links)
        .where(
          and(
            mentionLink(userId),
            eq(links.sourceId, pageId),
            afterKeyCursor(links.createdAt, links.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(links.createdAt), asc(links.id))
        .limit(query.limit + 1)
        .all();

      const targets = pagesByIds(
        access,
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
        const start = accessOf(ctx, query.pageId, 'read').page;
        if (start.cupolaId !== null) {
          throw new NotFoundError('Página não encontrada.');
        }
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
                  mentionLink(ctx.userId),
                  isNotNull(links.targetId),
                  or(inArray(links.sourceId, chunk), inArray(links.targetId, chunk)),
                ),
              )
              .orderBy(asc(links.createdAt), asc(links.id))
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
            ctx.userId,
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
        nodeRows = livePagesByIds(ctx.userId, taggedIds);
      } else {
        const rows = db
          .select()
          .from(pages)
          .where(and(scoped(pages, ctx.userId), isNull(pages.cupolaId)))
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

      const selected = new Set(nodeRows.map((row) => row.id));
      const edges: PageGraphEdge[] = [];
      const seen = new Set<string>();

      for (const chunk of chunked([...selected], SQL_CHUNK)) {
        const rows = db
          .select({ sourceId: links.sourceId, targetId: links.targetId })
          .from(links)
          .where(
            and(mentionLink(ctx.userId), isNotNull(links.targetId), inArray(links.sourceId, chunk)),
          )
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

    linkTargets(ctx, term, cupolaId = null) {
      const titleKey = keyOf(term);
      if (titleKey.length === 0) {
        return { items: [] };
      }
      let classCondition: SQL | undefined;
      if (cupolaId === null) {
        classCondition = and(eq(pages.userId, ctx.userId), isNull(pages.cupolaId));
      } else {
        if (cupolaRoleOf(db, cupolaId, ctx.userId) === null) {
          throw new NotFoundError('Cúpula não encontrada.');
        }
        classCondition = eq(pages.cupolaId, cupolaId);
      }
      // `instr` compara o título normalizado sem curinga: `%` e `_` digitados são texto.
      const rows = db
        .select({ id: pages.id, title: pages.title, icon: pages.icon })
        .from(pages)
        .where(
          and(
            isNull(pages.deletedAt),
            classCondition,
            sql`instr(${pages.titleKey}, ${titleKey}) > 0`,
          ),
        )
        .orderBy(asc(pages.titleKey), asc(pages.id))
        .limit(LINK_TARGET_ITEMS)
        .all();
      return { items: rows };
    },
  };
}

export function reconcilePageLinks(
  core: Pick<Core, 'db'>,
  ctx: Ctx,
  pageId: string,
  doc: EditorDoc,
): { resolved: number; pending: number } {
  return createPageLinksService(core).reconcile(ctx, pageId, doc);
}
