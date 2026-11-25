import { and, asc, desc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import {
  docToMarkdown,
  EDITOR_NODES,
  editorDocSchema,
  MAX_ATTACHMENTS_PER_PAGE,
  NOTE_LIMITS,
  noteDbSelectOptionSchema,
} from '@cupula/contracts';
import type {
  EditorDoc,
  EditorNode,
  MarkdownDatabaseData,
  PageContentResult,
  PagePurgeResult,
} from '@cupula/contracts';
import {
  activityLog,
  attachments,
  files,
  links,
  newId,
  noteDbFields,
  noteDbRows,
  notifications,
  pageContents,
  pageVersions,
  pages,
  reminders,
  scoped,
  softDelete,
  taggings,
  tags,
  touch,
} from '@cupula/db';
import type {
  Attachment,
  CupulaDatabase,
  FileRecord,
  JsonObject,
  JsonValue,
  NoteDbField as NoteDbFieldRow,
  Page as PageRow,
  PageContent,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  IntegrityError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { toJsonObject } from '../registry.ts';
import { fileHasLiveReference } from './file-refs.ts';
import { sanitizeFileName } from './file-type.ts';
import { softDeleteMissingBlocks } from './note-databases.ts';
import { resolveLivePageAccess, resolvePageAccess } from './page-access.ts';
import { reconcilePageLinks } from './page-links.ts';
import { assertDreamMentionsInScope, reconcileDreamMentions } from './dream-mentions.ts';
import { containsPersonMentions, reconcilePersonMentions } from './person-mentions.ts';
import { subtreeRows } from './pages-tree.ts';

const PAGE_ENTITY = 'page';

const CONTENT_MISSING_MESSAGE = 'O conteúdo da nota não foi encontrado.';
const NOT_TRASHED_MESSAGE = 'Mova a nota para a lixeira antes de excluir de vez.';
const CONTENT_CONFLICT_MESSAGE = 'A nota foi alterada em outra aba. Recarregue antes de salvar.';
const FILE_MISSING_MESSAGE = 'Arquivo do anexo não encontrado.';
const TOO_MANY_ATTACHMENTS_MESSAGE = `A nota aceita no máximo ${MAX_ATTACHMENTS_PER_PAGE} anexos.`;
const CONTENT_CORRUPT_MESSAGE = 'O conteúdo da nota está corrompido.';
const INVALID_DOC_MESSAGE = 'Documento da nota inválido.';
const CUPOLA_MENTION_MESSAGE = 'Nota de cúpula não aceita menção de pessoa.';

export const CONTENT_ACTIVITY_WINDOW_MS = 10 * 60_000;
export const AUTO_VERSION_MIN_TEXT_CHARS = 200;
export const CONTENT_ACTIVITY_SUMMARY = 'Nota editada';

const EMPTY_PURGE: PagePurgeResult = { pages: 0, files: 0, blobs: 0, links: 0 };

export function validatePageContentDoc(value: unknown): EditorDoc {
  const parsed = editorDocSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? INVALID_DOC_MESSAGE);
  }
  return parsed.data;
}

export function pageDocumentBytes(value: unknown): number {
  let serialized: unknown;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new ValidationError(INVALID_DOC_MESSAGE);
  }
  if (typeof serialized !== 'string') {
    throw new ValidationError(INVALID_DOC_MESSAGE);
  }
  return Buffer.byteLength(serialized, 'utf8');
}

const EDITOR_NODE_NAMES: ReadonlySet<string> = new Set(EDITOR_NODES);

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStoredEditorDoc(value: unknown): value is EditorDoc {
  if (!isJsonRecord(value)) return false;
  if (value['type'] !== 'doc') return false;
  const attrs = value['attrs'];
  if (!isJsonRecord(attrs) || attrs['version'] !== 1) return false;
  const content = value['content'];
  if (!Array.isArray(content) || content.length === 0) return false;
  for (const block of content) {
    if (!isJsonRecord(block)) return false;
    const type = block['type'];
    if (typeof type !== 'string' || !EDITOR_NODE_NAMES.has(type)) return false;
  }
  return true;
}

export function readStoredPageDoc(value: unknown, message: string): EditorDoc {
  if (!isStoredEditorDoc(value)) {
    throw new IntegrityError(message);
  }
  return value;
}

