import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { LIMITS, personMentionAttrsSchema } from '@cupula/contracts';
import type {
  PersonMentionList,
  PersonMentionResolved,
  PersonNoteItem,
  PersonNotesList,
} from '@cupula/contracts';
import { links, newId, pageContents, pages, people, scoped, softDelete, touch } from '@cupula/db';
import type { CupulaDatabase, Link as LinkRow, JsonObject, JsonValue } from '@cupula/db';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { IntegrityError, NotFoundError, ValidationError } from '../errors.ts';
import { resolveLivePageAccess } from './page-access.ts';

const INVALID_MENTION_MESSAGE = 'Menção de pessoa inválida no documento da nota.';
const CONTENT_MISSING_MESSAGE = 'O conteúdo da nota não foi encontrado.';
const CONTENT_CORRUPT_MESSAGE = 'O conteúdo da nota está corrompido.';
const PERSON_MISSING_MESSAGE = 'Pessoa não encontrada.';

export interface MentionRef {
  readonly personId: string;
  readonly name: string;
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectMentionRefs(value: unknown): MentionRef[] {
  const refs: MentionRef[] = [];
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
    if (current['type'] === 'personMention') {
      const parsed = personMentionAttrsSchema.safeParse(current['attrs']);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? INVALID_MENTION_MESSAGE);
      }
      if (!seen.has(parsed.data.personId)) {
        seen.add(parsed.data.personId);
        refs.push({ personId: parsed.data.personId, name: parsed.data.name });
      }
    }
    visit(current['content']);
  };

  visit(value);
  return refs;
}

export function containsPersonMentions(value: unknown): boolean {
  return collectMentionRefs(value).length > 0;
}

interface LivePersonRow {
  readonly name: string;
  readonly photoFileId: string | null;
}

function livePersonRows(
  db: CupulaDatabase,
  userId: string,
  ids: readonly string[],
): Map<string, LivePersonRow> {
  const result = new Map<string, LivePersonRow>();
  const unique = [...new Set(ids)];
  for (let index = 0; index < unique.length; index += 400) {
    const chunk = unique.slice(index, index + 400);
    if (chunk.length === 0) {
      continue;
    }
    const rows = db
      .select({ id: people.id, name: people.name, photoFileId: people.photoFileId })
      .from(people)
      .where(and(eq(people.userId, userId), isNull(people.deletedAt), inArray(people.id, chunk)))
      .all();
    for (const row of rows) {
      result.set(row.id, { name: row.name, photoFileId: row.photoFileId });
    }
  }
  return result;
}

function mentionMetaJson(name: string): JsonObject {
  return { name };
}

