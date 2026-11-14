import { createHash } from 'node:crypto';
import { stat as statFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq, or, sql } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import {
  MAX_ATTACHMENTS_PER_PAGE,
  MAX_FILE_BYTES,
  MAX_IMAGE_MEGAPIXELS,
  MAX_ORIGINAL_NAME_LENGTH,
} from '@cupula/contracts';
import type { Disposition, FileMeta } from '@cupula/contracts';
import { decryptBlob, DecryptionError, encryptBlob } from '@cupula/crypto';
import {
  attachments,
  customFieldValues,
  files,
  newId,
  noteDbRows,
  noteTemplates,
  pageContents,
  pageVersions,
  pages,
  scoped,
  softDelete,
} from '@cupula/db';
import type { CupulaDatabase, FileRecord } from '@cupula/db';
import { FileNotFoundError } from '@cupula/storage';
import type { Core, MutationSpec } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  IntegrityError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { blobRelativePath } from '../paths.ts';
import { toJsonObject } from '../registry.ts';
import {
  detectMime,
  dispositionFor,
  extractIndexedText,
  imageDimensions,
  sanitizeFileName,
} from './file-type.ts';

/** Carência do job `files.orphans`: 24 h, como no contrato (seção 2.9). */
export const ORPHAN_GRACE_MS = 24 * 60 * 60_000;
/** Imagem aceita até `MAX_IMAGE_MEGAPIXELS`; acima disso é descompressão cara no navegador. */
const MAX_IMAGE_PIXELS = MAX_IMAGE_MEGAPIXELS * 1_000_000;

export interface FileUploadInput {
  /** Conteúdo em claro. */
  readonly bytes: Uint8Array;
  /** Nome enviado pelo cliente; só é guardado, nunca vira caminho. */
  readonly originalName: string;
  /**
   * Nota à qual o arquivo entra como anexo. Quando informada, o upload confere o teto de
   * 200 anexos e grava a linha em `attachments` junto com o arquivo.
   */
  readonly pageId?: string;
}

export interface FileContent {
  readonly bytes: Buffer;
  readonly mime: string;
  readonly size: number;
  readonly safeName: string;
  readonly disposition: Disposition;
}

export interface OrphanPurgeResult {
  /** Blobs vistos no disco. */
  readonly scanned: number;
  /** Blobs apagados nesta varredura. */
  readonly removed: number;
  /** Soma dos tamanhos apagados, em bytes. */
  readonly bytes: number;
}

export interface OrphanPurgeOptions {
  /** Carência desde a última escrita do blob; padrão de 24 h. */
  readonly graceMs?: number;
}

