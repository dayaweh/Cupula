import {
  and,
  asc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AgendaOccurrence, AgendaOccurrenceMeta, TravelStatus } from '@cupula/contracts';
import {
  cupolaMembers,
  travelItineraryItems,
  travelReservations,
  travelStops,
  travelTrips,
} from '@cupula/db';
import type { CupulaDatabase, TravelTrip } from '@cupula/db';
import { addDays, dayStartMs, formatDay, zonedDateTimeToInstant } from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import { effectiveRange } from '../../travel/dates.ts';
import type { TripRange } from '../../travel/dates.ts';
import { statusOf } from '../../travel/status.ts';
import { userTimeZone } from '../../services/settings.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

const TRAVEL_PALETTE = 'teal' as const;
const TRIP_ICON = 'plane' as const;
const ITEM_ICON = 'map-pin' as const;
const ITEM_DURATION_MS = 60 * 60_000;

export function travelVisibleFilter(db: CupulaDatabase, userId: string): SQL | undefined {
  return or(
    and(isNull(travelTrips.cupolaId), eq(travelTrips.userId, userId)),
    and(
      isNotNull(travelTrips.cupolaId),
      exists(
        db
          .select({ one: sql`1` })
          .from(cupolaMembers)
          .where(
            and(
              eq(cupolaMembers.cupolaId, travelTrips.cupolaId),
              eq(cupolaMembers.userId, userId),
              isNull(cupolaMembers.deletedAt),
            ),
          ),
      ),
    ),
  );
}

function reservationTitle(title: string, place: string | null): string {
  return place === null ? title : `${title} · ${place}`;
}

function tripOccurrence(row: TravelTrip, range: TripRange, status: TravelStatus): AgendaOccurrence {
  const start = dayStartMs(range.startDay, row.timeZone);
  return {
    kind: 'trip',
    id: row.id,
    occurrenceAt: start,
    title: row.name,
    start,
    end: dayStartMs(addDays(range.endDay, 1), row.timeZone),
    allDay: true,
    timeZone: row.timeZone,
    palette: TRAVEL_PALETTE,
    icon: TRIP_ICON,
    sourceId: null,
    navigable: true,
    meta: { tripId: row.id, tripName: row.name, tripStatus: status },
  };
}