export function storedPageDocOrNull(value: unknown): EditorDoc | null {
  return isStoredEditorDoc(value) ? value : null;
}

function childNodes(node: EditorNode): readonly EditorNode[] {
  switch (node.type) {
    case 'doc':
      return node.content;
    case 'text':
    case 'hardBreak':
    case 'wikilink':
    case 'personMention':
    case 'dreamMention':
    case 'horizontalRule':
    case 'imageBlock':
    case 'fileBlock':
    case 'databaseBlock':
      return [];
    case 'paragraph':
    case 'heading':
    case 'detailsSummary':
    case 'codeBlock':
      return node.content ?? [];
    default:
      return node.content;
  }
}

function walkDoc(doc: EditorDoc, visit: (node: EditorNode) => void): void {
  const walk = (node: EditorNode): void => {
    visit(node);
    for (const child of childNodes(node)) {
      walk(child);
    }
  };
  for (const block of doc.content) {
    walk(block);
  }
}

function collectFileIds(doc: EditorDoc): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  walkDoc(doc, (node) => {
    if (node.type !== 'imageBlock' && node.type !== 'fileBlock') {
      return;
    }
    if (seen.has(node.attrs.fileId)) {
      return;
    }
    seen.add(node.attrs.fileId);
    result.push(node.attrs.fileId);
  });
  return result;
}

function collectDatabaseBlockIds(doc: EditorDoc): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  walkDoc(doc, (node) => {
    if (node.type !== 'databaseBlock' || seen.has(node.attrs.blockId)) {
      return;
    }
    seen.add(node.attrs.blockId);
    result.push(node.attrs.blockId);
  });
  return result;
}

function contentRow(db: CupulaDatabase, userId: string, pageId: string): PageContent | undefined {
  try {
    return db
      .select()
      .from(pageContents)
      .where(and(scoped(pageContents, userId), eq(pageContents.pageId, pageId)))
      .get();
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new IntegrityError(CONTENT_CORRUPT_MESSAGE);
    }
    throw error;
  }
}

function allFileIdsOwned(
  db: CupulaDatabase,
  ownerIds: readonly string[],
  fileIds: readonly string[],
): Set<string> {
  if (fileIds.length === 0) {
    return new Set();
  }
  return new Set(
    db
      .select({ id: files.id })
      .from(files)
      .where(
        and(
          inArray(files.userId, [...new Set(ownerIds)]),
          isNull(files.deletedAt),
          inArray(files.id, [...fileIds]),
        ),
      )
      .all()
      .map((row) => row.id),
  );
}

export function assertDocumentFileRefs(
  db: CupulaDatabase,
  ownerIds: string | readonly string[],
  doc: EditorDoc,
): string[] {
  const fileIds = collectFileIds(doc);
  if (fileIds.length > MAX_ATTACHMENTS_PER_PAGE) {
    throw new ConflictError(TOO_MANY_ATTACHMENTS_MESSAGE);
  }
  const owners = typeof ownerIds === 'string' ? [ownerIds] : ownerIds;
  const owned = allFileIdsOwned(db, owners, fileIds);
  for (const fileId of fileIds) {
    if (!owned.has(fileId)) {
      throw new NotFoundError(FILE_MISSING_MESSAGE);
    }
  }
  return fileIds;
}

function reconcileAttachments(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  fileIds: readonly string[],
  now: number,
): void {
  const rows = db
    .select()
    .from(attachments)
    .where(
      and(
        eq(attachments.userId, userId),
        eq(attachments.entityType, PAGE_ENTITY),
        eq(attachments.entityId, pageId),
      ),
    )
    .orderBy(asc(attachments.position), asc(attachments.id))
    .all();

  const referenced = new Set(fileIds);
  const kept = new Map<string, Attachment>();
  for (const row of rows) {
    if (row.deletedAt !== null) {
      continue;
    }
    if (referenced.has(row.fileId) && !kept.has(row.fileId)) {
      kept.set(row.fileId, row);
      continue;
    }
    db.update(attachments)
      .set(softDelete(now))
      .where(and(eq(attachments.userId, userId), eq(attachments.id, row.id)))
      .run();
  }

  fileIds.forEach((fileId, index) => {
    const live = kept.get(fileId);
    if (live !== undefined) {
      if (live.position !== index) {
        db.update(attachments)
          .set({ position: index, ...touch(now) })
          .where(and(eq(attachments.userId, userId), eq(attachments.id, live.id)))
          .run();
      }
      return;
    }
    const revived = rows.find((row) => row.deletedAt !== null && row.fileId === fileId);
    if (revived !== undefined) {
      db.update(attachments)
        .set({ deletedAt: null, position: index, updatedAt: now })
        .where(and(eq(attachments.userId, userId), eq(attachments.id, revived.id)))
        .run();
      return;
    }
    db.insert(attachments)
      .values({
        id: newId(),
        userId,
        createdAt: now,
        updatedAt: now,
        fileId,
        entityType: PAGE_ENTITY,
        entityId: pageId,
        position: index,
      })
      .run();
  });
}