export interface FilesService {
  upload(ctx: Ctx, input: FileUploadInput): Promise<FileMeta>;
  getMeta(ctx: Ctx, id: string): FileMeta;
  getContent(ctx: Ctx, id: string): Promise<FileContent>;
  /** Exclusão lógica: o blob continua no disco para o desfazer e para os backups. */
  delete(ctx: Ctx, id: string): void;
  /**
   * Apaga blobs sem linha em `files` depois da carência. Nunca toca em blob referenciado
   * por anexo, capa, documento de nota, versão ou linha de banco de dados.
   */
  purgeOrphans(ctx: Ctx, options?: OrphanPurgeOptions): Promise<OrphanPurgeResult>;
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

/** Coluna JSON consultada sem abrir o documento: só para saber se cita este arquivo. */
function jsonMentions(column: AnySQLiteColumn, fileId: string) {
  return sql`instr(${column}, ${fileId}) > 0`;
}

/**
 * Referência viva a um id de arquivo em qualquer entidade. É a trava do job de órfãos:
 * mesmo que a linha de `files` tenha sumido, um documento, versão, anexo, capa, modelo ou
 * valor de banco de dados ainda pode precisar do blob. A conferência é global porque o
 * armazenamento de blobs é único na instalação: apagar o blob de outro usuário seria pior
 * do que deixar lixo para a próxima rodada.
 */
function isReferenced(db: CupulaDatabase, fileId: string): boolean {
  const total = sql<number>`count(*)`;
  const checks = [
    db.select({ n: total }).from(attachments).where(eq(attachments.fileId, fileId)).get(),
    db.select({ n: total }).from(pages).where(eq(pages.coverFileId, fileId)).get(),
    db
      .select({ n: total })
      .from(pageContents)
      .where(jsonMentions(pageContents.contentJson, fileId))
      .get(),
    db
      .select({ n: total })
      .from(pageVersions)
      .where(
        or(
          jsonMentions(pageVersions.contentJson, fileId),
          jsonMentions(pageVersions.dataJson, fileId),
        ),
      )
      .get(),
    db
      .select({ n: total })
      .from(noteDbRows)
      .where(jsonMentions(noteDbRows.valuesJson, fileId))
      .get(),
    db
      .select({ n: total })
      .from(noteTemplates)
      .where(jsonMentions(noteTemplates.contentJson, fileId))
      .get(),
    db
      .select({ n: total })
      .from(customFieldValues)
      .where(jsonMentions(customFieldValues.valueJson, fileId))
      .get(),
  ];
  return checks.some((row) => (row?.n ?? 0) > 0);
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

  function assertPage(ctx: Ctx, pageId: string): void {
    const row = db
      .select({ id: pages.id })
      .from(pages)
      .where(and(scoped(pages, ctx.userId), eq(pages.id, pageId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('A nota do anexo não existe.');
    }
  }

  /** Próxima posição livre e conferência do teto de anexos da nota. */
  function nextAttachmentPosition(ctx: Ctx, pageId: string): number {
    const row = db
      .select({
        n: sql<number>`count(*)`,
        next: sql<number>`coalesce(max(${attachments.position}), -1) + 1`,
      })
      .from(attachments)
      .where(
        and(
          scoped(attachments, ctx.userId),
          eq(attachments.entityType, 'page'),
          eq(attachments.entityId, pageId),
        ),
      )
      .get();
    if ((row?.n ?? 0) >= MAX_ATTACHMENTS_PER_PAGE) {
      throw new ConflictError(`A nota já tem ${MAX_ATTACHMENTS_PER_PAGE} anexos.`);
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
      // Visão sobre os mesmos bytes, sem copiar até 50 MiB.
      const plain = Buffer.from(input.bytes.buffer, input.bytes.byteOffset, input.bytes.byteLength);
      const mime = await detectMime(plain);
      const dimensions = imageDimensions(mime, plain);
      if (dimensions !== null && dimensions.width * dimensions.height > MAX_IMAGE_PIXELS) {
        throw new ValidationError(
          `A imagem passa do limite de ${MAX_IMAGE_MEGAPIXELS} megapixels.`,
        );
      }
      const pageId = input.pageId;
      if (pageId !== undefined) {
        assertPage(ctx, pageId);
      }
      const extractedText = extractIndexedText(mime, plain);
      const sha256 = createHash('sha256').update(plain).digest('hex');
      const id = newId();

      await fileStore.put(id, encryptBlob(filesKey, plain, id));
      try {
        const now = ctx.now();
        // O texto extraído não entra no histórico: `activity_log` guarda metadados, não
        // conteúdo de arquivo (SEG-0-08). A busca recebe a linha completa logo abaixo.
        // Como o retrato do log fica sem o texto, o desfazer do upload só é oferecido
        // quando não há texto extraído; binários continuam desfazíveis normalmente.
        const spec: MutationSpec = {
          action: 'create',
          entityType: 'file',
          entityId: id,
          summary: 'Arquivo enviado',
          undoable: extractedText === null,
          snapshot: () => {
            const row = db
              .select()
              .from(files)
              .where(and(scoped(files, ctx.userId), eq(files.id, id)))
              .get();
            // `undefined` sai do retrato: o registro já remove `extractedText` do histórico,
            // e aqui ele nem aparece (nem como nulo), para os dois lados da comparação serem
            // iguais no desfazer do upload.
            return row === undefined ? null : toJsonObject({ ...row, extractedText: undefined });
          },
        };
        return core.mutate(ctx, spec, () => {
          // O teto é conferido dentro da transação: duas abas não passam juntas de 200.
          const position = pageId === undefined ? null : nextAttachmentPosition(ctx, pageId);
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
              width: dimensions?.width ?? null,
              height: dimensions?.height ?? null,
              extractedText,
            })
            .run();
          if (pageId !== undefined && position !== null) {
            db.insert(attachments)
              .values({
                id: newId(),
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                fileId: id,
                entityType: 'page',
                entityId: pageId,
                position,
              })
              .run();
          }
          // `core.mutate` não sincroniza a busca quando há retrato próprio; fazemos aqui
          // com a linha inteira (o retrato acima é só para o log).
          core.syncSearch(ctx.userId, 'file', id, toJsonObject(find(ctx, id)));
          return toMeta(find(ctx, id));
        });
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
          // A linha existe, mesmo que excluída logicamente: o desfazer e o backup ainda
          // podem precisar do blob. Quem decide apagar de vez é a purga (seção 2.9).
          continue;
        }
        if (isReferenced(db, storageKey)) {
          continue;
        }
        let info: { mtimeMs: number; size: number };
        try {
          info = await statFile(path.join(core.dataDir, blobRelativePath(storageKey)));
        } catch {
          // Sumiu entre a listagem e o `stat`: nada a fazer.
          continue;
        }
        // Carência contada da última escrita do blob: cobre upload interrompido antes do
        // commit e a purga que apaga a linha antes do arquivo (seção 2.9).
        if (now - info.mtimeMs < graceMs) {
          continue;
        }
        await fileStore.delete(storageKey);
        removed += 1;
        bytes += info.size;
      }

      return { scanned, removed, bytes };
    },
  };
}
