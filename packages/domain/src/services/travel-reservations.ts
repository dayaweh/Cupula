import { and, asc, eq, isNull } from 'drizzle-orm';
import { LIMITS, MAX_FILE_BYTES, MAX_IMAGE_MEGAPIXELS } from '@cupula/contracts';
import type {
  TravelReservation,
  TravelReservationCreateInput,
  TravelReservationFile,
  TravelReservationList,
  TravelReservationListQuery,
  TravelReservationType,
  TravelReservationUpdateInput,
} from '@cupula/contracts';
import {
  attachments,
  files,
  financeTransactions,
  newId,
  softDelete,
  travelExpenses,
  travelReservations,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  TravelExpense as TravelExpenseRow,
  TravelReservation as TravelReservationRow,
} from '@cupula/db';
import { assertSupportedTimeZone, formatDay } from '../calendar-time.ts';
import { encryptBlob } from '@cupula/crypto';
import { createHash } from 'node:crypto';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, PayloadTooLargeError, ValidationError } from '../errors.ts';
import { requireTrip, travelRoleOf } from '../travel/access.ts';
import { convertToBrl } from '../travel/money.ts';
import { rateDayFor } from '../travel/rates.ts';
import { detectMime, imageDimensions, sanitizeFileName } from './file-type.ts';
import { userTimeZone } from './settings.ts';
import { createTravelMoneyService, TRAVEL_RESERVATION_CATEGORIES } from './travel-money.ts';
import { cachedTravelRate } from './travel-money.ts';
import type { TravelMoneyService } from './travel-money.ts';

const MISSING_MESSAGE = 'Reserva não encontrada.';
const REVISION_MESSAGE = 'A reserva mudou em outra aba. Recarregue antes de salvar.';
const TITLE_MESSAGE = 'Título da reserva inválido.';
const TIMES_MESSAGE = 'O fim da reserva precisa ser depois do início.';
const TOO_LONG_MESSAGE = `A reserva pode durar no máximo ${String(
  LIMITS.travelReservationMaxDays,
)} dias.`;
const MONEY_PAIR_MESSAGE = 'Informe o valor e a moeda juntos.';
const REMIND_MESSAGE = 'O aviso da reserva precisa estar entre 0 e 10080 minutos.';
const TOO_MANY_MESSAGE = `Uma viagem tem no máximo ${String(
  LIMITS.travelReservationsPerTrip,
)} reservas.`;

export const TRAVEL_RESERVATION_DELETE_TYPE = 'travel_reservation_delete';
export const TRAVEL_RESERVATION_PAID_TYPE = 'travel_reservation_paid';
export const TRAVEL_RESERVATION_FILE_TYPE = 'travel_reservation_file';
const UNPAY_MESSAGE = 'Para desfazer o pagamento, apague o gasto na viagem ou peça a quem pagou.';
const PAID_WITHOUT_VALUE_MESSAGE = 'Marcar como pago exige o valor da reserva.';
const PAID_VIA_ACTION_MESSAGE =
  'Marque a reserva como paga pela ação de pagamento, que cria o gasto.';
const DAY_MS = 24 * 60 * 60 * 1_000;

interface AttachmentRow {
  readonly id: string;
  readonly fileId: string;
}

export interface TravelReservationsService {
  list(
    ctx: Ctx,
    tripId: string,
    query: Omit<TravelReservationListQuery, 'paid'> & { readonly paid?: boolean | undefined },
  ): TravelReservationList;
  get(ctx: Ctx, tripId: string, id: string): TravelReservation;
  create(ctx: Ctx, tripId: string, input: TravelReservationCreateInput): TravelReservation;
  update(
    ctx: Ctx,
    tripId: string,
    id: string,
    baseRevision: number,
    patch: Omit<TravelReservationUpdateInput, 'baseRevision'>,
  ): TravelReservation;
  remove(ctx: Ctx, tripId: string, id: string): void;
  addFile(
    ctx: Ctx,
    tripId: string,
    id: string,
    bytes: Uint8Array,
    fileName: string,
  ): Promise<TravelReservationFile>;
  removeFile(ctx: Ctx, tripId: string, id: string, fileId: string): void;
  setPaid(
    ctx: Ctx,
    tripId: string,
    id: string,
    paid: boolean,
    baseRevision: number,
  ): Promise<TravelReservation>;
  defaultReminder(type: TravelReservationType): number;
}

export interface ReminderClearer {
  clearPendingForItemEverywhere(entityType: string, entityId: string): number;
}

export interface TravelReservationsOptions {
  readonly money?: TravelMoneyService;
  readonly reminders?: ReminderClearer;
}

function assertSingleLine(value: string, max: number, message: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max || /\p{Cc}/u.test(trimmed)) {
    throw new ValidationError(message);
  }
  return trimmed;
}

function assertOptionalLine(value: string | null, max: number, message: string): string | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length > max || /\p{Cc}/u.test(trimmed)) {
    throw new ValidationError(message);
  }
  return trimmed.length === 0 ? null : trimmed;
}

