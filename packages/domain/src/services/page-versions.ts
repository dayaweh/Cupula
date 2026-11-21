import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  docToPlainText,
  LIMITS,
  NOTE_DB_FIELD_TYPES,
  NOTE_DB_LIMITS,
  NOTE_LIMITS,
} from '@cupula/contracts';
import type {
  EditorDoc,
  PageContentResult,
  PageDetail,
  PageVersionDetail,
  PageVersionList,
  PageVersionSummary,
} from '@cupula/contracts';
import {
  newId,
  noteDbFields,
  noteDbRows,
  pageContents,
  pageVersions,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  ActorType,
  CupulaDatabase,
  JsonObject,
  Page as PageRow,
  PageContent,
  PageVersion,
  PageVersionActorType,
} from '@cupula/db';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, IntegrityError, NotFoundError } from '../errors.ts';
import { toJsonObject } from '../registry.ts';
import {
  automaticVersionDue,
  CONTENT_ACTIVITY_WINDOW_MS,
  readStoredPageDoc,
  storedPageDocOrNull,
} from './pages-content.ts';
import type { PageContentSaveInput } from './pages-content.ts';
import { resolvePageAccess } from './page-access.ts';
import { reconcilePersonMentions } from './person-mentions.ts';
import { pageContentHash } from './pages.ts';

export const MAX_AUTO_VERSIONS = 50;
export const MAX_MANUAL_VERSIONS = 100;
export const MAX_TOTAL_VERSIONS = 150;
export const MAX_VERSION_DATA_BYTES = 64 * 1024;

const CONTENT_MISSING_MESSAGE = 'O conteúdo da nota não foi encontrado.';
const VERSION_MISSING_MESSAGE = 'Versão da nota não encontrada.';
const TRASHED_MESSAGE = 'Esta nota está na lixeira; restaure-a antes de voltar a uma versão.';
const CONFLICT_MESSAGE = 'A nota foi alterada em outra aba. Recarregue antes de restaurar.';
const MANUAL_LIMIT_MESSAGE = `Esta nota já tem ${MAX_MANUAL_VERSIONS} versões manuais.`;
const CORRUPT_DOC_MESSAGE = 'O conteúdo da nota está corrompido.';
const CORRUPT_VERSION_MESSAGE = 'O documento desta versão está corrompido.';
const CORRUPT_DATA_MESSAGE = 'Os dados de banco de dados desta versão estão corrompidos.';

function findContent(db: CupulaDatabase, userId: string, pageId: string): PageContent {
  let row: PageContent | undefined;
  try {
    row = db
      .select()
      .from(pageContents)
      .where(and(scoped(pageContents, userId), eq(pageContents.pageId, pageId)))
      .get();
  } catch (error) {
    // `content_json` é `mode: 'json'`: JSON ilegível na leitura também é conteúdo corrompido.
    if (error instanceof SyntaxError) {
      throw new IntegrityError(CORRUPT_DOC_MESSAGE);
    }
    throw error;
  }
  if (row === undefined) {
    throw new NotFoundError(CONTENT_MISSING_MESSAGE);
  }
  return row;
}

function findVersion(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  versionId: string,
): PageVersion {
  const row = readVersionRow(() =>
    db
      .select()
      .from(pageVersions)
      .where(
        and(
          scoped(pageVersions, userId),
          eq(pageVersions.pageId, pageId),
          eq(pageVersions.id, versionId),
        ),
      )
      .get(),
  );
  if (row === undefined) {
    throw new NotFoundError(VERSION_MISSING_MESSAGE);
  }
  return row;
}

/**
 * `content_json` e `data_json` são `mode: 'json'`: JSON ilegível no banco vira erro controlado
 * na leitura da linha, sem `SyntaxError` vazando para o cliente.
 */
function readVersionRow<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new IntegrityError(CORRUPT_VERSION_MESSAGE);
    }
    throw error;
  }
}

function parseStoredDoc(value: unknown): EditorDoc {
  return readStoredPageDoc(value, CORRUPT_DOC_MESSAGE);
}

