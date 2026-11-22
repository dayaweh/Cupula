import { and, asc, eq, isNull, max, sql } from 'drizzle-orm';
import { LIMITS, safeEventLink, travelItineraryDayIssue } from '@cupula/contracts';
import type {
  TravelItinerary,
  TravelItineraryItemCreateInput,
  TravelItineraryItemUpdateInput,
  TravelItineraryMoveInput,
} from '@cupula/contracts';
import {
  newId,
  pages,
  softDelete,
  travelItineraryItems,
  travelReservations,
  travelStops,
  travelTrips,
  touch,
} from '@cupula/db';
import type { TravelItineraryItem as TravelItineraryItemRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { travelItineraryMoveSnapshot } from '../entities.ts';
import { loadTripForRead, requireTrip } from '../travel/access.ts';
import { effectiveRange, tripDays } from '../travel/dates.ts';
import { groupByDay, moveWithin } from '../travel/itinerary.ts';
import type { ManualItineraryItem } from '../travel/itinerary.ts';
import { createTasksService } from './tasks.ts';

const MISSING_ITEM_MESSAGE = 'Item do roteiro não encontrado.';
const CONFLICT_MESSAGE = 'O item mudou em outra aba. Recarregue antes de salvar.';
const TITLE_MESSAGE = 'Título do item inválido.';
const TIME_MESSAGE = 'Horário do item inválido.';
const PLACE_MESSAGE = 'Local do item inválido.';
const NOTE_MESSAGE = 'Nota do item inválida.';
const LINK_MESSAGE = 'Link inválido: use http ou https.';
const BEFORE_MESSAGE = 'O item de referência precisa estar no dia de destino.';
const TOO_MANY_ITEMS_MESSAGE = `Uma viagem tem no máximo ${String(
  LIMITS.travelItineraryItemsPerTrip,
)} itens de roteiro.`;
const TOO_MANY_VAULT_ITEMS_MESSAGE = `Você já tem ${String(
  LIMITS.travelItineraryItems,
)} itens de roteiro.`;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface TravelItineraryService {
  days(ctx: Ctx, tripId: string): TravelItinerary;
  create(ctx: Ctx, tripId: string, input: TravelItineraryItemCreateInput): ManualItineraryItem;
  update(
    ctx: Ctx,
    tripId: string,
    itemId: string,
    baseRevision: number,
    patch: Omit<TravelItineraryItemUpdateInput, 'baseRevision'>,
  ): ManualItineraryItem;
  remove(ctx: Ctx, tripId: string, itemId: string): void;
  move(
    ctx: Ctx,
    tripId: string,
    itemId: string,
    input: TravelItineraryMoveInput,
  ): ManualItineraryItem;
  toTask(ctx: Ctx, tripId: string, itemId: string): { readonly taskId: string };
}

function toManual(row: TravelItineraryItemRow): ManualItineraryItem {
  return {
    id: row.id,
    day: row.day,
    position: row.position,
    title: row.title,
    time: row.time,
    place: row.place,
    note: row.note,
    link: row.link,
    derived: false,
    revision: row.revision,
  };
}

export function createTravelItineraryService(core: Core): TravelItineraryService {
  const { db } = core;
  const tasksService = createTasksService(core);

  function tripRange(tripId: string): { startDay: string; endDay: string } | null {
    const trip = db
      .select({ startDay: travelTrips.startDay, endDay: travelTrips.endDay })
      .from(travelTrips)
      .where(eq(travelTrips.id, tripId))
      .get();
    const stops = db
      .select({
        startDay: travelStops.startDay,
        endDay: travelStops.endDay,
      })
      .from(travelStops)
      .where(and(eq(travelStops.tripId, tripId), isNull(travelStops.deletedAt)))
      .orderBy(asc(travelStops.position), asc(travelStops.id))
      .all();
    return effectiveRange(
      {
        startDay: trip?.startDay ?? null,
        endDay: trip?.endDay ?? null,
      },
      stops,
    );
  }

  function assertTitle(title: string): string {
    const trimmed = title.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > LIMITS.travelItineraryTitle ||
      /\p{Cc}/u.test(trimmed)
    ) {
      throw new ValidationError(TITLE_MESSAGE);
    }
    return trimmed;
  }

  function assertTime(time: string | null): string | null {
    if (time !== null && !TIME_PATTERN.test(time)) {
      throw new ValidationError(TIME_MESSAGE);
    }
    return time;
  }

  function assertPlace(place: string | null): string | null {
    if (place === null) {
      return null;
    }
    const trimmed = place.trim();
    if (trimmed.length > LIMITS.travelItineraryPlace || /\p{Cc}/u.test(trimmed)) {
      throw new ValidationError(PLACE_MESSAGE);
    }
    return trimmed.length === 0 ? null : trimmed;
  }

  function assertNote(note: string | null): string | null {
    if (note === null) {
      return null;
    }
    if (note.length > LIMITS.travelItineraryNote) {
      throw new ValidationError(NOTE_MESSAGE);
    }
    return note;
  }

  function assertLink(link: string | null): string | null {
    if (link === null) {
      return null;
    }
    const trimmed = link.trim();
    if (trimmed.length > LIMITS.travelItineraryLink || safeEventLink(trimmed) === null) {
      throw new ValidationError(LINK_MESSAGE);
    }
    return trimmed;
  }

  function assertDay(day: string | null, tripId: string): void {
    const range = tripRange(tripId);
    const issue = travelItineraryDayIssue(day, range?.startDay ?? null, range?.endDay ?? null);
    if (issue !== null) {
      throw new ValidationError(issue);
    }
  }

  function liveItem(tripId: string, itemId: string): TravelItineraryItemRow {
    const row = db
      .select()
      .from(travelItineraryItems)
      .where(
        and(
          eq(travelItineraryItems.id, itemId),
          eq(travelItineraryItems.tripId, tripId),
          isNull(travelItineraryItems.deletedAt),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_ITEM_MESSAGE);
    }
    return row;
  }

  function liveRows(tripId: string): TravelItineraryItemRow[] {
    return db
      .select()
      .from(travelItineraryItems)
      .where(and(eq(travelItineraryItems.tripId, tripId), isNull(travelItineraryItems.deletedAt)))
      .orderBy(
        asc(travelItineraryItems.day),
        asc(travelItineraryItems.position),
        asc(travelItineraryItems.id),
      )
      .all();
  }

  function nextPosition(tripId: string, day: string | null): number {
    const row = db
      .select({ value: max(travelItineraryItems.position) })
      .from(travelItineraryItems)
      .where(
        and(
          eq(travelItineraryItems.tripId, tripId),
          day === null ? isNull(travelItineraryItems.day) : eq(travelItineraryItems.day, day),
          isNull(travelItineraryItems.deletedAt),
        ),
      )
      .get();
    return (row?.value ?? -1) + 1;
  }

  function assertItemLimit(tripId: string, ownerId: string): void {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(travelItineraryItems)
      .where(and(eq(travelItineraryItems.tripId, tripId), isNull(travelItineraryItems.deletedAt)))
      .get();
    if ((row?.n ?? 0) >= LIMITS.travelItineraryItemsPerTrip) {
      throw new ConflictError(TOO_MANY_ITEMS_MESSAGE);
    }
    const total = db
      .select({ n: sql<number>`count(*)` })
      .from(travelItineraryItems)
      .innerJoin(travelTrips, eq(travelTrips.id, travelItineraryItems.tripId))
      .where(
        and(
          eq(travelTrips.userId, ownerId),
          isNull(travelTrips.deletedAt),
          isNull(travelItineraryItems.deletedAt),
        ),
      )
      .get();
    if ((total?.n ?? 0) >= LIMITS.travelItineraryItems) {
      throw new ConflictError(TOO_MANY_VAULT_ITEMS_MESSAGE);
    }
  }

  return {
    days(ctx, tripId) {
      const trip = loadTripForRead(db, ctx, tripId);
      const stops = db
        .select()
        .from(travelStops)
        .where(and(eq(travelStops.tripId, tripId), isNull(travelStops.deletedAt)))
        .orderBy(asc(travelStops.position), asc(travelStops.id))
        .all();
      const range = effectiveRange(trip, stops);
      const days = tripDays(range, trip.timeZone);
      const items = liveRows(tripId).map(toManual);
      const reservations = db
        .select({
          id: travelReservations.id,
          type: travelReservations.type,
          title: travelReservations.title,
          startAt: travelReservations.startAt,
          timeZone: travelReservations.timeZone,
          place: travelReservations.place,
          status: travelReservations.status,
        })
        .from(travelReservations)
        .where(and(eq(travelReservations.tripId, tripId), isNull(travelReservations.deletedAt)))
        .all();
      const grouped = groupByDay(items, reservations, days);
      return {
        days: grouped.days.map((group) => ({ day: group.day, items: [...group.items] })),
        undated: { day: null, items: [...grouped.undated.items] },
      };
    },

    create(ctx, tripId, input) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      assertDay(input.day, tripId);
      const title = assertTitle(input.title);
      const time = assertTime(input.time ?? null);
      const place = assertPlace(input.place ?? null);
      const note = assertNote(input.note ?? null);
      const link = assertLink(input.link ?? null);
      const position = input.position ?? nextPosition(tripId, input.day);
      const id = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'travel_itinerary_item',
          entityId: id,
          summary: 'Item do roteiro criado',
        },
        () => {
          assertItemLimit(tripId, trip.userId);
          const now = ctx.now();
          db.insert(travelItineraryItems)
            .values({
              id,
              userId: trip.userId,
              createdAt: now,
              updatedAt: now,
              tripId,
              day: input.day,
              position,
              title,
              time,
              place,
              note,
              link,
              revision: 1,
            })
            .run();
          return toManual(liveItem(tripId, id));
        },
      );
    },

    update(ctx, tripId, itemId, baseRevision, patch) {
      requireTrip(db, ctx, tripId, 'editor');
      const row = liveItem(tripId, itemId);
      if (row.revision !== baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const day = patch.day === undefined ? row.day : patch.day;
      assertDay(day, tripId);
      const values = {
        day,
        title: patch.title === undefined ? row.title : assertTitle(patch.title),
        time: patch.time === undefined ? row.time : assertTime(patch.time),
        place: patch.place === undefined ? row.place : assertPlace(patch.place),
        note: patch.note === undefined ? row.note : assertNote(patch.note),
        link: patch.link === undefined ? row.link : assertLink(patch.link),
        revision: row.revision + 1,
      };
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'travel_itinerary_item',
          entityId: itemId,
          summary: 'Item do roteiro alterado',
        },
        () => {
          db.update(travelItineraryItems)
            .set({ ...values, ...touch(ctx.now()) })
            .where(eq(travelItineraryItems.id, itemId))
            .run();
          return toManual(liveItem(tripId, itemId));
        },
      );
    },

    remove(ctx, tripId, itemId) {
      requireTrip(db, ctx, tripId, 'editor');
      liveItem(tripId, itemId);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'travel_itinerary_item',
          entityId: itemId,
          summary: 'Item do roteiro excluído',
        },
        () => {
          db.update(travelItineraryItems)
            .set(softDelete(ctx.now()))
            .where(eq(travelItineraryItems.id, itemId))
            .run();
        },
      );
    },

    move(ctx, tripId, itemId, input) {
      requireTrip(db, ctx, tripId, 'editor');
      const row = liveItem(tripId, itemId);
      if (row.revision !== input.baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      assertDay(input.day, tripId);
      const rows = liveRows(tripId);
      if (input.beforeId !== null) {
        const before = rows.find((item) => item.id === input.beforeId);
        if (before === undefined || before.day !== input.day) {
          throw new ValidationError(BEFORE_MESSAGE);
        }
      }
      const result = moveWithin(
        rows.map((item) => ({ id: item.id, day: item.day, position: item.position })),
        itemId,
        input.day,
        input.beforeId,
      );
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'travel_itinerary_move',
          entityId: itemId,
          summary: 'Item do roteiro movido',
          snapshot: () => travelItineraryMoveSnapshot(db, ctx.userId, itemId),
        },
        () => {
          const now = ctx.now();
          for (const placement of result.next) {
            db.update(travelItineraryItems)
              .set({
                day: placement.day,
                position: placement.position,
                revision: sql`${travelItineraryItems.revision} + 1`,
                ...touch(now),
              })
              .where(eq(travelItineraryItems.id, placement.id))
              .run();
          }
        },
      );
      return toManual(liveItem(tripId, itemId));
    },

    toTask(ctx, tripId, itemId) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      const item = liveItem(tripId, itemId);
      const page =
        trip.pageId === null
          ? undefined
          : db
              .select({ id: pages.id, userId: pages.userId })
              .from(pages)
              .where(and(eq(pages.id, trip.pageId), isNull(pages.deletedAt)))
              .get();
      const pageId = page !== undefined && page.userId === ctx.userId ? page.id : null;
      const task = tasksService.create(ctx, {
        title: item.title,
        ...(pageId === null ? {} : { pageId }),
      });
      return { taskId: task.id };
    },
  };
}