function recordContentActivity(db: CupulaDatabase, ctx: Ctx, pageId: string, now: number): void {
  const last = db
    .select({ createdAt: activityLog.createdAt })
    .from(activityLog)
    .where(
      and(
        scoped(activityLog, ctx.userId),
        eq(activityLog.entityType, PAGE_ENTITY),
        eq(activityLog.entityId, pageId),
        eq(activityLog.undoable, false),
        isNull(activityLog.beforeJson),
      ),
    )
    .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
    .get();

  if (
    last !== undefined &&
    now >= last.createdAt &&
    now - last.createdAt < CONTENT_ACTIVITY_WINDOW_MS
  ) {
    return;
  }

  db.insert(activityLog)
    .values({
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      actorType: ctx.actor.type,
      actorId: ctx.actor.id ?? null,
      action: 'update',
      entityType: PAGE_ENTITY,
      entityId: pageId,
      summary: CONTENT_ACTIVITY_SUMMARY,
      beforeJson: null,
      afterJson: null,
      requestId: ctx.requestId,
      undoOfId: null,
      undoable: false,
    })
    .run();
}

export interface AutoVersionEvent {
  readonly pageId: string;
  readonly revision: number;
  readonly at: number;
  readonly doc: EditorDoc;
  readonly previousDoc: EditorDoc | null;
}

export type AutoVersionFn = (ctx: Ctx, event: AutoVersionEvent) => string | null;

export function automaticVersionDue(input: {
  readonly now: number;
  readonly lastVersionAt: number | null;
  readonly lastVersionTextLength: number | null;
  readonly textLength: number;
}): boolean {
  if (input.lastVersionAt === null) {
    return true;
  }
  if (input.now - input.lastVersionAt < CONTENT_ACTIVITY_WINDOW_MS) {
    return false;
  }
  return (
    Math.abs(input.textLength - (input.lastVersionTextLength ?? 0)) >= AUTO_VERSION_MIN_TEXT_CHARS
  );
}

function docFileIds(value: unknown): string[] {
  const doc = storedPageDocOrNull(value);
  return doc === null ? [] : collectFileIds(doc);
}

interface PurgePlan {
  readonly pageRows: readonly PageRow[];
  readonly versionIds: readonly string[];
  readonly fileIds: readonly string[];
  readonly linkIds: readonly string[];
  readonly reminderIds: readonly string[];
}