function parseVersionDoc(value: unknown): EditorDoc {
  return readStoredPageDoc(value, CORRUPT_VERSION_MESSAGE);
}

function latestVersion(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
): PageVersion | undefined {
  return readVersionRow(() =>
    db
      .select()
      .from(pageVersions)
      .where(and(scoped(pageVersions, userId), eq(pageVersions.pageId, pageId)))
      .orderBy(desc(pageVersions.createdAt), desc(pageVersions.id))
      .get(),
  );
}

function liveVersions(db: CupulaDatabase, userId: string, pageId: string): PageVersion[] {
  return readVersionRow(() =>
    db
      .select()
      .from(pageVersions)
      .where(and(scoped(pageVersions, userId), eq(pageVersions.pageId, pageId)))
      .orderBy(asc(pageVersions.createdAt), asc(pageVersions.id))
      .all(),
  );
}

function manualCount(db: CupulaDatabase, userId: string, pageId: string): number {
  return db
    .select({ id: pageVersions.id })
    .from(pageVersions)
    .where(
      and(
        scoped(pageVersions, userId),
        eq(pageVersions.pageId, pageId),
        eq(pageVersions.kind, 'manual'),
      ),
    )
    .all().length;
}

function toSummary(row: PageVersion): PageVersionSummary {
  return {
    id: row.id,
    pageId: row.pageId,
    title: row.title,
    kind: row.kind,
    label: row.label,
    actorType: row.actorType,
    revision: row.revision,
    size: row.size,
    partial: row.partial,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDetail(row: PageVersion): PageVersionDetail {
  return {
    ...toSummary(row),
    doc: parseVersionDoc(row.contentJson),
    data: row.dataJson,
  };
}

function collectPageData(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
): { readonly data: JsonObject | null; readonly partial: boolean } {
  const fieldRows = db
    .select()
    .from(noteDbFields)
    .where(and(scoped(noteDbFields, userId), eq(noteDbFields.pageId, pageId)))
    .orderBy(asc(noteDbFields.blockId), asc(noteDbFields.position), asc(noteDbFields.id))
    .all();
  const rowRows = db
    .select()
    .from(noteDbRows)
    .where(and(scoped(noteDbRows, userId), eq(noteDbRows.pageId, pageId)))
    .orderBy(asc(noteDbRows.blockId), asc(noteDbRows.position), asc(noteDbRows.id))
    .all();
  if (fieldRows.length === 0 && rowRows.length === 0) {
    return { data: null, partial: false };
  }

  const blocks: Record<string, JsonObject> = {};
  const blockOf = (blockId: string): JsonObject => {
    const existing = blocks[blockId];
    if (existing !== undefined) {
      return existing;
    }
    const created: JsonObject = { fields: [], rows: [] };
    blocks[blockId] = created;
    return created;
  };

  for (const field of fieldRows) {
    const fields = blockOf(field.blockId)['fields'];
    if (!Array.isArray(fields)) {
      continue;
    }
    fields.push({
      key: field.key,
      label: field.label,
      fieldType: field.fieldType,
      options: field.optionsJson,
      position: field.position,
    });
  }
  for (const row of rowRows) {
    const rows = blockOf(row.blockId)['rows'];
    if (!Array.isArray(rows)) {
      continue;
    }
    rows.push({ values: row.valuesJson, position: row.position });
  }

  const data: JsonObject = { blocks };
  const bytes = Buffer.byteLength(JSON.stringify(data), 'utf8');
  if (bytes > MAX_VERSION_DATA_BYTES) {
    return { data: null, partial: true };
  }
  return { data, partial: false };
}

const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

const versionCellSchema = z.union([
  z.string(),
  z.number().refine(Number.isFinite, 'Número inválido.'),
  z.boolean(),
  z.null(),
]);

const versionFieldSchema = z.strictObject({
  key: z.string().regex(FIELD_KEY_PATTERN),
  label: z.string().min(1).max(LIMITS.dbFieldLabel),
  fieldType: z.enum(NOTE_DB_FIELD_TYPES),
  options: z.record(z.string(), z.unknown()).nullable(),
  position: z.int().min(0),
});

const versionRowSchema = z.strictObject({
  values: z.record(z.string(), versionCellSchema),
  position: z.int().min(0),
});

const versionBlockSchema = z.strictObject({
  fields: z.array(versionFieldSchema).max(NOTE_DB_LIMITS.fieldsPerBlock),
  rows: z.array(versionRowSchema).max(NOTE_DB_LIMITS.rowsPerBlock),
});

const versionDataSchema = z.strictObject({
  blocks: z.record(z.string(), versionBlockSchema),
});

type VersionData = z.infer<typeof versionDataSchema>;

function parseVersionData(value: unknown): VersionData {
  const parsed = versionDataSchema.safeParse(value);
  if (!parsed.success) {
    throw new IntegrityError(CORRUPT_DATA_MESSAGE);
  }
  return parsed.data;
}

function restoreBlockData(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  blockId: string,
  block: VersionData['blocks'][string],
  now: number,
): void {
  const currentFields = db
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
  const byKey = new Map(currentFields.map((row) => [row.key, row]));
  const kept = new Set<string>();

  block.fields.forEach((field, index) => {
    kept.add(field.key);
    const optionsJson = field.options === null ? null : toJsonObject(field.options);
    const existing = byKey.get(field.key);
    if (existing === undefined) {
      db.insert(noteDbFields)
        .values({
          id: newId(),
          userId,
          createdAt: now,
          updatedAt: now,
          pageId,
          blockId,
          key: field.key,
          label: field.label,
          fieldType: field.fieldType,
          optionsJson,
          position: index,
        })
        .run();
      return;
    }
    db.update(noteDbFields)
      .set({
        label: field.label,
        fieldType: field.fieldType,
        optionsJson,
        position: index,
        ...touch(now),
      })
      .where(and(eq(noteDbFields.userId, userId), eq(noteDbFields.id, existing.id)))
      .run();
  });

  for (const field of currentFields) {
    if (kept.has(field.key)) {
      continue;
    }
    db.update(noteDbFields)
      .set(softDelete(now))
      .where(and(eq(noteDbFields.userId, userId), eq(noteDbFields.id, field.id)))
      .run();
  }

  db.update(noteDbRows)
    .set(softDelete(now))
    .where(
      and(
        scoped(noteDbRows, userId),
        eq(noteDbRows.pageId, pageId),
        eq(noteDbRows.blockId, blockId),
      ),
    )
    .run();
  block.rows.forEach((row, index) => {
    db.insert(noteDbRows)
      .values({
        id: newId(),
        userId,
        createdAt: now,
        updatedAt: now,
        pageId,
        blockId,
        valuesJson: row.values,
        position: index,
      })
      .run();
  });
}

export interface PageVersionListQuery {
  readonly cursor?: string;
  readonly limit: number;
}

export interface PageVersionRestoreInput {
  readonly baseRevision: number;
}

export type PageVersionRestoreResult = PageDetail & {
  readonly restoredData: boolean;
  readonly partial: boolean;
};

export interface PageVersionCreateOptions {
  readonly label?: string;
}

export interface PageVersionSnapshotOptions {
  readonly trigger: 'interval' | 'session_end';
}

export interface PageVersionsDeps {
  readonly saveContent: (
    ctx: Ctx,
    pageId: string,
    input: PageContentSaveInput,
  ) => PageContentResult;
  readonly pageDetail: (ctx: Ctx, pageId: string) => PageDetail;
}

export interface PageVersionsService {
  list(ctx: Ctx, pageId: string, query: PageVersionListQuery): PageVersionList;
  get(ctx: Ctx, pageId: string, versionId: string): PageVersionDetail;
  create(ctx: Ctx, pageId: string, input: PageVersionCreateOptions): PageVersionSummary;
  restore(
    ctx: Ctx,
    pageId: string,
    versionId: string,
    input: PageVersionRestoreInput,
  ): PageVersionRestoreResult;
  maybeSnapshot(
    ctx: Ctx,
    pageId: string,
    options: PageVersionSnapshotOptions,
  ): PageVersionSummary | null;
  prune(ctx: Ctx, pageId: string): void;
}

function versionTextLength(row: PageVersion): number {
  const doc = storedPageDocOrNull(row.contentJson);
  return doc === null ? 0 : plainTextLength(doc);
}

function plainTextLength(doc: EditorDoc): number {
  return docToPlainText(doc).slice(0, NOTE_LIMITS.storedTextLength).length;
}

function sameDocAsLatest(latest: PageVersion | undefined, currentDoc: EditorDoc): boolean {
  if (latest === undefined) {
    return false;
  }
  const parsed = storedPageDocOrNull(latest.contentJson);
  if (parsed === null) {
    return false;
  }
  return pageContentHash(parsed) === pageContentHash(currentDoc);
}

function normalizeLabel(label: string | undefined): string | null {
  if (label === undefined) {
    return null;
  }
  const trimmed = label.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function versionActorType(actor: ActorType): PageVersionActorType {
  return actor === 'sync' ? 'system' : actor;
}

export function createPageVersionsService(core: Core, deps: PageVersionsDeps): PageVersionsService {
  const { db } = core;

  function insertVersion(
    ctx: Ctx,
    page: PageRow,
    revision: number,
    content: PageContent,
    kind: PageVersion['kind'],
    label: string | null,
    now: number,
  ): PageVersionSummary {
    parseStoredDoc(content.contentJson);
    const dataOwnerId = page.userId;
    const data = collectPageData(db, dataOwnerId, page.id);
    const id = newId();
    const row: PageVersion = {
      id,
      userId: dataOwnerId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      pageId: page.id,
      title: page.title,
      contentJson: content.contentJson,
      dataJson: data.data,
      kind,
      label,
      actorType: versionActorType(ctx.actor.type),
      revision,
      size: content.contentBytes,
      partial: data.partial,
    };
    db.insert(pageVersions).values(row).run();
    return toSummary(row);
  }

  function pruneRows(dataOwnerId: string, pageId: string): void {
    const rows = liveVersions(db, dataOwnerId, pageId);
    const remove = new Set<string>();
    const autos = rows.filter((row) => row.kind === 'auto');
    const excessAuto = autos.length - MAX_AUTO_VERSIONS;
    for (let index = 0; index < excessAuto; index += 1) {
      const row = autos[index];
      if (row !== undefined) {
        remove.add(row.id);
      }
    }

    let remaining = rows.filter((row) => !remove.has(row.id));
    while (remaining.length > MAX_TOTAL_VERSIONS) {
      const victim =
        remaining.find((row) => row.kind === 'auto') ??
        remaining.find((row) => row.kind === 'pre_restore');
      if (victim === undefined) {
        break;
      }
      remove.add(victim.id);
      remaining = remaining.filter((row) => row.id !== victim.id);
    }

    if (remove.size === 0) {
      return;
    }
    db.delete(pageVersions)
      .where(and(eq(pageVersions.userId, dataOwnerId), inArray(pageVersions.id, [...remove])))
      .run();
  }

  return {
    list(ctx, pageId, query) {
      const access = resolvePageAccess(db, ctx.userId, pageId, 'read');
      const dataOwnerId = access.dataOwnerId;
      const rows = readVersionRow(() =>
        db
          .select()
          .from(pageVersions)
          .where(
            and(
              scoped(pageVersions, dataOwnerId),
              eq(pageVersions.pageId, pageId),
              afterKeyCursor(pageVersions.createdAt, pageVersions.id, query.cursor, 'desc'),
            ),
          )
          .orderBy(desc(pageVersions.createdAt), desc(pageVersions.id))
          .limit(query.limit + 1)
          .all(),
      );
      return toKeyPage(rows, query.limit, (row) => row.createdAt, toSummary);
    },

    get(ctx, pageId, versionId) {
      const access = resolvePageAccess(db, ctx.userId, pageId, 'read');
      return toDetail(findVersion(db, access.dataOwnerId, pageId, versionId));
    },

    create(ctx, pageId, input) {
      return core.transaction(() => {
        const access = resolvePageAccess(db, ctx.userId, pageId, 'write');
        const page = access.page;
        if (page.deletedAt !== null) {
          throw new ConflictError(TRASHED_MESSAGE);
        }
        const dataOwnerId = access.dataOwnerId;
        const content = findContent(db, dataOwnerId, pageId);
        if (manualCount(db, dataOwnerId, pageId) >= MAX_MANUAL_VERSIONS) {
          throw new ConflictError(MANUAL_LIMIT_MESSAGE);
        }
        const summary = insertVersion(
          ctx,
          page,
          content.revision,
          content,
          'manual',
          normalizeLabel(input.label),
          ctx.now(),
        );
        pruneRows(dataOwnerId, pageId);
        return summary;
      });
    },

    restore(ctx, pageId, versionId, input) {
      const access = resolvePageAccess(db, ctx.userId, pageId, 'write');
      const page = access.page;
      if (page.deletedAt !== null) {
        throw new ConflictError(TRASHED_MESSAGE);
      }
      const dataOwnerId = access.dataOwnerId;
      const content = findContent(db, dataOwnerId, pageId);
      if (input.baseRevision !== content.revision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: content.revision,
          updatedAt: content.updatedAt,
        });
      }
      const version = findVersion(db, dataOwnerId, pageId, versionId);
      const doc = parseVersionDoc(version.contentJson);

      let restoredData = false;
      deps.saveContent(ctx, pageId, {
        baseRevision: content.revision,
        doc,
        withinTransaction: ({ current, now }) => {
          insertVersion(ctx, page, current.revision, current, 'pre_restore', null, now);
          pruneRows(dataOwnerId, pageId);
          if (version.dataJson !== null) {
            const data = parseVersionData(version.dataJson);
            for (const [blockId, block] of Object.entries(data.blocks)) {
              restoreBlockData(db, dataOwnerId, pageId, blockId, block, now);
            }
            restoredData = true;
          }
          reconcilePersonMentions(db, dataOwnerId, pageId, doc, now);
        },
      });

      return {
        ...deps.pageDetail(ctx, pageId),
        restoredData,
        partial: version.partial,
      };
    },

    maybeSnapshot(ctx, pageId, options) {
      const access = resolvePageAccess(db, ctx.userId, pageId, 'write');
      const page = access.page;
      if (page.deletedAt !== null) {
        return null;
      }
      const dataOwnerId = access.dataOwnerId;
      const content = findContent(db, dataOwnerId, pageId);
      const latest = latestVersion(db, dataOwnerId, pageId);
      const now = ctx.now();
      let due: boolean;
      if (options.trigger === 'session_end') {
        const doc = parseStoredDoc(content.contentJson);
        due = !sameDocAsLatest(latest, doc);
      } else if (latest !== undefined && now - latest.createdAt < CONTENT_ACTIVITY_WINDOW_MS) {
        due = false;
      } else {
        due = automaticVersionDue({
          now,
          lastVersionAt: latest?.createdAt ?? null,
          lastVersionTextLength: latest === undefined ? null : versionTextLength(latest),
          textLength: content.contentText.length,
        });
      }
      if (!due) {
        return null;
      }
      const summary = insertVersion(ctx, page, content.revision, content, 'auto', null, now);
      pruneRows(dataOwnerId, pageId);
      return summary;
    },

    prune(ctx, pageId) {
      const access = resolvePageAccess(db, ctx.userId, pageId, 'read');
      const dataOwnerId = access.dataOwnerId;
      core.transaction(() => {
        pruneRows(dataOwnerId, pageId);
      });
    },
  };
}
