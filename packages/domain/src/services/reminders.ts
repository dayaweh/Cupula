import { and, asc, eq, inArray, isNull, lte, or } from 'drizzle-orm';
import { isReminderStatus } from '@cupula/contracts';
import type {
  Reminder,
  ReminderCreateInput,
  ReminderList,
  ReminderListQuery,
  ReminderUpdateInput,
} from '@cupula/contracts';
import { newId, notifications, reminders, scoped, softDelete, touch } from '@cupula/db';
import type { Reminder as ReminderRow } from '@cupula/db';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';

function toReminder(row: ReminderRow): Reminder {
  return {
    id: row.id,
    title: row.title,
    dueAt: row.dueAt,
    rrule: row.rrule,
    status: row.status,
    snoozedUntil: row.snoozedUntil,
    entityType: row.entityType,
    entityId: row.entityId,
    blockId: row.blockId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Link da notificação de um lembrete preso a bloco (contrato da fase 1, seção 2.11). Montado
 * pelo servidor a partir do id da página e do `blockId`, nunca de texto do usuário. Sem bloco,
 * a notificação fica sem link, como na fase 0.
 */
function notificationLink(row: ReminderRow): string | null {
  if (row.blockId === null || row.entityType !== 'page' || row.entityId === null) {
    return null;
  }
  return `/anotacoes/${encodeURIComponent(row.entityId)}#b-${encodeURIComponent(row.blockId)}`;
}

/** `blockId` só faz sentido em lembrete de página, e a página precisa estar junto. */
function assertBlockTarget(
  entityType: string | null,
  entityId: string | null,
  blockId: string | null,
): void {
  if (blockId !== null && (entityType !== 'page' || entityId === null)) {
    throw new ValidationError('Lembrete de bloco precisa apontar para uma página.');
  }
}

export interface RemindersService {
  list(ctx: Ctx, query: ReminderListQuery): ReminderList;
  create(ctx: Ctx, input: ReminderCreateInput): Reminder;
  update(ctx: Ctx, id: string, input: ReminderUpdateInput): Reminder;
  delete(ctx: Ctx, id: string): void;
  /** Transforma os lembretes vencidos do usuário em notificações, uma vez cada. */
  fireDue(ctx: Ctx): { fired: number };
}

export function createRemindersService(core: Core): RemindersService {
  const { db, registry } = core;

  function find(ctx: Ctx, id: string): ReminderRow {
    const row = db
      .select()
      .from(reminders)
      .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Lembrete não encontrado.');
    }
    return row;
  }

  return {
    list(ctx, query) {
      if (query.entityType !== undefined) {
        registry.get(query.entityType);
      }
      const statuses = query.status?.split(',').filter(isReminderStatus);
      const rows = db
        .select()
        .from(reminders)
        .where(
          and(
            scoped(reminders, ctx.userId),
            statuses === undefined ? undefined : inArray(reminders.status, statuses),
            query.entityType === undefined ? undefined : eq(reminders.entityType, query.entityType),
            query.entityId === undefined ? undefined : eq(reminders.entityId, query.entityId),
            query.blockId === undefined ? undefined : eq(reminders.blockId, query.blockId),
            afterKeyCursor(reminders.dueAt, reminders.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(reminders.dueAt), asc(reminders.id))
        .limit(query.limit + 1)
        .all();
      return toKeyPage(rows, query.limit, (row) => row.dueAt, toReminder);
    },

    create(ctx, input) {
      const id = newId();
      const now = ctx.now();
      const entityType = input.entityType ?? null;
      const entityId = input.entityId ?? null;
      const blockId = input.blockId ?? null;
      assertBlockTarget(entityType, entityId, blockId);
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'reminder', entityId: id, summary: 'Lembrete criado' },
        () => {
          if (entityType !== null && entityId !== null) {
            registry.assertLinkable(db, ctx.userId, entityType, entityId);
          }
          db.insert(reminders)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              title: input.title,
              dueAt: input.dueAt,
              rrule: input.rrule ?? null,
              entityType,
              entityId,
              blockId,
            })
            .run();
          return toReminder(find(ctx, id));
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'reminder', entityId: id, summary: 'Lembrete alterado' },
        () => {
          const row = find(ctx, id);
          const rescheduled =
            input.dueAt !== undefined ||
            (input.snoozedUntil !== undefined && input.snoozedUntil !== null);
          // Adiar ou remarcar um lembrete já disparado o arma de novo.
          const status =
            input.status ?? (rescheduled && row.status === 'fired' ? 'pending' : row.status);
          db.update(reminders)
            .set({
              title: input.title ?? row.title,
              dueAt: input.dueAt ?? row.dueAt,
              rrule: input.rrule === undefined ? row.rrule : input.rrule,
              snoozedUntil:
                input.snoozedUntil === undefined ? row.snoozedUntil : input.snoozedUntil,
              status,
              ...touch(ctx.now()),
            })
            .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
            .run();
          return toReminder(find(ctx, id));
        },
      );
    },

    delete(ctx, id) {
      core.mutate(
        ctx,
        { action: 'delete', entityType: 'reminder', entityId: id, summary: 'Lembrete excluído' },
        () => {
          find(ctx, id);
          db.update(reminders)
            .set(softDelete(ctx.now()))
            .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
            .run();
        },
      );
    },

    fireDue(ctx) {
      const now = ctx.now();
      const due = db
        .select({ id: reminders.id })
        .from(reminders)
        .where(
          and(
            scoped(reminders, ctx.userId),
            eq(reminders.status, 'pending'),
            lte(reminders.dueAt, now),
            or(isNull(reminders.snoozedUntil), lte(reminders.snoozedUntil, now)),
          ),
        )
        .orderBy(asc(reminders.dueAt))
        .all();

      let fired = 0;
      for (const { id } of due) {
        core.mutate(
          ctx,
          {
            action: 'update',
            entityType: 'reminder',
            entityId: id,
            summary: 'Lembrete disparado',
            // A notificação criada aqui não volta atrás: desfazer só armaria o lembrete de
            // novo e geraria uma segunda notificação (REV-0-05).
            undoable: false,
          },
          () => {
            const row = find(ctx, id);
            // Conferido de novo dentro da transação: é isso que garante "uma vez só".
            if (row.status !== 'pending') {
              return;
            }
            db.update(reminders)
              .set({ status: 'fired', ...touch(now) })
              .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
              .run();
            db.insert(notifications)
              .values({
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                reminderId: id,
                title: row.title,
                link: notificationLink(row),
              })
              .run();
            fired += 1;
          },
        );
      }
      return { fired };
    },
  };
}