function readPurgePlan(
  db: CupulaDatabase,
  dataOwnerId: string,
  ids: readonly string[],
  crossOwner: boolean,
): PurgePlan {
  const pageRows = db
    .select()
    .from(pages)
    .where(and(eq(pages.userId, dataOwnerId), inArray(pages.id, [...ids])))
    .all();

  const contentRows = db
    .select()
    .from(pageContents)
    .where(and(eq(pageContents.userId, dataOwnerId), inArray(pageContents.pageId, [...ids])))
    .all();

  const versions = db
    .select()
    .from(pageVersions)
    .where(and(eq(pageVersions.userId, dataOwnerId), inArray(pageVersions.pageId, [...ids])))
    .all();

  const attachmentRows = db
    .select()
    .from(attachments)
    .where(
      and(
        eq(attachments.userId, dataOwnerId),
        eq(attachments.entityType, PAGE_ENTITY),
        inArray(attachments.entityId, [...ids]),
      ),
    )
    .all();

  const reminderIds = db
    .select({ id: reminders.id })
    .from(reminders)
    .where(
      crossOwner
        ? and(eq(reminders.entityType, PAGE_ENTITY), inArray(reminders.entityId, [...ids]))
        : and(
            eq(reminders.userId, dataOwnerId),
            eq(reminders.entityType, PAGE_ENTITY),
            inArray(reminders.entityId, [...ids]),
          ),
    )
    .all()
    .map((row) => row.id);

  const linkIds = db
    .select({ id: links.id })
    .from(links)
    .where(
      and(
        eq(links.userId, dataOwnerId),
        or(
          and(eq(links.sourceType, PAGE_ENTITY), inArray(links.sourceId, [...ids])),
          and(eq(links.targetType, PAGE_ENTITY), inArray(links.targetId, [...ids])),
        ),
      ),
    )
    .all()
    .map((row) => row.id);

  const fileIds = new Set<string>();
  for (const row of attachmentRows) {
    fileIds.add(row.fileId);
  }
  for (const row of pageRows) {
    if (row.coverFileId !== null) {
      fileIds.add(row.coverFileId);
    }
  }
  for (const row of contentRows) {
    for (const fileId of docFileIds(row.contentJson)) {
      fileIds.add(fileId);
    }
  }
  for (const row of versions) {
    for (const fileId of docFileIds(row.contentJson)) {
      fileIds.add(fileId);
    }
  }

  return {
    pageRows,
    versionIds: versions.map((row) => row.id),
    fileIds: [...fileIds],
    linkIds,
    reminderIds,
  };
}

async function purgePages(
  core: Core,
  ctx: Ctx,
  ids: readonly string[],
  pageHistoryTypes: readonly string[],
  hooks: PagePurgeHooks = {},
  crossOwner = false,
): Promise<PagePurgeResult> {
  const { db } = core;
  const userId = hooks.dataOwnerId ?? ctx.userId;
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) {
    return EMPTY_PURGE;
  }

  const plan = readPurgePlan(db, userId, uniqueIds, crossOwner);

  core.transaction(() => {
    hooks.unlinkItems?.(uniqueIds);

    for (const pageId of uniqueIds) {
      core.syncSearch(userId, PAGE_ENTITY, pageId, null);
    }
    db.delete(pageContents)
      .where(and(eq(pageContents.userId, userId), inArray(pageContents.pageId, uniqueIds)))
      .run();
    db.delete(pageVersions)
      .where(and(eq(pageVersions.userId, userId), inArray(pageVersions.pageId, uniqueIds)))
      .run();

    db.delete(noteDbFields)
      .where(and(eq(noteDbFields.userId, userId), inArray(noteDbFields.pageId, uniqueIds)))
      .run();
    db.delete(noteDbRows)
      .where(and(eq(noteDbRows.userId, userId), inArray(noteDbRows.pageId, uniqueIds)))
      .run();

    db.delete(taggings)
      .where(
        and(
          eq(taggings.userId, userId),
          eq(taggings.entityType, PAGE_ENTITY),
          inArray(taggings.entityId, uniqueIds),
        ),
      )
      .run();
    db.delete(attachments)
      .where(
        and(
          eq(attachments.userId, userId),
          eq(attachments.entityType, PAGE_ENTITY),
          inArray(attachments.entityId, uniqueIds),
        ),
      )
      .run();
    if (plan.linkIds.length > 0) {
      db.delete(links)
        .where(and(eq(links.userId, userId), inArray(links.id, [...plan.linkIds])))
        .run();
    }
    if (plan.reminderIds.length > 0) {
      db.delete(notifications)
        .where(
          crossOwner
            ? inArray(notifications.reminderId, [...plan.reminderIds])
            : and(
                eq(notifications.userId, userId),
                inArray(notifications.reminderId, [...plan.reminderIds]),
              ),
        )
        .run();
      db.delete(reminders)
        .where(
          crossOwner
            ? inArray(reminders.id, [...plan.reminderIds])
            : and(eq(reminders.userId, userId), inArray(reminders.id, [...plan.reminderIds])),
        )
        .run();
    }

    const historyTypes = [PAGE_ENTITY, 'tagging', ...pageHistoryTypes];
    const conditions = [
      and(inArray(activityLog.entityType, historyTypes), inArray(activityLog.entityId, uniqueIds)),
      plan.versionIds.length > 0
        ? and(
            eq(activityLog.entityType, 'page_version'),
            inArray(activityLog.entityId, [...plan.versionIds]),
          )
        : undefined,
      plan.linkIds.length > 0
        ? and(eq(activityLog.entityType, 'link'), inArray(activityLog.entityId, [...plan.linkIds]))
        : undefined,
      plan.reminderIds.length > 0
        ? and(
            eq(activityLog.entityType, 'reminder'),
            inArray(activityLog.entityId, [...plan.reminderIds]),
          )
        : undefined,
    ];
    db.delete(activityLog)
      .where(
        crossOwner ? or(...conditions) : and(eq(activityLog.userId, userId), or(...conditions)),
      )
      .run();

    // O SQLite confere as chaves estrangeiras no fim da instrução; por isso as linhas de `pages` saem juntas.
    db.delete(pages)
      .where(and(eq(pages.userId, userId), inArray(pages.id, uniqueIds)))
      .run();
  });

  const purgedFiles: FileRecord[] = [];
  for (const fileId of plan.fileIds) {
    if (fileHasLiveReference(db, fileId)) {
      continue;
    }
    const row = db
      .select()
      .from(files)
      .where(
        crossOwner ? eq(files.id, fileId) : and(eq(files.userId, userId), eq(files.id, fileId)),
      )
      .get();
    if (row !== undefined) {
      purgedFiles.push(row);
    }
  }

  let deletedBlobs = 0;
  if (purgedFiles.length > 0) {
    core.transaction(() => {
      const fileIds = purgedFiles.map((row) => row.id);
      db.delete(attachments)
        .where(
          crossOwner
            ? inArray(attachments.fileId, fileIds)
            : and(eq(attachments.userId, userId), inArray(attachments.fileId, fileIds)),
        )
        .run();
      db.delete(activityLog)
        .where(
          crossOwner
            ? and(eq(activityLog.entityType, 'file'), inArray(activityLog.entityId, fileIds))
            : and(
                eq(activityLog.userId, userId),
                eq(activityLog.entityType, 'file'),
                inArray(activityLog.entityId, fileIds),
              ),
        )
        .run();
      for (const row of purgedFiles) {
        core.syncSearch(row.userId, 'file', row.id, null);
        db.delete(files).where(eq(files.id, row.id)).run();
      }
    });
  }

  for (const row of purgedFiles) {
    try {
      await core.fileStore.delete(row.storageKey);
      deletedBlobs += 1;
    } catch {
      core.logger.warn(
        'Não foi possível apagar o blob de um arquivo purgado; o job cobre depois.',
        {
          event: 'notes.purge.blob',
        },
      );
    }
  }

  return {
    pages: plan.pageRows.length,
    files: purgedFiles.length,
    blobs: deletedBlobs,
    links: plan.linkIds.length,
  };
}

