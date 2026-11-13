import { and, desc, eq, isNull } from 'drizzle-orm';
import type { Notification, NotificationListQuery, NotificationPage } from '@cupula/contracts';
import { notifications, scoped, touch } from '@cupula/db';
import type { Notification as NotificationRow } from '@cupula/db';
import { afterCursor, toPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';

function toNotification(row: NotificationRow): Notification {
  return {
    id: row.id,
    reminderId: row.reminderId,
    title: row.title,
    body: row.body,
    link: row.link,
    readAt: row.readAt,
    createdAt: row.createdAt,
  };
}

export interface NotificationsService {
  list(ctx: Ctx, query: NotificationListQuery): NotificationPage;
  /** Idempotente: marcar de novo mantém a data da primeira leitura. */
  markRead(ctx: Ctx, id: string): Notification;
}

export function createNotificationsService(core: Core): NotificationsService {
  const { db } = core;

  function find(ctx: Ctx, id: string): NotificationRow {
    const row = db
      .select()
      .from(notifications)
      .where(and(scoped(notifications, ctx.userId), eq(notifications.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Notificação não encontrada.');
    }
    return row;
  }

  return {
    list(ctx, query) {
      const rows = db
        .select()
        .from(notifications)
        .where(
          and(
            scoped(notifications, ctx.userId),
            query.unreadOnly ? isNull(notifications.readAt) : undefined,
            afterCursor(notifications, query.cursor),
          ),
        )
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .limit(query.limit + 1)
        .all();
      return toPage(rows, query.limit, toNotification);
    },

    markRead(ctx, id) {
      const row = find(ctx, id);
      if (row.readAt !== null) {
        return toNotification(row);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'notification',
          entityId: id,
          summary: 'Notificação lida',
        },
        () => {
          const now = ctx.now();
          db.update(notifications)
            .set({ readAt: now, ...touch(now) })
            .where(and(scoped(notifications, ctx.userId), eq(notifications.id, id)))
            .run();
          return toNotification(find(ctx, id));
        },
      );
    },
  };
}
