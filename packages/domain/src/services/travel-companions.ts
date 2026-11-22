import { and, asc, eq, isNull } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type { PersonRef, TravelCompanion, TravelCompanionList } from '@cupula/contracts';
import { newId, people, scoped, softDelete, travelCompanions, touch } from '@cupula/db';
import type { CupulaDatabase, TravelCompanion as TravelCompanionRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { requireTrip } from '../travel/access.ts';

const MISSING_PERSON_MESSAGE = 'Pessoa não encontrada.';
const MISSING_COMPANION_MESSAGE = 'Companheiro não encontrado.';
const DUPLICATE_MESSAGE = 'A pessoa já é companheira da viagem.';
const TOO_MANY_MESSAGE = `Uma viagem tem no máximo ${String(LIMITS.travelCompanionsPerTrip)} companheiros.`;

export interface TravelCompanionsService {
  list(ctx: Ctx, tripId: string): TravelCompanionList;
  add(ctx: Ctx, tripId: string, personId: string): TravelCompanion;
  remove(ctx: Ctx, tripId: string, personId: string): { readonly ok: true };
}

function personRefOf(db: CupulaDatabase, userId: string, personId: string): PersonRef | null {
  const row = db
    .select({
      id: people.id,
      name: people.name,
      nickname: people.nickname,
      photoFileId: people.photoFileId,
    })
    .from(people)
    .where(and(scoped(people, userId), eq(people.id, personId)))
    .get();
  return row === undefined ? null : row;
}

function toCompanion(db: CupulaDatabase, userId: string, row: TravelCompanionRow): TravelCompanion {
  return {
    personId: row.personId,
    person: personRefOf(db, userId, row.personId),
    revision: row.revision,
  };
}

export function createTravelCompanionsService(core: Core): TravelCompanionsService {
  const { db } = core;

  function liveRow(ctx: Ctx, tripId: string, personId: string): TravelCompanionRow | undefined {
    return db
      .select()
      .from(travelCompanions)
      .where(
        and(
          eq(travelCompanions.userId, ctx.userId),
          eq(travelCompanions.tripId, tripId),
          eq(travelCompanions.personId, personId),
          isNull(travelCompanions.deletedAt),
        ),
      )
      .get();
  }

  return {
    list(ctx, tripId) {
      requireTrip(db, ctx, tripId, 'viewer');
      const rows = db
        .select()
        .from(travelCompanions)
        .where(
          and(
            eq(travelCompanions.userId, ctx.userId),
            eq(travelCompanions.tripId, tripId),
            isNull(travelCompanions.deletedAt),
          ),
        )
        .orderBy(asc(travelCompanions.createdAt), asc(travelCompanions.id))
        .all();
      return { items: rows.map((row) => toCompanion(db, ctx.userId, row)) };
    },

    add(ctx, tripId, personId) {
      requireTrip(db, ctx, tripId, 'viewer');
      const person = db
        .select({ id: people.id })
        .from(people)
        .where(and(scoped(people, ctx.userId), eq(people.id, personId)))
        .get();
      if (person === undefined) {
        throw new NotFoundError(MISSING_PERSON_MESSAGE);
      }
      if (liveRow(ctx, tripId, personId) !== undefined) {
        throw new ConflictError(DUPLICATE_MESSAGE);
      }
      const alive = db
        .select({ id: travelCompanions.id })
        .from(travelCompanions)
        .where(
          and(
            eq(travelCompanions.userId, ctx.userId),
            eq(travelCompanions.tripId, tripId),
            isNull(travelCompanions.deletedAt),
          ),
        )
        .all();
      if (alive.length >= LIMITS.travelCompanionsPerTrip) {
        throw new ConflictError(TOO_MANY_MESSAGE);
      }
      const id = newId();
      core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'travel_companion',
          entityId: id,
          summary: 'Companheiro adicionado',
        },
        () => {
          const now = ctx.now();
          db.insert(travelCompanions)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              tripId,
              personId,
              revision: 1,
            })
            .run();
        },
      );
      const row = db.select().from(travelCompanions).where(eq(travelCompanions.id, id)).get();
      if (row === undefined) {
        throw new NotFoundError(MISSING_COMPANION_MESSAGE);
      }
      return toCompanion(db, ctx.userId, row);
    },

    remove(ctx, tripId, personId) {
      requireTrip(db, ctx, tripId, 'viewer');
      const row = liveRow(ctx, tripId, personId);
      if (row === undefined) {
        throw new NotFoundError(MISSING_COMPANION_MESSAGE);
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'travel_companion',
          entityId: row.id,
          summary: 'Companheiro removido',
        },
        () => {
          const now = ctx.now();
          db.update(travelCompanions)
            .set({ ...softDelete(now), ...touch(now) })
            .where(eq(travelCompanions.id, row.id))
            .run();
        },
      );
      return { ok: true };
    },
  };
}
