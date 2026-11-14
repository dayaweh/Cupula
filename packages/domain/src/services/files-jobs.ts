import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq, isNotNull, lt } from 'drizzle-orm';
import { pages } from '@cupula/db';
import type { CupulaDatabase } from '@cupula/db';
import type { Ctx, Logger } from '../ctx.ts';
import { IntegrityError, sanitizeError } from '../errors.ts';
import { BACKUPS_DIR } from '../paths.ts';
import type { JobHandler } from '../scheduler.ts';
import type { FilesService } from './files.ts';
import { readSettings } from './settings.ts';

/**
 * O que os jobs precisam do `Core`. Um `Core` inteiro satisfaz a interface; a forma
 * estreita existe para o teste montar só banco, pasta de dados e log.
 */
export interface JobDeps {
  readonly db: CupulaDatabase;
  readonly dataDir: string;
  readonly logger: Logger;
}

/** Nomes usados em `JOB_KINDS` (contrato, seção 4.8). */
export const FILES_ORPHANS_JOB_KIND = 'files.orphans';
export const NOTES_PURGE_DELETED_JOB_KIND = 'notes.purge_deleted';

/** Página na lixeira há mais de 30 dias é purgada de vez (resposta 2 do dono). */
export const NOTES_TRASH_RETENTION_MS = 30 * 24 * 60 * 60_000;

const DAILY_MS = 24 * 60 * 60_000;
/** Backup em andamento termina em minutos; tentar de novo em 1 h evita esperar um dia. */
const BACKUP_BUSY_RETRY_MS = 60 * 60_000;

/** Função de purga injetada: a B2 entrega `PagesService.purge` e o job só seleciona. */
export type PurgePageFn = (ctx: Ctx, pageId: string) => unknown;

/**
 * Backup em andamento é a pasta provisória `.AAAA...-hex.partial` criada por
 * `writeBackupFolder` antes do `rename` final. Enquanto ela existir, o job de órfãos não
 * apaga nada: o backup pode estar lendo justamente esses blobs.
 */
async function backupInProgress(core: JobDeps, userId: string): Promise<boolean> {
  const configured = readSettings(core.db, userId).backup.dir;
  const roots = new Set([path.join(core.dataDir, BACKUPS_DIR)]);
  if (configured !== null) {
    roots.add(configured);
  }
  for (const root of roots) {
    let entries;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    if (
      entries.some(
        (entry) =>
          entry.isDirectory() && entry.name.startsWith('.') && entry.name.endsWith('.partial'),
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Ids das páginas vencidas na lixeira. Só a raiz de cada subárvore vencida entra: purgar
 * o pai já leva os filhos, e assim o mesmo id não é purgado duas vezes na mesma rodada.
 */
export function expiredTrashPageIds(
  core: Pick<JobDeps, 'db'>,
  userId: string,
  now: number,
  retentionMs = NOTES_TRASH_RETENTION_MS,
): string[] {
  const rows = core.db
    .select({ id: pages.id, parentId: pages.parentId })
    .from(pages)
    .where(
      and(
        eq(pages.userId, userId),
        isNotNull(pages.deletedAt),
        lt(pages.deletedAt, now - retentionMs),
      ),
    )
    .orderBy(asc(pages.deletedAt), asc(pages.id))
    .all();
  const expired = new Set(rows.map((row) => row.id));
  return rows
    .filter((row) => row.parentId === null || !expired.has(row.parentId))
    .map((row) => row.id);
}

/**
 * Job `files.orphans`: apaga blobs sem linha em `files` depois de 24 h de carência. Se um
 * backup estiver em andamento, adia a rodada inteira. A seleção e as travas de referência
 * ficam em `FilesService.purgeOrphans`; aqui só o relógio e a política de agenda.
 */
export function createFilesOrphansJob(
  core: JobDeps,
  files: Pick<FilesService, 'purgeOrphans'>,
): JobHandler {
  return async (_job, ctx) => {
    if (await backupInProgress(core, ctx.userId)) {
      core.logger.info('Varredura de blobs órfãos adiada: backup em andamento.', {
        requestId: ctx.requestId,
      });
      return { nextRunAt: ctx.now() + BACKUP_BUSY_RETRY_MS };
    }
    const result = await files.purgeOrphans(ctx);
    if (result.removed > 0) {
      core.logger.info('Blobs órfãos removidos.', {
        requestId: ctx.requestId,
        removed: result.removed,
        bytes: result.bytes,
      });
    }
    return { nextRunAt: ctx.now() + DAILY_MS };
  };
}

/**
 * Job `notes.purge_deleted`: purga definitivamente as páginas na lixeira há mais de 30
 * dias. A purga em si é a mesma rota da B2 (`DELETE /pages/:id/purge`), injetada aqui
 * para o agendador não depender da interface de páginas.
 */
export function createNotesPurgeDeletedJob(core: JobDeps, purgePage: PurgePageFn): JobHandler {
  return async (_job, ctx) => {
    const ids = expiredTrashPageIds(core, ctx.userId, ctx.now());
    let failed = 0;
    for (const id of ids) {
      try {
        await purgePage(ctx, id);
      } catch (error) {
        failed += 1;
        core.logger.warn('Falha ao purgar página vencida da lixeira.', {
          requestId: ctx.requestId,
          error: sanitizeError(error),
        });
      }
    }
    if (failed > 0) {
      // Uma página com problema não impede as outras; a próxima rodada tenta de novo.
      throw new IntegrityError(`Não consegui purgar ${failed} página(s) da lixeira.`);
    }
    return { nextRunAt: ctx.now() + DAILY_MS };
  };
}
