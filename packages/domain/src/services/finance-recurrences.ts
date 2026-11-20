import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import {
  FINANCE_REMIND_DAYS_DEFAULT,
  LIMITS,
  MIN_START_DAY,
  MONEY_MAX_CENTS,
} from '@cupula/contracts';
import type {
  FinanceRecurrence,
  FinanceRecurrenceCreateInput,
  FinanceRecurrenceList,
  FinanceRecurrenceUpdateInput,
  FinanceSubscription,
  FinanceSubscriptions,
  FinanceTransactionKind,
  FinancePaymentMethod,
} from '@cupula/contracts';
import {
  financeAccounts,
  financeCategories,
  financeRecurrences,
  financeTransactions,
  newId,
  scoped,
  softDelete,
  taggings,
  tags,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  FinanceAccount as FinanceAccountRow,
  FinanceCategory as FinanceCategoryRow,
  FinanceRecurrence as FinanceRecurrenceRow,
} from '@cupula/db';
import { addDays, formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError, isUniqueViolation } from '../errors.ts';
import { nextOccurrence, occurrences, recurrenceCost } from '../finance/recurrences.ts';
import type { FinanceRecurrenceSeries } from '../finance/recurrences.ts';
import { assertBelowLimit } from '../registry.ts';
import { findLive } from './pages-tree.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceExpenseChange, FinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionBatchItem } from './finance-transactions.ts';
import { createRemindersService } from './reminders.ts';
import { createTagsService } from './tags.ts';
import { userTimeZone } from './settings.ts';

const MISSING_MESSAGE = 'Recorrência não encontrada.';
const CONFLICT_MESSAGE = 'A recorrência mudou em outra aba. Recarregue antes de salvar.';
const TOO_MANY_MESSAGE = `Você já tem ${String(LIMITS.financeRecurrences)} recorrências.`;
const ACCOUNT_MESSAGE = 'Conta não encontrada.';
const CATEGORY_MESSAGE = 'Categoria não encontrada.';
const AMOUNT_MESSAGE = 'Valor inválido para este tipo de lançamento.';
const DESCRIPTION_MESSAGE = `A descrição precisa ter de 1 a ${String(LIMITS.financeDescription)} caracteres.`;
const NOTE_MESSAGE = `A nota vai até ${String(LIMITS.financeNote)} caracteres.`;
const START_MESSAGE = `O início da recorrência não pode ser anterior a ${MIN_START_DAY}.`;
const END_MESSAGE = 'O fim da recorrência precisa ser no dia inicial ou depois.';
const SAME_ACCOUNT_MESSAGE = 'A conta de destino precisa ser diferente da conta de origem.';
const REMIND_MESSAGE = 'O aviso antecede o vencimento em 0 a 30 dias.';
const SKIP_MESSAGE = 'Este dia não é uma ocorrência da recorrência.';
const LIMIT_EXCEPTIONS_MESSAGE = 'A recorrência já tem o máximo de dias pulados.';
const LONG_PAUSE_MESSAGE =
  'A pausa foi longa demais para registrar os dias sem cobrança. Ajuste o início da recorrência.';
const SUBSCRIPTION_MESSAGE = 'Assinatura é uma recorrência de despesa.';
const NEXT_OCCURRENCES = 12;
const MAX_EXCEPTIONS = 500;
const MAX_REMIND_DAYS = 30;
export const FINANCE_MATERIALIZE_BUDGET = 500;
const AUTO_CLEAR_BATCH = 100;

export type FinanceRecurrenceKind = FinanceTransactionKind;

export type FinanceRecurrenceCreate = Omit<FinanceRecurrenceCreateInput, 'remindDaysBefore'> & {
  readonly remindDaysBefore?: number;
};

export interface FinanceMaterializeCursor {
  readonly recurrenceId: string;
  readonly occurrenceDay: string;
}

export interface FinanceMaterializeOptions {
  readonly after?: FinanceMaterializeCursor | null;
  readonly beforeCreate?: (recurrenceId: string, occurrenceDay: string) => void;
}

export interface FinanceMaterializeResult {
  readonly created: number;
  readonly cleared: number;
  readonly conflicts: number;
  readonly iterations: number;
  readonly nextCursor: FinanceMaterializeCursor | null;
  readonly more: boolean;
}