export interface PageExport {
  readonly fileName: string;
  readonly markdown: string;
}

const selectOptionsSchema = z.array(noteDbSelectOptionSchema);

function selectLabel(optionsJson: JsonObject | null, value: string): string {
  const parsed = selectOptionsSchema.safeParse(optionsJson);
  if (!parsed.success) {
    return value;
  }
  return parsed.data.find((option) => option.id === value)?.label ?? value;
}

function cellText(
  field: NoteDbFieldRow,
  value: JsonValue | undefined,
  fileNames: Readonly<Record<string, string>>,
): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (field.fieldType === 'checkbox') {
    return value === true ? 'sim' : 'não';
  }
  if (field.fieldType === 'number') {
    return typeof value === 'number' ? String(value) : '';
  }
  if (typeof value !== 'string') {
    return '';
  }
  if (field.fieldType === 'select') {
    return selectLabel(field.optionsJson, value);
  }
  if (field.fieldType === 'file') {
    return fileNames[value] ?? value;
  }
  return value;
}

function collectDatabases(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  doc: EditorDoc,
  fileNames: Readonly<Record<string, string>>,
): Record<string, MarkdownDatabaseData> {
  const result: Record<string, MarkdownDatabaseData> = {};
  for (const blockId of collectDatabaseBlockIds(doc)) {
    const fields = db
      .select()
      .from(noteDbFields)
      .where(
        and(
          scoped(noteDbFields, userId),
          eq(noteDbFields.pageId, pageId),
          eq(noteDbFields.blockId, blockId),
        ),
      )
      .orderBy(asc(noteDbFields.position), asc(noteDbFields.id))
      .all();
    if (fields.length === 0) {
      continue;
    }
    const rows = db
      .select()
      .from(noteDbRows)
      .where(
        and(
          scoped(noteDbRows, userId),
          eq(noteDbRows.pageId, pageId),
          eq(noteDbRows.blockId, blockId),
        ),
      )
      .orderBy(asc(noteDbRows.position), asc(noteDbRows.id))
      .all();
    result[blockId] = {
      fields: fields.map((field) => field.label),
      rows: rows.map((row) =>
        fields.map((field) => cellText(field, row.valuesJson[field.key], fileNames)),
      ),
    };
  }
  return result;
}

