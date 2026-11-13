import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { MAX_FILE_BYTES, MAX_ORIGINAL_NAME_LENGTH } from '@cupula/contracts';
import type { Disposition, FileMeta } from '@cupula/contracts';
import { decryptBlob, DecryptionError, encryptBlob } from '@cupula/crypto';
import { files, newId, scoped, softDelete } from '@cupula/db';
import type { FileRecord } from '@cupula/db';
import { FileNotFoundError } from '@cupula/storage';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { IntegrityError, NotFoundError, PayloadTooLargeError, ValidationError } from '../errors.ts';
import { detectMime, dispositionFor, sanitizeFileName } from './file-type.ts';

export interface FileUploadInput {
  /** Conteúdo em claro. */
  readonly bytes: Uint8Array;
  /** Nome enviado pelo cliente; só é guardado, nunca vira caminho. */
  readonly originalName: string;
}

export interface FileContent {
  readonly bytes: Buffer;
  readonly mime: string;
  readonly size: number;
  readonly safeName: string;
  readonly disposition: Disposition;
}

export interface FilesService {
  upload(ctx: Ctx, input: FileUploadInput): Promise<FileMeta>;
  getMeta(ctx: Ctx, id: string): FileMeta;
  getContent(ctx: Ctx, id: string): Promise<FileContent>;
  /** Exclusão lógica: o blob continua no disco para o desfazer e para os backups. */
  delete(ctx: Ctx, id: string): void;
}

function storedName(originalName: string): string {
  // Guarda o nome como veio, só sem controles e com teto, para caber no banco.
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

  function find(ctx: Ctx, id: string): FileRecord {
    const row = db
      .select()
      .from(files)
      .where(and(scoped(files, ctx.userId), eq(files.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Arquivo não encontrado.');
    }
    return row;
  }

  return {
    async upload(ctx, input) {
      if (input.bytes.byteLength > MAX_FILE_BYTES) {
        throw new PayloadTooLargeError('O arquivo passa do limite de 50 MiB.');
      }
      if (input.bytes.byteLength === 0) {
        throw new ValidationError('O arquivo está vazio.');
      }
      // Visão sobre os mesmos bytes, sem copiar até 50 MiB.
      const plain = Buffer.from(input.bytes.buffer, input.bytes.byteOffset, input.bytes.byteLength);
      const mime = await detectMime(plain);
      const sha256 = createHash('sha256').update(plain).digest('hex');
      const id = newId();

      await fileStore.put(id, encryptBlob(filesKey, plain, id));
      try {
        const now = ctx.now();
        return core.mutate(
          ctx,
          { action: 'create', entityType: 'file', entityId: id, summary: 'Arquivo enviado' },
          () => {
            db.insert(files)
              .values({
                id,
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                storageKey: id,
                sha256,
                mime,
                size: plain.length,
                originalName: storedName(input.originalName),
              })
              .run();
            return toMeta(find(ctx, id));
          },
        );
      } catch (error) {
        // Sem linha no banco o blob ficaria órfão.
        await fileStore.delete(id).catch(() => undefined);
        throw error;
      }
    },

    getMeta(ctx, id) {
      return toMeta(find(ctx, id));
    },

    async getContent(ctx, id) {
      const row = find(ctx, id);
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
      core.mutate(
        ctx,
        { action: 'delete', entityType: 'file', entityId: id, summary: 'Arquivo excluído' },
        () => {
          find(ctx, id);
          db.update(files)
            .set(softDelete(ctx.now()))
            .where(and(scoped(files, ctx.userId), eq(files.id, id)))
            .run();
        },
      );
    },
  };
}
