import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { docToPlainText, editorDocSchema, MAX_PAGE_DEPTH, NOTE_LIMITS } from '@cupula/contracts';
import type {
  EditorDoc,
  EventSummary,
  PageAncestor,
  PageAttachedLink,
  PageAttachedPerson,
  PageAttachedProject,
  PageContentResult,
  PageCreateInput,
  PageDetail,
  PageList,
  PageListQuery,
  PageMoveInput,
  PagePurgeResult,
  PageSummary,
  PageTrashQuery,
  PageUpdateInput,
  DreamRef,
  Reminder,
  TaskSummary,
} from '@cupula/contracts';
import {
  events,
  files,
  financeAccounts,
  financeRecurrences,
  financeTransactions,
  goals,
  habits,
  journalDays,
  newId,
  noteTemplates,
  pageContents,
  pages,
  people,
  projects,
  reminders,
  routines,
  scoped,
  softDelete,
  restore as restoreRow,
  specialPages,
  tagNameKey,
  tasks,
  touch,
  travelTrips,
  weeklyReviews,
} from '@cupula/db';
import type {
  CalendarEvent,
  CupulaDatabase,
  CupolaRole,
  JsonObject,
  JsonValue,
  Page as PageRow,
} from '@cupula/db';
import type { Core } from '../core.ts';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  DomainError,
  IntegrityError,
  NotFoundError,
  ValidationError,
} from '../errors.ts';
import { assertRole } from '../projects/roles.ts';
import { assertBelowLimit, toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { travelRoleOf } from '../travel/access.ts';
import { toEventSummary } from './events-occurrences.ts';
import { cupolaRoleOf, resolveLivePageAccess, resolvePageAccess } from './page-access.ts';
import { createPageLinksService } from './page-links.ts';
import { assertDocumentFileRefs, createPagesContentService } from './pages-content.ts';
import type { AutoVersionFn, PageContentSaveInput, PageExport } from './pages-content.ts';
import {
  assertDreamMentionsInScope,
  listPageDreams,
  reconcileDreamMentions,
} from './dream-mentions.ts';
import { findAny, findLive, pageRowById, subtreeRows } from './pages-tree.ts';
import { reconcilePersonMentions } from './person-mentions.ts';
import { toReminder } from './reminders.ts';
import { toTaskSummary } from './tasks.ts';

const MAX_PAGES_PER_USER = 20_000;

export const SPECIAL_PAGE_PERSONAL_MESSAGE = 'Diário e revisões são sempre pessoais.';

export class SpecialPagePersonalError extends DomainError {
  readonly code = 'special_page_personal';
  constructor() {
    super(SPECIAL_PAGE_PERSONAL_MESSAGE);
  }
}

export const PAGE_MOVE_TYPE = 'page_move';
export const PAGE_TRASH_TYPE = 'page_trash';

const DEPTH_MESSAGE = `A árvore de páginas vai até ${MAX_PAGE_DEPTH} níveis.`;
const CUPOLA_NOTE_PARENT_MESSAGE = 'Uma nota de projeto não recebe subpáginas e não é plana.';
const CUPOLA_NOTE_MOVE_MESSAGE = 'A nota de projeto não se move: ela acompanha o projeto.';
const CUPOLA_NOTE_PERSONAL_MESSAGE =
  'Favorito, fixado e caixa de entrada são pessoais e não valem para nota de projeto.';
const ALREADY_TRASHED_MESSAGE = 'Esta página já está na lixeira.';
const ALREADY_ACTIVE_MESSAGE = 'Esta página já está ativa.';
const PARENT_TRASHED_MESSAGE = 'A página-mãe continua na lixeira.';
const MISSING_MESSAGE = 'Página não encontrada.';

const COVER_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif']);

export function emptyPageDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [{ type: 'paragraph', attrs: { blockId: newId() } }],
  };
}

function canonicalJson(value: JsonValue): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key] ?? null)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function pageContentHash(doc: EditorDoc): string {
  return createHash('sha256')
    .update(canonicalJson(toJsonObject(doc)), 'utf8')
    .digest('hex');
}

export interface StoredPageContent {
  readonly json: JsonObject;
  readonly text: string;
  readonly bytes: number;
  readonly hash: string;
}

export function storedPageContent(doc: EditorDoc): StoredPageContent {
  const json = toJsonObject(doc);
  const text = docToPlainText(doc).slice(0, NOTE_LIMITS.storedTextLength);
  const bytes = Buffer.byteLength(JSON.stringify(json), 'utf8');
  return { json, text, bytes, hash: pageContentHash(doc) };
}

function parseDoc(value: unknown): EditorDoc {
  const parsed = editorDocSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Documento da nota inválido.');
  }
  return parsed.data;
}

export type BuiltinNoteTemplateDoc = (ref: string) => EditorDoc | null;

let builtinNoteTemplates: BuiltinNoteTemplateDoc | null = null;

export function registerBuiltinNoteTemplates(source: BuiltinNoteTemplateDoc): void {
  builtinNoteTemplates = source;
}

function isAlive(db: CupulaDatabase, userId: string, id: string): boolean {
  const row = db
    .select({ deletedAt: pages.deletedAt })
    .from(pages)
    .where(and(eq(pages.userId, userId), eq(pages.id, id)))
    .get();
  return row !== undefined && row.deletedAt === null;
}

function siblingRows(
  db: CupulaDatabase,
  userId: string,
  parentId: string | null,
  excludeId?: string,
): PageRow[] {
  return db
    .select()
    .from(pages)
    .where(
      and(
        scoped(pages, userId),
        parentId === null ? isNull(pages.parentId) : eq(pages.parentId, parentId),
        excludeId === undefined ? undefined : ne(pages.id, excludeId),
      ),
    )
    .orderBy(asc(pages.position), asc(pages.id))
    .all();
}