function assertNote(value: string | null): string | null {
  if (value !== null && value.length > LIMITS.travelReservationNote) {
    throw new ValidationError('Nota da reserva inválida.');
  }
  return value;
}

function assertTimes(startAt: number, endAt: number): void {
  if (!Number.isSafeInteger(startAt) || !Number.isSafeInteger(endAt)) {
    throw new ValidationError(TIMES_MESSAGE);
  }
  if (endAt <= startAt) {
    throw new ValidationError(TIMES_MESSAGE);
  }
  if (endAt - startAt > LIMITS.travelReservationMaxDays * DAY_MS) {
    throw new ValidationError(TOO_LONG_MESSAGE);
  }
}

function assertMoney(amountMinor: number | null, currency: string | null): void {
  if ((amountMinor === null) !== (currency === null)) {
    throw new ValidationError(MONEY_PAIR_MESSAGE);
  }
}

function assertRemind(minutes: number | null): void {
  if (minutes !== null && (minutes < 0 || minutes > LIMITS.travelRemindMinutesMax)) {
    throw new ValidationError(REMIND_MESSAGE);
  }
}

function liveReservation(db: CupulaDatabase, tripId: string, id: string): TravelReservationRow {
  const row = db
    .select()
    .from(travelReservations)
    .where(
      and(
        eq(travelReservations.id, id),
        eq(travelReservations.tripId, tripId),
        isNull(travelReservations.deletedAt),
      ),
    )
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

function liveAttachments(db: CupulaDatabase, reservationId: string): AttachmentRow[] {
  return db
    .select({ id: attachments.id, fileId: attachments.fileId })
    .from(attachments)
    .where(
      and(
        eq(attachments.entityType, 'travel_reservation'),
        eq(attachments.entityId, reservationId),
        isNull(attachments.deletedAt),
      ),
    )
    .orderBy(asc(attachments.position), asc(attachments.id))
    .all();
}

function deleteSnapshot(db: CupulaDatabase, userId: string, reservationId: string) {
  const reservation = db
    .select()
    .from(travelReservations)
    .where(eq(travelReservations.id, reservationId))
    .get();
  const attachmentRows = db
    .select()
    .from(attachments)
    .where(
      and(
        eq(attachments.userId, userId),
        eq(attachments.entityType, 'travel_reservation'),
        eq(attachments.entityId, reservationId),
      ),
    )
    .all();
  const expense = db
    .select({ id: travelExpenses.id })
    .from(travelExpenses)
    .where(and(eq(travelExpenses.reservationId, reservationId), isNull(travelExpenses.deletedAt)))
    .get();
  return {
    reservation: reservation === undefined ? null : toJsonRow(reservation),
    attachments: attachmentRows.map(toJsonRow),
    expenseId: expense?.id ?? null,
  };
}

function toJsonRow(value: object): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

function paidSnapshot(db: CupulaDatabase, reservationId: string) {
  const reservation = db
    .select()
    .from(travelReservations)
    .where(eq(travelReservations.id, reservationId))
    .get();
  const expense = db
    .select()
    .from(travelExpenses)
    .where(and(eq(travelExpenses.reservationId, reservationId), isNull(travelExpenses.deletedAt)))
    .get();
  const transaction =
    expense === undefined || expense.transactionId === null
      ? undefined
      : db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.id, expense.transactionId))
          .get();
  return {
    reservation: reservation === undefined ? null : toJsonRow(reservation),
    expense: expense === undefined ? null : toJsonRow(expense),
    transaction: transaction === undefined ? null : toJsonRow(transaction),
  };
}

function fileSnapshot(db: CupulaDatabase, userId: string, fileId: string) {
  const file = db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.userId, userId)))
    .get();
  const attachmentRows = db
    .select()
    .from(attachments)
    .where(
      and(
        eq(attachments.userId, userId),
        eq(attachments.fileId, fileId),
        eq(attachments.entityType, 'travel_reservation'),
      ),
    )
    .all();
  return {
    file: file === undefined ? null : toJsonRow(file),
    attachments: attachmentRows.map(toJsonRow),
  };
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function writeExpenseRow(db: CupulaDatabase, row: Record<string, unknown>, now: number): void {
  const id = typeof row.id === 'string' ? row.id : '';
  const values = {
    tripId: typeof row.tripId === 'string' ? row.tripId : '',
    category: row.category as TravelExpenseRow['category'],
    description: typeof row.description === 'string' ? row.description : '',
    day: typeof row.day === 'string' ? row.day : '',
    amountMinor: typeof row.amountMinor === 'number' ? row.amountMinor : 0,
    currency: typeof row.currency === 'string' ? row.currency : 'BRL',
    rateScaled: typeof row.rateScaled === 'number' ? row.rateScaled : 1,
    rateSource: row.rateSource as TravelExpenseRow['rateSource'],
    rateDay: typeof row.rateDay === 'string' ? row.rateDay : '',
    brlCents: typeof row.brlCents === 'number' ? row.brlCents : 0,
    accountId: typeof row.accountId === 'string' ? row.accountId : '',
    paidByUserId: typeof row.paidByUserId === 'string' ? row.paidByUserId : '',
    reservationId: textOrNull(row.reservationId),
    transactionId: textOrNull(row.transactionId),
    revision: typeof row.revision === 'number' ? row.revision : 1,
    deletedAt: null,
    updatedAt: now,
  };
  const existing = db
    .select({ id: travelExpenses.id })
    .from(travelExpenses)
    .where(eq(travelExpenses.id, id))
    .get();
  if (existing === undefined) {
    db.insert(travelExpenses)
      .values({
        id,
        userId: typeof row.userId === 'string' ? row.userId : '',
        createdAt: typeof row.createdAt === 'number' ? row.createdAt : now,
        ...values,
      })
      .run();
  } else {
    db.update(travelExpenses).set(values).where(eq(travelExpenses.id, id)).run();
  }
}