export function createTravelProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'travel',
    label: 'Viagens',
    palettes: [TRAVEL_PALETTE],
    icon: TRIP_ICON,

    expand(ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const userZone = userTimeZone(db, ctx.userId);
      const today = formatDay(ctx.now(), userZone);
      const firstDay = formatDay(range.from, userZone);
      const lastDay = formatDay(range.to - 1, userZone);
      const wideFrom = addDays(firstDay, -1);
      const wideTo = addDays(lastDay, 1);
      const tripWindow = and(
        isNull(travelTrips.deletedAt),
        ne(travelTrips.status, 'cancelled'),
        travelVisibleFilter(db, ctx.userId),
        or(
          and(
            isNotNull(travelTrips.startDay),
            isNotNull(travelTrips.endDay),
            lte(travelTrips.startDay, wideTo),
            gte(travelTrips.endDay, wideFrom),
          ),
          exists(
            db
              .select({ one: sql`1` })
              .from(travelStops)
              .where(
                and(
                  eq(travelStops.tripId, travelTrips.id),
                  isNull(travelStops.deletedAt),
                  lte(travelStops.startDay, wideTo),
                  gte(travelStops.endDay, wideFrom),
                ),
              ),
          ),
        ),
      );

      const trips = db
        .select()
        .from(travelTrips)
        .where(tripWindow)
        .orderBy(asc(travelTrips.startDay), asc(travelTrips.id))
        .limit(budget.limit + 1)
        .all();
      if (trips.length === 0) {
        return [];
      }

      const tripIds = trips.map((row) => row.id);
      const stops = db
        .select({
          tripId: travelStops.tripId,
          startDay: travelStops.startDay,
          endDay: travelStops.endDay,
        })
        .from(travelStops)
        .where(and(inArray(travelStops.tripId, tripIds), isNull(travelStops.deletedAt)))
        .orderBy(
          asc(travelStops.tripId),
          asc(travelStops.position),
          asc(travelStops.startDay),
          asc(travelStops.id),
        )
        .all();
      const stopsByTrip = new Map<string, { startDay: string; endDay: string }[]>();
      for (const stop of stops) {
        const bucket = stopsByTrip.get(stop.tripId);
        if (bucket === undefined) {
          stopsByTrip.set(stop.tripId, [{ startDay: stop.startDay, endDay: stop.endDay }]);
        } else {
          bucket.push({ startDay: stop.startDay, endDay: stop.endDay });
        }
      }

      const confirmed = new Set(
        db
          .select({ tripId: travelReservations.tripId })
          .from(travelReservations)
          .where(
            and(
              inArray(travelReservations.tripId, tripIds),
              eq(travelReservations.status, 'confirmed'),
              isNull(travelReservations.deletedAt),
            ),
          )
          .groupBy(travelReservations.tripId)
          .all()
          .map((row) => row.tripId),
      );

      const result: AgendaOccurrence[] = [];
      const push = (item: AgendaOccurrence): void => {
        if (result.length > budget.limit) {
          return;
        }
        result.push(item);
      };

      const visible = new Map<string, TravelTrip & { range: TripRange }>();
      for (const row of trips) {
        const tripRange = effectiveRange(
          { startDay: row.startDay, endDay: row.endDay },
          stopsByTrip.get(row.id) ?? [],
        );
        if (tripRange === null) {
          continue;
        }
        const start = dayStartMs(tripRange.startDay, row.timeZone);
        const end = dayStartMs(addDays(tripRange.endDay, 1), row.timeZone);
        if (start >= range.to || end <= range.from) {
          continue;
        }
        visible.set(row.id, { ...row, range: tripRange });
        const status = statusOf({
          stored: row.status,
          range: tripRange,
          hasConfirmedReservation: confirmed.has(row.id),
          today,
        });
        push(tripOccurrence(row, tripRange, status));
      }

      const visibleIds = [...visible.keys()];
      if (visibleIds.length === 0) {
        result.sort(compareAgendaOccurrences);
        return result.slice(0, budget.limit + 1);
      }

      const reservations = db
        .select()
        .from(travelReservations)
        .where(
          and(
            inArray(travelReservations.tripId, visibleIds),
            isNull(travelReservations.deletedAt),
            ne(travelReservations.status, 'cancelled'),
            lte(travelReservations.startAt, range.to),
            gte(travelReservations.endAt, range.from),
          ),
        )
        .orderBy(asc(travelReservations.startAt), asc(travelReservations.id))
        .limit(budget.limit + 1)
        .all();

      for (const row of reservations) {
        const meta: AgendaOccurrenceMeta = {
          tripId: row.tripId,
          reservationId: row.id,
          reservationType: row.type,
          ...(row.place === null ? {} : { place: row.place }),
          ...(row.confirmationCode === null ? {} : { confirmationCode: row.confirmationCode }),
        };
        push({
          kind: 'trip_reservation',
          id: row.id,
          occurrenceAt: row.startAt,
          title: reservationTitle(row.title, row.place),
          start: row.startAt,
          end: row.endAt,
          allDay: false,
          timeZone: row.timeZone,
          palette: TRAVEL_PALETTE,
          icon: row.type === 'flight' ? TRIP_ICON : 'ticket',
          sourceId: null,
          navigable: true,
          meta,
        });
      }

      const items = db
        .select()
        .from(travelItineraryItems)
        .where(
          and(
            inArray(travelItineraryItems.tripId, visibleIds),
            isNull(travelItineraryItems.deletedAt),
            isNotNull(travelItineraryItems.day),
            isNotNull(travelItineraryItems.time),
            gte(travelItineraryItems.day, wideFrom),
            lte(travelItineraryItems.day, wideTo),
          ),
        )
        .orderBy(
          asc(travelItineraryItems.day),
          asc(travelItineraryItems.time),
          asc(travelItineraryItems.id),
        )
        .limit(budget.limit + 1)
        .all();

      for (const row of items) {
        const trip = visible.get(row.tripId);
        if (trip === undefined || row.day === null || row.time === null) {
          continue;
        }
        let start: number;
        try {
          start = zonedDateTimeToInstant(row.day, row.time, trip.timeZone);
        } catch {
          core.logger.warn('Item de roteiro com horário inválido; fora do feed.', {
            requestId: ctx.requestId,
            provider: 'travel',
          });
          continue;
        }
        if (start < range.from || start >= range.to) {
          continue;
        }
        push({
          kind: 'trip_item',
          id: row.id,
          occurrenceAt: start,
          title: row.title,
          start,
          end: start + ITEM_DURATION_MS,
          allDay: false,
          timeZone: trip.timeZone,
          palette: TRAVEL_PALETTE,
          icon: ITEM_ICON,
          sourceId: null,
          navigable: true,
          meta: {
            tripId: row.tripId,
            itemId: row.id,
            ...(row.place === null ? {} : { place: row.place }),
          },
        });
      }

      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
