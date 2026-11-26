import { createHash } from 'node:crypto';
import { stat as statFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import {
  LIMITS,
  MAX_ATTACHMENTS_PER_PAGE,
  MAX_FILE_BYTES,
  MAX_IMAGE_MEGAPIXELS,
  MAX_ORIGINAL_NAME_LENGTH,
} from '@cupula/contracts';
import type { Disposition, FileMeta } from '@cupula/contracts';
import { decryptBlob, DecryptionError, encryptBlob } from '@cupula/crypto';
import {
  activityLog,
  attachments,
  dreamBoardItems,
  dreamBoards,
  dreams,
  files,
  financeTransactions,
  newId,
  pages,
  scoped,
  softDelete,
  travelPhotos,
  travelTrips,
} from '@cupula/db';
import type { FileRecord } from '@cupula/db';
import { FileNotFoundError } from '@cupula/storage';
import type { Core, MutationSpec } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  ForbiddenError,
  IntegrityError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { blobRelativePath } from '../paths.ts';
import { toJsonObject } from '../registry.ts';
import { fileHasLiveReference } from './file-refs.ts';
import {
  detectMime,
  dispositionFor,
  extractIndexedText,
  imageDimensions,
  sanitizeFileName,
} from './file-type.ts';
import { resolveLivePageAccess, resolvePageAccess, type PageAccessMinimum } from './page-access.ts';
import { requireBoard, requireDream } from '../dreams/access.ts';
import { travelRoleOf } from '../travel/access.ts';

export const ORPHAN_GRACE_MS = 24 * 60 * 60_000;
const MAX_IMAGE_PIXELS = MAX_IMAGE_MEGAPIXELS * 1_000_000;

export interface FileUploadInput {
  readonly bytes: Uint8Array;
  readonly originalName: string;
  readonly pageId?: string;
  readonly transactionId?: string;
}

export interface FileContent {
  readonly bytes: Buffer;
  readonly mime: string;
  readonly size: number;
  readonly safeName: string;
  readonly disposition: Disposition;
}

export interface OrphanPurgeResult {
  readonly scanned: number;
  readonly removed: number;
  readonly bytes: number;
  readonly rows: number;
}

export interface OrphanPurgeOptions {
  readonly graceMs?: number;
}

export interface FilesService {
  upload(ctx: Ctx, input: FileUploadInput): Promise<FileMeta>;
  getMeta(ctx: Ctx, id: string): FileMeta;
  getContent(ctx: Ctx, id: string): Promise<FileContent>;
  delete(ctx: Ctx, id: string): void;
  purgeOrphans(ctx: Ctx, options?: OrphanPurgeOptions): Promise<OrphanPurgeResult>;
}

function storedName(originalName: string): string {
  const cleaned = originalName.replace(/\p{Cc}/gu, '');
  return Array.from(cleaned).slice(0, MAX_ORIGINAL_NAME_LENGTH).join('');
}

function toMeta(row: FileRecord): FileMeta {
  return {
    id: row.id,
    mime: row.mime,
    size: row.size,
    sha256: row.sha256,
    originalName: row.originalName,
    safeName: sanitizeFileName(row.originalName),
    disposition: dispositionFor(row.mime),
    width: row.width,
    height: row.height,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createFilesService(core: Core): FilesService {
  const { db, fileStore, filesKey } = core;

  function fileRow(id: string): FileRecord | undefined {
    return db.select().from(files).where(eq(files.id, id)).get();
  }

  function citingPageIds(fileId: string): string[] {
    const ids = new Set<string>();
    for (const row of db
      .select({ id: attachments.entityId })
      .from(attachments)
      .where(and(eq(attachments.entityType, 'page'), eq(attachments.fileId, fileId)))
      .all()) {
      ids.add(row.id);
    }
    for (const row of db
      .select({ id: pages.id })
      .from(pages)
      .where(eq(pages.coverFileId, fileId))
      .all()) {
      ids.add(row.id);
    }
    return [...ids];
  }

  function dreamReferencesFile(ctx: Ctx, fileId: string): boolean {
    const dreamRows = db
      .select({ id: dreams.id })
      .from(dreams)
      .where(
        and(
          isNull(dreams.deletedAt),
          or(
            eq(dreams.imageFileId, fileId),
            eq(dreams.imageThumbFileId, fileId),
            eq(dreams.realizedFileId, fileId),
            eq(dreams.realizedThumbFileId, fileId),
          ),
        ),
      )
      .all();
    for (const row of dreamRows) {
      try {
        requireDream(db, ctx, row.id, 'viewer');
        return true;
      } catch {
        continue;
      }
    }

    const boardRows = db
      .select({ id: dreamBoards.id })
      .from(dreamBoards)
      .where(
        and(
          isNull(dreamBoards.deletedAt),
          or(
            eq(dreamBoards.backgroundFileId, fileId),
            eq(dreamBoards.backgroundThumbFileId, fileId),
          ),
        ),
      )
      .all();
    for (const row of boardRows) {
      try {
        requireBoard(db, ctx, row.id, 'viewer');
        return true;
      } catch {
        continue;
      }
    }

    const itemRows = db
      .select({ boardId: dreamBoardItems.boardId })
      .from(dreamBoardItems)
      .where(
        and(
          isNull(dreamBoardItems.deletedAt),
          or(eq(dreamBoardItems.imageFileId, fileId), eq(dreamBoardItems.imageThumbFileId, fileId)),
        ),
      )
      .all();
    for (const row of itemRows) {
      try {
        requireBoard(db, ctx, row.boardId, 'viewer');
        return true;
      } catch {
        continue;
      }
    }
    return false;
  }

  function travelReferencesFile(ctx: Ctx, fileId: string): boolean {
    const covers = db
      .select({
        id: travelTrips.id,
        userId: travelTrips.userId,
        cupolaId: travelTrips.cupolaId,
      })
      .from(travelTrips)
      .where(and(eq(travelTrips.coverFileId, fileId), isNull(travelTrips.deletedAt)))
      .all();
    if (covers.some((trip) => travelRoleOf(db, ctx.userId, trip) !== null)) {
      return true;
    }
    const photos = db
      .select({ tripId: travelPhotos.tripId })
      .from(travelPhotos)
      .where(and(eq(travelPhotos.fileId, fileId), isNull(travelPhotos.deletedAt)))
      .all();
    for (const photo of photos) {
      const trip = db
        .select({
          userId: travelTrips.userId,
          cupolaId: travelTrips.cupolaId,
        })
        .from(travelTrips)
        .where(and(eq(travelTrips.id, photo.tripId), isNull(travelTrips.deletedAt)))
        .get();
      if (trip !== undefined && travelRoleOf(db, ctx.userId, trip) !== null) {
        return true;
      }
    }
    return false;
  }

  function authorizeFile(ctx: Ctx, row: FileRecord, minimum: PageAccessMinimum): void {
    if (
      minimum === 'read' &&
      (dreamReferencesFile(ctx, row.id) || travelReferencesFile(ctx, row.id))
    ) {
      return;
    }
    const citing = citingPageIds(row.id);
    if (citing.length === 0) {
      if (row.userId !== ctx.userId) {
        throw new NotFoundError('Arquivo não encontrado.');
      }
      return;
    }
    let forbidden = false;
    for (const pageId of citing) {
      try {
        resolvePageAccess(db, ctx.userId, pageId, minimum);
        return;
      } catch (error) {
        if (error instanceof ForbiddenError) {
          forbidden = true;
          continue;
        }
        if (error instanceof NotFoundError) {
          continue;
        }
        throw error;
      }
    }
    if (forbidden) {
      throw new ForbiddenError();
    }
    throw new NotFoundError('Arquivo não encontrado.');
  }

  function requireFile(ctx: Ctx, id: string, minimum: PageAccessMinimum): FileRecord {
    const row = fileRow(id);
    if (row === undefined || row.deletedAt !== null) {
      throw new NotFoundError('Arquivo não encontrado.');
    }
    authorizeFile(ctx, row, minimum);
    return row;
  }

  type AttachmentTarget =
    | {
        readonly kind: 'page';
        readonly id: string;
        readonly dataOwnerId: string;
      }
    | {
        readonly kind: 'finance_transaction';
        readonly id: string;
        readonly dataOwnerId: string;
      };

  function attachmentTarget(ctx: Ctx, target: AttachmentTarget): AttachmentTarget {
    if (target.kind === 'page') {
      const access = resolveLivePageAccess(db, ctx.userId, target.id, 'write');
      return { kind: 'page', id: target.id, dataOwnerId: access.dataOwnerId };
    }
    const row = db
      .select({ id: financeTransactions.id })
      .from(financeTransactions)
      .where(and(scoped(financeTransactions, ctx.userId), eq(financeTransactions.id, target.id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('O lançamento do anexo não existe.');
    }
    return target;
  }

  function nextAttachmentPosition(target: AttachmentTarget): number {
    const limit =
      target.kind === 'page' ? MAX_ATTACHMENTS_PER_PAGE : LIMITS.financeAttachmentsPerTransaction;
    const row = db
      .select({
        n: sql<number>`count(*)`,
        next: sql<number>`coalesce(max(${attachments.position}), -1) + 1`,
      })
      .from(attachments)
      .where(
        and(
          eq(attachments.userId, target.dataOwnerId),
          eq(attachments.entityType, target.kind),
          eq(attachments.entityId, target.id),
        ),
      )
      .get();
    if ((row?.n ?? 0) >= limit) {
      throw new ConflictError(
        target.kind === 'page'
          ? `A nota já tem ${String(MAX_ATTACHMENTS_PER_PAGE)} anexos.`
          : `O lançamento já tem ${String(LIMITS.financeAttachmentsPerTransaction)} anexos.`,
      );
    }
    return row?.next ?? 0;
  }

  return {
    async upload(ctx, input) {
      if (input.bytes.byteLength > MAX_FILE_BYTES) {
        throw new PayloadTooLargeError('O arquivo passa do limite de 50 MiB.');
      }
      if (input.bytes.byteLength === 0) {
        throw new ValidationError('O arquivo está vazio.');
      }
      const plain = Buffer.from(input.bytes.buffer, input.bytes.byteOffset, input.bytes.byteLength);
      const mime = await detectMime(plain);
      const dimensions = imageDimensions(mime, plain);
      if (dimensions !== null && dimensions.width * dimensions.height > MAX_IMAGE_PIXELS) {
        throw new ValidationError(
          `A imagem passa do limite de ${MAX_IMAGE_MEGAPIXELS} megapixels.`,
        );
      }
      const pageId = input.pageId;
      const transactionId = input.transactionId;
      if (pageId !== undefined && transactionId !== undefined) {
        throw new ValidationError('O arquivo entra em uma nota ou em um lançamento, não nos dois.');
      }
      const declared: AttachmentTarget | null =
        pageId !== undefined
          ? { kind: 'page', id: pageId, dataOwnerId: ctx.userId }
          : transactionId !== undefined
            ? { kind: 'finance_transaction', id: transactionId, dataOwnerId: ctx.userId }
            : null;
      const target = declared === null ? null : attachmentTarget(ctx, declared);
      const extractedText = extractIndexedText(mime, plain);
      const sha256 = createHash('sha256').update(plain).digest('hex');
      const id = newId();

      await fileStore.put(id, encryptBlob(filesKey, plain, id));
      try {
        const now = ctx.now();
        const spec: MutationSpec = {
          action: 'create',
          entityType: 'file',
          entityId: id,
          summary: 'Arquivo enviado',
          undoable: extractedText === null,
          snapshot: () => {
            const row = fileRow(id);
            return row === undefined ? null : toJsonObject({ ...row, extractedText: undefined });
          },
        };
        return core.mutate(ctx, spec, () => {
          const position = target === null ? null : nextAttachmentPosition(target);
          const dataOwnerId = target?.dataOwnerId ?? ctx.userId;
          db.insert(files)
            .values({
              id,
              userId: dataOwnerId,
              createdAt: now,
              updatedAt: now,
              storageKey: id,
              sha256,
              mime,
              size: plain.length,
              originalName: storedName(input.originalName),
              width: dimensions?.width ?? null,
              height: dimensions?.height ?? null,
              extractedText,
            })
            .run();
          if (target !== null && position !== null) {
            db.insert(attachments)
              .values({
                id: newId(),
                userId: dataOwnerId,
                createdAt: now,
                updatedAt: now,
                fileId: id,
                entityType: target.kind,
                entityId: target.id,
                position,
              })
              .run();
          }
          const created = fileRow(id);
          if (created === undefined) {
            throw new IntegrityError('O arquivo enviado não foi gravado.');
          }
          core.syncSearch(dataOwnerId, 'file', id, toJsonObject(created));
          return toMeta(created);
        });
      } catch (error) {
        await fileStore.delete(id).catch(() => undefined);
        throw error;
      }
    },

    getMeta(ctx, id) {
      return toMeta(requireFile(ctx, id, 'read'));
    },

    async getContent(ctx, id) {
      const row = requireFile(ctx, id, 'read');
      let blob: Buffer;
      try {
        blob = await fileStore.get(row.storageKey);
      } catch (error) {
        if (error instanceof FileNotFoundError) {
          throw new NotFoundError('O conteúdo do arquivo não está mais no disco.');
        }
        throw error;
      }
      let bytes: Buffer;
      try {
        bytes = decryptBlob(filesKey, blob, row.id);
      } catch (error) {
        if (error instanceof DecryptionError) {
          throw new IntegrityError('O conteúdo do arquivo está corrompido ou foi alterado.');
        }
        throw error;
      }
      return {
        bytes,
        mime: row.mime,
        size: bytes.length,
        safeName: sanitizeFileName(row.originalName),
        disposition: dispositionFor(row.mime),
      };
    },

    delete(ctx, id) {
      const row = requireFile(ctx, id, 'write');
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'file',
          entityId: id,
          summary: 'Arquivo excluído',
          snapshot: () => {
            const definition = core.registry.find('file');
            return definition === undefined
              ? null
              : core.registry.snapshot(db, definition, row.userId, id);
          },
          undoable: row.userId === ctx.userId,
        },
        () => {
          db.update(files).set(softDelete(ctx.now())).where(eq(files.id, row.id)).run();
          core.syncSearch(row.userId, 'file', row.id, null);
        },
      );
    },

    async purgeOrphans(ctx, options = {}) {
      const graceMs = options.graceMs ?? ORPHAN_GRACE_MS;
      const now = ctx.now();
      let scanned = 0;
      let removed = 0;
      let bytes = 0;

      for await (const storageKey of fileStore.list()) {
        scanned += 1;
        const hasRow = db
          .select({ id: files.id })
          .from(files)
          .where(eq(files.storageKey, storageKey))
          .get();
        if (hasRow !== undefined) {
          continue;
        }
        if (fileHasLiveReference(db, storageKey)) {
          continue;
        }
        let info: { mtimeMs: number; size: number };
        try {
          info = await statFile(path.join(core.dataDir, blobRelativePath(storageKey)));
        } catch {
          continue;
        }
        if (now - info.mtimeMs < graceMs) {
          continue;
        }
        await fileStore.delete(storageKey);
        removed += 1;
        bytes += info.size;
      }

      let rows = 0;
      const staleRows = db
        .select()
        .from(files)
        .where(and(eq(files.userId, ctx.userId), lt(files.updatedAt, now - graceMs)))
        .all();
      for (const row of staleRows) {
        if (fileHasLiveReference(db, row.id)) {
          continue;
        }
        core.transaction(() => {
          db.delete(activityLog)
            .where(
              and(
                eq(activityLog.userId, ctx.userId),
                eq(activityLog.entityType, 'file'),
                eq(activityLog.entityId, row.id),
              ),
            )
            .run();
          core.syncSearch(ctx.userId, 'file', row.id, null);
          db.delete(attachments)
            .where(and(eq(attachments.userId, ctx.userId), eq(attachments.fileId, row.id)))
            .run();
          db.delete(files)
            .where(and(eq(files.userId, ctx.userId), eq(files.id, row.id)))
            .run();
        });
        rows += 1;
        try {
          await fileStore.delete(row.storageKey);
          removed += 1;
          bytes += row.size;
        } catch (error) {
          if (!(error instanceof FileNotFoundError)) {
            core.logger.warn(
              'Não foi possível apagar o blob de um arquivo órfão; o job tenta de novo.',
              {
                event: 'files.orphans.blob',
              },
            );
          }
        }
      }

      return { scanned, removed, bytes, rows };
    },
  };
}
