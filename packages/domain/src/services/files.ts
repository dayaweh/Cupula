import { createHash } from 'node:crypto';
import { stat as statFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq, lt, sql } from 'drizzle-orm';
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
  files,
  financeTransactions,
  newId,
  pages,
  scoped,
  softDelete,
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
  /**
   * Lançamento de Finanças que recebe o comprovante (I7). O teto é o de 5 anexos por
   * lançamento (6.4), e a linha entra em `attachments` com `entity_type =
   * 'finance_transaction'`. `pageId` e `transactionId` são exclusivos no contrato.
   */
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
  /** Blobs vistos no disco. */
  readonly scanned: number;
  /** Blobs apagados nesta varredura (sem linha ou de linha recolhida). */
  readonly removed: number;
  /** Soma dos tamanhos apagados, em bytes. */
  readonly bytes: number;
  /** Linhas de `files` recolhidas junto (REV-1-16): upload que nunca virou referência. */
  readonly rows: number;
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

// A trava de referência viva é uma só, em `file-refs.ts` (REV-1-06 e REV-1-15): a purga e o
// job de órfãos usam exatamente a mesma regra.

export function createFilesService(core: Core): FilesService {
  const { db, fileStore, filesKey } = core;

  /** Linha do arquivo pelo id, de qualquer dono: a autorização vem da página que o cita. */
  function fileRow(id: string): FileRecord | undefined {
    return db.select().from(files).where(eq(files.id, id)).get();
  }

  /** Páginas que citam o arquivo: anexo (inclusive excluído) ou capa (4.5 e 6.3). */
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

  /**
   * O arquivo de uma página segue o papel da página (4.5 e 6.3), inclusive quando o ator é o
   * dono da linha: o `viewer` dono dos dados não apaga o anexo e o removido não baixa. O
   * atalho do próprio dono vale só para arquivo sem página citante, como na fase 1.
   */
  function authorizeFile(ctx: Ctx, row: FileRecord, minimum: PageAccessMinimum): void {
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
          // Membro da cúpula sem papel para a escrita: 403, não 404 (6.2).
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

  /** Entidade que recebe o anexo: a nota ou o lançamento, nunca os dois (I7). */
  type AttachmentTarget =
    | {
        readonly kind: 'page';
        readonly id: string;
        /** Dono dos dados da nota: as linhas de arquivo e anexo nascem com ele (4.5). */
        readonly dataOwnerId: string;
      }
    | {
        readonly kind: 'finance_transaction';
        readonly id: string;
        readonly dataOwnerId: string;
      };

  /**
   * Confere a entidade que recebe o anexo e devolve quem é o dono dos dados. Nota de cúpula
   * exige escrita no papel e grava o arquivo/anexo sob `pages.user_id`; o ator fica na
   * atividade (4.5 e 6.3).
   */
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

  /** Próxima posição livre e conferência do teto de anexos da nota ou do lançamento. */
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
            const row = fileRow(id);
            // `undefined` sai do retrato: o registro já remove `extractedText` do histórico,
            // e aqui ele nem aparece (nem como nulo), para os dois lados da comparação serem
            // iguais no desfazer do upload.
            return row === undefined ? null : toJsonObject({ ...row, extractedText: undefined });
          },
        };
        return core.mutate(ctx, spec, () => {
          // O teto é conferido dentro da transação: duas abas não passam juntas do limite.
          const position = target === null ? null : nextAttachmentPosition(target);
          // Nota de cúpula: arquivo e anexo nascem com o dono dos dados, nunca com o editor;
          // o ator do upload fica no `activity_log` (4.5 e 6.3).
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
          // `core.mutate` não sincroniza a busca quando há retrato próprio; fazemos aqui
          // com a linha inteira (o retrato acima é só para o log). O índice é do dono dos dados.
          const created = fileRow(id);
          if (created === undefined) {
            throw new IntegrityError('O arquivo enviado não foi gravado.');
          }
          core.syncSearch(dataOwnerId, 'file', id, toJsonObject(created));
          return toMeta(created);
        });
      } catch (error) {
        // Sem linha no banco o blob ficaria órfão.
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
          // O desfazer genérico filtra pelo ator; o arquivo pertence ao dono dos dados.
          undoable: row.userId === ctx.userId,
        },
        () => {
          // A linha pertence ao dono dos dados; a autorização já veio da página que a cita.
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
          // Blob com linha: quem decide é a varredura de linhas abaixo (REV-1-16), que só
          // recolhe o arquivo sem nenhuma referência viva e com a carência vencida.
          continue;
        }
        if (fileHasLiveReference(db, storageKey)) {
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

      // Linhas de `files` órfãs (REV-1-16): upload colado/arrastado que nunca virou bloco,
      // ou arquivo cujo último anexo/documento saiu. Mesma trava e mesma idade do blob.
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
          // Histórico do arquivo sai junto: sem a linha, o log guardaria só metadado morto.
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
          // Anexo excluído logicamente ainda referencia `files` pela FK (REV-1-06); como a
          // trava já garantiu que não há referência viva, a linha de anexo sai junto.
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
          // Blob já sumiu: a linha saiu e nada mais referencia o id. Outra falha fica para a
          // próxima rodada, com o blob já sem linha.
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
