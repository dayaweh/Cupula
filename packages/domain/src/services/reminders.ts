import { and, asc, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import { isReminderStatus } from '@cupula/contracts';
import type {
  Reminder,
  ReminderCreateInput,
  ReminderList,
  ReminderListQuery,
  ReminderUpdateInput,
} from '@cupula/contracts';
import { newId, notifications, reminders, scoped, softDelete, touch } from '@cupula/db';
import {
  cupolaMembers,
  events,
  financeAccounts,
  financeRecurrences,
  habits,
  projectMilestones,
  projects,
  routines,
  tasks,
} from '@cupula/db';
import type { CupulaDatabase, Reminder as ReminderRow } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { defaultRecurrenceLimits, nextAfter, parseAndCanonicalize } from '../recurrence.ts';
import type { SeriesInput } from '../recurrence.ts';
import { userTimeZone } from './settings.ts';

/** Duração fictícia da série de um lembrete: `nextAfter` só usa o início da ocorrência. */
const MINUTE_MS = 60_000;

/**
 * Tipos de item da agenda que geram lembrete por ocorrência (2.11 e fase 4, 2.9). `habit`
 * entrou na fase 4: o lembrete do hábito é o aviso do horário dele naquele dia. `finance`
 * entrou na fase 5 (I2): o aviso do vencimento aponta para a recorrência ou para o cartão da
 * fatura, e o `entity_id` diz qual dos dois é. `project` e `project_milestone` entraram na
 * fase 6 (I5): prazo final e marco apontam para o projeto (2.9).
 */
export type ReminderItemType =
  'event' | 'task' | 'routine' | 'habit' | 'finance' | 'project' | 'project_milestone';

/**
 * Mapeador único de lembrete para o contrato (REV-2-19): a lista de lembretes e o painel
 * "itens desta nota" (`pages.ts`) usam este.
 */
export function toReminder(row: ReminderRow): Reminder {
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
    occurrenceAt: row.occurrenceAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Dia local da ocorrência (ou do vencimento) no fuso do usuário, `AAAA-MM-DD`. */
function occurrenceDay(row: ReminderRow, timeZone: string): string {
  return formatDay(row.occurrenceAt ?? row.dueAt, timeZone);
}

/**
 * O item da agenda que gerou a linha ainda existe? Item apagado não pode avisar: a linha
 * pendente é descartada no disparo, mesmo quando o item saiu entre a geração e o vencimento.
 */
function itemIsLive(
  db: CupulaDatabase,
  userId: string,
  entityType: string,
  entityId: string,
): boolean {
  switch (entityType) {
    case 'event': {
      return (
        db
          .select({ id: events.id })
          .from(events)
          .where(and(eq(events.userId, userId), eq(events.id, entityId), isNull(events.deletedAt)))
          .get() !== undefined
      );
    }
    case 'task': {
      return (
        db
          .select({ id: tasks.id })
          .from(tasks)
          .where(and(eq(tasks.userId, userId), eq(tasks.id, entityId), isNull(tasks.deletedAt)))
          .get() !== undefined
      );
    }
    case 'routine': {
      return (
        db
          .select({ id: routines.id })
          .from(routines)
          .where(
            and(eq(routines.userId, userId), eq(routines.id, entityId), isNull(routines.deletedAt)),
          )
          .get() !== undefined
      );
    }
    case 'habit': {
      // Hábito arquivado não avisa mais: arquivar é "sai da rotina", e o histórico fica.
      const row = db
        .select({ archivedAt: habits.archivedAt })
        .from(habits)
        .where(and(eq(habits.userId, userId), eq(habits.id, entityId), isNull(habits.deletedAt)))
        .get();
      return row !== undefined && row.archivedAt === null;
    }
    case 'finance': {
      // O id é de recorrência (aviso do vencimento) ou de cartão (aviso da fatura). Em
      // qualquer um dos dois, apagado ou arquivado não avisa (fase 5, I2).
      const recurrence = db
        .select({ id: financeRecurrences.id })
        .from(financeRecurrences)
        .where(
          and(
            eq(financeRecurrences.userId, userId),
            eq(financeRecurrences.id, entityId),
            isNull(financeRecurrences.deletedAt),
          ),
        )
        .get();
      if (recurrence !== undefined) {
        return true;
      }
      const account = db
        .select({ archivedAt: financeAccounts.archivedAt })
        .from(financeAccounts)
        .where(
          and(
            eq(financeAccounts.userId, userId),
            eq(financeAccounts.id, entityId),
            isNull(financeAccounts.deletedAt),
          ),
        )
        .get();
      return account !== undefined && account.archivedAt === null;
    }
    case 'project': {
      // O aviso do prazo só vale enquanto o projeto está vivo, aberto e a pessoa continua
      // membro da cúpula (fase 6, I5 e 6.2). O projeto é do criador, não do dono do lembrete.
      const row = db
        .select({ closedAt: projects.closedAt })
        .from(projects)
        .innerJoin(
          cupolaMembers,
          and(
            eq(cupolaMembers.cupolaId, projects.cupolaId),
            eq(cupolaMembers.userId, userId),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .where(and(eq(projects.id, entityId), isNull(projects.deletedAt)))
        .get();
      return row !== undefined && row.closedAt === null;
    }
    case 'project_milestone': {
      // O aviso do marco morre com o marco ou com o projeto; concluído/cancelado não avisa.
      const row = db
        .select({ closedAt: projects.closedAt })
        .from(projectMilestones)
        .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
        .innerJoin(
          cupolaMembers,
          and(
            eq(cupolaMembers.cupolaId, projects.cupolaId),
            eq(cupolaMembers.userId, userId),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .where(
          and(
            eq(projectMilestones.id, entityId),
            isNull(projectMilestones.deletedAt),
            isNull(projects.deletedAt),
          ),
        )
        .get();
      return row !== undefined && row.closedAt === null;
    }
    default:
      return true;
  }
}

/**
 * Tela que já existe para o lembrete avulso (QA-2-08): o cartão de lembretes da Tela Inicial,
 * onde ele pode ser concluído ou excluído. O id vai na query para a tela achar o item; a rota
 * é a mesma que a paleta de comandos usa para lembrete (2.14).
 */
export function standaloneReminderLink(reminderId: string): string {
  return `/?lembrete=${encodeURIComponent(reminderId)}`;
}

/**
 * Link da notificação, montado **pelo servidor** a partir de ids e datas (contrato da fase 2,
 * seção 2.14): nunca leva texto do usuário no caminho. Os destinos são os mesmos da paleta de
 * comandos (5.7). Lembrete preso a bloco abre a nota no bloco (fase 1, 2.11); lembrete avulso
 * abre a lista de lembretes; lembrete preso a outra entidade sem tela própria fica sem link,
 * como na fase 0.
 */
function notificationLink(
  db: CupulaDatabase,
  userId: string,
  row: ReminderRow,
  timeZone: string,
): string | null {
  if (row.entityType === null) {
    return standaloneReminderLink(row.id);
  }
  if (row.entityId === null) {
    return null;
  }
  const id = encodeURIComponent(row.entityId);
  switch (row.entityType) {
    case 'page': {
      if (row.blockId === null) {
        return null;
      }
      return `/anotacoes/${id}#b-${encodeURIComponent(row.blockId)}`;
    }
    case 'event':
      return `/calendario?evento=${id}&data=${occurrenceDay(row, timeZone)}`;
    case 'task':
      return `/calendario/tarefas?tarefa=${id}`;
    case 'routine':
      return `/calendario/rotinas?rotina=${id}&dia=${occurrenceDay(row, timeZone)}`;
    case 'habit':
      return `/metas/habitos/${id}`;
    case 'finance': {
      // Recorrência abre a lista de recorrências; o cartão abre o extrato da fatura. O id é
      // de um dos dois e o banco diz qual (fase 5, I1 e I2).
      const recurrence = db
        .select({ id: financeRecurrences.id })
        .from(financeRecurrences)
        .where(and(eq(financeRecurrences.userId, userId), eq(financeRecurrences.id, id)))
        .get();
      if (recurrence !== undefined) {
        return `/financas/recorrencias?recorrencia=${id}`;
      }
      return `/financas/contas/${id}`;
    }
    case 'project':
      // O prazo e o marco abrem o detalhe do projeto (fase 6, 2.7 e I5).
      return `/projetos/${id}`;
    case 'project_milestone': {
      // O id do lembrete é o do marco; o destino é o projeto dele, com o membro conferido
      // pela cúpula (6.2).
      const row = db
        .select({ projectId: projectMilestones.projectId })
        .from(projectMilestones)
        .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
        .innerJoin(
          cupolaMembers,
          and(
            eq(cupolaMembers.cupolaId, projects.cupolaId),
            eq(cupolaMembers.userId, userId),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .where(eq(projectMilestones.id, id))
        .get();
      return row === undefined ? null : `/projetos/${encodeURIComponent(row.projectId)}`;
    }
    default:
      return null;
  }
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
  /**
   * Cria a linha de **uma ocorrência** de evento, tarefa ou rotina (2.11). Idempotente pelo
   * índice único parcial; devolve `null` quando a linha já existe.
   */
  createForOccurrence(ctx: Ctx, input: ReminderOccurrenceInput): Reminder | null;
  /**
   * Apaga logicamente as pendentes **futuras** de um item (2.11). O item deve chamar isto ao
   * ser editado ou apagado; o job do horizonte recria o que continuar valendo.
   */
  clearPendingForItem(ctx: Ctx, entityType: ReminderItemType, entityId: string): number;
  /**
   * Apaga logicamente as pendentes de um item para **todos** os usuários, na transação da
   * escrita que o invalidou. O item lido só pelo ator deixaria o aviso dos outros membros
   * para sempre (SEG-6-06).
   */
  clearPendingForItemEverywhere(entityType: ReminderItemType, entityId: string): number;
  /** Como `clearPendingForItemEverywhere`, restrito às pendentes de um usuário. */
  clearPendingForUserItem(userId: string, entityType: ReminderItemType, entityId: string): number;
  /** Apaga logicamente uma pendente pelo id, sem desfazer (uso do job do horizonte). */
  discardPending(ctx: Ctx, id: string): void;
}

/** Linha de lembrete de uma ocorrência de item da agenda (2.11). */
export interface ReminderOccurrenceInput {
  readonly title: string;
  readonly dueAt: number;
  readonly occurrenceAt: number;
  readonly entityType: ReminderItemType;
  readonly entityId: string;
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

  /** Exclusão lógica de uma pendente gerada pelo horizonte (estado derivado, 2.11). */
  function discard(ctx: Ctx, id: string): void {
    core.mutate(
      ctx,
      {
        action: 'delete',
        entityType: 'reminder',
        entityId: id,
        summary: 'Lembrete da ocorrência removido',
        undoable: false,
      },
      () => {
        const row = find(ctx, id);
        if (row.status !== 'pending' || row.occurrenceAt === null) {
          return;
        }
        db.update(reminders)
          .set(softDelete(ctx.now()))
          .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
          .run();
      },
    );
  }

  /**
   * Exclusão lógica das pendentes de um item, de todos os usuários ou só de um. Não entra no
   * histórico: é estado derivado do horizonte, e a limpeza alcança a linha de outro membro,
   * que não tem `ctx` nesta transação (SEG-6-06). Item apagado ou fechado não dispara, então
   * a pendência já vencida também sai.
   */
  function discardPendingOfItem(
    entityType: ReminderItemType,
    entityId: string,
    userId?: string,
  ): number {
    const where = and(
      eq(reminders.entityType, entityType),
      eq(reminders.entityId, entityId),
      eq(reminders.status, 'pending'),
      isNull(reminders.deletedAt),
      userId === undefined ? undefined : eq(reminders.userId, userId),
    );
    const rows = db.select({ id: reminders.id }).from(reminders).where(where).all();
    if (rows.length === 0) {
      return 0;
    }
    db.update(reminders).set(softDelete(core.now())).where(where).run();
    return rows.length;
  }

  return {
    list(ctx, query) {
      if (query.entityType !== undefined) {
        registry.get(query.entityType);
      }
      const statuses = query.status?.split(',').filter(isReminderStatus);
      // `source` (5.5) é um filtro derivado de `entity_type`: `standalone` é o avulso. A
      // fonte `project` cobre o prazo (`project`) e o marco (`project_milestone`) da fase 6.
      const sourceCondition =
        query.source === undefined
          ? undefined
          : query.source === 'standalone'
            ? isNull(reminders.entityType)
            : query.source === 'project'
              ? inArray(reminders.entityType, ['project', 'project_milestone'])
              : eq(reminders.entityType, query.source);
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
            sourceCondition,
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
      // Lembrete avulso com regra guarda o início da série em `occurrence_at`: é o `dtstart`
      // com que `COUNT`/`UNTIL` são contados a cada disparo (2.12). A regra é canonicalizada
      // na escrita (6.1), como em evento e tarefa: a leitura nunca interpreta texto do usuário.
      const rrule =
        input.rrule === undefined || input.rrule === null
          ? null
          : parseAndCanonicalize(input.rrule, defaultRecurrenceLimits(now));
      const occurrenceAt = rrule === null ? null : input.dueAt;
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
              occurrenceAt,
              rrule,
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
          const dueAt = input.dueAt ?? row.dueAt;
          // Regra nova também passa pela forma canônica (6.1); `null` desliga a repetição.
          const rrule =
            input.rrule === undefined
              ? row.rrule
              : input.rrule === null
                ? null
                : parseAndCanonicalize(input.rrule, defaultRecurrenceLimits(ctx.now()));
          // Remarcar um avulso recorrente recomeça a série na data nova; avulso sem regra e
          // lembrete de item mantêm o `occurrence_at` que já tinham.
          const occurrenceAt =
            rrule === null
              ? row.occurrenceAt
              : input.dueAt !== undefined || input.rrule !== undefined
                ? dueAt
                : row.occurrenceAt;
          db.update(reminders)
            .set({
              title: input.title ?? row.title,
              dueAt,
              occurrenceAt,
              rrule,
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
      const timeZone = userTimeZone(db, ctx.userId);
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
            // Item apagado entre a geração e o vencimento não avisa: a pendente sai.
            if (
              row.entityType !== null &&
              row.occurrenceAt !== null &&
              row.entityId !== null &&
              !itemIsLive(db, ctx.userId, row.entityType, row.entityId)
            ) {
              db.update(reminders)
                .set(softDelete(now))
                .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
                .run();
              return;
            }
            // Lembrete avulso com `rrule` anda para a próxima ocorrência (2.12). A série
            // começa no `occurrence_at` guardado na criação/edição, para `COUNT` continuar
            // contando do começo mesmo depois de vários disparos.
            let nextAt: number | null = null;
            if (row.rrule !== null) {
              try {
                const anchor = row.occurrenceAt ?? row.dueAt;
                const series: SeriesInput = {
                  startAt: anchor,
                  endAt: anchor + MINUTE_MS,
                  allDay: false,
                  timeZone,
                  rrule: row.rrule,
                };
                nextAt = nextAfter(series, now, defaultRecurrenceLimits(now))?.startAt ?? null;
              } catch {
                // Dado antigo gravado sem validação (fase 0) não derruba o laço: o lembrete
                // vira `fired` e a rodada continua. O log não leva o texto da regra (S10).
                core.logger.warn(
                  'Lembrete com regra de repetição inválida; marcado como disparado.',
                  { requestId: ctx.requestId },
                );
                nextAt = null;
              }
            }
            db.insert(notifications)
              .values({
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                reminderId: id,
                title: row.title,
                link: notificationLink(db, ctx.userId, row, timeZone),
              })
              .run();
            db.update(reminders)
              .set(
                nextAt === null
                  ? { status: 'fired', snoozedUntil: null, ...touch(now) }
                  : { status: 'pending', dueAt: nextAt, snoozedUntil: null, ...touch(now) },
              )
              .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
              .run();
            fired += 1;
          },
        );
      }
      return { fired };
    },

    createForOccurrence(ctx, input) {
      const existing = db
        .select({ id: reminders.id })
        .from(reminders)
        .where(
          and(
            scoped(reminders, ctx.userId),
            eq(reminders.entityType, input.entityType),
            eq(reminders.entityId, input.entityId),
            eq(reminders.occurrenceAt, input.occurrenceAt),
            eq(reminders.dueAt, input.dueAt),
          ),
        )
        .get();
      if (existing !== undefined) {
        return null;
      }
      const id = newId();
      const now = ctx.now();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'reminder',
          entityId: id,
          summary: 'Lembrete da ocorrência gerado',
          // Estado derivado do item: o job recria no próximo ciclo, não há o que desfazer
          // (2.9 e 2.11).
          undoable: false,
        },
        () => {
          db.insert(reminders)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              title: input.title,
              dueAt: input.dueAt,
              occurrenceAt: input.occurrenceAt,
              rrule: null,
              entityType: input.entityType,
              entityId: input.entityId,
              blockId: null,
              status: 'pending',
            })
            .run();
          return toReminder(find(ctx, id));
        },
      );
    },

    clearPendingForItem(ctx, entityType, entityId) {
      const now = ctx.now();
      const rows = db
        .select({ id: reminders.id })
        .from(reminders)
        .where(
          and(
            scoped(reminders, ctx.userId),
            eq(reminders.entityType, entityType),
            eq(reminders.entityId, entityId),
            eq(reminders.status, 'pending'),
            gt(reminders.occurrenceAt, now),
          ),
        )
        .all();
      for (const row of rows) {
        discard(ctx, row.id);
      }
      return rows.length;
    },

    clearPendingForItemEverywhere(entityType, entityId) {
      return discardPendingOfItem(entityType, entityId);
    },

    clearPendingForUserItem(userId, entityType, entityId) {
      return discardPendingOfItem(entityType, entityId, userId);
    },

    discardPending(ctx, id) {
      discard(ctx, id);
    },
  };
}
