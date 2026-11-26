import { and, asc, eq, isNull } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  TravelPlace,
  TravelPlaceCreateInput,
  TravelPlaceList,
  TravelPlaceListQuery,
  TravelPlaceTimeline,
  TravelPlaceUpdateInput,
  TravelPlaceVisitInput,
  TravelPlaceTripInput,
  TravelTripDetail,
} from '@cupula/contracts';
import {
  newId,
  dreamLinks,
  scoped,
  softDelete,
  travelItineraryItems,
  travelPlaces,
  touch,
} from '@cupula/db';
import type { TravelPlace as TravelPlaceRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { TRAVEL_PLACE_DELETE_TYPE, travelPlaceDeleteUndo } from '../entities.ts';
import { assertBelowLimit } from '../registry.ts';
import { requireTrip } from '../travel/access.ts';
import { counts, timeline as buildTimeline } from '../travel/places.ts';
import { dreamRefOf, dreamRefsOf } from './dream-links.ts';
import { createTravelTripsService } from './travel-trips.ts';

const MISSING_MESSAGE = 'Lugar não encontrado.';
const NAME_MESSAGE = 'Nome do lugar inválido.';
const CITY_MESSAGE = 'Cidade do lugar inválida.';
const COUNTRY_MESSAGE = 'País do lugar inválido.';
const NOTE_MESSAGE = 'Nota do lugar inválida.';
const COORDINATES_MESSAGE = 'Informe latitude e longitude juntas.';
const VISITED_DAY_MESSAGE = 'Lugar visitado exige o dia da visita.';
const ITEM_ORIGIN_MESSAGE = 'O item do roteiro não foi encontrado.';
const DREAM_MESSAGE = 'Só um lugar de Quero conhecer vira viagem sonho.';
const TOO_MANY_MESSAGE = `Você já tem ${String(LIMITS.travelPlaces)} lugares.`;
const CONFLICT_MESSAGE = 'O lugar mudou em outra aba. Recarregue antes de salvar.';

export interface TravelPlacesService {
  wishlist(ctx: Ctx, query?: TravelPlaceListQuery): TravelPlaceList;
  visited(ctx: Ctx, query?: TravelPlaceListQuery): TravelPlaceList;
  timeline(ctx: Ctx): TravelPlaceTimeline;
  create(ctx: Ctx, input: TravelPlaceCreateInput): TravelPlace;
  update(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    patch: Omit<TravelPlaceUpdateInput, 'baseRevision'>,
  ): TravelPlace;
  remove(ctx: Ctx, id: string): void;
  visit(ctx: Ctx, id: string, input: TravelPlaceVisitInput): TravelPlace;
  wish(ctx: Ctx, id: string): TravelPlace;
  createTripFromPlace(ctx: Ctx, id: string, input: TravelPlaceTripInput): TravelTripDetail;
  search(ctx: Ctx, term: string, limit: number): { readonly items: TravelPlace[] };
}

function toE6(value: number): number {
  return Math.round(value * 1_000_000);
}

function toPlace(row: TravelPlaceRow): TravelPlace {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    country: row.country,
    countryCode: row.countryCode as TravelPlace['countryCode'],
    lat: row.latE6 === null ? null : row.latE6 / 1_000_000,
    lon: row.lonE6 === null ? null : row.lonE6 / 1_000_000,
    note: row.note,
    kind: row.kind,
    tripId: row.tripId,
    itineraryItemId: row.itineraryItemId,
    visitedDay: row.visitedDay,
    revision: row.revision,
  };
}

function requiredText(value: string, max: number, message: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max || /\p{Cc}/u.test(trimmed)) {
    throw new ValidationError(message);
  }
  return trimmed;
}

function optionalText(
  value: string | null | undefined,
  max: number,
  message: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length > max || /\p{Cc}/u.test(trimmed)) {
    throw new ValidationError(message);
  }
  return trimmed;
}

