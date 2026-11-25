import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { dreamMentionAttrsSchema } from '@cupula/contracts';
import type { DreamRef } from '@cupula/contracts';
import { dreams, links, newId, softDelete, touch } from '@cupula/db';
import type { CupulaDatabase, Dream as DreamRow, JsonObject, Link as LinkRow } from '@cupula/db';
import { dreamRoleOf } from '../dreams/access.ts';
import { ValidationError } from '../errors.ts';

const INVALID_MENTION_MESSAGE = 'Menção de sonho inválida no documento da nota.';
export const DREAM_SCOPE_MESSAGE = 'O sonho mencionado não pertence ao escopo da nota.';

export interface DreamMentionScope {
  readonly dataOwnerId: string;
  readonly cupolaId: string | null;
}

interface DreamMentionRef {
  readonly dreamId: string;
  readonly title: string;
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectMentionRefs(value: unknown): DreamMentionRef[] {
  const refs: DreamMentionRef[] = [];
  const seen = new Set<string>();

  const visit = (current: unknown): void => {
    if (Array.isArray(current)) {
      for (const item of current) {
        visit(item);
      }
      return;
    }
    if (!isJsonRecord(current)) {
      return;
    }
    if (current['type'] === 'dreamMention') {
      const parsed = dreamMentionAttrsSchema.safeParse(current['attrs']);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? INVALID_MENTION_MESSAGE);
      }
      if (!seen.has(parsed.data.dreamId)) {
        seen.add(parsed.data.dreamId);
        refs.push({ dreamId: parsed.data.dreamId, title: parsed.data.title });
      }
    }
    visit(current['content']);
  };

  visit(value);
  return refs;
}

export function containsDreamMentions(value: unknown): boolean {
  return collectMentionRefs(value).length > 0;
}

function dreamRowsByIds(db: CupulaDatabase, ids: readonly string[]): Map<string, DreamRow> {
  const result = new Map<string, DreamRow>();
  const unique = [...new Set(ids)];
  for (let index = 0; index < unique.length; index += 400) {
    const chunk = unique.slice(index, index + 400);
    if (chunk.length === 0) {
      continue;
    }
    const rows = db.select().from(dreams).where(inArray(dreams.id, chunk)).all();
    for (const row of rows) {
      result.set(row.id, row);
    }
  }
  return result;
}

function inScope(row: DreamRow, scope: DreamMentionScope): boolean {
  if (row.cupolaId === null) {
    return scope.cupolaId === null && row.userId === scope.dataOwnerId;
  }
  return scope.cupolaId === row.cupolaId;
}

export function assertDreamMentionsInScope(
  db: CupulaDatabase,
  scope: DreamMentionScope,
  doc: unknown,
): void {
  const refs = collectMentionRefs(doc);
  if (refs.length === 0) {
    return;
  }
  const rows = dreamRowsByIds(
    db,
    refs.map((ref) => ref.dreamId),
  );
  for (const ref of refs) {
    const row = rows.get(ref.dreamId);
    if (row === undefined || row.deletedAt !== null) {
      continue;
    }
    if (!inScope(row, scope)) {
      throw new ValidationError(DREAM_SCOPE_MESSAGE);
    }
  }
}

function mentionMetaJson(title: string): JsonObject {
  return { title };
}

export function reconcileDreamMentions(
  db: CupulaDatabase,
  scope: DreamMentionScope,
  pageId: string,
  doc: unknown,
  now: number,
): void {
  const refs = collectMentionRefs(doc);
  const rows = dreamRowsByIds(
    db,
    refs.map((ref) => ref.dreamId),
  );

  const desired = new Map<string, string>();
  for (const ref of refs) {
    const row = rows.get(ref.dreamId);
    if (row !== undefined && row.deletedAt === null && inScope(row, scope)) {
      desired.set(ref.dreamId, ref.title);
    }
  }

  const ownerId = scope.dataOwnerId;
  const existing = db
    .select()
    .from(links)
    .where(
      and(
        eq(links.userId, ownerId),
        eq(links.sourceType, 'page'),
        eq(links.sourceId, pageId),
        eq(links.targetType, 'dream'),
        eq(links.relation, 'mentions'),
      ),
    )
    .all();

  const liveByTarget = new Map<string, LinkRow>();
  const removedByTarget = new Map<string, LinkRow>();
  for (const row of existing) {
    if (row.targetId === null) {
      continue;
    }
    if (row.deletedAt === null) {
      if (!liveByTarget.has(row.targetId)) {
        liveByTarget.set(row.targetId, row);
      }
    } else if (!removedByTarget.has(row.targetId)) {
      removedByTarget.set(row.targetId, row);
    }
  }

  const kept = new Set<string>();
  for (const [dreamId, title] of desired) {
    const live = liveByTarget.get(dreamId);
    if (live !== undefined) {
      kept.add(live.id);
      db.update(links)
        .set({ metaJson: mentionMetaJson(title), ...touch(now) })
        .where(and(eq(links.userId, ownerId), eq(links.id, live.id)))
        .run();
      continue;
    }
    const removed = removedByTarget.get(dreamId);
    if (removed !== undefined) {
      db.update(links)
        .set({ deletedAt: null, metaJson: mentionMetaJson(title), updatedAt: now })
        .where(and(eq(links.userId, ownerId), eq(links.id, removed.id)))
        .run();
      kept.add(removed.id);
      continue;
    }
    const id = newId();
    db.insert(links)
      .values({
        id,
        userId: ownerId,
        createdAt: now,
        updatedAt: now,
        sourceType: 'page',
        sourceId: pageId,
        targetType: 'dream',
        targetId: dreamId,
        relation: 'mentions',
        metaJson: mentionMetaJson(title),
      })
      .run();
    kept.add(id);
  }

  for (const row of existing) {
    if (row.deletedAt !== null || kept.has(row.id)) {
      continue;
    }
    db.update(links)
      .set(softDelete(now))
      .where(and(eq(links.userId, ownerId), eq(links.id, row.id)))
      .run();
  }
}

function visibleDreamRef(db: CupulaDatabase, userId: string, row: DreamRow): boolean {
  return row.deletedAt === null && dreamRoleOf(db, userId, row) !== null;
}

export function listPageDreams(db: CupulaDatabase, userId: string, pageId: string): DreamRef[] {
  const mentionRows = db
    .select()
    .from(links)
    .where(
      and(
        eq(links.sourceType, 'page'),
        eq(links.sourceId, pageId),
        eq(links.targetType, 'dream'),
        eq(links.relation, 'mentions'),
        isNull(links.deletedAt),
      ),
    )
    .orderBy(asc(links.createdAt), asc(links.id))
    .all();
  const rows = dreamRowsByIds(
    db,
    mentionRows.map((row) => row.targetId).filter((id): id is string => typeof id === 'string'),
  );

  const result: DreamRef[] = [];
  const seen = new Set<string>();
  for (const link of mentionRows) {
    const dreamId = link.targetId;
    if (dreamId === null || seen.has(dreamId)) {
      continue;
    }
    const row = rows.get(dreamId);
    if (row === undefined || !visibleDreamRef(db, userId, row)) {
      continue;
    }
    seen.add(dreamId);
    result.push({ id: row.id, title: row.title });
  }

  const linked = db
    .select()
    .from(dreams)
    .where(and(eq(dreams.pageId, pageId), isNull(dreams.deletedAt)))
    .get();
  if (linked !== undefined && !seen.has(linked.id) && visibleDreamRef(db, userId, linked)) {
    result.push({ id: linked.id, title: linked.title });
  }
  return result;
}