export interface FinanceRecurrencesOptions {
  readonly iterationBudget?: number;
  readonly beforeCreate?: (recurrenceId: string, occurrenceDay: string) => void;
  readonly onExpenseChanged?: (ctx: Ctx, change: FinanceExpenseChange) => void;
}

export interface FinanceRecurrencesService {
  list(ctx: Ctx): FinanceRecurrenceList;
  get(ctx: Ctx, id: string): FinanceRecurrence;
  create(ctx: Ctx, input: FinanceRecurrenceCreate): FinanceRecurrence;
  update(ctx: Ctx, id: string, input: FinanceRecurrenceUpdateInput): FinanceRecurrence;
  pause(ctx: Ctx, id: string): FinanceRecurrence;
  resume(ctx: Ctx, id: string): FinanceRecurrence;
  remove(ctx: Ctx, id: string): void;
  skip(ctx: Ctx, id: string, day: string): FinanceRecurrence;
  materializeDue(
    ctx: Ctx,
    today?: string,
    options?: FinanceMaterializeOptions,
  ): FinanceMaterializeResult;
  subscriptions(ctx: Ctx): FinanceSubscriptions;
}

function findRow(db: CupulaDatabase, userId: string, id: string): FinanceRecurrenceRow | undefined {
  return db
    .select()
    .from(financeRecurrences)
    .where(and(scoped(financeRecurrences, userId), eq(financeRecurrences.id, id)))
    .get();
}