export function createTravelPlacesService(core: Core): TravelPlacesService {
  const { db } = core;
  const trips = createTravelTripsService(core);

  function toPlaceFor(ctx: Ctx, row: TravelPlaceRow): TravelPlace {
    return { ...toPlace(row), dream: dreamRefOf(db, ctx, 'travel_place', row.id) };
  }

  function toPlacesFor(ctx: Ctx, rows: readonly TravelPlaceRow[]): TravelPlace[] {
    const refs = dreamRefsOf(
      db,
      ctx,
      'travel_place',
      rows.map((row) => row.id),
    );
    return rows.map((row) => ({ ...toPlace(row), dream: refs.get(row.id) ?? null }));
  }

  function ownPlace(ctx: Ctx, id: string): TravelPlaceRow {
    const row = db
      .select()
      .from(travelPlaces)
      .where(and(scoped(travelPlaces, ctx.userId), eq(travelPlaces.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    return row;
  }

  function assertRevision(row: TravelPlaceRow, baseRevision: number): void {
    if (row.revision !== baseRevision) {
      throw new ConflictError(CONFLICT_MESSAGE, {
        currentRevision: row.revision,
        updatedAt: row.updatedAt,
      });
    }
  }

  function itemOrigin(
    ctx: Ctx,
    tripId: string | null,
    itineraryItemId: string | null,
  ): { readonly tripId: string | null; readonly itineraryItemId: string | null } {
    if (itineraryItemId === null) {
      if (tripId !== null) {
        requireTrip(db, ctx, tripId, 'viewer');
      }
      return { tripId, itineraryItemId: null };
    }
    const item = db
      .select({ id: travelItineraryItems.id, tripId: travelItineraryItems.tripId })
      .from(travelItineraryItems)
      .where(
        and(eq(travelItineraryItems.id, itineraryItemId), isNull(travelItineraryItems.deletedAt)),
      )
      .get();
    if (item === undefined || (tripId !== null && item.tripId !== tripId)) {
      throw new NotFoundError(ITEM_ORIGIN_MESSAGE);
    }
    requireTrip(db, ctx, item.tripId, 'viewer');
    return { tripId: item.tripId, itineraryItemId: item.id };
  }

  function listOf(
    ctx: Ctx,
    kind: TravelPlace['kind'],
    query?: TravelPlaceListQuery,
  ): TravelPlaceList {
    const needle = query?.q?.trim().toLocaleLowerCase('pt-BR') ?? '';
    const rows = db
      .select()
      .from(travelPlaces)
      .where(and(scoped(travelPlaces, ctx.userId), eq(travelPlaces.kind, kind)))
      .orderBy(asc(travelPlaces.name), asc(travelPlaces.id))
      .all()
      .filter((row) => {
        if (needle.length === 0) {
          return true;
        }
        return `${row.name} ${row.city} ${row.country} ${row.note ?? ''}`
          .toLocaleLowerCase('pt-BR')
          .includes(needle);
      });
    return { items: toPlacesFor(ctx, rows), nextCursor: null };
  }

  return {
    wishlist(ctx, query) {
      return listOf(ctx, 'wish', query);
    },

    visited(ctx, query) {
      return listOf(ctx, 'visited', query);
    },

    timeline(ctx) {
      const places = toPlacesFor(
        ctx,
        db
          .select()
          .from(travelPlaces)
          .where(and(scoped(travelPlaces, ctx.userId), eq(travelPlaces.kind, 'visited')))
          .orderBy(asc(travelPlaces.visitedDay), asc(travelPlaces.name))
          .all(),
      );
      const summary = counts(places);
      return {
        countryCount: summary.countryCount,
        cityCount: summary.cityCount,
        years: buildTimeline(places).map((year) => ({
          year: year.year,
          countries: [...year.countries],
          places: [...year.places],
        })),
      };
    },

    create(ctx, input) {
      assertBelowLimit(db, travelPlaces, ctx.userId, LIMITS.travelPlaces, TOO_MANY_MESSAGE);
      const name = requiredText(input.name, LIMITS.travelPlaceName, NAME_MESSAGE);
      const city = requiredText(input.city, LIMITS.travelPlaceCity, CITY_MESSAGE);
      const country = requiredText(input.country, LIMITS.travelPlaceCountry, COUNTRY_MESSAGE);
      const note = optionalText(input.note, LIMITS.travelPlaceNote, NOTE_MESSAGE);
      const kind = input.kind ?? 'wish';
      const visitedDay = input.visitedDay ?? null;
      if (kind === 'visited' && visitedDay === null) {
        throw new ValidationError(VISITED_DAY_MESSAGE);
      }
      const latE6 = input.lat === undefined || input.lat === null ? null : toE6(input.lat);
      const lonE6 = input.lon === undefined || input.lon === null ? null : toE6(input.lon);
      if ((latE6 === null) !== (lonE6 === null)) {
        throw new ValidationError(COORDINATES_MESSAGE);
      }
      const origin =
        kind === 'visited'
          ? itemOrigin(ctx, input.tripId ?? null, input.itineraryItemId ?? null)
          : { tripId: null, itineraryItemId: null };
      const id = newId();
      core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'travel_place',
          entityId: id,
          summary: 'Lugar criado',
        },
        () => {
          const now = ctx.now();
          db.insert(travelPlaces)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              name,
              city,
              country,
              countryCode: input.countryCode ?? null,
              latE6,
              lonE6,
              note,
              kind,
              tripId: origin.tripId,
              itineraryItemId: origin.itineraryItemId,
              visitedDay,
              revision: 1,
            })
            .run();
        },
      );
      return toPlaceFor(ctx, ownPlace(ctx, id));
    },

    update(ctx, id, baseRevision, patch) {
      const row = ownPlace(ctx, id);
      assertRevision(row, baseRevision);
      const name =
        patch.name === undefined
          ? row.name
          : requiredText(patch.name, LIMITS.travelPlaceName, NAME_MESSAGE);
      const city =
        patch.city === undefined
          ? row.city
          : requiredText(patch.city, LIMITS.travelPlaceCity, CITY_MESSAGE);
      const country =
        patch.country === undefined
          ? row.country
          : requiredText(patch.country, LIMITS.travelPlaceCountry, COUNTRY_MESSAGE);
      const note =
        patch.note === undefined
          ? row.note
          : optionalText(patch.note, LIMITS.travelPlaceNote, NOTE_MESSAGE);
      const latE6 =
        patch.lat === undefined ? row.latE6 : patch.lat === null ? null : toE6(patch.lat);
      const lonE6 =
        patch.lon === undefined ? row.lonE6 : patch.lon === null ? null : toE6(patch.lon);
      if ((latE6 === null) !== (lonE6 === null)) {
        throw new ValidationError(COORDINATES_MESSAGE);
      }
      const visitedDay = patch.visitedDay === undefined ? row.visitedDay : patch.visitedDay;
      if (row.kind === 'visited' && visitedDay === null) {
        throw new ValidationError(VISITED_DAY_MESSAGE);
      }
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'travel_place',
          entityId: id,
          summary: 'Lugar alterado',
        },
        () => {
          db.update(travelPlaces)
            .set({
              name,
              city,
              country,
              countryCode: patch.countryCode === undefined ? row.countryCode : patch.countryCode,
              latE6,
              lonE6,
              note,
              visitedDay,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(travelPlaces.id, id))
            .run();
        },
      );
      return toPlaceFor(ctx, ownPlace(ctx, id));
    },

    remove(ctx, id) {
      ownPlace(ctx, id);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: TRAVEL_PLACE_DELETE_TYPE,
          entityId: id,
          summary: 'Lugar excluído',
          snapshot: () => travelPlaceDeleteUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          db.update(travelPlaces)
            .set({ ...softDelete(now), ...touch(now) })
            .where(eq(travelPlaces.id, id))
            .run();
          db.update(dreamLinks)
            .set({ ...softDelete(now), ...touch(now) })
            .where(
              and(
                eq(dreamLinks.targetType, 'travel_place'),
                eq(dreamLinks.targetId, id),
                isNull(dreamLinks.deletedAt),
              ),
            )
            .run();
          core.syncSearch(ctx.userId, 'travel_place', id, null);
        },
      );
    },

    visit(ctx, id, input) {
      const row = ownPlace(ctx, id);
      const origin = itemOrigin(ctx, input.tripId ?? null, input.itineraryItemId ?? null);
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'travel_place',
          entityId: id,
          summary: 'Lugar marcado como visitado',
        },
        () => {
          db.update(travelPlaces)
            .set({
              kind: 'visited',
              visitedDay: input.day,
              tripId: origin.tripId,
              itineraryItemId: origin.itineraryItemId,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(travelPlaces.id, id))
            .run();
        },
      );
      return toPlaceFor(ctx, ownPlace(ctx, id));
    },

    wish(ctx, id) {
      const row = ownPlace(ctx, id);
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'travel_place',
          entityId: id,
          summary: 'Lugar voltou para Quero conhecer',
        },
        () => {
          db.update(travelPlaces)
            .set({
              kind: 'wish',
              visitedDay: null,
              tripId: null,
              itineraryItemId: null,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(travelPlaces.id, id))
            .run();
        },
      );
      return toPlaceFor(ctx, ownPlace(ctx, id));
    },

    createTripFromPlace(ctx, id, input) {
      const row = ownPlace(ctx, id);
      if (row.kind !== 'wish') {
        throw new ValidationError(DREAM_MESSAGE);
      }
      return trips.create(ctx, {
        ...input,
        name: input.name ?? `${row.city}, ${row.country}`,
        status: 'dream',
        wishPlaceId: row.id,
      });
    },

    search(ctx, term, limit) {
      const needle = term.trim().toLocaleLowerCase('pt-BR');
      const capped = Math.max(1, Math.min(8, Math.trunc(limit)));
      if (needle.length === 0) {
        return { items: [] };
      }
      const items = db
        .select()
        .from(travelPlaces)
        .where(scoped(travelPlaces, ctx.userId))
        .orderBy(asc(travelPlaces.name), asc(travelPlaces.id))
        .all()
        .filter((place) =>
          `${place.name} ${place.city} ${place.country} ${place.note ?? ''}`
            .toLocaleLowerCase('pt-BR')
            .includes(needle),
        )
        .slice(0, capped);
      return { items: toPlacesFor(ctx, items) };
    },
  };
}
