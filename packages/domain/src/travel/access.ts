import { and, eq, isNull } from 'drizzle-orm';
import { cupolaMembers, cupolas, travelTrips } from '@cupula/db';
import type { CupulaDatabase, Cupola as CupolaRow, CupolaRole, TravelTrip } from '@cupula/db';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { assertRole } from '../projects/roles.ts';

export const MISSING_TRIP_MESSAGE = 'Viagem não encontrada.';
export const MISSING_CUPOLA_MESSAGE = 'Cúpula não encontrada.';

export interface TravelAccess {
  readonly row: TravelTrip;
  readonly role: CupolaRole;
  readonly cupolaId: string | null;
}

export function travelRoleOf(
  db: CupulaDatabase,
  userId: string,
  trip: Pick<TravelTrip, 'cupolaId' | 'userId'>,
): CupolaRole | null {
  if (trip.cupolaId === null) {
    return trip.userId === userId ? 'owner' : null;
  }
  const cupola = db
    .select({ id: cupolas.id })
    .from(cupolas)
    .where(and(eq(cupolas.id, trip.cupolaId), isNull(cupolas.deletedAt)))
    .get();
  if (cupola === undefined) {
    return null;
  }
  const membership = db
    .select({ role: cupolaMembers.role })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, trip.cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  return membership === undefined ? null : membership.role;
}

export function cupolaRoleOf(
  db: CupulaDatabase,
  userId: string,
  cupolaId: string,
): CupolaRole | null {
  const cupola = db
    .select()
    .from(cupolas)
    .where(and(eq(cupolas.id, cupolaId), isNull(cupolas.deletedAt)))
    .get();
  if (cupola === undefined) {
    return null;
  }
  return cupolaRoleIn(db, userId, cupola);
}

export function cupolaRoleIn(
  db: CupulaDatabase,
  userId: string,
  cupola: Pick<CupolaRow, 'id' | 'isPersonal' | 'userId'>,
): CupolaRole | null {
  const membership = db
    .select({ role: cupolaMembers.role })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, cupola.id),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  if (membership !== undefined) {
    return membership.role;
  }
  return cupola.isPersonal && cupola.userId === userId ? 'owner' : null;
}

export function requireTrip(
  db: CupulaDatabase,
  ctx: Ctx,
  tripId: string,
  minimum: CupolaRole = 'viewer',
): TravelAccess {
  const row = db
    .select()
    .from(travelTrips)
    .where(and(eq(travelTrips.id, tripId), isNull(travelTrips.deletedAt)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_TRIP_MESSAGE);
  }
  const role = travelRoleOf(db, ctx.userId, row);
  if (role === null) {
    throw new NotFoundError(MISSING_TRIP_MESSAGE);
  }
  assertRole(role, minimum);
  return { row, role, cupolaId: row.cupolaId };
}

export function loadTripForRead(db: CupulaDatabase, ctx: Ctx, tripId: string): TravelTrip {
  return requireTrip(db, ctx, tripId, 'viewer').row;
}

export function loadTripForEdit(db: CupulaDatabase, ctx: Ctx, tripId: string): TravelTrip {
  return requireTrip(db, ctx, tripId, 'editor').row;
}

export function loadTripForOwn(db: CupulaDatabase, ctx: Ctx, tripId: string): TravelTrip {
  return requireTrip(db, ctx, tripId, 'owner').row;
}