export function reconcilePersonMentions(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  doc: unknown,
  now: number,
): void {
  const refs = collectMentionRefs(doc);
  const alive = livePersonRows(
    db,
    userId,
    refs.map((ref) => ref.personId),
  );

  const desired = new Map<string, string>();
  for (const ref of refs) {
    if (alive.has(ref.personId) && !desired.has(ref.personId)) {
      desired.set(ref.personId, ref.name);
    }
  }

  const existing = db
    .select()
    .from(links)
    .where(
      and(
        eq(links.userId, userId),
        eq(links.sourceType, 'page'),
        eq(links.sourceId, pageId),
        eq(links.targetType, 'person'),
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
  for (const [personId, name] of desired) {
    const live = liveByTarget.get(personId);
    if (live !== undefined) {
      kept.add(live.id);
      db.update(links)
        .set({ metaJson: mentionMetaJson(name), ...touch(now) })
        .where(and(eq(links.userId, userId), eq(links.id, live.id)))
        .run();
      continue;
    }
    const removed = removedByTarget.get(personId);
    if (removed !== undefined) {
      db.update(links)
        .set({ deletedAt: null, metaJson: mentionMetaJson(name), updatedAt: now })
        .where(and(eq(links.userId, userId), eq(links.id, removed.id)))
        .run();
      kept.add(removed.id);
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
        targetType: 'person',
        targetId: personId,
        relation: 'mentions',
        metaJson: mentionMetaJson(name),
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
      .where(and(eq(links.userId, userId), eq(links.id, row.id)))
      .run();
  }
}

function personRow(
  db: CupulaDatabase,
  userId: string,
  personId: string,
): { name: string; photoFileId: string | null } | null {
  const row = db
    .select({ name: people.name, photoFileId: people.photoFileId })
    .from(people)
    .where(and(eq(people.userId, userId), eq(people.id, personId), isNull(people.deletedAt)))
    .get();
  return row ?? null;
}

export function resolveMentionTargets(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
): PersonMentionResolved[] {
  let content: { contentJson: JsonValue } | undefined;
  try {
    content = db
      .select({ contentJson: pageContents.contentJson })
      .from(pageContents)
      .where(and(eq(pageContents.userId, userId), eq(pageContents.pageId, pageId)))
      .get();
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new IntegrityError(CONTENT_CORRUPT_MESSAGE);
    }
    throw error;
  }
  if (content === undefined) {
    throw new NotFoundError(CONTENT_MISSING_MESSAGE);
  }
  const refs = collectMentionRefs(content.contentJson).slice(0, LIMITS.personMentionsPerPage);
  if (refs.length === 0) {
    return [];
  }
  const rows = livePersonRows(
    db,
    userId,
    refs.map((ref) => ref.personId),
  );
  return refs.map((ref) => {
    const row = rows.get(ref.personId);
    if (row === undefined) {
      return {
        personId: ref.personId,
        name: ref.name,
        photoFileId: null,
        deleted: true,
      };
    }
    return {
      personId: ref.personId,
      name: row.name,
      photoFileId: row.photoFileId,
      deleted: false,
    };
  });
}

export interface PersonNotesQuery {
  readonly cursor?: string | undefined;
  readonly limit: number;
}

export function listPersonNotes(
  db: CupulaDatabase,
  userId: string,
  personId: string,
  query: PersonNotesQuery,
): PersonNotesList {
  const person = personRow(db, userId, personId);
  if (person === null) {
    throw new NotFoundError(PERSON_MISSING_MESSAGE);
  }
  const rows = db
    .select({
      id: pages.id,
      linkId: links.id,
      title: pages.title,
      icon: pages.icon,
      updatedAt: pages.updatedAt,
    })
    .from(links)
    .innerJoin(
      pages,
      and(
        eq(pages.id, links.sourceId),
        eq(pages.userId, userId),
        isNull(pages.cupolaId),
        isNull(pages.deletedAt),
      ),
    )
    .where(
      and(
        scoped(links, userId),
        eq(links.sourceType, 'page'),
        eq(links.targetType, 'person'),
        eq(links.targetId, personId),
        eq(links.relation, 'mentions'),
        afterKeyCursor(pages.updatedAt, pages.id, query.cursor, 'desc'),
      ),
    )
    .orderBy(desc(pages.updatedAt), desc(pages.id))
    .limit(query.limit + 1)
    .all();

  return toKeyPage(
    rows,
    query.limit,
    (row) => row.updatedAt,
    (row): PersonNoteItem => ({
      linkId: row.linkId,
      pageId: row.id,
      title: row.title,
      icon: row.icon,
      updatedAt: row.updatedAt,
    }),
  );
}

export interface PersonMentionsService {
  mentions(ctx: Ctx, pageId: string): PersonMentionList;
  notes(ctx: Ctx, personId: string, query: PersonNotesQuery): PersonNotesList;
}

export function createPersonMentionsService(core: Pick<Core, 'db'>): PersonMentionsService {
  const { db } = core;

  return {
    mentions(ctx, pageId) {
      const access = resolveLivePageAccess(db, ctx.userId, pageId, 'read');
      if (access.cupolaId !== null) {
        return { items: [] };
      }
      return { items: resolveMentionTargets(db, access.dataOwnerId, pageId) };
    },

    notes(ctx, personId, query) {
      return listPersonNotes(db, ctx.userId, personId, query);
    },
  };
}