function pageTagNames(db: CupulaDatabase, userId: string, pageId: string): string[] {
  return db
    .select({ name: tags.name })
    .from(taggings)
    .innerJoin(tags, and(eq(tags.id, taggings.tagId), scoped(tags, userId)))
    .where(
      and(
        scoped(taggings, userId),
        eq(taggings.entityType, PAGE_ENTITY),
        eq(taggings.entityId, pageId),
      ),
    )
    .orderBy(asc(tags.nameKey))
    .all()
    .map((row) => row.name);
}

function attachmentNames(
  db: CupulaDatabase,
  userId: string,
  doc: EditorDoc,
): Record<string, string> {
  const fileIds = collectFileIds(doc);
  const result: Record<string, string> = {};
  if (fileIds.length === 0) {
    return result;
  }
  const rows = db
    .select({ id: files.id, originalName: files.originalName })
    .from(files)
    .where(and(eq(files.userId, userId), inArray(files.id, fileIds)))
    .all();
  for (const row of rows) {
    result[row.id] = sanitizeFileName(row.originalName);
  }
  return result;
}

export interface PageContentSaveContext {
  readonly current: PageContent;
  readonly now: number;
  readonly unchanged: boolean;
}

export interface PageContentSaveInput {
  readonly baseRevision: number;
  readonly doc: unknown;
  readonly withinTransaction?: ((context: PageContentSaveContext) => void) | undefined;
}

export interface StoredPageContentData {
  readonly json: JsonObject;
  readonly bytes: number;
  readonly text: string;
  readonly hash: string;
}

export interface PagesContentDeps {
  readonly storedContent: (doc: EditorDoc) => StoredPageContentData;
  readonly pageHistoryTypes: readonly string[];
  readonly autoVersion?: AutoVersionFn | undefined;
}

export interface PagesContentService {
  saveContent(ctx: Ctx, id: string, input: PageContentSaveInput): PageContentResult;
  purge(ctx: Ctx, id: string, hooks?: PagePurgeHooks): Promise<PagePurgeResult>;
  emptyTrash(ctx: Ctx, hooks?: PagePurgeHooks): Promise<PagePurgeResult>;
  exportMarkdown(ctx: Ctx, id: string): PageExport;
}

export interface PagePurgeHooks {
  readonly unlinkItems?: (pageIds: readonly string[]) => void;
  readonly dataOwnerId?: string;
}