function writeTransactionRow(db: CupulaDatabase, row: Record<string, unknown>, now: number): void {
  const id = typeof row.id === 'string' ? row.id : '';
  const values = {
    kind: row.kind as 'expense',
    day: typeof row.day === 'string' ? row.day : '',
    amountCents: typeof row.amountCents === 'number' ? row.amountCents : 0,
    accountId: typeof row.accountId === 'string' ? row.accountId : '',
    transferAccountId: textOrNull(row.transferAccountId),
    categoryId: textOrNull(row.categoryId),
    description: typeof row.description === 'string' ? row.description : '',
    note: textOrNull(row.note),
    paymentMethod: textOrNull(row.paymentMethod) as never,
    status: row.status as 'cleared',
    statementMonth: textOrNull(row.statementMonth),
    installmentGroupId: textOrNull(row.installmentGroupId),
    installmentIndex: numberOrNull(row.installmentIndex),
    installmentCount: numberOrNull(row.installmentCount),
    recurrenceId: textOrNull(row.recurrenceId),
    occurrenceDay: textOrNull(row.occurrenceDay),
    importBatchId: textOrNull(row.importBatchId),
    externalId: textOrNull(row.externalId),
    travelExpenseId: textOrNull(row.travelExpenseId),
    autoClear: row.autoClear === true,
    pageId: textOrNull(row.pageId),
    revision: typeof row.revision === 'number' ? row.revision : 1,
    deletedAt: null,
    updatedAt: now,
  };
  const existing = db
    .select({ id: financeTransactions.id })
    .from(financeTransactions)
    .where(eq(financeTransactions.id, id))
    .get();
  if (existing === undefined) {
    db.insert(financeTransactions)
      .values({
        id,
        userId: typeof row.userId === 'string' ? row.userId : '',
        createdAt: typeof row.createdAt === 'number' ? row.createdAt : now,
        ...values,
      })
      .run();
  } else {
    db.update(financeTransactions).set(values).where(eq(financeTransactions.id, id)).run();
  }
}

