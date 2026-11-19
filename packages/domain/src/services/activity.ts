import { and, desc, eq } from 'drizzle-orm';
import type { ActivityEntry, ActivityListQuery, ActivityPage } from '@cupula/contracts';
import { activityLog, scoped, touch } from '@cupula/db';
import type { ActivityAction, ActivityLogEntry, JsonObject } from '@cupula/db';
import { afterCursor, toPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { assertUndoDestination, UNDO_STALE_MESSAGE } from '../entities.ts';
import { ConflictError, isUniqueViolation, NotFoundError, ValidationError } from '../errors.ts';
import { redactActivityRow, sameSnapshot } from '../registry.ts';
import type { EntityRegistry } from '../registry.ts';

const UNDO_SUMMARY: Record<Exclude<ActivityAction, 'custom'>, string> = {
  create: 'Criação desfeita',
  update: 'Alteração desfeita',
  delete: 'Exclusão desfeita',
  restore: 'Restauração desfeita',
};

function typeAcceptsUndo(registry: EntityRegistry, entityType: string): boolean {
  return (
    registry.find(entityType)?.undoable === true ||
    registry.findUndoHandler(entityType) !== undefined
  );
}

function isUndoable(registry: EntityRegistry, row: ActivityLogEntry): boolean {
  return (
    row.undoable &&
    row.action !== 'custom' &&
    row.undoneAt === null &&
    typeAcceptsUndo(registry, row.entityType)
  );
}

export interface ActivityService {
  list(ctx: Ctx, query: ActivityListQuery): ActivityPage;
  /** Desfaz a entrada e devolve a nova entrada criada (com `undoOfId`). */
  undo(ctx: Ctx, activityId: string): ActivityEntry;
}

export function createActivityService(core: Core): ActivityService {
  const { db, registry } = core;

  /**
   * Retrato para a API sem as colunas de conteúdo. Vale também para linhas gravadas antes da
   * correção de SEG-1-01: o histórico antigo de arquivo ou modelo não volta a aparecer em
   * claro na tela (a exportação aplica a mesma limpeza em `exporter.ts`).
   */
  function publicSnapshot(entityType: string, value: JsonObject | null): JsonObject | null {
    if (value === null) {
      return null;
    }
    const definition = registry.find(entityType);
    return definition === undefined ? value : redactActivityRow(definition, value);
  }

  function toEntry(row: ActivityLogEntry): ActivityEntry {
    return {
      id: row.id,
      actorType: row.actorType,
      actorId: row.actorId,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      summary: row.summary,
      before: publicSnapshot(row.entityType, row.beforeJson),
      after: publicSnapshot(row.entityType, row.afterJson),
      requestId: row.requestId,
      undoneAt: row.undoneAt,
      undoOfId: row.undoOfId,
      undoable: isUndoable(registry, row),
      createdAt: row.createdAt,
    };
  }

  /** Marca a entrada como desfeita e devolve a entrada nova que o desfazer gravou. */
  function finish(ctx: Ctx, entryId: string, now: number): ActivityEntry {
    db.update(activityLog)
      .set({ undoneAt: now, ...touch(now) })
      .where(and(scoped(activityLog, ctx.userId), eq(activityLog.id, entryId)))
      .run();

    const created = db
      .select()
      .from(activityLog)
      .where(and(scoped(activityLog, ctx.userId), eq(activityLog.undoOfId, entryId)))
      .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
      .get();
    if (created === undefined) {
      throw new Error('A entrada do desfazer não foi gravada.');
    }
    return toEntry(created);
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
        if (!entry.undoable || entry.action === 'custom') {
          throw new ValidationError('Esta ação não pode ser desfeita.');
        }
        const { action } = entry;
        const { entityType, entityId } = entry;
        const now = ctx.now();

        // Tipo sem tabela (ordem das áreas): o manipulador sabe retratar e restaurar.
        const handler = registry.findUndoHandler(entityType);
        if (handler !== undefined) {
          const current = handler.snapshot(db, ctx.userId, entityId);
          if (
            current === null ||
            entry.afterJson === null ||
            entry.beforeJson === null ||
            !sameSnapshot(current, entry.afterJson)
          ) {
            throw new ConflictError(UNDO_STALE_MESSAGE);
          }
          const before = entry.beforeJson;
          assertUndoDestination(db, ctx.userId, entityType, entityId, before);
          core.mutate(
            ctx,
            {
              action: 'update',
              entityType,
              entityId,
              summary: UNDO_SUMMARY.update,
              undoOfId: entry.id,
              snapshot: () => handler.snapshot(db, ctx.userId, entityId),
            },
            () => {
              handler.restore(db, ctx.userId, entityId, before, now);
              // O `mutate` não sincroniza com retrato explícito; o manipulador diz o que
              // mais voltou ao índice (subtarefas, exceções, série nova excluída).
              handler.resync?.(db, ctx.userId, entityId, before, core);
            },
          );
          return finish(ctx, entry.id, now);
        }

        const definition = registry.find(entityType);
        if (definition?.undoable !== true) {
          throw new ValidationError('Esta ação não pode ser desfeita.');
        }
        const current = registry.snapshot(db, definition, ctx.userId, entityId);
        if (current === null) {
          throw new ConflictError('O registro não existe mais.');
        }
        // Só desfaz se o registro ainda está como esta entrada o deixou: aplicar o `before`
        // por cima de uma alteração mais nova a apagaria sem aviso (REV-0-01).
        if (entry.afterJson === null || !sameSnapshot(current, entry.afterJson)) {
          throw new ConflictError(UNDO_STALE_MESSAGE);
        }
        assertUndoDestination(
          db,
          ctx.userId,
          entityType,
          entityId,
          entry.beforeJson ?? entry.afterJson,
        );
        const isDeleted = current.deletedAt !== null;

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
                // A própria entrada `update` pode ter excluído a linha logicamente — é o
                // caso do incremento que zera o dia (REV-4-04): o `after` traz `deletedAt`
                // preenchido. Aí o desfazer devolve o retrato anterior inteiro, inclusive o
                // `deletedAt` nulo, restaurando o valor de antes. Uma exclusão feita por
                // outra entrada continua sendo conflito (REV-0-01).
                const deletedByEntry =
                  entry.afterJson !== null && entry.afterJson['deletedAt'] !== null;
                if (isDeleted && !deletedByEntry) {
                  throw new ConflictError('O registro foi excluído e não pode voltar ao que era.');
                }
                if (entry.beforeJson === null) {
                  throw new ConflictError('O registro foi excluído e não pode voltar ao que era.');
                }
                // `deletedAt` fica como está ao desfazer uma alteração comum: desfazer não
                // exclui nem restaura. Quando a entrada excluiu, ele volta ao valor anterior.
                const fields = Object.fromEntries(
                  Object.entries(entry.beforeJson).filter(
                    ([key]) => deletedByEntry || key !== 'deletedAt',
                  ),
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
        return finish(ctx, entry.id, now);
      });
    },
  };
}