export function createPagesContentService(core: Core, deps: PagesContentDeps): PagesContentService {
  const { db } = core;

  return {
    saveContent(ctx, id, input) {
      if (pageDocumentBytes(input.doc) > NOTE_LIMITS.contentBytes) {
        throw new PayloadTooLargeError(`O documento passa de ${NOTE_LIMITS.contentBytes} bytes.`);
      }
      const doc = validatePageContentDoc(input.doc);
      const stored = deps.storedContent(doc);
      if (stored.bytes > NOTE_LIMITS.contentBytes) {
        throw new PayloadTooLargeError(`O documento passa de ${NOTE_LIMITS.contentBytes} bytes.`);
      }
      const access = resolveLivePageAccess(db, ctx.userId, id, 'write');
      const dataOwnerId = access.dataOwnerId;
      if (access.cupolaId !== null && containsPersonMentions(doc)) {
        throw new ValidationError(CUPOLA_MENTION_MESSAGE);
      }
      const fileIds = assertDocumentFileRefs(db, [dataOwnerId, ctx.userId], doc);
      assertDreamMentionsInScope(db, { dataOwnerId, cupolaId: access.cupolaId }, doc);

      return core.transaction(() => {
        const current = contentRow(db, dataOwnerId, id);
        if (current === undefined) {
          throw new NotFoundError(CONTENT_MISSING_MESSAGE);
        }

        if (input.baseRevision !== current.revision) {
          throw new ConflictError(CONTENT_CONFLICT_MESSAGE, {
            currentRevision: current.revision,
            updatedAt: current.updatedAt,
          });
        }

        if (stored.hash === current.contentHash) {
          input.withinTransaction?.({ current, now: ctx.now(), unchanged: true });
          return {
            revision: current.revision,
            updatedAt: current.updatedAt,
            versionId: null,
          };
        }

        const previousDoc = readStoredPageDoc(current.contentJson, CONTENT_CORRUPT_MESSAGE);
        const now = ctx.now();
        const revision = current.revision + 1;

        db.update(pageContents)
          .set({
            contentJson: stored.json,
            contentText: stored.text,
            contentBytes: stored.bytes,
            contentHash: stored.hash,
            revision,
            updatedAt: now,
          })
          .where(and(eq(pageContents.userId, dataOwnerId), eq(pageContents.id, current.id)))
          .run();
        db.update(pages)
          .set({ contentUpdatedAt: now })
          .where(and(eq(pages.userId, dataOwnerId), eq(pages.id, id)))
          .run();

        input.withinTransaction?.({ current, now, unchanged: false });

        reconcilePageLinks(core, ctx, id, doc);
        reconcilePersonMentions(db, dataOwnerId, id, doc, now);
        reconcileDreamMentions(db, { dataOwnerId, cupolaId: access.cupolaId }, id, doc, now);
        reconcileAttachments(db, dataOwnerId, id, fileIds, now);
        softDeleteMissingBlocks(
          dataOwnerId === ctx.userId ? ctx : { ...ctx, userId: dataOwnerId },
          id,
          collectDatabaseBlockIds(doc),
          db,
        );

        const currentPage = db.select().from(pages).where(eq(pages.id, id)).get();
        if (currentPage === undefined) {
          throw new NotFoundError(CONTENT_MISSING_MESSAGE);
        }
        core.syncSearch(dataOwnerId, PAGE_ENTITY, id, toJsonObject(currentPage));
        recordContentActivity(db, ctx, id, now);

        const versionId =
          deps.autoVersion?.(ctx, { pageId: id, revision, at: now, doc, previousDoc }) ?? null;

        return { revision, updatedAt: now, versionId };
      });
    },

    async purge(ctx, id, hooks = {}) {
      const access = resolvePageAccess(db, ctx.userId, id, 'own');
      const dataOwnerId = hooks.dataOwnerId ?? access.dataOwnerId;
      const row = access.page;
      if (row.deletedAt === null) {
        throw new ConflictError(NOT_TRASHED_MESSAGE);
      }
      return purgePages(
        core,
        ctx,
        subtreeRows(db, dataOwnerId, id).map((child) => child.id),
        deps.pageHistoryTypes,
        { ...hooks, dataOwnerId },
        access.cupolaId !== null,
      );
    },

    async emptyTrash(ctx, hooks = {}) {
      const rows = db
        .select({ id: pages.id })
        .from(pages)
        .where(
          and(eq(pages.userId, ctx.userId), isNull(pages.cupolaId), isNotNull(pages.deletedAt)),
        )
        .all();
      return purgePages(
        core,
        ctx,
        rows.map((row) => row.id),
        deps.pageHistoryTypes,
        { ...hooks, dataOwnerId: ctx.userId },
      );
    },

    exportMarkdown(ctx, id) {
      const access = resolveLivePageAccess(db, ctx.userId, id, 'read');
      const userId = access.dataOwnerId;
      const row = access.page;
      const content = contentRow(db, userId, id);
      if (content === undefined) {
        throw new NotFoundError(CONTENT_MISSING_MESSAGE);
      }
      const doc = readStoredPageDoc(content.contentJson, CONTENT_CORRUPT_MESSAGE);
      const fileNames = attachmentNames(db, userId, doc);
      const markdown = docToMarkdown(doc, {
        title: row.title,
        icon: row.icon,
        tags: pageTagNames(db, userId, id),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        fileNames,
        databases: collectDatabases(db, userId, id, doc, fileNames),
      });
      const base = sanitizeFileName(row.title.trim().length > 0 ? row.title : 'nota');
      return { fileName: `${base}.md`, markdown };
    },
  };
}