export function createTravelReservationsService(
  core: Core,
  options: TravelReservationsOptions = {},
): TravelReservationsService {
  const { db } = core;
  const money = options.money ?? createTravelMoneyService(core);
  const reminders = options.reminders;

  function clearReminder(id: string): void {
    reminders?.clearPendingForItemEverywhere('travel_reservation', id);
  }

  if (core.registry.findUndoHandler(TRAVEL_RESERVATION_PAID_TYPE) === undefined) {
    core.registry.registerUndoHandler({
      type: TRAVEL_RESERVATION_PAID_TYPE,
      snapshot(database, _userId, entityId) {
        return paidSnapshot(database, entityId) as never;
      },
      restore(database, _userId, entityId, snapshot, now) {
        const reservation = snapshot.reservation;
        if (typeof reservation === 'object' && reservation !== null) {
          const row = reservation as Record<string, unknown>;
          database
            .update(travelReservations)
            .set({
              paid: row.paid === true,
              revision: typeof row.revision === 'number' ? row.revision : 1,
              deletedAt: null,
              updatedAt: now,
            })
            .where(eq(travelReservations.id, entityId))
            .run();
        }
        const expense = snapshot.expense;
        if (typeof expense === 'object' && expense !== null) {
          const expenseRow = expense as Record<string, unknown>;
          const transaction = snapshot.transaction;
          if (typeof transaction === 'object' && transaction !== null) {
            writeTransactionRow(database, transaction as Record<string, unknown>, now);
          }
          writeExpenseRow(database, expenseRow, now);
          return;
        }
        const live = database
          .select()
          .from(travelExpenses)
          .where(and(eq(travelExpenses.reservationId, entityId), isNull(travelExpenses.deletedAt)))
          .get();
        if (live === undefined) {
          return;
        }
        if (live.transactionId !== null) {
          database
            .update(financeTransactions)
            .set({ deletedAt: now, updatedAt: now })
            .where(eq(financeTransactions.id, live.transactionId))
            .run();
        }
        database
          .update(travelExpenses)
          .set({ deletedAt: now, updatedAt: now })
          .where(eq(travelExpenses.id, live.id))
          .run();
      },
    });
  }

  if (core.registry.findUndoHandler(TRAVEL_RESERVATION_DELETE_TYPE) === undefined) {
    core.registry.registerUndoHandler({
      type: TRAVEL_RESERVATION_DELETE_TYPE,
      snapshot(database, userId, entityId) {
        return deleteSnapshot(database, userId, entityId) as never;
      },
      restore(database, userId, entityId, snapshot, now) {
        const reservation = snapshot.reservation;
        const attachmentRows = Array.isArray(snapshot.attachments) ? snapshot.attachments : [];
        const expenseId = typeof snapshot.expenseId === 'string' ? snapshot.expenseId : null;
        if (typeof reservation === 'object' && reservation !== null) {
          const row = reservation as Record<string, unknown>;
          const id = typeof row.id === 'string' ? row.id : '';
          const values = {
            tripId: typeof row.tripId === 'string' ? row.tripId : '',
            type: row.type as TravelReservationRow['type'],
            title: typeof row.title === 'string' ? row.title : '',
            startAt: typeof row.startAt === 'number' ? row.startAt : 0,
            endAt: typeof row.endAt === 'number' ? row.endAt : 0,
            timeZone: typeof row.timeZone === 'string' ? row.timeZone : 'UTC',
            place: typeof row.place === 'string' ? row.place : null,
            confirmationCode:
              typeof row.confirmationCode === 'string' ? row.confirmationCode : null,
            amountMinor: typeof row.amountMinor === 'number' ? row.amountMinor : null,
            currency: typeof row.currency === 'string' ? row.currency : null,
            status: row.status as TravelReservationRow['status'],
            paid: row.paid === true,
            remindMinutes: typeof row.remindMinutes === 'number' ? row.remindMinutes : null,
            note: typeof row.note === 'string' ? row.note : null,
            airline: typeof row.airline === 'string' ? row.airline : null,
            flightNumber: typeof row.flightNumber === 'string' ? row.flightNumber : null,
            origin: typeof row.origin === 'string' ? row.origin : null,
            destination: typeof row.destination === 'string' ? row.destination : null,
            address: typeof row.address === 'string' ? row.address : null,
            checkIn: typeof row.checkIn === 'string' ? row.checkIn : null,
            checkOut: typeof row.checkOut === 'string' ? row.checkOut : null,
            revision: typeof row.revision === 'number' ? row.revision : 1,
            deletedAt: null,
            updatedAt: now,
          };
          const existing = database
            .select({ id: travelReservations.id })
            .from(travelReservations)
            .where(eq(travelReservations.id, id))
            .get();
          if (existing === undefined) {
            database
              .insert(travelReservations)
              .values({
                id,
                userId,
                createdAt: typeof row.createdAt === 'number' ? row.createdAt : now,
                ...values,
              })
              .run();
          } else {
            database
              .update(travelReservations)
              .set(values)
              .where(eq(travelReservations.id, id))
              .run();
          }
        }
        if (expenseId !== null) {
          database
            .update(travelExpenses)
            .set({ reservationId: entityId, updatedAt: now })
            .where(and(eq(travelExpenses.id, expenseId), isNull(travelExpenses.deletedAt)))
            .run();
        }
        for (const entry of attachmentRows) {
          const row = entry as Record<string, unknown>;
          const id = typeof row.id === 'string' ? row.id : '';
          const fileId = typeof row.fileId === 'string' ? row.fileId : '';
          const existing = database
            .select({ id: attachments.id })
            .from(attachments)
            .where(eq(attachments.id, id))
            .get();
          if (existing === undefined) {
            database
              .insert(attachments)
              .values({
                id,
                userId: typeof row.userId === 'string' ? row.userId : userId,
                createdAt: typeof row.createdAt === 'number' ? row.createdAt : now,
                updatedAt: now,
                fileId,
                entityType: 'travel_reservation',
                entityId: typeof row.entityId === 'string' ? row.entityId : '',
                position: typeof row.position === 'number' ? row.position : 0,
                deletedAt: null,
              })
              .run();
          } else {
            database
              .update(attachments)
              .set({ deletedAt: null, updatedAt: now })
              .where(eq(attachments.id, id))
              .run();
          }
        }
      },
    });
  }

  if (core.registry.findUndoHandler(TRAVEL_RESERVATION_FILE_TYPE) === undefined) {
    core.registry.registerUndoHandler({
      type: TRAVEL_RESERVATION_FILE_TYPE,
      snapshot(database, userId, entityId) {
        return fileSnapshot(database, userId, entityId) as never;
      },
      restore(database, userId, entityId, snapshot, now) {
        const file = snapshot.file;
        if (typeof file !== 'object' || file === null) {
          database
            .update(attachments)
            .set({ deletedAt: now, updatedAt: now })
            .where(
              and(
                eq(attachments.userId, userId),
                eq(attachments.fileId, entityId),
                eq(attachments.entityType, 'travel_reservation'),
              ),
            )
            .run();
          database
            .update(files)
            .set({ deletedAt: now, updatedAt: now })
            .where(eq(files.id, entityId))
            .run();
          return;
        }
        const row = file as Record<string, unknown>;
        const values = {
          storageKey: typeof row.storageKey === 'string' ? row.storageKey : entityId,
          sha256: typeof row.sha256 === 'string' ? row.sha256 : '',
          mime: typeof row.mime === 'string' ? row.mime : 'application/octet-stream',
          size: typeof row.size === 'number' ? row.size : 0,
          originalName: typeof row.originalName === 'string' ? row.originalName : '',
          width: numberOrNull(row.width),
          height: numberOrNull(row.height),
          extractedText: textOrNull(row.extractedText),
          deletedAt: null,
          updatedAt: now,
        };
        database.update(files).set(values).where(eq(files.id, entityId)).run();
        const list = Array.isArray(snapshot.attachments) ? snapshot.attachments : [];
        for (const entry of list) {
          if (typeof entry !== 'object' || entry === null) {
            continue;
          }
          const attachment = entry as Record<string, unknown>;
          const id = typeof attachment.id === 'string' ? attachment.id : '';
          database
            .update(attachments)
            .set({
              deletedAt: null,
              updatedAt: now,
              position: typeof attachment.position === 'number' ? attachment.position : 0,
            })
            .where(eq(attachments.id, id))
            .run();
        }
      },
    });
  }

  function todayOf(ctx: Ctx): string {
    return formatDay(ctx.now(), userTimeZone(db, ctx.userId));
  }

  function filesOf(reservationId: string): TravelReservation['files'] {
    return db
      .select({
        id: files.id,
        name: files.originalName,
        size: files.size,
        mime: files.mime,
      })
      .from(attachments)
      .innerJoin(files, and(eq(files.id, attachments.fileId), isNull(files.deletedAt)))
      .where(
        and(
          eq(attachments.entityType, 'travel_reservation'),
          eq(attachments.entityId, reservationId),
          isNull(attachments.deletedAt),
        ),
      )
      .orderBy(asc(attachments.position), asc(attachments.id))
      .all();
  }

  function brlOf(row: TravelReservationRow, ownerId: string, today: string): number | null {
    if (row.amountMinor === null || row.currency === null) {
      return null;
    }
    const day = formatDay(row.startAt, row.timeZone);
    const rate = cachedTravelRate(db, ownerId, row.currency, rateDayFor(day, today));
    if (rate === null) {
      return null;
    }
    try {
      return convertToBrl({
        amountMinor: row.amountMinor,
        currency: row.currency,
        rateScaled: rate.rateScaled,
      });
    } catch {
      return null;
    }
  }

  function toReservation(
    row: TravelReservationRow,
    ownerId: string,
    today: string,
  ): TravelReservation {
    const expense = db
      .select({
        id: travelExpenses.id,
        amountMinor: travelExpenses.amountMinor,
        currency: travelExpenses.currency,
        brlCents: travelExpenses.brlCents,
      })
      .from(travelExpenses)
      .where(and(eq(travelExpenses.reservationId, row.id), isNull(travelExpenses.deletedAt)))
      .get();
    const amountMinor = expense?.amountMinor ?? row.amountMinor;
    const currency = (expense?.currency ?? row.currency) as TravelReservation['currency'];
    return {
      id: row.id,
      tripId: row.tripId,
      type: row.type,
      title: row.title,
      startAt: row.startAt,
      endAt: row.endAt,
      timeZone: row.timeZone,
      place: row.place,
      confirmationCode: row.confirmationCode,
      amountMinor,
      currency,
      amountBrlCents: expense === undefined ? brlOf(row, ownerId, today) : expense.brlCents,
      status: row.status,
      paid: row.paid || expense !== undefined,
      paidExpenseId: expense?.id ?? null,
      remindMinutes: row.remindMinutes,
      note: row.note,
      flight:
        row.type === 'flight'
          ? {
              airline: row.airline,
              number: row.flightNumber,
              origin: row.origin,
              destination: row.destination,
            }
          : null,
      stay:
        row.type === 'stay'
          ? { address: row.address, checkIn: row.checkIn, checkOut: row.checkOut }
          : null,
      files: filesOf(row.id),
      revision: row.revision,
    };
  }

  function assertLimit(tripId: string): void {
    const rows = db
      .select({ id: travelReservations.id })
      .from(travelReservations)
      .where(and(eq(travelReservations.tripId, tripId), isNull(travelReservations.deletedAt)))
      .all();
    if (rows.length >= LIMITS.travelReservationsPerTrip) {
      throw new ConflictError(TOO_MANY_MESSAGE);
    }
  }

  function typeValues(
    type: TravelReservationType,
    fields: {
      readonly airline?: string | null | undefined;
      readonly flightNumber?: string | null | undefined;
      readonly origin?: string | null | undefined;
      readonly destination?: string | null | undefined;
      readonly address?: string | null | undefined;
      readonly checkIn?: string | null | undefined;
      readonly checkOut?: string | null | undefined;
    },
  ): Record<string, string | null> {
    if (type === 'flight') {
      return {
        airline: assertOptionalLine(
          fields.airline ?? null,
          LIMITS.travelAirline,
          'Companhia inválida.',
        ),
        flightNumber: assertOptionalLine(
          fields.flightNumber ?? null,
          LIMITS.travelFlightNumber,
          'Número do voo inválido.',
        ),
        origin: assertOptionalLine(fields.origin ?? null, LIMITS.travelAirport, 'Origem inválida.'),
        destination: assertOptionalLine(
          fields.destination ?? null,
          LIMITS.travelAirport,
          'Destino inválido.',
        ),
        address: null,
        checkIn: null,
        checkOut: null,
      };
    }
    if (type === 'stay') {
      return {
        airline: null,
        flightNumber: null,
        origin: null,
        destination: null,
        address: assertOptionalLine(
          fields.address ?? null,
          LIMITS.travelAddress,
          'Endereço inválido.',
        ),
        checkIn: assertOptionalLine(
          fields.checkIn ?? null,
          LIMITS.travelCheckIn,
          'Check-in inválido.',
        ),
        checkOut: assertOptionalLine(
          fields.checkOut ?? null,
          LIMITS.travelCheckIn,
          'Check-out inválido.',
        ),
      };
    }
    return {
      airline: null,
      flightNumber: null,
      origin: null,
      destination: null,
      address: null,
      checkIn: null,
      checkOut: null,
    };
  }

  return {
    defaultReminder(type) {
      return type === 'flight' ? 24 * 60 : 3 * 60;
    },

    list(ctx, tripId, query) {
      const trip = requireTrip(db, ctx, tripId, 'viewer').row;
      const today = todayOf(ctx);
      const conditions = [
        eq(travelReservations.tripId, tripId),
        isNull(travelReservations.deletedAt),
        query.type === undefined ? undefined : eq(travelReservations.type, query.type),
        query.status === undefined ? undefined : eq(travelReservations.status, query.status),
        query.paid === undefined ? undefined : eq(travelReservations.paid, query.paid),
      ];
      const rows = db
        .select()
        .from(travelReservations)
        .where(and(...conditions))
        .orderBy(asc(travelReservations.startAt), asc(travelReservations.id))
        .all();
      return { items: rows.map((row) => toReservation(row, trip.userId, today)) };
    },

    get(ctx, tripId, id) {
      const trip = requireTrip(db, ctx, tripId, 'viewer').row;
      return toReservation(liveReservation(db, tripId, id), trip.userId, todayOf(ctx));
    },

    create(ctx, tripId, input) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      if (input.paid === true) {
        throw new ValidationError(PAID_VIA_ACTION_MESSAGE);
      }
      const title = assertSingleLine(input.title, LIMITS.travelReservationTitle, TITLE_MESSAGE);
      const timeZone = assertSupportedTimeZone(input.timeZone);
      assertTimes(input.startAt, input.endAt);
      const amountMinor = input.amountMinor ?? null;
      const currency = input.currency ?? null;
      assertMoney(amountMinor, currency);
      const remindMinutes = input.remindMinutes ?? null;
      assertRemind(remindMinutes);
      const place = assertOptionalLine(
        input.place ?? null,
        LIMITS.travelReservationPlace,
        'Local inválido.',
      );
      const confirmationCode = assertOptionalLine(
        input.confirmationCode ?? null,
        LIMITS.travelConfirmationCode,
        'Código de confirmação inválido.',
      );
      const note = assertNote(input.note ?? null);
      const id = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'travel_reservation',
          entityId: id,
          summary: 'Reserva criada',
        },
        () => {
          assertLimit(tripId);
          const now = ctx.now();
          db.insert(travelReservations)
            .values({
              id,
              userId: trip.userId,
              createdAt: now,
              updatedAt: now,
              tripId,
              type: input.type,
              title,
              startAt: input.startAt,
              endAt: input.endAt,
              timeZone,
              place,
              confirmationCode,
              amountMinor,
              currency,
              status: input.status ?? 'pending',
              paid: input.paid ?? false,
              remindMinutes,
              note,
              ...typeValues(input.type, input as unknown as Parameters<typeof typeValues>[1]),
              revision: 1,
            })
            .run();
          return toReservation(liveReservation(db, tripId, id), trip.userId, todayOf(ctx));
        },
      );
    },

    update(ctx, tripId, id, baseRevision, patch) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      const row = liveReservation(db, tripId, id);
      if (row.revision !== baseRevision) {
        throw new ConflictError(REVISION_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const type = patch.type ?? row.type;
      if (patch.paid !== undefined && patch.paid !== row.paid) {
        throw new ValidationError(PAID_VIA_ACTION_MESSAGE);
      }
      const startAt = patch.startAt ?? row.startAt;
      const endAt = patch.endAt ?? row.endAt;
      assertTimes(startAt, endAt);
      const timeZone =
        patch.timeZone === undefined ? row.timeZone : assertSupportedTimeZone(patch.timeZone);
      const amountMinor = patch.amountMinor === undefined ? row.amountMinor : patch.amountMinor;
      const currency = patch.currency === undefined ? row.currency : patch.currency;
      assertMoney(amountMinor, currency);
      const remindMinutes =
        patch.remindMinutes === undefined ? row.remindMinutes : patch.remindMinutes;
      assertRemind(remindMinutes);
      const fields = {
        airline: patch.airline === undefined ? row.airline : patch.airline,
        flightNumber: patch.flightNumber === undefined ? row.flightNumber : patch.flightNumber,
        origin: patch.origin === undefined ? row.origin : patch.origin,
        destination: patch.destination === undefined ? row.destination : patch.destination,
        address: patch.address === undefined ? row.address : patch.address,
        checkIn: patch.checkIn === undefined ? row.checkIn : patch.checkIn,
        checkOut: patch.checkOut === undefined ? row.checkOut : patch.checkOut,
      };
      const own = typeValues(type, type === row.type ? fields : patch);
      const values = {
        type,
        title:
          patch.title === undefined
            ? row.title
            : assertSingleLine(patch.title, LIMITS.travelReservationTitle, TITLE_MESSAGE),
        startAt,
        endAt,
        timeZone,
        place:
          patch.place === undefined
            ? row.place
            : assertOptionalLine(patch.place, LIMITS.travelReservationPlace, 'Local inválido.'),
        confirmationCode:
          patch.confirmationCode === undefined
            ? row.confirmationCode
            : assertOptionalLine(
                patch.confirmationCode,
                LIMITS.travelConfirmationCode,
                'Código de confirmação inválido.',
              ),
        amountMinor,
        currency,
        status: patch.status ?? row.status,
        paid: patch.paid === undefined ? row.paid : patch.paid,
        remindMinutes,
        note: patch.note === undefined ? row.note : assertNote(patch.note),
        ...own,
        revision: row.revision + 1,
      };
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'travel_reservation',
          entityId: id,
          summary: 'Reserva alterada',
        },
        () => {
          db.update(travelReservations)
            .set({ ...values, ...touch(ctx.now()) })
            .where(eq(travelReservations.id, id))
            .run();
          clearReminder(id);
          return toReservation(liveReservation(db, tripId, id), trip.userId, todayOf(ctx));
        },
      );
    },

    async setPaid(ctx, tripId, id, paid, baseRevision) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      const row = liveReservation(db, tripId, id);
      if (row.revision !== baseRevision) {
        throw new ConflictError(REVISION_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const expenseOf = () =>
        db
          .select()
          .from(travelExpenses)
          .where(and(eq(travelExpenses.reservationId, id), isNull(travelExpenses.deletedAt)))
          .get();

      if (paid) {
        const existing = expenseOf();
        if (row.paid && existing !== undefined) {
          return toReservation(row, trip.userId, todayOf(ctx));
        }
        if (row.amountMinor === null || row.currency === null) {
          throw new ValidationError(PAID_WITHOUT_VALUE_MESSAGE);
        }
        const day = formatDay(row.startAt, row.timeZone);
        const prepared = await money.resolveMoney(ctx, trip, {
          day,
          amountMinor: row.amountMinor,
          currency: row.currency,
        });
        return core.mutate(
          ctx,
          {
            action: 'update',
            entityType: TRAVEL_RESERVATION_PAID_TYPE,
            entityId: id,
            summary: 'Reserva marcada como paga',
            snapshot: () => paidSnapshot(db, id) as never,
          },
          () => {
            money.createReservationExpenseSync(
              ctx,
              trip,
              {
                reservationId: id,
                category: TRAVEL_RESERVATION_CATEGORIES[row.type],
                description: row.title,
                day,
                amountMinor: row.amountMinor ?? 1,
                currency: row.currency ?? 'BRL',
              },
              prepared,
            );
            db.update(travelReservations)
              .set({ paid: true, revision: row.revision + 1, updatedAt: ctx.now() })
              .where(eq(travelReservations.id, id))
              .run();
            return toReservation(liveReservation(db, tripId, id), trip.userId, todayOf(ctx));
          },
        );
      }

      const expense = expenseOf();
      if (!row.paid && expense === undefined) {
        return toReservation(row, trip.userId, todayOf(ctx));
      }
      if (expense === undefined) {
        throw new ConflictError(UNPAY_MESSAGE);
      }
      const role = travelRoleOf(db, ctx.userId, trip);
      if (expense.paidByUserId !== ctx.userId && role !== 'owner') {
        throw new ConflictError(UNPAY_MESSAGE);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: TRAVEL_RESERVATION_PAID_TYPE,
          entityId: id,
          summary: 'Reserva desmarcada como paga',
          snapshot: () => paidSnapshot(db, id) as never,
        },
        () => {
          money.removeExpense(ctx, tripId, expense.id, { recordActivity: false });
          db.update(travelReservations)
            .set({
              paid: false,
              revision: row.revision + 1,
              updatedAt: ctx.now(),
            })
            .where(eq(travelReservations.id, id))
            .run();
          return toReservation(liveReservation(db, tripId, id), trip.userId, todayOf(ctx));
        },
      );
    },

    remove(ctx, tripId, id) {
      requireTrip(db, ctx, tripId, 'editor');
      liveReservation(db, tripId, id);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: TRAVEL_RESERVATION_DELETE_TYPE,
          entityId: id,
          summary: 'Reserva excluída',
          snapshot: () => deleteSnapshot(db, ctx.userId, id) as never,
        },
        () => {
          const now = ctx.now();
          db.update(travelExpenses)
            .set({ reservationId: null, ...touch(now) })
            .where(and(eq(travelExpenses.reservationId, id), isNull(travelExpenses.deletedAt)))
            .run();
          db.update(attachments)
            .set(softDelete(now))
            .where(
              and(
                eq(attachments.entityType, 'travel_reservation'),
                eq(attachments.entityId, id),
                isNull(attachments.deletedAt),
              ),
            )
            .run();
          db.update(travelReservations)
            .set(softDelete(now))
            .where(eq(travelReservations.id, id))
            .run();
          clearReminder(id);
        },
      );
    },

    async addFile(ctx, tripId, id, bytes, fileName) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      liveReservation(db, tripId, id);
      if (bytes.byteLength > MAX_FILE_BYTES) {
        throw new PayloadTooLargeError('O arquivo passa do limite de 50 MiB.');
      }
      if (bytes.byteLength === 0) {
        throw new ValidationError('O arquivo está vazio.');
      }
      const present = liveAttachments(db, id).length;
      if (present >= LIMITS.travelReservationFiles) {
        throw new ConflictError(
          `A reserva já tem ${String(LIMITS.travelReservationFiles)} anexos.`,
        );
      }
      const plain = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const mime = await detectMime(plain);
      const dimensions = imageDimensions(mime, plain);
      if (
        dimensions !== null &&
        dimensions.width * dimensions.height > MAX_IMAGE_MEGAPIXELS * 1_000_000
      ) {
        throw new ValidationError(
          `A imagem passa do limite de ${String(MAX_IMAGE_MEGAPIXELS)} megapixels.`,
        );
      }
      const fileId = newId();
      await core.fileStore.put(fileId, encryptBlob(core.filesKey, plain, fileId));
      try {
        return core.mutate(
          ctx,
          {
            action: 'create',
            entityType: TRAVEL_RESERVATION_FILE_TYPE,
            entityId: fileId,
            summary: 'Anexo da reserva enviado',
            snapshot: () => fileSnapshot(db, trip.userId, fileId) as never,
          },
          () => {
            const now = ctx.now();
            db.insert(files)
              .values({
                id: fileId,
                userId: trip.userId,
                createdAt: now,
                updatedAt: now,
                storageKey: fileId,
                sha256: createHash('sha256').update(plain).digest('hex'),
                mime,
                size: plain.length,
                originalName: sanitizeFileName(fileName),
                width: dimensions?.width ?? null,
                height: dimensions?.height ?? null,
                extractedText: null,
              })
              .run();
            db.insert(attachments)
              .values({
                id: newId(),
                userId: trip.userId,
                createdAt: now,
                updatedAt: now,
                fileId,
                entityType: 'travel_reservation',
                entityId: id,
                position: present,
              })
              .run();
            return { id: fileId, name: sanitizeFileName(fileName), size: plain.length, mime };
          },
        );
      } catch (error) {
        await core.fileStore.delete(fileId).catch(() => undefined);
        throw error;
      }
    },

    removeFile(ctx, tripId, id, fileId) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      liveReservation(db, tripId, id);
      const attachment = db
        .select({ id: attachments.id })
        .from(attachments)
        .where(
          and(
            eq(attachments.entityType, 'travel_reservation'),
            eq(attachments.entityId, id),
            eq(attachments.fileId, fileId),
            isNull(attachments.deletedAt),
          ),
        )
        .get();
      if (attachment === undefined) {
        throw new NotFoundError('Anexo não encontrado.');
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: TRAVEL_RESERVATION_FILE_TYPE,
          entityId: fileId,
          summary: 'Anexo da reserva excluído',
          snapshot: () => fileSnapshot(db, trip.userId, fileId) as never,
        },
        () => {
          const now = ctx.now();
          db.update(attachments)
            .set(softDelete(now))
            .where(eq(attachments.id, attachment.id))
            .run();
          db.update(files)
            .set(softDelete(now))
            .where(and(eq(files.id, fileId), eq(files.userId, trip.userId)))
            .run();
        },
      );
    },
  };
}