function findRecurrence(db: CupulaDatabase, userId: string, id: string): FinanceRecurrenceRow {
  const row = findRow(db, userId, id);
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

function findAccount(db: CupulaDatabase, userId: string, id: string): FinanceAccountRow {
  const row = db
    .select()
    .from(financeAccounts)
    .where(and(scoped(financeAccounts, userId), eq(financeAccounts.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(ACCOUNT_MESSAGE);
  }
  return row;
}

function findCategory(db: CupulaDatabase, userId: string, id: string): FinanceCategoryRow {
  const row = db
    .select()
    .from(financeCategories)
    .where(and(scoped(financeCategories, userId), eq(financeCategories.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(CATEGORY_MESSAGE);
  }
  return row;
}

function seriesOf(row: FinanceRecurrenceRow, timeZone: string): FinanceRecurrenceSeries {
  return {
    rrule: row.rrule,
    startDay: row.startDay,
    endDay: row.endDay,
    exceptions: row.exceptions ?? [],
    pausedFrom: row.pausedAt === null ? null : formatDay(row.pausedAt, timeZone),
    timeZone,
  };
}

function tagIdsOf(
  db: CupulaDatabase,
  userId: string,
  ids: readonly string[],
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  if (ids.length === 0) {
    return result;
  }
  const rows = db
    .select({ entityId: taggings.entityId, tagId: taggings.tagId })
    .from(taggings)
    .innerJoin(tags, and(eq(tags.id, taggings.tagId), scoped(tags, userId)))
    .where(
      and(
        scoped(taggings, userId),
        eq(taggings.entityType, 'finance_recurrence'),
        inArray(taggings.entityId, [...ids]),
      ),
    )
    .orderBy(asc(taggings.tagId))
    .all();
  for (const row of rows) {
    const list = result.get(row.entityId) ?? [];
    list.push(row.tagId);
    result.set(row.entityId, list);
  }
  return result;
}

function tagIdsFor(db: CupulaDatabase, userId: string, id: string): string[] {
  return tagIdsOf(db, userId, [id]).get(id) ?? [];
}

function nextOccurrencesOf(row: FinanceRecurrenceRow, timeZone: string, today: string): string[] {
  const series = seriesOf(row, timeZone);
  const days: string[] = [];
  let after = addDays(today, -1);
  for (let index = 0; index < NEXT_OCCURRENCES; index += 1) {
    const next = nextOccurrence(series, after);
    if (next === null) {
      break;
    }
    days.push(next);
    after = next;
  }
  return days;
}

function toRecurrence(
  row: FinanceRecurrenceRow,
  tagIds: readonly string[],
  nextOccurrences: readonly string[],
): FinanceRecurrence {
  return {
    id: row.id,
    kind: row.kind,
    amountCents: row.amountCents,
    accountId: row.accountId,
    transferAccountId: row.transferAccountId,
    categoryId: row.categoryId,
    description: row.description,
    note: row.note,
    paymentMethod: row.paymentMethod,
    rrule: row.rrule,
    startDay: row.startDay,
    endDay: row.endDay,
    remindDaysBefore: row.remindDaysBefore,
    autoClear: row.autoClear,
    isSubscription: row.isSubscription,
    paused: row.pausedAt !== null,
    nextOccurrences: [...nextOccurrences],
    pageId: row.pageId,
    tagIds: [...tagIds],
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

interface RecurrenceModel {
  readonly kind: FinanceTransactionKind;
  readonly amountCents: number;
  readonly accountId: string;
  readonly transferAccountId: string | null;
  readonly categoryId: string | null;
  readonly description: string;
  readonly note: string | null;
  readonly paymentMethod: FinancePaymentMethod | null;
  readonly rrule: string;
  readonly startDay: string;
  readonly endDay: string | null;
  readonly remindDaysBefore: number;
  readonly autoClear: boolean;
  readonly isSubscription: boolean;
}

function assertAmount(kind: FinanceTransactionKind, amountCents: number): void {
  if (!Number.isSafeInteger(amountCents)) {
    throw new ValidationError(AMOUNT_MESSAGE);
  }
  if (kind === 'adjustment') {
    if (amountCents === 0 || Math.abs(amountCents) > MONEY_MAX_CENTS) {
      throw new ValidationError(AMOUNT_MESSAGE);
    }
    return;
  }
  if (amountCents < 1 || amountCents > MONEY_MAX_CENTS) {
    throw new ValidationError(AMOUNT_MESSAGE);
  }
}

function assertText(description: string, note: string | null): void {
  if (description.trim().length === 0 || description.length > LIMITS.financeDescription) {
    throw new ValidationError(DESCRIPTION_MESSAGE);
  }
  if (note !== null && note.length > LIMITS.financeNote) {
    throw new ValidationError(NOTE_MESSAGE);
  }
}

function assertRule(model: RecurrenceModel, timeZone: string): void {
  parseDay(model.startDay);
  if (model.startDay < MIN_START_DAY) {
    throw new ValidationError(START_MESSAGE);
  }
  if (model.endDay !== null) {
    parseDay(model.endDay);
    if (model.endDay < model.startDay) {
      throw new ValidationError(END_MESSAGE);
    }
  }
  if (
    !Number.isInteger(model.remindDaysBefore) ||
    model.remindDaysBefore < 0 ||
    model.remindDaysBefore > MAX_REMIND_DAYS
  ) {
    throw new ValidationError(REMIND_MESSAGE);
  }
  if (model.isSubscription && model.kind !== 'expense') {
    throw new ValidationError(SUBSCRIPTION_MESSAGE);
  }
  occurrences(
    {
      rrule: model.rrule,
      startDay: model.startDay,
      endDay: model.endDay,
      exceptions: [],
      pausedFrom: null,
      timeZone,
    },
    model.startDay,
    model.startDay,
  );
}

function assertReferences(db: CupulaDatabase, userId: string, model: RecurrenceModel): void {
  assertAmount(model.kind, model.amountCents);
  assertText(model.description, model.note);

  findAccount(db, userId, model.accountId);
  if (model.kind === 'transfer') {
    if (model.transferAccountId === null) {
      throw new ValidationError('Transferência exige a conta de destino.');
    }
    if (model.transferAccountId === model.accountId) {
      throw new ValidationError(SAME_ACCOUNT_MESSAGE);
    }
    findAccount(db, userId, model.transferAccountId);
    if (model.categoryId !== null) {
      throw new ValidationError('Transferência não tem categoria.');
    }
  } else if (model.transferAccountId !== null) {
    throw new ValidationError('Só transferência tem conta de destino.');
  }

  if (model.kind === 'adjustment') {
    if (model.categoryId !== null) {
      throw new ValidationError('Ajuste não tem categoria.');
    }
  } else if (model.kind === 'income' || model.kind === 'expense') {
    if (model.categoryId === null) {
      throw new ValidationError('Receita e despesa exigem a categoria.');
    }
    const category = findCategory(db, userId, model.categoryId);
    if (category.kind !== model.kind) {
      throw new ValidationError('A categoria precisa ser do mesmo tipo do lançamento.');
    }
  }
}

function modelFromInput(input: FinanceRecurrenceCreate): RecurrenceModel {
  return {
    kind: input.kind,
    amountCents: input.amountCents,
    accountId: input.accountId,
    transferAccountId: input.transferAccountId ?? null,
    categoryId: input.categoryId ?? null,
    description: input.description,
    note: input.note ?? null,
    paymentMethod: input.paymentMethod ?? null,
    rrule: input.rrule,
    startDay: input.startDay,
    endDay: input.endDay ?? null,
    remindDaysBefore: input.remindDaysBefore ?? FINANCE_REMIND_DAYS_DEFAULT,
    autoClear: input.autoClear ?? false,
    isSubscription: input.isSubscription ?? false,
  };
}

export function createFinanceRecurrencesService(
  core: Core,
  options: FinanceRecurrencesOptions = {},
): FinanceRecurrencesService {
  const { db } = core;
  const transactions: FinanceTransactionsService = createFinanceTransactionsService(core, {
    ...(options.onExpenseChanged === undefined
      ? {}
      : { onExpenseChanged: options.onExpenseChanged }),
  });
  const remindersService = createRemindersService(core);
  const tagsService = createTagsService(core);
  const iterationBudget = options.iterationBudget ?? FINANCE_MATERIALIZE_BUDGET;

  function todayOf(ctx: Ctx): { today: string; timeZone: string } {
    const timeZone = userTimeZone(db, ctx.userId);
    return { today: formatDay(ctx.now(), timeZone), timeZone };
  }

  function detailOf(ctx: Ctx, id: string): FinanceRecurrence {
    const row = findRecurrence(db, ctx.userId, id);
    const { today, timeZone } = todayOf(ctx);
    return toRecurrence(
      row,
      tagIdsFor(db, ctx.userId, id),
      nextOccurrencesOf(row, timeZone, today),
    );
  }

  function assertPage(ctx: Ctx, pageId: string | null): void {
    if (pageId === null) {
      return;
    }
    findLive(db, ctx.userId, pageId);
  }

  function discardPlannedDay(ctx: Ctx, recurrenceId: string, day: string | null): void {
    db.update(financeTransactions)
      .set(softDelete(ctx.now()))
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.recurrenceId, recurrenceId),
          eq(financeTransactions.status, 'planned'),
          day === null ? undefined : eq(financeTransactions.occurrenceDay, day),
        ),
      )
      .run();
  }

  function autoClearDue(ctx: Ctx, today: string): number {
    const rows = db
      .select({ id: financeTransactions.id })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.status, 'planned'),
          eq(financeTransactions.autoClear, true),
          lte(financeTransactions.day, today),
        ),
      )
      .orderBy(asc(financeTransactions.day), asc(financeTransactions.createdAt))
      .limit(AUTO_CLEAR_BATCH)
      .all();
    let cleared = 0;
    for (const row of rows) {
      transactions.clear(ctx, row.id, {});
      cleared += 1;
    }
    return cleared;
  }

  function materializeDays(
    ctx: Ctx,
    row: FinanceRecurrenceRow,
    days: readonly string[],
    beforeCreate: FinanceMaterializeOptions['beforeCreate'],
  ): { created: number; conflicts: number; expenses: FinanceExpenseChange[] } {
    const inputs = days.map((day): FinanceTransactionBatchItem => ({
      kind: row.kind,
      day,
      amountCents: row.amountCents,
      accountId: row.accountId,
      description: row.description,
      note: row.note,
      paymentMethod: row.paymentMethod,
      status: row.autoClear ? 'cleared' : 'planned',
      autoClear: row.autoClear,
      recurrenceId: row.id,
      occurrenceDay: day,
      ...(row.transferAccountId === null ? {} : { transferAccountId: row.transferAccountId }),
      ...(row.categoryId === null ? {} : { categoryId: row.categoryId }),
      ...(row.pageId === null ? {} : { pageId: row.pageId }),
    }));
    for (const day of days) {
      beforeCreate?.(row.id, day);
    }
    try {
      const batch = transactions.createMany(ctx, inputs);
      return { created: batch.items.length, conflicts: 0, expenses: [...batch.expenses] };
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      let created = 0;
      let conflicts = 0;
      const expenses = new Map<string, FinanceExpenseChange>();
      for (const input of inputs) {
        try {
          const one = transactions.createMany(ctx, [input]);
          created += one.items.length;
          for (const change of one.expenses) {
            expenses.set(`${change.categoryId}\u0000${change.month}`, change);
          }
        } catch (inner) {
          if (!isUniqueViolation(inner)) {
            throw inner;
          }
          conflicts += 1;
        }
      }
      return { created, conflicts, expenses: [...expenses.values()] };
    }
  }

  return {
    list(ctx) {
      const { today, timeZone } = todayOf(ctx);
      const rows = db
        .select()
        .from(financeRecurrences)
        .where(scoped(financeRecurrences, ctx.userId))
        .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
        .limit(LIMITS.financeRecurrences)
        .all();
      const tagsById = tagIdsOf(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return {
        items: rows.map((row) =>
          toRecurrence(row, tagsById.get(row.id) ?? [], nextOccurrencesOf(row, timeZone, today)),
        ),
      };
    },

    get(ctx, id) {
      return detailOf(ctx, id);
    },

    create(ctx, input) {
      const id = newId();
      const { timeZone } = todayOf(ctx);
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Recorrência criada',
        },
        () => {
          assertBelowLimit(
            db,
            financeRecurrences,
            ctx.userId,
            LIMITS.financeRecurrences,
            TOO_MANY_MESSAGE,
          );
          assertPage(ctx, input.pageId ?? null);
          const model = modelFromInput(input);
          assertRule(model, timeZone);
          assertReferences(db, ctx.userId, model);
          const now = ctx.now();
          db.insert(financeRecurrences)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              kind: model.kind,
              amountCents: model.amountCents,
              accountId: model.accountId,
              transferAccountId: model.transferAccountId,
              categoryId: model.categoryId,
              description: model.description,
              note: model.note,
              paymentMethod: model.paymentMethod,
              rrule: model.rrule,
              startDay: model.startDay,
              endDay: model.endDay,
              exceptions: [],
              remindDaysBefore: model.remindDaysBefore,
              autoClear: model.autoClear,
              isSubscription: model.isSubscription,
              pausedAt: null,
              pageId: input.pageId ?? null,
              revision: 1,
            })
            .run();
          if (input.tagIds !== undefined) {
            tagsService.setTaggings(ctx, {
              entityType: 'finance_recurrence',
              entityId: id,
              tagIds: input.tagIds,
            });
          }
          return detailOf(ctx, id);
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Recorrência alterada',
        },
        () => {
          const row = findRecurrence(db, ctx.userId, id);
          if (row.revision !== input.baseRevision) {
            throw new ConflictError(CONFLICT_MESSAGE, {
              currentRevision: row.revision,
              updatedAt: row.updatedAt,
            });
          }
          if (input.pageId !== undefined && input.pageId !== null) {
            assertPage(ctx, input.pageId);
          }
          const { timeZone } = todayOf(ctx);
          const model: RecurrenceModel = {
            kind: input.kind ?? row.kind,
            amountCents: input.amountCents ?? row.amountCents,
            accountId: input.accountId ?? row.accountId,
            transferAccountId:
              input.transferAccountId === undefined
                ? row.transferAccountId
                : input.transferAccountId,
            categoryId: input.categoryId === undefined ? row.categoryId : input.categoryId,
            description: input.description ?? row.description,
            note: input.note === undefined ? row.note : input.note,
            paymentMethod:
              input.paymentMethod === undefined ? row.paymentMethod : input.paymentMethod,
            rrule: input.rrule ?? row.rrule,
            startDay: input.startDay ?? row.startDay,
            endDay: input.endDay === undefined ? row.endDay : input.endDay,
            remindDaysBefore: input.remindDaysBefore ?? row.remindDaysBefore,
            autoClear: input.autoClear ?? row.autoClear,
            isSubscription: input.isSubscription ?? row.isSubscription,
          };
          assertRule(model, timeZone);
          assertReferences(db, ctx.userId, model);

          db.update(financeRecurrences)
            .set({
              kind: model.kind,
              amountCents: model.amountCents,
              accountId: model.accountId,
              transferAccountId: model.transferAccountId,
              categoryId: model.categoryId,
              description: model.description,
              note: model.note,
              paymentMethod: model.paymentMethod,
              rrule: model.rrule,
              startDay: model.startDay,
              endDay: model.endDay,
              remindDaysBefore: model.remindDaysBefore,
              autoClear: model.autoClear,
              isSubscription: model.isSubscription,
              pageId: input.pageId === undefined ? row.pageId : input.pageId,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.id, id)))
            .run();
          if (input.tagIds !== undefined) {
            tagsService.setTaggings(ctx, {
              entityType: 'finance_recurrence',
              entityId: id,
              tagIds: input.tagIds,
            });
          }
          return detailOf(ctx, id);
        },
      );
    },

    pause(ctx, id) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Recorrência pausada',
        },
        () => {
          const row = findRecurrence(db, ctx.userId, id);
          if (row.pausedAt === null) {
            db.update(financeRecurrences)
              .set({ pausedAt: ctx.now(), revision: row.revision + 1, ...touch(ctx.now()) })
              .where(and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.id, id)))
              .run();
          }
          return detailOf(ctx, id);
        },
      );
    },

    resume(ctx, id) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Recorrência retomada',
        },
        () => {
          const row = findRecurrence(db, ctx.userId, id);
          if (row.pausedAt === null) {
            return detailOf(ctx, id);
          }
          const { today, timeZone } = todayOf(ctx);
          const pausedDay = formatDay(row.pausedAt, timeZone);
          const missed =
            pausedDay < today
              ? occurrences(
                  { ...seriesOf(row, timeZone), pausedFrom: null },
                  addDays(pausedDay, 1),
                  today,
                )
              : [];
          const merged = [...new Set([...(row.exceptions ?? []), ...missed])].sort();
          if (merged.length > MAX_EXCEPTIONS) {
            throw new ConflictError(LONG_PAUSE_MESSAGE);
          }
          db.update(financeRecurrences)
            .set({
              pausedAt: null,
              exceptions: merged,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.id, id)))
            .run();
          return detailOf(ctx, id);
        },
      );
    },

    remove(ctx, id) {
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Recorrência excluída',
        },
        () => {
          findRecurrence(db, ctx.userId, id);
          discardPlannedDay(ctx, id, null);
          remindersService.clearPendingForItem(ctx, 'finance', id);
          db.update(financeRecurrences)
            .set(softDelete(ctx.now()))
            .where(and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.id, id)))
            .run();
        },
      );
    },

    skip(ctx, id, day) {
      parseDay(day);
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Ocorrência pulada',
        },
        () => {
          const row = findRecurrence(db, ctx.userId, id);
          const { timeZone } = todayOf(ctx);
          const series = seriesOf(row, timeZone);
          const exceptions = row.exceptions ?? [];
          if (!exceptions.includes(day) && occurrences(series, day, day).length === 0) {
            throw new ValidationError(SKIP_MESSAGE);
          }
          if (!exceptions.includes(day)) {
            if (exceptions.length >= MAX_EXCEPTIONS) {
              throw new ConflictError(LIMIT_EXCEPTIONS_MESSAGE);
            }
            db.update(financeRecurrences)
              .set({
                exceptions: [...exceptions, day].sort(),
                revision: row.revision + 1,
                ...touch(ctx.now()),
              })
              .where(and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.id, id)))
              .run();
          }
          discardPlannedDay(ctx, id, day);
          return detailOf(ctx, id);
        },
      );
    },

    materializeDue(ctx, today, materializeOptions = {}) {
      const { timeZone, today: todayOfClock } = todayOf(ctx);
      const todayDay = today ?? todayOfClock;
      parseDay(todayDay);

      const cleared = autoClearDue(ctx, todayDay);
      const rows = db
        .select()
        .from(financeRecurrences)
        .where(scoped(financeRecurrences, ctx.userId))
        .orderBy(asc(financeRecurrences.id))
        .limit(LIMITS.financeRecurrences)
        .all();

      const after = materializeOptions.after ?? null;
      const beforeCreate = materializeOptions.beforeCreate ?? options.beforeCreate;
      let budget = iterationBudget;
      let created = 0;
      let conflicts = 0;
      let iterations = 0;
      let more = false;
      let cursor: FinanceMaterializeCursor | null = null;
      const expenses = new Map<string, FinanceExpenseChange>();

      for (const row of rows) {
        if (after !== null && row.id < after.recurrenceId) {
          continue;
        }
        const from =
          after !== null && row.id === after.recurrenceId ? after.occurrenceDay : row.startDay;
        if (from > todayDay) {
          continue;
        }
        if (budget <= 0) {
          more = true;
          break;
        }
        const series = seriesOf(row, timeZone);
        let days: string[];
        const probe = Math.min(budget + 2, LIMITS.occurrencesPerSeries);
        try {
          days = occurrences(series, from, todayDay, probe);
        } catch (error) {
          if (!(error instanceof ValidationError)) {
            throw error;
          }
          core.logger.warn('Recorrência com regra inválida; materialização ignorada.', {
            requestId: ctx.requestId,
            recurrenceId: row.id,
          });
          continue;
        }
        if (days.length === 0) {
          continue;
        }
        const resumeDay =
          after !== null && row.id === after.recurrenceId ? after.occurrenceDay : null;
        const existing = db
          .select({ occurrenceDay: financeTransactions.occurrenceDay })
          .from(financeTransactions)
          .where(
            and(
              scoped(financeTransactions, ctx.userId),
              eq(financeTransactions.recurrenceId, row.id),
            ),
          )
          .all();
        const materialized = new Set(
          existing
            .map((entry) => entry.occurrenceDay)
            .filter((entry): entry is string => entry !== null),
        );
        let handled = 0;
        let cut = false;
        const pending: string[] = [];
        for (const day of days) {
          if (resumeDay !== null && day <= resumeDay) {
            continue;
          }
          if (handled >= budget) {
            cut = true;
            break;
          }
          handled += 1;
          cursor = { recurrenceId: row.id, occurrenceDay: day };
          if (materialized.has(day)) {
            continue;
          }
          pending.push(day);
        }
        if (pending.length > 0) {
          try {
            const result = materializeDays(ctx, row, pending, beforeCreate);
            created += result.created;
            conflicts += result.conflicts;
            for (const change of result.expenses) {
              expenses.set(`${change.categoryId}\u0000${change.month}`, change);
            }
          } catch (error) {
            if (!(error instanceof NotFoundError) && !(error instanceof ValidationError)) {
              throw error;
            }
            core.logger.warn('Ocorrência não materializada; recorrência ignorada na rodada.', {
              requestId: ctx.requestId,
              recurrenceId: row.id,
            });
          }
        }
        budget -= handled;
        iterations += handled;
        if (cut || days.length === probe) {
          more = true;
          break;
        }
      }

      if (options.onExpenseChanged !== undefined) {
        for (const change of expenses.values()) {
          options.onExpenseChanged(ctx, change);
        }
      }
      if (!more) {
        cursor = null;
      }
      return { created, cleared, conflicts, iterations, nextCursor: cursor, more };
    },

    subscriptions(ctx) {
      const { today, timeZone } = todayOf(ctx);
      const rows = db
        .select()
        .from(financeRecurrences)
        .where(
          and(
            scoped(financeRecurrences, ctx.userId),
            eq(financeRecurrences.isSubscription, true),
            eq(financeRecurrences.kind, 'expense'),
          ),
        )
        .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
        .limit(LIMITS.financeRecurrences)
        .all();
      const items: FinanceSubscription[] = [];
      let totalAnnualCents = 0;
      for (const row of rows) {
        const next = nextOccurrence(seriesOf(row, timeZone), addDays(today, -1));
        if (next === null) {
          continue;
        }
        const cost = recurrenceCost(row.amountCents, row.rrule);
        items.push({
          recurrenceId: row.id,
          description: row.description,
          accountId: row.accountId,
          amountCents: row.amountCents,
          nextChargeDay: next,
          monthlyCents: cost.monthlyCents,
          annualCents: cost.annualCents,
        });
        totalAnnualCents += cost.annualCents;
        if (!Number.isSafeInteger(totalAnnualCents)) {
          throw new ValidationError('O total anual das assinaturas passou do limite.');
        }
      }
      return { items, totalAnnualCents };
    },
  };
}
