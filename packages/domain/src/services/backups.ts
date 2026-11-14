import { rm } from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import type {
  Backup,
  BackupKind,
  BackupList,
  BackupVerifyResult,
  LimitQuery,
} from '@cupula/contracts';
import { backups, newId, scoped, softDelete, touch, verifyDatabaseFile } from '@cupula/db';
import type { Backup as BackupRow } from '@cupula/db';
import { backupRemovalRefusal, checkBackupFolder, writeBackupFolder } from '../backup-folder.ts';
import type { WrittenBackup } from '../backup-folder.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { BACKUPS_DIR, DB_FILE } from '../paths.ts';
import { readSettings } from './settings.ts';

function toBackup(row: BackupRow): Backup {
  return {
    id: row.id,
    kind: row.kind,
    path: row.path,
    size: row.size,
    sha256: row.sha256,
    verifiedAt: row.verifiedAt,
    createdAt: row.createdAt,
  };
}

/** Registra na tabela `backups` uma pasta já gravada. Também usado no backup pré-migração. */
export function recordBackup(
  core: Core,
  ctx: Ctx,
  kind: BackupKind,
  written: WrittenBackup,
): Backup {
  const id = newId();
  const now = ctx.now();
  return core.mutate(
    ctx,
    {
      action: 'custom',
      entityType: 'backup',
      entityId: id,
      summary: 'Backup criado',
      snapshot: () => null,
    },
    () => {
      const [row] = core.db
        .insert(backups)
        .values({
          id,
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          path: written.dir,
          size: written.size,
          sha256: written.sha256,
          kind,
        })
        .returning()
        .all();
      if (row === undefined) {
        throw new Error('O backup não foi registrado.');
      }
      return toBackup(row);
    },
  );
}

export interface BackupsService {
  /** Os mais recentes primeiro, no máximo `query.limit`. */
  list(ctx: Ctx, query: LimitQuery): BackupList;
  create(ctx: Ctx, kind: BackupKind): Promise<Backup>;
  verify(ctx: Ctx, id: string): Promise<BackupVerifyResult>;
  /** Apaga os automáticos além dos `keep` mais recentes (padrão: o das preferências). */
  prune(ctx: Ctx, keep?: number): Promise<{ removed: number }>;
}

export function createBackupsService(core: Core): BackupsService {
  const { db } = core;

  function find(ctx: Ctx, id: string): BackupRow {
    const row = db
      .select()
      .from(backups)
      .where(and(scoped(backups, ctx.userId), eq(backups.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Backup não encontrado.');
    }
    return row;
  }

  return {
    list(ctx, query) {
      const rows = db
        .select()
        .from(backups)
        .where(scoped(backups, ctx.userId))
        .orderBy(desc(backups.createdAt), desc(backups.id))
        .limit(query.limit)
        .all();
      return { items: rows.map(toBackup) };
    },

    async create(ctx, kind) {
      const configured = readSettings(db, ctx.userId).backup.dir;
      const written = await writeBackupFolder({
        handle: core.handle,
        dataDir: core.dataDir,
        fileStore: core.fileStore,
        root: configured ?? path.join(core.dataDir, BACKUPS_DIR),
        kind,
        now: ctx.now(),
      });
      return recordBackup(core, ctx, kind, written);
    },

    async verify(ctx, id) {
      const row = find(ctx, id);
      const { problems } = await checkBackupFolder(row.path);
      if (problems.length === 0) {
        const database = verifyDatabaseFile(path.join(row.path, DB_FILE), core.dbKey);
        if (!database.ok) {
          problems.push('a cópia do banco não passou na verificação de integridade');
        }
      }
      const ok = problems.length === 0;
      let verifiedAt = row.verifiedAt;
      if (ok) {
        const now = ctx.now();
        verifiedAt = now;
        core.mutate(
          ctx,
          {
            action: 'custom',
            entityType: 'backup',
            entityId: id,
            summary: 'Backup verificado',
            snapshot: () => null,
          },
          () => {
            db.update(backups)
              .set({ verifiedAt: now, ...touch(now) })
              .where(and(scoped(backups, ctx.userId), eq(backups.id, id)))
              .run();
          },
        );
      }
      return { id, ok, problems, verifiedAt };
    },

    async prune(ctx, keep) {
      const limit = keep ?? readSettings(db, ctx.userId).backup.keep;
      const excess = db
        .select()
        .from(backups)
        .where(and(scoped(backups, ctx.userId), eq(backups.kind, 'auto')))
        .orderBy(desc(backups.createdAt), desc(backups.id))
        .all()
        .slice(Math.max(0, limit));

      // Raiz atual e a padrão (dentro da pasta de dados, onde ficam os de antes da troca).
      const configured = readSettings(db, ctx.userId).backup.dir;
      const defaultRoot = path.join(core.dataDir, BACKUPS_DIR);
      const roots = configured === null ? [defaultRoot] : [configured, defaultRoot];
      for (const row of excess) {
        const refusal = await backupRemovalRefusal(row.path, roots);
        if (refusal === null) {
          await rm(row.path, { recursive: true, force: true });
        } else if (refusal !== 'missing') {
          // A linha sai da lista; a pasta fica. O log não leva o caminho.
          core.logger.warn('Backup antigo não apagado: a pasta não passou na conferência.', {
            backupId: row.id,
            reason: refusal,
            requestId: ctx.requestId,
          });
        }
        core.mutate(
          ctx,
          {
            action: 'custom',
            entityType: 'backup',
            entityId: row.id,
            summary: 'Backup antigo removido',
            snapshot: () => null,
          },
          () => {
            db.update(backups)
              .set(softDelete(ctx.now()))
              .where(and(scoped(backups, ctx.userId), eq(backups.id, row.id)))
              .run();
          },
        );
      }
      return { removed: excess.length };
    },
  };
}
