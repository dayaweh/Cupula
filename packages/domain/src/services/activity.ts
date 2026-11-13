import { and, desc, eq } from 'drizzle-orm';
import type { ActivityEntry, ActivityListQuery, ActivityPage } from '@cupula/contracts';
import { activityLog, scoped, touch } from '@cupula/db';
import type { ActivityAction, ActivityLogEntry } from '@cupula/db';
import { afterCursor, toPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, isUniqueViolation, NotFoundError, ValidationError } from '../errors.ts';
import type { EntityRegistry } from '../registry.ts';

const UNDO_SUMMARY: Record<Exclude<ActivityAction, 'custom'>, string> = {
  create: 'Criação desfeita',
  update: 'Alteração desfeita',
  delete: 'Exclusão desfeita',
  restore: 'Restauração desfeita',
};

function isUndoable(registry: EntityRegistry, row: ActivityLogEntry): boolean {
  return (
    row.action !== 'custom' &&
    row.undoneAt === null &&
    registry.find(row.entityType)?.undoable === true
  );
}

export interface ActivityService {
  list(ctx: Ctx, query: ActivityListQuery): ActivityPage;
  /** Desfaz a entrada e devolve a nova entrada criada (com `undoOfId`). */
  undo(ctx: Ctx, activityId: string): ActivityEntry;
}

export function createActivityService(core: Core): ActivityService {
  const { db, registry } = core;

  function toEntry(row: ActivityLogEntry): ActivityEntry {
    return {
      id: row.id,
      actorType: row.actorType,
      actorId: row.actorId,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      summary: row.summary,
      before: row.beforeJson,
      after: row.afterJson,
      requestId: row.requestId,
      undoneAt: row.undoneAt,
      undoOfId: row.undoOfId,
      undoable: isUndoable(registry, row),
      createdAt: row.createdAt,
    };
  }

  return {
    list(ctx, query) {
      const rows = db
        .select()
        .from(activityLog)
        .where(
          and(
            scoped(activityLog, ctx.userId),
            query.entityType === undefined
              ? undefined
              : eq(activityLog.entityType, query.entityType),
            query.entityId === undefined ? undefined : eq(activityLog.entityId, query.entityId),
            afterCursor(activityLog, query.cursor),
          ),
        )
        .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
        .limit(query.limit + 1)
        .all();
      return toPage(rows, query.limit, toEntry);
    },

    undo(ctx, activityId) {
      return core.transaction(() => {
        const entry = db
          .select()
          .from(activityLog)
          .where(and(scoped(activityLog, ctx.userId), eq(activityLog.id, activityId)))
          .get();
        if (entry === undefined) {
          throw new NotFoundError('Entrada do histórico não encontrada.');
        }
        if (entry.undoneAt !== null) {
          throw new ConflictError('Esta ação já foi desfeita.');
        }
        const definition = registry.find(entry.entityType);
        if (entry.action === 'custom' || definition?.undoable !== true) {
          throw new ValidationError('Esta ação não pode ser desfeita.');
        }

        const { action } = entry;
        const { entityType, entityId } = entry;
        const current = registry.snapshot(db, definition, ctx.userId, entityId);
        if (current === null) {
          throw new ConflictError('O registro não existe mais.');
        }
        const isDeleted = current.deletedAt !== null;
        const now = ctx.now();

        const undoAction: ActivityAction =
          action === 'create' || action === 'restore'
            ? 'delete'
            : action === 'delete'
              ? 'restore'
              : 'update';

        try {
          core.mutate(
            ctx,
            {
              action: undoAction,
              entityType,
              entityId,
              summary: UNDO_SUMMARY[action],
              undoOfId: entry.id,
            },
            () => {
              if (undoAction === 'delete') {
                if (isDeleted) {
                  throw new ConflictError('O registro já está excluído.');
                }
                registry.setDeleted(db, definition, ctx.userId, entityId, now, now);
              } else if (undoAction === 'restore') {
                if (!isDeleted) {
                  throw new ConflictError('O registro já está ativo.');
                }
                registry.setDeleted(db, definition, ctx.userId, entityId, null, now);
              } else {
                if (isDeleted || entry.beforeJson === null) {
                  throw new ConflictError('O registro foi excluído e não pode voltar ao que era.');
                }
                // `deletedAt` fica como está: desfazer uma alteração não exclui nem restaura.
                const fields = Object.fromEntries(
                  Object.entries(entry.beforeJson).filter(([key]) => key !== 'deletedAt'),
                );
                registry.applySnapshot(db, definition, ctx.userId, entityId, fields, now);
              }
            },
          );
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new ConflictError('Não dá para desfazer: já existe outro registro igual.');
          }
          throw error;
        }

        db.update(activityLog)
          .set({ undoneAt: now, ...touch(now) })
          .where(and(scoped(activityLog, ctx.userId), eq(activityLog.id, entry.id)))
          .run();

        const created = db
          .select()
          .from(activityLog)
          .where(and(scoped(activityLog, ctx.userId), eq(activityLog.undoOfId, entry.id)))
          .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
          .get();
        if (created === undefined) {
          throw new Error('A entrada do desfazer não foi gravada.');
        }
        return toEntry(created);
      });
    },
  };
}