function reindexSiblings(
  db: CupulaDatabase,
  userId: string,
  parentId: string | null,
  now: number,
): void {
  siblingRows(db, userId, parentId).forEach((row, index) => {
    if (row.position !== index) {
      db.update(pages)
        .set({ position: index, ...touch(now) })
        .where(and(eq(pages.userId, userId), eq(pages.id, row.id)))
        .run();
    }
  });
}

function depthOf(db: CupulaDatabase, userId: string, pageId: string): number {
  let depth = 0;
  let current: string | null = pageId;
  const seen = new Set<string>();
  while (current !== null) {
    if (seen.has(current)) {
      throw new ConflictError('A árvore de páginas tem um ciclo.');
    }
    seen.add(current);
    depth += 1;
    if (depth > MAX_PAGE_DEPTH) {
      throw new ConflictError(DEPTH_MESSAGE);
    }
    const row = db
      .select({ parentId: pages.parentId })
      .from(pages)
      .where(and(eq(pages.userId, userId), eq(pages.id, current)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    current = row.parentId;
  }
  return depth;
}

function subtreeHeight(db: CupulaDatabase, userId: string, pageId: string): number {
  let height = 0;
  let level: string[] = [pageId];
  const seen = new Set<string>();
  while (level.length > 0) {
    height += 1;
    if (height > MAX_PAGE_DEPTH) {
      throw new ConflictError(DEPTH_MESSAGE);
    }
    const next: string[] = [];
    for (const current of level) {
      if (seen.has(current)) {
        continue;
      }
      seen.add(current);
      const children = db
        .select({ id: pages.id })
        .from(pages)
        .where(and(eq(pages.userId, userId), eq(pages.parentId, current)))
        .all();
      for (const child of children) {
        if (!seen.has(child.id)) {
          next.push(child.id);
        }
      }
    }
    level = next;
  }
  return height;
}

function clampPosition(position: number, length: number): number {
  return position > length ? length : position;
}

function childCounts(
  db: CupulaDatabase,
  userId: string,
  ids: readonly string[],
): Map<string, number> {
  const result = new Map<string, number>();
  if (ids.length === 0) {
    return result;
  }
  const rows = db
    .select({ parentId: pages.parentId, total: sql<number>`count(*)` })
    .from(pages)
    .where(and(scoped(pages, userId), inArray(pages.parentId, [...ids])))
    .groupBy(pages.parentId)
    .all();
  for (const row of rows) {
    if (row.parentId !== null) {
      result.set(row.parentId, row.total);
    }
  }
  return result;
}

function toSummary(row: PageRow, childCount: number): PageSummary {
  return {
    id: row.id,
    parentId: row.parentId,
    title: row.title,
    icon: row.icon,
    coverFileId: row.coverFileId,
    coverColor: row.coverColor,
    position: row.position,
    isFavorite: row.isFavorite,
    isPinned: row.isPinned,
    inboxedAt: row.inboxedAt,
    contentUpdatedAt: row.contentUpdatedAt,
    hasChildren: childCount > 0,
    childCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

function ancestorsOf(db: CupulaDatabase, userId: string, row: PageRow): PageAncestor[] {
  const ancestors: PageAncestor[] = [];
  const seen = new Set<string>([row.id]);
  let parentId = row.parentId;
  while (parentId !== null && ancestors.length < MAX_PAGE_DEPTH) {
    if (seen.has(parentId)) {
      break;
    }
    seen.add(parentId);
    const parent = db
      .select({
        id: pages.id,
        title: pages.title,
        icon: pages.icon,
        parentId: pages.parentId,
      })
      .from(pages)
      .where(and(eq(pages.userId, userId), eq(pages.id, parentId)))
      .get();
    if (parent === undefined) {
      break;
    }
    ancestors.push({ id: parent.id, title: parent.title, icon: parent.icon });
    parentId = parent.parentId;
  }
  return ancestors.reverse();
}

function detailOf(
  db: CupulaDatabase,
  dataOwnerId: string,
  row: PageRow,
  role: CupolaRole | null,
): PageDetail {
  const content = db
    .select()
    .from(pageContents)
    .where(and(scoped(pageContents, dataOwnerId), eq(pageContents.pageId, row.id)))
    .get();
  if (content === undefined) {
    throw new NotFoundError('O conteúdo da página não foi encontrado.');
  }
  const doc = editorDocSchema.safeParse(content.contentJson);
  if (!doc.success) {
    throw new IntegrityError('O conteúdo da página está corrompido.');
  }
  const counts = childCounts(db, dataOwnerId, [row.id]);
  return {
    ...toSummary(row, counts.get(row.id) ?? 0),
    doc: doc.data,
    revision: content.revision,
    ancestors: ancestorsOf(db, dataOwnerId, row),
    cupolaId: row.cupolaId,
    myRole: role,
  };
}

function pageRowAnyOwner(db: CupulaDatabase, id: string): PageRow | undefined {
  return db.select().from(pages).where(eq(pages.id, id)).get();
}

export interface PageMoveSnapshot {
  readonly pageId: string;
  readonly parentId: string | null;
  readonly position: number;
  readonly siblings: readonly { readonly id: string; readonly position: number }[];
}

function pageMoveSnapshot(db: CupulaDatabase, userId: string, pageId: string): JsonObject | null {
  const row = pageRowById(db, userId, pageId);
  if (row === undefined || row.deletedAt !== null) {
    return null;
  }
  return {
    pageId: row.id,
    parentId: row.parentId,
    position: row.position,
    siblings: siblingRows(db, userId, row.parentId).map((sibling) => ({
      id: sibling.id,
      position: sibling.position,
    })),
  };
}

function pageTrashSnapshot(db: CupulaDatabase, userId: string, pageId: string): JsonObject | null {
  const row = pageRowAnyOwner(db, pageId) ?? pageRowById(db, userId, pageId);
  if (row === undefined) {
    return null;
  }
  return {
    pageId: row.id,
    trashed: row.deletedAt !== null,
    ids: subtreeRows(db, row.userId, row.id).map((child) => ({
      id: child.id,
      deletedAt: child.deletedAt,
    })),
  };
}

function readNullableString(snapshot: JsonObject, key: string): string | null {
  const value = snapshot[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new ValidationError('Retrato da página inválido.');
  }
  return value;
}

function readPosition(snapshot: JsonObject, key: string): number {
  const value = snapshot[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError('Retrato da página inválido.');
  }
  return value;
}

function readBoolean(snapshot: JsonObject, key: string): boolean {
  const value = snapshot[key];
  if (typeof value !== 'boolean') {
    throw new ValidationError('Retrato da página inválido.');
  }
  return value;
}

function readSiblings(
  snapshot: JsonObject,
): readonly { readonly id: string; readonly position: number }[] {
  const { siblings } = snapshot;
  if (!Array.isArray(siblings)) {
    throw new ValidationError('Retrato da página inválido.');
  }
  return siblings.map((entry) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new ValidationError('Retrato da página inválido.');
    }
    const id = entry['id'];
    const position = entry['position'];
    if (
      typeof id !== 'string' ||
      typeof position !== 'number' ||
      !Number.isSafeInteger(position) ||
      position < 0
    ) {
      throw new ValidationError('Retrato da página inválido.');
    }
    return { id, position };
  });
}

interface IdSnapshotState {
  readonly id: string;
  readonly deletedAt: number | null;
}

function readIdStates(snapshot: JsonObject): {
  states: IdSnapshotState[];
  legacy: boolean;
} {
  const { ids } = snapshot;
  if (!Array.isArray(ids)) {
    throw new ValidationError('Retrato da página inválido.');
  }
  const legacy = ids.length > 0 && ids.every((value) => typeof value === 'string');
  const states: IdSnapshotState[] = [];
  for (const value of ids) {
    if (typeof value === 'string') {
      if (value.length === 0) {
        throw new ValidationError('Retrato da página inválido.');
      }
      states.push({ id: value, deletedAt: null });
      continue;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new ValidationError('Retrato da página inválido.');
    }
    const id = value['id'];
    const deletedAt = value['deletedAt'];
    if (typeof id !== 'string' || id.length === 0) {
      throw new ValidationError('Retrato da página inválido.');
    }
    if (
      deletedAt !== null &&
      (typeof deletedAt !== 'number' || !Number.isSafeInteger(deletedAt) || deletedAt < 0)
    ) {
      throw new ValidationError('Retrato da página inválido.');
    }
    states.push({ id, deletedAt });
  }
  return { states, legacy };
}

export const pageMoveUndo: UndoHandler = {
  type: PAGE_MOVE_TYPE,
  snapshot(db, userId, entityId) {
    return pageMoveSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    const parentId = readNullableString(snapshot, 'parentId');
    const position = readPosition(snapshot, 'position');
    const siblings = readSiblings(snapshot);
    const row = pageRowById(db, userId, entityId);
    if (row === undefined) {
      throw new ValidationError('Retrato da página inválido.');
    }
    const currentParentId = row.parentId;
    db.update(pages)
      .set({ parentId, position, ...touch(now) })
      .where(and(eq(pages.userId, userId), eq(pages.id, entityId)))
      .run();
    if (currentParentId !== parentId) {
      reindexSiblings(db, userId, currentParentId, now);
    }
    for (const sibling of siblings) {
      db.update(pages)
        .set({ position: sibling.position, ...touch(now) })
        .where(and(eq(pages.userId, userId), eq(pages.id, sibling.id), isNull(pages.deletedAt)))
        .run();
    }
  },
};

export const pageTrashUndo: UndoHandler = {
  type: PAGE_TRASH_TYPE,
  snapshot(db, userId, entityId) {
    return pageTrashSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const trashed = readBoolean(snapshot, 'trashed');
    const { states, legacy } = readIdStates(snapshot);
    for (const state of states) {
      db.update(pages)
        .set({
          deletedAt: legacy ? (trashed ? now : null) : state.deletedAt,
          updatedAt: now,
        })
        .where(eq(pages.id, state.id))
        .run();
    }
  },
};

const ATTACHED_LIMIT = 50;

export interface PageAttached {
  readonly tasks: TaskSummary[];
  readonly events: EventSummary[];
  readonly reminders: Reminder[];
  readonly habits: PageAttachedLink[];
  readonly goals: PageAttachedLink[];
  readonly financeAccounts: PageAttachedLink[];
  readonly financeTransactions: PageAttachedLink[];
  readonly financeRecurrences: PageAttachedLink[];
  readonly project: PageAttachedProject | null;
  readonly person: PageAttachedPerson | null;
  readonly travelTrip?: { readonly id: string; readonly name: string };
  readonly dreams?: DreamRef[];
}

function unlinkPageItems(
  core: Core,
  ctx: Ctx,
  pageIds: readonly string[],
  crossOwner: boolean,
): void {
  if (pageIds.length === 0) {
    return;
  }
  const ids = [...pageIds];
  const now = ctx.now();
  const scope = (column: AnySQLiteColumn): SQL | undefined =>
    crossOwner ? undefined : eq(column, ctx.userId);
  const detach = (
    entityType:
      | 'task'
      | 'event'
      | 'routine'
      | 'habit'
      | 'goal'
      | 'finance_account'
      | 'finance_transaction'
      | 'finance_recurrence'
      | 'project'
      | 'person',
    entityIds: readonly string[],
    update: (id: string) => void,
  ): void => {
    for (const id of entityIds) {
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType,
          entityId: id,
          summary: 'Item desligado da nota excluída',
          undoable: false,
        },
        () => {
          update(id);
        },
      );
    }
  };

  const personIds = core.db
    .select({ id: people.id })
    .from(people)
    .where(and(scope(people.userId), inArray(people.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('person', personIds, (id) => {
    core.db
      .update(people)
      .set({ pageId: null, revision: sql`${people.revision} + 1`, ...touch(now) })
      .where(and(scope(people.userId), eq(people.id, id)))
      .run();
  });

  const projectIds = core.db
    .select({ id: projects.id })
    .from(projects)
    .where(inArray(projects.pageId, ids))
    .all()
    .map((row) => row.id);
  detach('project', projectIds, (id) => {
    core.db
      .update(projects)
      .set({ pageId: null, revision: sql`${projects.revision} + 1`, ...touch(now) })
      .where(eq(projects.id, id))
      .run();
  });

  const taskIds = core.db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(scope(tasks.userId), inArray(tasks.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('task', taskIds, (id) => {
    core.db
      .update(tasks)
      .set({ pageId: null, revision: sql`${tasks.revision} + 1`, ...touch(now) })
      .where(and(scope(tasks.userId), eq(tasks.id, id)))
      .run();
  });

  const eventIds = core.db
    .select({ id: events.id })
    .from(events)
    .where(and(scope(events.userId), inArray(events.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('event', eventIds, (id) => {
    core.db
      .update(events)
      .set({ pageId: null, revision: sql`${events.revision} + 1`, ...touch(now) })
      .where(and(scope(events.userId), eq(events.id, id)))
      .run();
  });

  const routineIds = core.db
    .select({ id: routines.id })
    .from(routines)
    .where(and(scope(routines.userId), inArray(routines.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('routine', routineIds, (id) => {
    core.db
      .update(routines)
      .set({ pageId: null, revision: sql`${routines.revision} + 1`, ...touch(now) })
      .where(and(scope(routines.userId), eq(routines.id, id)))
      .run();
  });

  const habitIds = core.db
    .select({ id: habits.id })
    .from(habits)
    .where(and(scope(habits.userId), inArray(habits.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('habit', habitIds, (id) => {
    core.db
      .update(habits)
      .set({ pageId: null, revision: sql`${habits.revision} + 1`, ...touch(now) })
      .where(and(scope(habits.userId), eq(habits.id, id)))
      .run();
  });

  const goalIds = core.db
    .select({ id: goals.id })
    .from(goals)
    .where(and(scope(goals.userId), inArray(goals.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('goal', goalIds, (id) => {
    core.db
      .update(goals)
      .set({ pageId: null, revision: sql`${goals.revision} + 1`, ...touch(now) })
      .where(and(scope(goals.userId), eq(goals.id, id)))
      .run();
  });

  const accountIds = core.db
    .select({ id: financeAccounts.id })
    .from(financeAccounts)
    .where(and(scope(financeAccounts.userId), inArray(financeAccounts.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('finance_account', accountIds, (id) => {
    core.db
      .update(financeAccounts)
      .set({ pageId: null, revision: sql`${financeAccounts.revision} + 1`, ...touch(now) })
      .where(and(scope(financeAccounts.userId), eq(financeAccounts.id, id)))
      .run();
  });

  const transactionIds = core.db
    .select({ id: financeTransactions.id })
    .from(financeTransactions)
    .where(and(scope(financeTransactions.userId), inArray(financeTransactions.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('finance_transaction', transactionIds, (id) => {
    core.db
      .update(financeTransactions)
      .set({ pageId: null, revision: sql`${financeTransactions.revision} + 1`, ...touch(now) })
      .where(and(scope(financeTransactions.userId), eq(financeTransactions.id, id)))
      .run();
  });

  const recurrenceIds = core.db
    .select({ id: financeRecurrences.id })
    .from(financeRecurrences)
    .where(and(scope(financeRecurrences.userId), inArray(financeRecurrences.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('finance_recurrence', recurrenceIds, (id) => {
    core.db
      .update(financeRecurrences)
      .set({ pageId: null, revision: sql`${financeRecurrences.revision} + 1`, ...touch(now) })
      .where(and(scope(financeRecurrences.userId), eq(financeRecurrences.id, id)))
      .run();
  });
}

function attachedOf(db: CupulaDatabase, userId: string, pageId: string): PageAttached {
  const taskRows = db
    .select()
    .from(tasks)
    .where(and(scoped(tasks, userId), eq(tasks.pageId, pageId)))
    .orderBy(asc(tasks.position), asc(tasks.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const eventRows: CalendarEvent[] = db
    .select()
    .from(events)
    .where(and(scoped(events, userId), eq(events.pageId, pageId)))
    .orderBy(asc(events.startAt), asc(events.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const reminderRows = db
    .select()
    .from(reminders)
    .where(
      and(
        scoped(reminders, userId),
        eq(reminders.entityType, 'page'),
        eq(reminders.entityId, pageId),
      ),
    )
    .orderBy(asc(reminders.dueAt), asc(reminders.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const habitRows = db
    .select()
    .from(habits)
    .where(and(scoped(habits, userId), eq(habits.pageId, pageId)))
    .orderBy(asc(habits.position), asc(habits.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const goalRows = db
    .select()
    .from(goals)
    .where(and(scoped(goals, userId), eq(goals.pageId, pageId)))
    .orderBy(asc(goals.position), asc(goals.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const accountRows = db
    .select()
    .from(financeAccounts)
    .where(and(scoped(financeAccounts, userId), eq(financeAccounts.pageId, pageId)))
    .orderBy(asc(financeAccounts.position), asc(financeAccounts.createdAt), asc(financeAccounts.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const transactionRows = db
    .select()
    .from(financeTransactions)
    .where(and(scoped(financeTransactions, userId), eq(financeTransactions.pageId, pageId)))
    .orderBy(desc(financeTransactions.day), desc(financeTransactions.createdAt))
    .limit(ATTACHED_LIMIT)
    .all();
  const recurrenceRows = db
    .select()
    .from(financeRecurrences)
    .where(and(scoped(financeRecurrences, userId), eq(financeRecurrences.pageId, pageId)))
    .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const projectRow = db
    .select({
      id: projects.id,
      cupolaId: projects.cupolaId,
      name: projects.name,
      palette: projects.palette,
    })
    .from(projects)
    .where(and(eq(projects.pageId, pageId), isNull(projects.deletedAt)))
    .get();
  const personRow = db
    .select({ id: people.id, name: people.name, photoFileId: people.photoFileId })
    .from(people)
    .where(and(scoped(people, userId), eq(people.pageId, pageId)))
    .get();
  const travelTripRow = db
    .select({
      id: travelTrips.id,
      name: travelTrips.name,
      userId: travelTrips.userId,
      cupolaId: travelTrips.cupolaId,
    })
    .from(travelTrips)
    .where(and(eq(travelTrips.pageId, pageId), isNull(travelTrips.deletedAt)))
    .get();
  const travelTrip =
    travelTripRow !== undefined && travelRoleOf(db, userId, travelTripRow) !== null
      ? { id: travelTripRow.id, name: travelTripRow.name }
      : null;
  const pageDreams = listPageDreams(db, userId, pageId);
  return {
    tasks: taskRows.map(toTaskSummary),
    events: eventRows.map(toEventSummary),
    reminders: reminderRows.map(toReminder),
    habits: habitRows.map((row) => ({
      id: row.id,
      title: row.title,
      pageId: pageId,
      archived: row.archivedAt !== null,
    })),
    goals: goalRows.map((row) => ({
      id: row.id,
      title: row.title,
      pageId: pageId,
      archived: row.archivedAt !== null,
    })),
    financeAccounts: accountRows.map((row) => ({
      id: row.id,
      title: row.name,
      pageId: pageId,
      archived: row.archivedAt !== null,
    })),
    financeTransactions: transactionRows.map((row) => ({
      id: row.id,
      title: row.description,
      pageId: pageId,
      archived: false,
    })),
    financeRecurrences: recurrenceRows.map((row) => ({
      id: row.id,
      title: row.description,
      pageId: pageId,
      archived: false,
    })),
    project: projectRow ?? null,
    person: personRow ?? null,
    ...(travelTrip === null ? {} : { travelTrip }),
    ...(pageDreams.length === 0 ? {} : { dreams: pageDreams }),
  };
}

export interface PageRecentQuery {
  readonly limit: number;
}

export type PageCursorQuery = Pick<PageTrashQuery, 'cursor' | 'limit'>;

export type PageCreateServiceInput = Omit<PageCreateInput, 'doc'> & {
  readonly doc?: unknown;
};

export type PageUpdateServiceInput = PageUpdateInput & {
  readonly cupolaId?: string | null;
};

export type PageMoveServiceInput = PageMoveInput & {
  readonly cupolaId?: string | null;
};

export interface PagesService {
  list(ctx: Ctx, query: PageListQuery): PageList;
  listFavorites(ctx: Ctx, query: PageCursorQuery): PageList;
  listInbox(ctx: Ctx, query: PageCursorQuery): PageList;
  listRecent(ctx: Ctx, query: PageRecentQuery): PageList;
  listTrash(ctx: Ctx, query: PageCursorQuery): PageList;
  get(ctx: Ctx, id: string): PageDetail;
  create(ctx: Ctx, input: PageCreateServiceInput): PageDetail;
  update(ctx: Ctx, id: string, input: PageUpdateServiceInput): PageSummary;
  move(ctx: Ctx, id: string, input: PageMoveServiceInput): PageSummary;
  trash(ctx: Ctx, id: string): { trashed: number };
  restore(ctx: Ctx, id: string): PageDetail;
  saveContent(ctx: Ctx, id: string, input: PageContentSaveInput): PageContentResult;
  purge(ctx: Ctx, id: string): Promise<PagePurgeResult>;
  emptyTrash(ctx: Ctx): Promise<PagePurgeResult>;
  attached(ctx: Ctx, id: string): PageAttached;
  exportMarkdown(ctx: Ctx, id: string): PageExport;
}

export interface PagesServiceDeps {
  readonly autoVersion?: AutoVersionFn | undefined;
}

export function createPagesService(core: Core, deps: PagesServiceDeps = {}): PagesService {
  const { db } = core;
  const content = createPagesContentService(core, {
    storedContent: storedPageContent,
    pageHistoryTypes: [PAGE_MOVE_TYPE, PAGE_TRASH_TYPE],
    autoVersion: deps.autoVersion,
  });
  const pageLinks = createPageLinksService(core);

  function summaryOf(row: PageRow): PageSummary {
    const counts = childCounts(db, row.userId, [row.id]);
    return toSummary(row, counts.get(row.id) ?? 0);
  }

  function isSpecialPage(ctx: Ctx, pageId: string): boolean {
    const mother = db
      .select({ id: specialPages.id })
      .from(specialPages)
      .where(and(scoped(specialPages, ctx.userId), eq(specialPages.pageId, pageId)))
      .get();
    if (mother !== undefined) {
      return true;
    }
    const journal = db
      .select({ id: journalDays.id })
      .from(journalDays)
      .where(and(scoped(journalDays, ctx.userId), eq(journalDays.pageId, pageId)))
      .get();
    if (journal !== undefined) {
      return true;
    }
    const review = db
      .select({ id: weeklyReviews.id })
      .from(weeklyReviews)
      .where(and(scoped(weeklyReviews, ctx.userId), eq(weeklyReviews.pageId, pageId)))
      .get();
    return review !== undefined;
  }

  function assertScopeChangeAllowed(ctx: Ctx, pageId: string, cupolaId: string | null): void {
    if (isSpecialPage(ctx, pageId)) {
      throw new SpecialPagePersonalError();
    }
    if (cupolaId === null) {
      return;
    }
    const role = cupolaRoleOf(db, cupolaId, ctx.userId);
    if (role === null) {
      throw new NotFoundError('Cúpula não encontrada.');
    }
    assertRole(role, 'editor');
  }

  function initialDoc(ctx: Ctx, input: PageCreateServiceInput): EditorDoc {
    if (input.doc !== undefined && input.templateRef !== undefined) {
      throw new ValidationError('Informe o documento ou o modelo, não os dois.');
    }
    if (input.doc !== undefined) {
      return parseDoc(input.doc);
    }
    if (input.templateRef !== undefined) {
      if (input.templateRef.startsWith('b.')) {
        const builtin = builtinNoteTemplates?.(input.templateRef) ?? null;
        if (builtin === null) {
          throw new NotFoundError('Modelo não encontrado.');
        }
        return parseDoc(builtin);
      }
      const template = db
        .select({ contentJson: noteTemplates.contentJson })
        .from(noteTemplates)
        .where(and(scoped(noteTemplates, ctx.userId), eq(noteTemplates.id, input.templateRef)))
        .get();
      if (template === undefined) {
        throw new NotFoundError('Modelo não encontrado.');
      }
      return parseDoc(template.contentJson);
    }
    return emptyPageDoc();
  }

  function coverFileAllowed(
    db: CupulaDatabase,
    dataOwnerId: string,
    actorId: string,
    fileId: string,
  ): void {
    const file = db
      .select({ mime: files.mime, userId: files.userId })
      .from(files)
      .where(and(eq(files.id, fileId), isNull(files.deletedAt)))
      .get();
    if (file === undefined || (file.userId !== dataOwnerId && file.userId !== actorId)) {
      throw new NotFoundError('Arquivo da capa não encontrado.');
    }
    if (!COVER_MIME_TYPES.has(file.mime)) {
      throw new ValidationError('A capa precisa ser uma imagem PNG, JPEG, WebP ou AVIF.');
    }
  }

  return {
    list(ctx, query) {
      if (query.parentId !== undefined) {
        findLive(db, ctx.userId, query.parentId);
      }
      const parentCondition =
        query.parentId === undefined ? isNull(pages.parentId) : eq(pages.parentId, query.parentId);
      const rows = db
        .select()
        .from(pages)
        .where(
          and(
            scoped(pages, ctx.userId),
            isNull(pages.cupolaId),
            parentCondition,
            isNull(pages.inboxedAt),
            afterKeyCursor(pages.position, pages.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(pages.position), asc(pages.id))
        .limit(query.limit + 1)
        .all();
      const counts = childCounts(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return toKeyPage(
        rows,
        query.limit,
        (row) => row.position,
        (row) => toSummary(row, counts.get(row.id) ?? 0),
      );
    },

    listFavorites(ctx, query) {
      const rows = db
        .select()
        .from(pages)
        .where(
          and(
            scoped(pages, ctx.userId),
            isNull(pages.cupolaId),
            eq(pages.isFavorite, true),
            afterKeyCursor(pages.updatedAt, pages.id, query.cursor, 'desc'),
          ),
        )
        .orderBy(desc(pages.updatedAt), desc(pages.id))
        .limit(query.limit + 1)
        .all();
      const counts = childCounts(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return toKeyPage(
        rows,
        query.limit,
        (row) => row.updatedAt,
        (row) => toSummary(row, counts.get(row.id) ?? 0),
      );
    },

    listInbox(ctx, query) {
      const rows = db
        .select()
        .from(pages)
        .where(
          and(
            scoped(pages, ctx.userId),
            isNull(pages.cupolaId),
            isNotNull(pages.inboxedAt),
            afterKeyCursor(pages.inboxedAt, pages.id, query.cursor, 'desc'),
          ),
        )
        .orderBy(desc(pages.inboxedAt), desc(pages.id))
        .limit(query.limit + 1)
        .all();
      const counts = childCounts(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return toKeyPage(
        rows,
        query.limit,
        (row) => row.inboxedAt ?? 0,
        (row) => toSummary(row, counts.get(row.id) ?? 0),
      );
    },

    listRecent(ctx, query) {
      const rows = db
        .select()
        .from(pages)
        .where(
          and(scoped(pages, ctx.userId), isNull(pages.cupolaId), isNotNull(pages.contentUpdatedAt)),
        )
        .orderBy(desc(pages.contentUpdatedAt), desc(pages.id))
        .limit(query.limit)
        .all();
      const counts = childCounts(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return {
        items: rows.map((row) => toSummary(row, counts.get(row.id) ?? 0)),
        nextCursor: null,
      };
    },

    listTrash(ctx, query) {
      const rows = db
        .select()
        .from(pages)
        .where(
          and(
            eq(pages.userId, ctx.userId),
            isNull(pages.cupolaId),
            isNotNull(pages.deletedAt),
            afterKeyCursor(pages.deletedAt, pages.id, query.cursor, 'desc'),
          ),
        )
        .orderBy(desc(pages.deletedAt), desc(pages.id))
        .limit(query.limit + 1)
        .all();
      const counts = childCounts(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return toKeyPage(
        rows,
        query.limit,
        (row) => row.deletedAt ?? 0,
        (row) => toSummary(row, counts.get(row.id) ?? 0),
      );
    },

    get(ctx, id) {
      const access = resolveLivePageAccess(db, ctx.userId, id, 'read');
      return detailOf(db, access.dataOwnerId, access.page, access.role);
    },

    create(ctx, input) {
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'page', entityId: id, summary: 'Página criada' },
        () => {
          assertBelowLimit(
            db,
            pages,
            ctx.userId,
            MAX_PAGES_PER_USER,
            'Limite de páginas atingido.',
          );
          const parentId = input.inbox === true ? null : (input.parentId ?? null);
          let parentDepth = 0;
          if (parentId !== null) {
            const parent = resolveLivePageAccess(db, ctx.userId, parentId, 'read');
            if (parent.cupolaId !== null) {
              throw new ConflictError(CUPOLA_NOTE_PARENT_MESSAGE);
            }
            parentDepth = depthOf(db, parent.dataOwnerId, parentId);
          }
          if (parentDepth + 1 > MAX_PAGE_DEPTH) {
            throw new ConflictError(DEPTH_MESSAGE);
          }

          const now = ctx.now();
          const doc = initialDoc(ctx, input);
          assertDocumentFileRefs(db, ctx.userId, doc);
          assertDreamMentionsInScope(db, { dataOwnerId: ctx.userId, cupolaId: null }, doc);
          const stored = storedPageContent(doc);
          const title = input.title ?? '';
          const titleKey = tagNameKey(title);
          const siblings = siblingRows(db, ctx.userId, parentId);
          const insertAt =
            input.position === undefined
              ? siblings.length
              : clampPosition(input.position, siblings.length);

          db.insert(pages)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              parentId,
              title,
              titleKey,
              icon: input.icon ?? null,
              position: insertAt,
              inboxedAt: input.inbox === true ? now : null,
              contentUpdatedAt: now,
            })
            .run();
          db.insert(pageContents)
            .values({
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              pageId: id,
              contentJson: stored.json,
              contentText: stored.text,
              contentBytes: stored.bytes,
              contentHash: stored.hash,
              revision: 1,
            })
            .run();

          siblings.forEach((sibling, index) => {
            const target = index < insertAt ? index : index + 1;
            if (sibling.position !== target) {
              db.update(pages)
                .set({ position: target, ...touch(now) })
                .where(and(eq(pages.userId, ctx.userId), eq(pages.id, sibling.id)))
                .run();
            }
          });

          pageLinks.resolvePendingLinks(ctx, { id, title, titleKey });
          reconcilePersonMentions(db, ctx.userId, id, doc, now);
          reconcileDreamMentions(db, { dataOwnerId: ctx.userId, cupolaId: null }, id, doc, now);

          return detailOf(db, ctx.userId, findLive(db, ctx.userId, id), null);
        },
      );
    },

    update(ctx, id, input) {
      const access = resolveLivePageAccess(db, ctx.userId, id, 'write');
      const dataOwnerId = access.dataOwnerId;
      const scopeChanging = input.cupolaId !== undefined && input.cupolaId !== access.cupolaId;
      if (scopeChanging) {
        assertScopeChangeAllowed(ctx, id, input.cupolaId ?? null);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'page',
          entityId: id,
          summary: 'Página alterada',
          snapshot: () => {
            const row = pageRowById(db, dataOwnerId, id);
            return row === undefined ? null : toJsonObject(row);
          },
          undoable: dataOwnerId === ctx.userId,
        },
        () => {
          if (
            access.cupolaId !== null &&
            (input.isFavorite !== undefined || input.isPinned !== undefined)
          ) {
            throw new ConflictError(CUPOLA_NOTE_PERSONAL_MESSAGE);
          }
          const before = access.page;
          if (input.coverFileId !== undefined && input.coverFileId !== null) {
            coverFileAllowed(db, dataOwnerId, ctx.userId, input.coverFileId);
          }
          db.update(pages)
            .set({
              ...(input.title === undefined
                ? {}
                : { title: input.title, titleKey: tagNameKey(input.title) }),
              ...(input.icon === undefined ? {} : { icon: input.icon }),
              ...(input.coverFileId === undefined ? {} : { coverFileId: input.coverFileId }),
              ...(input.coverColor === undefined ? {} : { coverColor: input.coverColor }),
              ...(input.isFavorite === undefined ? {} : { isFavorite: input.isFavorite }),
              ...(input.isPinned === undefined ? {} : { isPinned: input.isPinned }),
              ...(input.cupolaId === undefined
                ? {}
                : {
                    cupolaId: input.cupolaId,
                    ...(input.cupolaId === null ? {} : { parentId: null }),
                  }),
              ...touch(ctx.now()),
            })
            .where(eq(pages.id, id))
            .run();

          if (input.title !== undefined) {
            pageLinks.resolvePendingLinks(ctx, {
              id,
              title: input.title,
              titleKey: tagNameKey(input.title),
              previousTitleKey: before.titleKey,
            });
          }

          const after = pageRowById(db, dataOwnerId, id);
          if (after === undefined) {
            throw new NotFoundError(MISSING_MESSAGE);
          }
          core.syncSearch(dataOwnerId, 'page', id, toJsonObject(after));
          return summaryOf(after);
        },
      );
    },

    move(ctx, id, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: PAGE_MOVE_TYPE,
          entityId: id,
          summary: 'Página movida',
          snapshot: () => pageMoveSnapshot(db, ctx.userId, id),
        },
        () => {
          const access = resolveLivePageAccess(db, ctx.userId, id, 'write');
          if (access.cupolaId !== null) {
            throw new ConflictError(CUPOLA_NOTE_MOVE_MESSAGE);
          }
          if (input.cupolaId !== undefined && input.cupolaId !== access.cupolaId) {
            assertScopeChangeAllowed(ctx, id, input.cupolaId);
            const changedAt = ctx.now();
            db.update(pages)
              .set({
                cupolaId: input.cupolaId,
                parentId: null,
                position: 0,
                inboxedAt: null,
                ...touch(changedAt),
              })
              .where(and(eq(pages.userId, ctx.userId), eq(pages.id, id)))
              .run();
            reindexSiblings(db, ctx.userId, access.page.parentId, changedAt);
            return summaryOf(findLive(db, ctx.userId, id));
          }
          const dataOwnerId = access.dataOwnerId;
          const row = access.page;
          const parentId = input.parentId;
          if (parentId === id) {
            throw new ConflictError('Não é possível mover a página para dentro dela mesma.');
          }
          let parentDepth = 0;
          if (parentId !== null) {
            const parent = resolveLivePageAccess(db, ctx.userId, parentId, 'read');
            if (parent.cupolaId !== null) {
              throw new ConflictError(CUPOLA_NOTE_PARENT_MESSAGE);
            }
            if (isDescendant(db, dataOwnerId, id, parentId)) {
              throw new ConflictError(
                'Não é possível mover a página para dentro de uma página sua descendente.',
              );
            }
            parentDepth = depthOf(db, parent.dataOwnerId, parentId);
          }
          if (parentDepth + subtreeHeight(db, dataOwnerId, id) > MAX_PAGE_DEPTH) {
            throw new ConflictError(DEPTH_MESSAGE);
          }

          const now = ctx.now();
          const oldParentId = row.parentId;
          const target = siblingRows(db, dataOwnerId, parentId, id);
          const insertAt = clampPosition(input.position, target.length);
          const orderedIds = target.map((sibling) => sibling.id);
          orderedIds.splice(insertAt, 0, id);

          db.update(pages)
            .set({ parentId, position: insertAt, inboxedAt: null, ...touch(now) })
            .where(and(eq(pages.userId, ctx.userId), eq(pages.id, id)))
            .run();

          if (oldParentId !== parentId) {
            reindexSiblings(db, ctx.userId, oldParentId, now);
          }
          const previous = new Map(target.map((sibling) => [sibling.id, sibling.position]));
          orderedIds.forEach((siblingId, index) => {
            if (siblingId === id || previous.get(siblingId) === index) {
              return;
            }
            db.update(pages)
              .set({ position: index, ...touch(now) })
              .where(and(eq(pages.userId, dataOwnerId), eq(pages.id, siblingId)))
              .run();
          });

          return summaryOf(findLive(db, dataOwnerId, id));
        },
      );
    },

    trash(ctx, id) {
      return core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: PAGE_TRASH_TYPE,
          entityId: id,
          summary: 'Página movida para a lixeira',
          snapshot: () => pageTrashSnapshot(db, ctx.userId, id),
        },
        () => {
          const access = resolvePageAccess(db, ctx.userId, id, 'own');
          const dataOwnerId = access.dataOwnerId;
          const row = access.page;
          if (row.deletedAt !== null) {
            throw new ConflictError(ALREADY_TRASHED_MESSAGE);
          }
          const now = ctx.now();
          let trashed = 0;
          for (const child of subtreeRows(db, dataOwnerId, id)) {
            if (child.deletedAt !== null) {
              continue;
            }
            db.update(pages)
              .set(softDelete(now))
              .where(
                and(eq(pages.userId, dataOwnerId), eq(pages.id, child.id), isNull(pages.deletedAt)),
              )
              .run();
            core.syncSearch(dataOwnerId, 'page', child.id, null);
            trashed += 1;
          }
          return { trashed };
        },
      );
    },

    restore(ctx, id) {
      const access = resolvePageAccess(db, ctx.userId, id, 'own');
      const dataOwnerId = access.dataOwnerId;
      core.mutate(
        ctx,
        {
          action: 'restore',
          entityType: PAGE_TRASH_TYPE,
          entityId: id,
          summary: 'Página restaurada da lixeira',
          snapshot: () => pageTrashSnapshot(db, ctx.userId, id),
        },
        () => {
          const row = access.page;
          if (row.deletedAt === null) {
            throw new ConflictError(ALREADY_ACTIVE_MESSAGE);
          }
          if (row.parentId !== null) {
            const parent = findAny(db, dataOwnerId, row.parentId);
            if (parent.deletedAt !== null) {
              throw new ConflictError(PARENT_TRASHED_MESSAGE);
            }
          }
          const now = ctx.now();
          const restored = new Set<string>();
          for (const child of subtreeRows(db, dataOwnerId, id)) {
            const parentOk =
              child.parentId === null ||
              restored.has(child.parentId) ||
              isAlive(db, dataOwnerId, child.parentId);
            if (!parentOk) {
              continue;
            }
            db.update(pages)
              .set(restoreRow(now))
              .where(and(eq(pages.userId, dataOwnerId), eq(pages.id, child.id)))
              .run();
            core.syncSearch(
              dataOwnerId,
              'page',
              child.id,
              toJsonObject({ ...child, deletedAt: null, updatedAt: now }),
            );
            restored.add(child.id);
          }
        },
      );
      return detailOf(db, dataOwnerId, findLive(db, dataOwnerId, id), access.role);
    },

    saveContent: (ctx, id, input) => content.saveContent(ctx, id, input),
    async purge(ctx, id) {
      const access = resolvePageAccess(db, ctx.userId, id, 'own');
      const crossOwner = access.cupolaId !== null;
      return content.purge(ctx, id, {
        dataOwnerId: access.dataOwnerId,
        unlinkItems: (pageIds) => {
          unlinkPageItems(core, ctx, pageIds, crossOwner);
        },
      });
    },
    async emptyTrash(ctx) {
      return content.emptyTrash(ctx, {
        unlinkItems: (pageIds) => {
          unlinkPageItems(core, ctx, pageIds, false);
        },
      });
    },
    attached(ctx, id) {
      resolveLivePageAccess(db, ctx.userId, id, 'read');
      return attachedOf(db, ctx.userId, id);
    },
    exportMarkdown: (ctx, id) => content.exportMarkdown(ctx, id),
  };
}

function isDescendant(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  newParentId: string,
): boolean {
  let current: string | null = newParentId;
  const seen = new Set<string>();
  let steps = 0;
  while (current !== null && steps <= MAX_PAGE_DEPTH) {
    if (current === pageId) {
      return true;
    }
    if (seen.has(current)) {
      return false;
    }
    seen.add(current);
    steps += 1;
    const row = db
      .select({ parentId: pages.parentId })
      .from(pages)
      .where(and(eq(pages.userId, userId), eq(pages.id, current)))
      .get();
    current = row === undefined ? null : row.parentId;
  }
  return false;
}
