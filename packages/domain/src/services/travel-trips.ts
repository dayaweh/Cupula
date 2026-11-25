import { and, asc, eq, exists, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import {
  LIMITS,
  MONEY_MAX_CENTS,
  TRAVEL_BUDGET_CATEGORIES,
  TRAVEL_STORED_STATUSES,
  editorDocSchema,
  travelDayRangeIssues,
} from '@cupula/contracts';
import type {
  EditorBlock,
  EditorDoc,
  PersonRef,
  TravelBudgetSummary,
  TravelChecklist,
  TravelOverview,
  TravelOverviewTrip,
  TravelPlace,
  TravelReservation,
  TravelStop,
  TravelTrip,
  TravelTripCounts,
  TravelTripCreateInput,
  TravelTripDetail,
  TravelTripImpact,
  TravelTripList,
  TravelTripListQuery,
  TravelTripUpdateInput,
} from '@cupula/contracts';
import {
  attachments,
  cupolaMembers,
  cupolas,
  DEFAULT_TRAVEL_CHECKLISTS,
  ensureTravelChecklistTemplates,
  financeAccounts,
  financeTransactions,
  files,
  goals,
  dreamLinks,
  lifeAreas,
  newId,
  pageContents,
  pages,
  people,
  projects,
  softDelete,
  taggings,
  tags,
  travelBudgets,
  travelChecklistItems,
  travelChecklists,
  travelChecklistTemplateItems,
  travelChecklistTemplates,
  travelCompanions,
  travelExpenses,
  travelItineraryItems,
  travelPhotos,
  travelPlaces,
  travelReservations,
  travelStops,
  travelTrips,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  TravelReservation as TravelReservationRow,
  TravelStop as TravelStopRow,
  TravelTrip as TravelTripRow,
} from '@cupula/db';
import { assertSupportedTimeZone, daysBetween, formatDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  ForbiddenError,
  isUniqueViolation,
  NotFoundError,
  ValidationError,
} from '../errors.ts';
import { travelTripDeleteSnapshot } from '../entities.ts';
import { builtinNoteTemplateDoc } from '../note-templates.ts';
import { canEdit, canOwn } from '../projects/roles.ts';
import { assertBelowLimit, toJsonObject } from '../registry.ts';
import type { JsonObject } from '@cupula/db';
import { cupolaRoleOf, requireTrip, travelRoleOf } from '../travel/access.ts';
import {
  daysOutside,
  effectiveRange,
  daysUntil as daysUntilRange,
  tripDays,
  tripDurationDays,
} from '../travel/dates.ts';
import { derivedReservationItem } from '../travel/itinerary.ts';
import { statusOf } from '../travel/status.ts';
import { createPagesService, storedPageContent } from './pages.ts';
import { createRemindersService } from './reminders.ts';
import { createTravelMoneyService } from './travel-money.ts';
import { createTravelReservationsService } from './travel-reservations.ts';
import { dreamRefOf } from './dream-links.ts';
import { userTimeZone } from './settings.ts';

const CONFLICT_MESSAGE = 'A viagem mudou em outra aba. Recarregue antes de salvar.';
const MISSING_PHOTO_MESSAGE = 'Foto não encontrada.';
const MISSING_AREA_MESSAGE = 'Área da vida não encontrada.';
const MISSING_GOAL_MESSAGE = 'Meta não encontrada.';
const MISSING_ACCOUNT_MESSAGE = 'Conta não encontrada.';
const ARCHIVED_ACCOUNT_MESSAGE = 'A conta está arquivada. Escolha outra.';
const MISSING_PLACE_MESSAGE = 'Lugar não encontrado.';
const MISSING_PAGE_MESSAGE = 'Nota não encontrada.';
const MISSING_TAG_MESSAGE = 'Tag não encontrada.';
const NAME_MESSAGE = 'Nome da viagem inválido.';
const CUPOLA_MOVE_MESSAGE = 'Não dá para mover a viagem de cúpula nesta fase.';
const ACCOUNT_OWNER_MESSAGE = 'Só o dono da viagem troca a conta padrão.';
const TOO_MANY_TRIPS_MESSAGE = `Você já tem ${String(LIMITS.travelTrips)} viagens.`;
const TOO_MANY_STOPS_MESSAGE = `Uma viagem tem no máximo ${String(LIMITS.travelStopsPerTrip)} paradas.`;
const CURSOR_MESSAGE = 'Cursor de paginação inválido.';
const NOTE_TEMPLATE_MESSAGE = 'O modelo de viagem não está disponível.';
const TRAVEL_COVER_TYPE = 'travel_cover';
const TRAVEL_TRIP_EDIT_TYPE = 'travel_trip_edit';
const EDIT_SNAPSHOT_MESSAGE = 'Retrato da edição de viagem inválido.';

interface StopWrite {
  readonly city: string;
  readonly country: string;
  readonly countryCode: string | null;
  readonly startDay: string;
  readonly endDay: string;
  readonly timeZone: string | null;
  readonly latE6: number | null;
  readonly lonE6: number | null;
  readonly position: number;
}

interface TripBag {
  readonly stops: readonly TravelStopRow[];
  readonly tagIds: readonly string[];
  readonly counts: TravelTripCounts;
  readonly confirmed: boolean;
  readonly page: { id: string; title: string } | null;
  readonly destination: { city: string; country: string } | null;
  readonly nextReservation: TravelTrip['nextReservation'];
  readonly checklist: TravelTrip['checklist'];
}

interface CoverSnapshot {
  readonly tripId: string;
  readonly coverFileId: string | null;
}

export interface TravelTripsService {
  list(ctx: Ctx, query: TravelTripListQuery): TravelTripList;
  get(ctx: Ctx, id: string): TravelTripDetail;
  overview(ctx: Ctx): TravelOverview;
  create(ctx: Ctx, input: TravelTripCreateInput): TravelTripDetail;
  update(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    patch: Omit<TravelTripUpdateInput, 'baseRevision'>,
  ): TravelTripDetail;
  remove(ctx: Ctx, id: string): TravelTripImpact;
  reorder(ctx: Ctx, ids: readonly string[]): void;
  setCover(ctx: Ctx, id: string, photoId: string, baseRevision: number): TravelTripDetail;
  setArea(ctx: Ctx, id: string, lifeAreaId: string | null): TravelTripDetail;
  setGoal(ctx: Ctx, id: string, goalId: string | null): TravelTripDetail;
  setDefaultAccount(ctx: Ctx, id: string, accountId: string | null): TravelTripDetail;
  setPage(ctx: Ctx, id: string, pageId: string | null): TravelTripDetail;
  impact(ctx: Ctx, id: string): TravelTripImpact;
}

function emptyCounts(): TravelTripCounts {
  return { stops: 0, reservations: 0, expenses: 0, photos: 0 };
}

function liveStopsOf(db: CupulaDatabase, tripIds: readonly string[]): TravelStopRow[] {
  if (tripIds.length === 0) {
    return [];
  }
  return db
    .select()
    .from(travelStops)
    .where(and(inArray(travelStops.tripId, [...tripIds]), isNull(travelStops.deletedAt)))
    .orderBy(asc(travelStops.position), asc(travelStops.id))
    .all();
}

function groupStops(rows: readonly TravelStopRow[]): Map<string, TravelStopRow[]> {
  const map = new Map<string, TravelStopRow[]>();
  for (const row of rows) {
    const bucket = map.get(row.tripId);
    if (bucket === undefined) {
      map.set(row.tripId, [row]);
    } else {
      bucket.push(row);
    }
  }
  return map;
}

function readCounts(db: CupulaDatabase, tripIds: readonly string[]): Map<string, TravelTripCounts> {
  const map = new Map<string, TravelTripCounts>();
  for (const id of tripIds) {
    map.set(id, emptyCounts());
  }
  if (tripIds.length === 0) {
    return map;
  }
  const count = sql<number>`count(*)`;
  const bump = (tripId: string, key: keyof TravelTripCounts, n: number): void => {
    const current = map.get(tripId);
    if (current !== undefined) {
      map.set(tripId, { ...current, [key]: n });
    }
  };
  const sources = [
    {
      table: travelStops,
      column: travelStops.tripId,
      deletedAt: travelStops.deletedAt,
      key: 'stops',
    },
    {
      table: travelReservations,
      column: travelReservations.tripId,
      deletedAt: travelReservations.deletedAt,
      key: 'reservations',
    },
    {
      table: travelExpenses,
      column: travelExpenses.tripId,
      deletedAt: travelExpenses.deletedAt,
      key: 'expenses',
    },
    {
      table: travelPhotos,
      column: travelPhotos.tripId,
      deletedAt: travelPhotos.deletedAt,
      key: 'photos',
    },
  ] as const;
  for (const source of sources) {
    const rows = db
      .select({ tripId: source.column, n: count })
      .from(source.table)
      .where(and(inArray(source.column, [...tripIds]), isNull(source.deletedAt)))
      .groupBy(source.column)
      .all();
    for (const row of rows) {
      if (typeof row.tripId === 'string') {
        bump(row.tripId, source.key, row.n);
      }
    }
  }
  return map;
}

function confirmedTrips(db: CupulaDatabase, tripIds: readonly string[]): Set<string> {
  if (tripIds.length === 0) {
    return new Set();
  }
  const rows = db
    .select({ tripId: travelReservations.tripId })
    .from(travelReservations)
    .where(
      and(
        inArray(travelReservations.tripId, [...tripIds]),
        eq(travelReservations.status, 'confirmed'),
        isNull(travelReservations.deletedAt),
      ),
    )
    .groupBy(travelReservations.tripId)
    .all();
  return new Set(rows.map((row) => row.tripId));
}

function readTagIds(
  db: CupulaDatabase,
  ownerId: string,
  tripIds: readonly string[],
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const id of tripIds) {
    map.set(id, []);
  }
  if (tripIds.length === 0) {
    return map;
  }
  const rows = db
    .select({ entityId: taggings.entityId, tagId: taggings.tagId })
    .from(taggings)
    .innerJoin(tags, and(eq(tags.id, taggings.tagId), isNull(tags.deletedAt)))
    .where(
      and(
        eq(taggings.userId, ownerId),
        eq(taggings.entityType, 'travel_trip'),
        inArray(taggings.entityId, [...tripIds]),
        isNull(taggings.deletedAt),
      ),
    )
    .orderBy(asc(taggings.tagId))
    .all();
  for (const row of rows) {
    const bucket = map.get(row.entityId);
    if (bucket !== undefined) {
      bucket.push(row.tagId);
    }
  }
  return map;
}

function toStop(row: TravelStopRow): TravelStop {
  return {
    id: row.id,
    tripId: row.tripId,
    city: row.city,
    country: row.country,
    countryCode: row.countryCode as TravelStop['countryCode'],
    startDay: row.startDay,
    endDay: row.endDay,
    timeZone: row.timeZone,
    lat: row.latE6 === null ? null : row.latE6 / 1_000_000,
    lon: row.lonE6 === null ? null : row.lonE6 / 1_000_000,
    position: row.position,
    revision: row.revision,
  };
}

function toPlaceRow(row: {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly country: string;
  readonly countryCode: string | null;
  readonly latE6: number | null;
  readonly lonE6: number | null;
  readonly note: string | null;
  readonly kind: 'wish' | 'visited';
  readonly tripId: string | null;
  readonly itineraryItemId: string | null;
  readonly visitedDay: string | null;
  readonly revision: number;
}): TravelPlace {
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

function codeFromPlace(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const folded = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return folded.length === 0 ? null : folded.slice(0, 3);
}

function sameDigits(value: number): number {
  return Math.round(value * 1_000_000);
}

function headingText(block: EditorBlock): string {
  if (block.type !== 'heading') {
    return '';
  }
  const nodes = block.content ?? [];
  return nodes.map((node) => (node.type === 'text' ? node.text : '')).join('');
}

function isDiaryHeading(block: EditorBlock): boolean {
  return block.type === 'heading' && block.attrs.level === 1 && headingText(block) === 'Diário';
}

function dayHeading(day: string, number: number): EditorBlock {
  return {
    type: 'heading',
    attrs: { blockId: newId(), level: 2 },
    content: [{ type: 'text', text: `Dia ${String(number)} — ${day}` }],
  };
}

interface DiaryResult {
  readonly doc: EditorDoc;
  readonly changed: boolean;
}

function ensureDiary(doc: EditorDoc, days: readonly string[]): DiaryResult {
  const content: EditorBlock[] = [...doc.content];
  let diaryIndex = content.findIndex(isDiaryHeading);
  let changed = false;
  if (diaryIndex < 0) {
    content.push({
      type: 'heading',
      attrs: { blockId: newId(), level: 1 },
      content: [{ type: 'text', text: 'Diário' }],
    });
    diaryIndex = content.length - 1;
    changed = true;
  }
  const known = new Set<string>();
  let sectionEnd = content.length;
  for (let index = diaryIndex + 1; index < content.length; index += 1) {
    const block = content[index];
    if (block === undefined) {
      continue;
    }
    if (block.type === 'heading' && block.attrs.level === 1) {
      sectionEnd = index;
      break;
    }
    if (block.type === 'heading' && block.attrs.level === 2) {
      const match = /^Dia \d+ — (\d{4}-\d{2}-\d{2})$/.exec(headingText(block));
      if (match?.[1] !== undefined) {
        known.add(match[1]);
      }
    }
  }
  const added: EditorBlock[] = [];
  days.forEach((day, index) => {
    if (known.has(day)) {
      return;
    }
    added.push(dayHeading(day, index + 1));
    changed = true;
  });
  content.splice(sectionEnd, 0, ...added);
  return { doc: { ...doc, content }, changed };
}

function coverSnapshotOf(db: CupulaDatabase, tripId: string): JsonObject {
  const row = db
    .select({ coverFileId: travelTrips.coverFileId })
    .from(travelTrips)
    .where(eq(travelTrips.id, tripId))
    .get();
  return { kind: 'cover', tripId, coverFileId: row?.coverFileId ?? null };
}

function coverEntryState(db: CupulaDatabase, entityId: string): JsonObject {
  const photo = db
    .select({ tripId: travelPhotos.tripId })
    .from(travelPhotos)
    .where(eq(travelPhotos.id, entityId))
    .get();
  if (photo === undefined) {
    return coverSnapshotOf(db, entityId);
  }
  const rows = db
    .select({
      id: travelPhotos.id,
      position: travelPhotos.position,
      revision: travelPhotos.revision,
    })
    .from(travelPhotos)
    .where(and(eq(travelPhotos.tripId, photo.tripId), isNull(travelPhotos.deletedAt)))
    .orderBy(asc(travelPhotos.position), asc(travelPhotos.id))
    .all();
  return {
    kind: 'order',
    tripId: photo.tripId,
    coverFileId: null,
    positions: rows.map((row) => ({
      id: row.id,
      position: row.position,
      revision: row.revision,
    })),
  };
}

function readCoverSnapshot(snapshot: JsonObject): CoverSnapshot {
  const tripId = snapshot.tripId;
  const coverFileId = snapshot.coverFileId;
  if (typeof tripId !== 'string') {
    throw new ValidationError('Retrato da capa da viagem inválido.');
  }
  if (coverFileId !== null && typeof coverFileId !== 'string') {
    throw new ValidationError('Retrato da capa da viagem inválido.');
  }
  return { tripId, coverFileId };
}

function restoreCoverEntry(db: CupulaDatabase, snapshot: JsonObject, now: number): void {
  if (snapshot.kind === 'order') {
    const positions = snapshot.positions;
    if (!Array.isArray(positions)) {
      throw new ValidationError('Retrato da ordem das fotos inválido.');
    }
    for (const value of positions) {
      const entry = snapshotObject(value);
      db.update(travelPhotos)
        .set({
          position: snapshotInteger(entry.position),
          revision: snapshotInteger(entry.revision),
          updatedAt: now,
        })
        .where(eq(travelPhotos.id, snapshotText(entry.id)))
        .run();
    }
    return;
  }
  const state = readCoverSnapshot(snapshot);
  db.update(travelTrips)
    .set({ coverFileId: state.coverFileId, updatedAt: now })
    .where(eq(travelTrips.id, state.tripId))
    .run();
}

interface TripEditItemState {
  readonly id: string;
  readonly day: string | null;
  readonly position: number;
  readonly revision: number;
}

interface TripEditSnapshotState {
  readonly kind: 'trip';
  readonly trip: JsonObject;
  readonly stops: readonly JsonObject[];
  readonly items: readonly TripEditItemState[];
  readonly tagIds: readonly string[];
}

interface TripOrderEntry {
  readonly id: string;
  readonly position: number;
  readonly revision: number;
}

interface TripOrderState {
  readonly kind: 'order';
  readonly positions: readonly TripOrderEntry[];
}

type TripEditState = TripEditSnapshotState | TripOrderState;

function snapshotObject(value: unknown): JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(EDIT_SNAPSHOT_MESSAGE);
  }
  return value as JsonObject;
}

function snapshotText(value: unknown): string {
  if (typeof value !== 'string') {
    throw new ValidationError(EDIT_SNAPSHOT_MESSAGE);
  }
  return value;
}

function snapshotNullableText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new ValidationError(EDIT_SNAPSHOT_MESSAGE);
  }
  return value;
}

function snapshotInteger(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new ValidationError(EDIT_SNAPSHOT_MESSAGE);
  }
  return value;
}

function snapshotNullableInteger(value: unknown): number | null {
  return value === null || value === undefined ? null : snapshotInteger(value);
}

function snapshotFlag(value: unknown): boolean {
  if (typeof value !== 'boolean') {
    throw new ValidationError(EDIT_SNAPSHOT_MESSAGE);
  }
  return value;
}

function snapshotStoredStatus(value: unknown): 'dream' | 'planning' | 'cancelled' {
  const text = snapshotText(value);
  if (!TRAVEL_STORED_STATUSES.includes(text as 'dream' | 'planning' | 'cancelled')) {
    throw new ValidationError(EDIT_SNAPSHOT_MESSAGE);
  }
  return text as 'dream' | 'planning' | 'cancelled';
}

function tripEditSnapshot(db: CupulaDatabase, tripId: string): JsonObject {
  const trip = db.select().from(travelTrips).where(eq(travelTrips.id, tripId)).get();
  if (trip === undefined) {
    return { trip: null, stops: [], items: [], tagIds: [] };
  }
  const stops = db
    .select()
    .from(travelStops)
    .where(and(eq(travelStops.tripId, tripId), isNull(travelStops.deletedAt)))
    .orderBy(asc(travelStops.position), asc(travelStops.id))
    .all();
  const items = db
    .select({
      id: travelItineraryItems.id,
      day: travelItineraryItems.day,
      position: travelItineraryItems.position,
      revision: travelItineraryItems.revision,
    })
    .from(travelItineraryItems)
    .where(and(eq(travelItineraryItems.tripId, tripId), isNull(travelItineraryItems.deletedAt)))
    .orderBy(asc(travelItineraryItems.position), asc(travelItineraryItems.id))
    .all();
  const tagIds = db
    .select({ tagId: taggings.tagId })
    .from(taggings)
    .where(
      and(
        eq(taggings.userId, trip.userId),
        eq(taggings.entityType, 'travel_trip'),
        eq(taggings.entityId, tripId),
        isNull(taggings.deletedAt),
      ),
    )
    .all()
    .map((row) => row.tagId)
    .sort();
  return {
    kind: 'trip',
    trip: toJsonObject(trip),
    stops: stops.map((row) => toJsonObject(row)),
    items: items.map((row) => ({
      id: row.id,
      day: row.day,
      position: row.position,
      revision: row.revision,
    })),
    tagIds,
  };
}

function tripOrderSnapshot(db: CupulaDatabase, userId: string): JsonObject {
  const rows = db
    .select({
      id: travelTrips.id,
      position: travelTrips.position,
      revision: travelTrips.revision,
    })
    .from(travelTrips)
    .where(
      and(
        isNull(travelTrips.deletedAt),
        or(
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
        ),
      ),
    )
    .orderBy(asc(travelTrips.position), asc(travelTrips.id))
    .all();
  return {
    kind: 'order',
    positions: rows.map((row) => ({
      id: row.id,
      position: row.position,
      revision: row.revision,
    })),
  };
}

function readTripEditState(snapshot: JsonObject): TripEditState {
  if (snapshot.kind === 'order') {
    const raw = snapshot.positions;
    if (!Array.isArray(raw)) {
      throw new ValidationError(EDIT_SNAPSHOT_MESSAGE);
    }
    return {
      kind: 'order',
      positions: raw.map((value) => {
        const row = snapshotObject(value);
        return {
          id: snapshotText(row.id),
          position: snapshotInteger(row.position),
          revision: snapshotInteger(row.revision),
        };
      }),
    };
  }
  const trip = snapshotObject(snapshot.trip);
  const rawStops = snapshot.stops;
  const rawItems = snapshot.items;
  const rawTagIds = snapshot.tagIds;
  if (!Array.isArray(rawStops) || !Array.isArray(rawItems) || !Array.isArray(rawTagIds)) {
    throw new ValidationError(EDIT_SNAPSHOT_MESSAGE);
  }
  return {
    kind: 'trip',
    trip,
    stops: rawStops.map(snapshotObject),
    items: rawItems.map((value) => {
      const row = snapshotObject(value);
      return {
        id: snapshotText(row.id),
        day: snapshotNullableText(row.day),
        position: snapshotInteger(row.position),
        revision: snapshotInteger(row.revision),
      };
    }),
    tagIds: rawTagIds.map(snapshotText),
  };
}

function restoreTripEdit(
  db: CupulaDatabase,
  tripId: string,
  actorId: string,
  state: TripEditState,
  now: number,
): void {
  if (state.kind === 'order') {
    for (const entry of state.positions) {
      db.update(travelTrips)
        .set({ position: entry.position, revision: entry.revision, updatedAt: now })
        .where(eq(travelTrips.id, entry.id))
        .run();
    }
    return;
  }
  const current = db.select().from(travelTrips).where(eq(travelTrips.id, tripId)).get();
  if (current === undefined) {
    throw new ConflictError(CONFLICT_MESSAGE);
  }
  const role = travelRoleOf(db, actorId, current);
  if (role === null) {
    throw new ConflictError(CONFLICT_MESSAGE);
  }
  if (!canEdit(role)) {
    throw new ConflictError(CONFLICT_MESSAGE);
  }
  const trip = state.trip;
  const ownerId = snapshotText(trip.userId);
  db.update(travelStops)
    .set(softDelete(now))
    .where(and(eq(travelStops.tripId, tripId), isNull(travelStops.deletedAt)))
    .run();
  for (const stop of state.stops) {
    const stopId = snapshotText(stop.id);
    const values = {
      tripId,
      city: snapshotText(stop.city),
      country: snapshotText(stop.country),
      countryCode: snapshotNullableText(stop.countryCode),
      startDay: snapshotText(stop.startDay),
      endDay: snapshotText(stop.endDay),
      timeZone: snapshotNullableText(stop.timeZone),
      latE6: snapshotNullableInteger(stop.latE6),
      lonE6: snapshotNullableInteger(stop.lonE6),
      position: snapshotInteger(stop.position),
      revision: snapshotInteger(stop.revision),
      deletedAt: null,
      updatedAt: now,
    };
    const existing = db
      .select({ id: travelStops.id })
      .from(travelStops)
      .where(eq(travelStops.id, stopId))
      .get();
    if (existing === undefined) {
      db.insert(travelStops)
        .values({
          id: stopId,
          userId: ownerId,
          createdAt: snapshotInteger(stop.createdAt),
          ...values,
        })
        .run();
    } else {
      db.update(travelStops).set(values).where(eq(travelStops.id, stopId)).run();
    }
  }
  for (const item of state.items) {
    db.update(travelItineraryItems)
      .set({
        day: item.day,
        position: item.position,
        revision: item.revision,
        updatedAt: now,
      })
      .where(eq(travelItineraryItems.id, item.id))
      .run();
  }
  db.update(taggings)
    .set(softDelete(now))
    .where(
      and(
        eq(taggings.userId, ownerId),
        eq(taggings.entityType, 'travel_trip'),
        eq(taggings.entityId, tripId),
      ),
    )
    .run();
  for (const tagId of state.tagIds) {
    db.insert(taggings)
      .values({
        id: newId(),
        userId: ownerId,
        createdAt: now,
        updatedAt: now,
        tagId,
        entityType: 'travel_trip',
        entityId: tripId,
      })
      .run();
  }
  db.update(travelTrips)
    .set({
      cupolaId: snapshotNullableText(trip.cupolaId),
      name: snapshotText(trip.name),
      coverFileId: snapshotNullableText(trip.coverFileId),
      lifeAreaId: snapshotNullableText(trip.lifeAreaId),
      pageId: snapshotNullableText(trip.pageId),
      status: snapshotStoredStatus(trip.status),
      startDay: snapshotNullableText(trip.startDay),
      endDay: snapshotNullableText(trip.endDay),
      timeZone: snapshotText(trip.timeZone),
      defaultAccountId: snapshotNullableText(trip.defaultAccountId),
      budgetTotalCents: snapshotInteger(trip.budgetTotalCents),
      remindEnabled: snapshotFlag(trip.remindEnabled),
      goalId: snapshotNullableText(trip.goalId),
      wishPlaceId: snapshotNullableText(trip.wishPlaceId),
      position: snapshotInteger(trip.position),
      revision: snapshotInteger(trip.revision),
      deletedAt: null,
      updatedAt: now,
    })
    .where(eq(travelTrips.id, tripId))
    .run();
}

export function createTravelTripsService(core: Core): TravelTripsService {
  const { db } = core;
  const pagesService = createPagesService(core);
  const reservationsService = createTravelReservationsService(core);
  const moneyService = createTravelMoneyService(core);
  const reminders = createRemindersService(core);

  if (core.registry.findUndoHandler(TRAVEL_COVER_TYPE) === undefined) {
    core.registry.registerUndoHandler({
      type: TRAVEL_COVER_TYPE,
      snapshot(database, _userId, entityId) {
        return coverEntryState(database, entityId);
      },
      restore(database, _userId, _entityId, snapshot, now) {
        restoreCoverEntry(database, snapshot, now);
      },
    });
  }

  if (core.registry.findUndoHandler(TRAVEL_TRIP_EDIT_TYPE) === undefined) {
    core.registry.registerUndoHandler({
      type: TRAVEL_TRIP_EDIT_TYPE,
      snapshot(database, userId, entityId) {
        const row = database
          .select({ id: travelTrips.id })
          .from(travelTrips)
          .where(eq(travelTrips.id, entityId))
          .get();
        return row === undefined
          ? tripOrderSnapshot(database, userId)
          : tripEditSnapshot(database, entityId);
      },
      restore(database, userId, entityId, snapshot, now) {
        restoreTripEdit(database, entityId, userId, readTripEditState(snapshot), now);
      },
      resync(database, userId, entityId, _snapshot, coreInstance) {
        const row = database.select().from(travelTrips).where(eq(travelTrips.id, entityId)).get();
        if (row === undefined) {
          return;
        }
        coreInstance.syncSearch(row.userId, 'travel_trip', entityId, toJsonObject(row));
      },
    });
  }

  function todayOf(ctx: Ctx): string {
    return formatDay(ctx.now(), userTimeZone(db, ctx.userId));
  }

  function pageRefsOf(pageIds: readonly string[]): Map<string, { id: string; title: string }> {
    const map = new Map<string, { id: string; title: string }>();
    if (pageIds.length === 0) {
      return map;
    }
    const rows = db
      .select({ id: pages.id, title: pages.title })
      .from(pages)
      .where(and(inArray(pages.id, [...pageIds]), isNull(pages.deletedAt)))
      .all();
    for (const row of rows) {
      map.set(row.id, { id: row.id, title: row.title });
    }
    return map;
  }

  function nextReservationSummaries(
    tripIds: readonly string[],
    now: number,
  ): Map<string, TravelTrip['nextReservation']> {
    const map = new Map<string, TravelTrip['nextReservation']>();
    for (const id of tripIds) {
      map.set(id, null);
    }
    if (tripIds.length === 0) {
      return map;
    }
    const rows = db
      .select({
        id: travelReservations.id,
        tripId: travelReservations.tripId,
        type: travelReservations.type,
        title: travelReservations.title,
        startAt: travelReservations.startAt,
        timeZone: travelReservations.timeZone,
      })
      .from(travelReservations)
      .where(
        and(
          inArray(travelReservations.tripId, [...tripIds]),
          isNull(travelReservations.deletedAt),
          ne(travelReservations.status, 'cancelled'),
        ),
      )
      .orderBy(asc(travelReservations.startAt), asc(travelReservations.id))
      .all();
    const upcoming = new Map<string, (typeof rows)[number]>();
    const first = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      if (!first.has(row.tripId)) {
        first.set(row.tripId, row);
      }
      if (row.startAt >= now && !upcoming.has(row.tripId)) {
        upcoming.set(row.tripId, row);
      }
    }
    for (const [tripId, row] of first) {
      const chosen = upcoming.get(tripId) ?? row;
      map.set(tripId, {
        type: chosen.type,
        title: chosen.title,
        startAt: chosen.startAt,
        timeZone: chosen.timeZone,
      });
    }
    return map;
  }

  function normalName(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function checklistSummaries(tripIds: readonly string[]): Map<string, TravelTrip['checklist']> {
    const map = new Map<string, TravelTrip['checklist']>();
    for (const id of tripIds) {
      map.set(id, null);
    }
    if (tripIds.length === 0) {
      return map;
    }
    const rows = db
      .select()
      .from(travelChecklists)
      .where(
        and(inArray(travelChecklists.tripId, [...tripIds]), isNull(travelChecklists.deletedAt)),
      )
      .orderBy(asc(travelChecklists.position), asc(travelChecklists.id))
      .all();
    const byTrip = new Map<string, (typeof rows)[number][]>();
    for (const row of rows) {
      const bucket = byTrip.get(row.tripId);
      if (bucket === undefined) {
        byTrip.set(row.tripId, [row]);
      } else {
        bucket.push(row);
      }
    }
    for (const [tripId, list] of byTrip) {
      const chosen = list.find((row) => normalName(row.name) === 'mala') ?? list[0];
      if (chosen !== undefined) {
        map.set(tripId, {
          name: chosen.name,
          checkedCount: chosen.checkedCount,
          itemCount: chosen.itemCount,
        });
      }
    }
    return map;
  }

  function bagFor(row: TravelTripRow, now: number): TripBag {
    const tagIds = readTagIds(db, row.userId, [row.id]).get(row.id) ?? [];
    const counts = readCounts(db, [row.id]).get(row.id) ?? emptyCounts();
    const stops = liveStopsOf(db, [row.id]);
    const firstStop = stops[0];
    return {
      stops,
      tagIds,
      counts,
      confirmed: confirmedTrips(db, [row.id]).has(row.id),
      page: row.pageId === null ? null : (pageRefsOf([row.pageId]).get(row.pageId) ?? null),
      destination:
        firstStop === undefined ? null : { city: firstStop.city, country: firstStop.country },
      nextReservation: nextReservationSummaries([row.id], now).get(row.id) ?? null,
      checklist: checklistSummaries([row.id]).get(row.id) ?? null,
    };
  }

  function toTrip(
    row: TravelTripRow,
    bag: TripBag,
    role: string | null,
    today: string,
  ): TravelTrip {
    const range = effectiveRange(row, bag.stops);
    const status = statusOf({
      stored: row.status,
      range,
      hasConfirmedReservation: bag.confirmed,
      today,
    });
    return {
      id: row.id,
      name: row.name,
      cupolaId: row.cupolaId,
      myRole: role as TravelTrip['myRole'],
      status,
      startDay: range?.startDay ?? null,
      endDay: range?.endDay ?? null,
      days: tripDurationDays(range),
      timeZone: row.timeZone,
      coverFileId: row.coverFileId,
      lifeAreaId: row.lifeAreaId,
      tagIds: [...bag.tagIds],
      page: bag.page,
      defaultAccountId: row.defaultAccountId,
      budgetTotalCents: row.budgetTotalCents,
      remindEnabled: row.remindEnabled,
      goalId: row.goalId,
      destination: bag.destination,
      nextReservation: bag.nextReservation,
      checklist: bag.checklist,
      counts: bag.counts,
      revision: row.revision,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  function visibleRole(row: TravelTripRow, ctx: Ctx): string | null {
    return row.cupolaId === null ? null : travelRoleOf(db, ctx.userId, row);
  }

  function liveChecklists(tripId: string): TravelChecklist[] {
    const checklists = db
      .select()
      .from(travelChecklists)
      .where(and(eq(travelChecklists.tripId, tripId), isNull(travelChecklists.deletedAt)))
      .orderBy(asc(travelChecklists.position), asc(travelChecklists.id))
      .all();
    if (checklists.length === 0) {
      return [];
    }
    const items = db
      .select()
      .from(travelChecklistItems)
      .where(
        and(
          inArray(
            travelChecklistItems.checklistId,
            checklists.map((checklist) => checklist.id),
          ),
          isNull(travelChecklistItems.deletedAt),
        ),
      )
      .orderBy(asc(travelChecklistItems.position), asc(travelChecklistItems.id))
      .all();
    return checklists.map((checklist) => ({
      id: checklist.id,
      tripId: checklist.tripId,
      name: checklist.name,
      templateId: checklist.templateId,
      position: checklist.position,
      checkedCount: checklist.checkedCount,
      itemCount: checklist.itemCount,
      revision: checklist.revision,
      items: items
        .filter((item) => item.checklistId === checklist.id)
        .map((item) => ({
          id: item.id,
          title: item.title,
          checked: item.checked,
          position: item.position,
          taskId: item.taskId,
          revision: item.revision,
        })),
    }));
  }

  function reservationsOf(tripId: string): TravelReservationRow[] {
    return db
      .select()
      .from(travelReservations)
      .where(and(eq(travelReservations.tripId, tripId), isNull(travelReservations.deletedAt)))
      .orderBy(asc(travelReservations.startAt), asc(travelReservations.id))
      .all();
  }

  function nextReservationOf(ctx: Ctx, tripId: string, now: number): TravelReservation | null {
    const rows = reservationsOf(tripId).filter((row) => row.status !== 'cancelled');
    const upcoming = rows.find((row) => row.startAt >= now) ?? rows[0];
    return upcoming === undefined ? null : reservationsService.get(ctx, tripId, upcoming.id);
  }

  function budgetOf(ctx: Ctx, tripId: string): TravelBudgetSummary {
    return moneyService.budget(ctx, tripId);
  }

  function companionsOf(ctx: Ctx, tripId: string): PersonRef[] {
    return db
      .select({
        id: people.id,
        name: people.name,
        nickname: people.nickname,
        photoFileId: people.photoFileId,
      })
      .from(travelCompanions)
      .innerJoin(people, and(eq(people.id, travelCompanions.personId), isNull(people.deletedAt)))
      .where(
        and(
          eq(travelCompanions.userId, ctx.userId),
          eq(travelCompanions.tripId, tripId),
          isNull(travelCompanions.deletedAt),
        ),
      )
      .orderBy(asc(travelCompanions.createdAt), asc(travelCompanions.id))
      .all();
  }

  function detailOf(ctx: Ctx, row: TravelTripRow): TravelTripDetail {
    const today = todayOf(ctx);
    const bag = bagFor(row, ctx.now());
    const wishPlace =
      row.wishPlaceId === null
        ? null
        : db
            .select()
            .from(travelPlaces)
            .where(and(eq(travelPlaces.id, row.wishPlaceId), isNull(travelPlaces.deletedAt)))
            .get();
    return {
      ...toTrip(row, bag, visibleRole(row, ctx), today),
      stops: bag.stops.map(toStop),
      budget: budgetOf(ctx, row.id),
      checklists: liveChecklists(row.id),
      nextReservation: nextReservationOf(ctx, row.id, ctx.now()),
      companions: companionsOf(ctx, row.id),
      wishPlace: wishPlace === undefined || wishPlace === null ? null : toPlaceRow(wishPlace),
      dream: dreamRefOf(db, ctx, 'travel_trip', row.id),
    };
  }

  function assertLinkablePage(trip: TravelTripRow, pageId: string): void {
    const page = db
      .select({ id: pages.id, userId: pages.userId, cupolaId: pages.cupolaId })
      .from(pages)
      .where(and(eq(pages.id, pageId), isNull(pages.deletedAt)))
      .get();
    const visible =
      page !== undefined &&
      (trip.cupolaId === null
        ? page.cupolaId === null && page.userId === trip.userId
        : page.cupolaId === trip.cupolaId);
    if (page === undefined || !visible) {
      throw new NotFoundError(MISSING_PAGE_MESSAGE);
    }
    const otherTrip = db
      .select({ id: travelTrips.id })
      .from(travelTrips)
      .where(and(eq(travelTrips.pageId, pageId), isNull(travelTrips.deletedAt)))
      .get();
    if (otherTrip !== undefined) {
      throw new ConflictError('A nota já está ligada a outra viagem.');
    }
    const project = db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.pageId, pageId), isNull(projects.deletedAt)))
      .get();
    if (project !== undefined) {
      throw new ConflictError('A nota já está ligada a um projeto.');
    }
    const person = db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.pageId, pageId), isNull(people.deletedAt)))
      .get();
    if (person !== undefined) {
      throw new ConflictError('A nota já está ligada a uma pessoa.');
    }
  }

  function requireName(name: string): string {
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > LIMITS.travelTripName || /\p{Cc}/u.test(trimmed)) {
      throw new ValidationError(NAME_MESSAGE);
    }
    return trimmed;
  }

  function assertDayPair(startDay: string | null, endDay: string | null): void {
    const issues = travelDayRangeIssues(startDay, endDay);
    if (issues[0] !== undefined) {
      throw new ValidationError(issues[0]);
    }
  }

  function assertOwnArea(ownerId: string, lifeAreaId: string): void {
    const row = db
      .select({ id: lifeAreas.id })
      .from(lifeAreas)
      .where(
        and(
          eq(lifeAreas.id, lifeAreaId),
          eq(lifeAreas.userId, ownerId),
          isNull(lifeAreas.deletedAt),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_AREA_MESSAGE);
    }
  }

  function assertOwnGoal(ownerId: string, goalId: string): void {
    const row = db
      .select({ id: goals.id })
      .from(goals)
      .where(and(eq(goals.id, goalId), eq(goals.userId, ownerId), isNull(goals.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_GOAL_MESSAGE);
    }
  }

  function assertOwnPlace(ownerId: string, placeId: string): void {
    const row = db
      .select({ id: travelPlaces.id })
      .from(travelPlaces)
      .where(
        and(
          eq(travelPlaces.id, placeId),
          eq(travelPlaces.userId, ownerId),
          isNull(travelPlaces.deletedAt),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_PLACE_MESSAGE);
    }
  }

  function assertOwnTags(ownerId: string, tagIds: readonly string[]): string[] {
    const wanted = [...new Set(tagIds)];
    if (wanted.length > LIMITS.travelTagsPerTrip) {
      throw new ValidationError(
        `Uma viagem tem no máximo ${String(LIMITS.travelTagsPerTrip)} tags.`,
      );
    }
    if (wanted.length === 0) {
      return [];
    }
    const rows = db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.userId, ownerId), inArray(tags.id, wanted), isNull(tags.deletedAt)))
      .all();
    if (rows.length !== wanted.length) {
      throw new NotFoundError(MISSING_TAG_MESSAGE);
    }
    return wanted.sort();
  }

  function assertAccount(ownerId: string, accountId: string): void {
    const row = db
      .select({ id: financeAccounts.id, archivedAt: financeAccounts.archivedAt })
      .from(financeAccounts)
      .where(
        and(
          eq(financeAccounts.id, accountId),
          eq(financeAccounts.userId, ownerId),
          isNull(financeAccounts.deletedAt),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_ACCOUNT_MESSAGE);
    }
    if (row.archivedAt !== null) {
      throw new ConflictError(ARCHIVED_ACCOUNT_MESSAGE);
    }
  }

  function defaultAccountFor(ownerId: string): string | null {
    const row = db
      .select({ id: financeAccounts.id })
      .from(financeAccounts)
      .where(
        and(
          eq(financeAccounts.userId, ownerId),
          isNull(financeAccounts.deletedAt),
          isNull(financeAccounts.archivedAt),
        ),
      )
      .orderBy(asc(financeAccounts.position), asc(financeAccounts.id))
      .get();
    return row?.id ?? null;
  }

  function validateStops(stops: readonly StopWrite[] | undefined): StopWrite[] | undefined {
    if (stops === undefined) {
      return undefined;
    }
    if (stops.length > LIMITS.travelStopsPerTrip) {
      throw new ValidationError(TOO_MANY_STOPS_MESSAGE);
    }
    return stops.map((stop) => {
      const city = stop.city.trim();
      const country = stop.country.trim();
      if (city.length === 0 || city.length > LIMITS.travelStopCity) {
        throw new ValidationError('Cidade da parada inválida.');
      }
      if (country.length === 0 || country.length > LIMITS.travelStopCountry) {
        throw new ValidationError('País da parada inválido.');
      }
      if (stop.endDay < stop.startDay) {
        throw new ValidationError(
          'A saída da parada precisa ser no mesmo dia da chegada ou depois.',
        );
      }
      if (stop.timeZone !== null) {
        assertSupportedTimeZone(stop.timeZone);
      }
      if ((stop.latE6 === null) !== (stop.lonE6 === null)) {
        throw new ValidationError('Informe latitude e longitude juntas.');
      }
      return {
        city,
        country,
        countryCode: stop.countryCode,
        startDay: stop.startDay,
        endDay: stop.endDay,
        timeZone: stop.timeZone,
        latE6: stop.latE6,
        lonE6: stop.lonE6,
        position: stop.position,
      };
    });
  }

  function inputStops(input: TravelTripCreateInput['stops']): StopWrite[] | undefined {
    if (input === undefined) {
      return undefined;
    }
    return input.map((stop, index) => ({
      city: stop.city,
      country: stop.country,
      countryCode: stop.countryCode ?? null,
      startDay: stop.startDay,
      endDay: stop.endDay,
      timeZone: stop.timeZone ?? null,
      latE6: stop.lat === undefined || stop.lat === null ? null : sameDigits(stop.lat),
      lonE6: stop.lon === undefined || stop.lon === null ? null : sameDigits(stop.lon),
      position: stop.position ?? index,
    }));
  }

  function insertStops(
    trip: { id: string; userId: string },
    stops: readonly StopWrite[],
    now: number,
  ): void {
    for (const stop of stops) {
      db.insert(travelStops)
        .values({
          id: newId(),
          userId: trip.userId,
          createdAt: now,
          updatedAt: now,
          tripId: trip.id,
          city: stop.city,
          country: stop.country,
          countryCode: stop.countryCode,
          startDay: stop.startDay,
          endDay: stop.endDay,
          timeZone: stop.timeZone,
          latE6: stop.latE6,
          lonE6: stop.lonE6,
          position: stop.position,
          revision: 1,
        })
        .run();
    }
  }

  function writeTags(
    ownerId: string,
    tripId: string,
    tagIds: readonly string[],
    now: number,
  ): void {
    db.update(taggings)
      .set(softDelete(now))
      .where(
        and(
          eq(taggings.userId, ownerId),
          eq(taggings.entityType, 'travel_trip'),
          eq(taggings.entityId, tripId),
        ),
      )
      .run();
    for (const tagId of tagIds) {
      db.insert(taggings)
        .values({
          id: newId(),
          userId: ownerId,
          createdAt: now,
          updatedAt: now,
          tagId,
          entityType: 'travel_trip',
          entityId: tripId,
        })
        .run();
    }
  }

  function ensureTemplates(userId: string, now: number): void {
    ensureTravelChecklistTemplates(core.handle, { userId, now });
  }

  function seedChecklists(trip: { id: string; userId: string }, now: number): void {
    ensureTemplates(trip.userId, now);
    const templates = db
      .select()
      .from(travelChecklistTemplates)
      .where(
        and(
          eq(travelChecklistTemplates.userId, trip.userId),
          isNull(travelChecklistTemplates.deletedAt),
        ),
      )
      .orderBy(asc(travelChecklistTemplates.position), asc(travelChecklistTemplates.id))
      .all();
    const normal = (value: string): string =>
      value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const chosen = DEFAULT_TRAVEL_CHECKLISTS.map((template) =>
      templates.find((row) => normal(row.name) === normal(template.name)),
    ).filter((template): template is (typeof templates)[number] => template !== undefined);
    chosen.forEach((template, position) => {
      const checklistId = newId();
      const items = db
        .select()
        .from(travelChecklistTemplateItems)
        .where(
          and(
            eq(travelChecklistTemplateItems.templateId, template.id),
            isNull(travelChecklistTemplateItems.deletedAt),
          ),
        )
        .orderBy(asc(travelChecklistTemplateItems.position), asc(travelChecklistTemplateItems.id))
        .all();
      db.insert(travelChecklists)
        .values({
          id: checklistId,
          userId: trip.userId,
          createdAt: now,
          updatedAt: now,
          tripId: trip.id,
          templateId: template.id,
          name: template.name,
          position,
          checkedCount: 0,
          itemCount: items.length,
          revision: 1,
        })
        .run();
      items.forEach((item, itemPosition) => {
        db.insert(travelChecklistItems)
          .values({
            id: newId(),
            userId: trip.userId,
            createdAt: now,
            updatedAt: now,
            checklistId,
            title: item.title,
            checked: false,
            position: itemPosition,
            revision: 1,
          })
          .run();
      });
    });
  }

  function seedBudgets(trip: { id: string; userId: string }, now: number): void {
    for (const category of TRAVEL_BUDGET_CATEGORIES) {
      db.insert(travelBudgets)
        .values({
          id: newId(),
          userId: trip.userId,
          createdAt: now,
          updatedAt: now,
          tripId: trip.id,
          category,
          plannedCents: 0,
          revision: 1,
        })
        .run();
    }
  }

  function createNote(
    ctx: Ctx,
    trip: { readonly id: string; readonly cupolaId: string | null; readonly name: string },
    days: readonly string[],
  ): string {
    const template = builtinNoteTemplateDoc('b.trip');
    if (template === null) {
      throw new ValidationError(NOTE_TEMPLATE_MESSAGE);
    }
    const doc = ensureDiary(template, days).doc;
    const page = pagesService.create(ctx, { title: trip.name, doc, icon: '✈️' });
    if (trip.cupolaId !== null) {
      db.update(pages)
        .set({ cupolaId: trip.cupolaId, ...touch(ctx.now()) })
        .where(eq(pages.id, page.id))
        .run();
    }
    return page.id;
  }

  function appendDiaryDays(ctx: Ctx, pageId: string, days: readonly string[]): void {
    const page = db.select().from(pages).where(eq(pages.id, pageId)).get();
    if (page === undefined || page.deletedAt !== null) {
      return;
    }
    const content = db
      .select()
      .from(pageContents)
      .where(and(eq(pageContents.pageId, pageId), isNull(pageContents.deletedAt)))
      .get();
    if (content === undefined) {
      return;
    }
    const parsed = editorDocSchema.safeParse(content.contentJson);
    if (!parsed.success) {
      return;
    }
    const next = ensureDiary(parsed.data, days);
    if (!next.changed) {
      return;
    }
    const stored = storedPageContent(next.doc);
    const now = ctx.now();
    db.update(pageContents)
      .set({
        contentJson: stored.json,
        contentText: stored.text,
        contentBytes: stored.bytes,
        contentHash: stored.hash,
        revision: content.revision + 1,
        updatedAt: now,
      })
      .where(eq(pageContents.id, content.id))
      .run();
    db.update(pages).set({ contentUpdatedAt: now }).where(eq(pages.id, pageId)).run();
  }

  function impactOf(tripId: string): TravelTripImpact {
    const counts = readCounts(db, [tripId]).get(tripId) ?? emptyCounts();
    const expenses = db
      .select({ brlCents: travelExpenses.brlCents })
      .from(travelExpenses)
      .where(and(eq(travelExpenses.tripId, tripId), isNull(travelExpenses.deletedAt)))
      .all();
    const items = db
      .select({ id: travelItineraryItems.id })
      .from(travelItineraryItems)
      .where(and(eq(travelItineraryItems.tripId, tripId), isNull(travelItineraryItems.deletedAt)))
      .all();
    const checklists = db
      .select({ id: travelChecklists.id })
      .from(travelChecklists)
      .where(and(eq(travelChecklists.tripId, tripId), isNull(travelChecklists.deletedAt)))
      .all();
    return {
      stops: counts.stops,
      reservations: counts.reservations,
      expenses: counts.expenses,
      expensesCents: expenses.reduce((total, row) => total + row.brlCents, 0),
      photos: counts.photos,
      itineraryItems: items.length,
      checklists: checklists.length,
    };
  }

  function accessibleCupolaIds(ctx: Ctx): string[] {
    return db
      .select({ id: cupolaMembers.cupolaId })
      .from(cupolaMembers)
      .innerJoin(cupolas, and(eq(cupolas.id, cupolaMembers.cupolaId), isNull(cupolas.deletedAt)))
      .where(and(eq(cupolaMembers.userId, ctx.userId), isNull(cupolaMembers.deletedAt)))
      .all()
      .map((row) => row.id);
  }

  function visibleTrips(ctx: Ctx): TravelTripRow[] {
    const cupolaIds = accessibleCupolaIds(ctx);
    const condition =
      cupolaIds.length === 0
        ? and(isNull(travelTrips.cupolaId), eq(travelTrips.userId, ctx.userId))
        : or(
            and(isNull(travelTrips.cupolaId), eq(travelTrips.userId, ctx.userId)),
            inArray(travelTrips.cupolaId, cupolaIds),
          );
    return db
      .select()
      .from(travelTrips)
      .where(and(isNull(travelTrips.deletedAt), condition))
      .orderBy(asc(travelTrips.position), asc(travelTrips.id))
      .all();
  }

  function visibleCondition(ctx: Ctx): SQL {
    return (
      or(
        and(isNull(travelTrips.cupolaId), eq(travelTrips.userId, ctx.userId)),
        and(
          isNotNull(travelTrips.cupolaId),
          exists(
            db
              .select({ one: sql`1` })
              .from(cupolaMembers)
              .where(
                and(
                  eq(cupolaMembers.cupolaId, travelTrips.cupolaId),
                  eq(cupolaMembers.userId, ctx.userId),
                  isNull(cupolaMembers.deletedAt),
                ),
              ),
          ),
        ),
      ) ?? sql`1 = 0`
    );
  }

  const effectiveStart = sql<string>`coalesce((select min(s.start_day) from travel_stops s where s.trip_id = ${travelTrips.id} and s.deleted_at is null), ${travelTrips.startDay}, '9999-12-31')`;
  const effectiveEnd = sql<string>`coalesce((select max(s.end_day) from travel_stops s where s.trip_id = ${travelTrips.id} and s.deleted_at is null), ${travelTrips.endDay}, '0000-01-01')`;
  const hasDates = sql`(exists(select 1 from travel_stops s where s.trip_id = ${travelTrips.id} and s.deleted_at is null) or (${travelTrips.startDay} is not null and ${travelTrips.endDay} is not null))`;

  function statusExpression(today: string): SQL {
    return sql`case
      when ${travelTrips.status} = 'cancelled' then 'cancelled'
      when not ${hasDates} then 'dream'
      when ${today} < ${effectiveStart} then (
        case when exists(select 1 from travel_reservations r where r.trip_id = ${travelTrips.id} and r.deleted_at is null and r.status = 'confirmed') then 'booked' else 'planning' end
      )
      when ${today} <= ${effectiveEnd} then 'ongoing'
      else 'done'
    end`;
  }

  type TripCursor =
    | {
        readonly sort: 'date';
        readonly day: string;
        readonly position: number;
        readonly id: string;
      }
    | { readonly sort: 'name'; readonly name: string; readonly id: string }
    | { readonly sort: 'created'; readonly createdAt: number; readonly id: string };

  function encodeTripCursor(cursor: TripCursor): string {
    return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
  }

  function decodeTripCursor(cursor: string, sort: string): TripCursor {
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    } catch {
      throw new ValidationError(CURSOR_MESSAGE);
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ValidationError(CURSOR_MESSAGE);
    }
    const record = parsed as Record<string, unknown>;
    if (record.sort !== sort) {
      throw new ValidationError(CURSOR_MESSAGE);
    }
    if (typeof record.id !== 'string' || !/^[0-9a-f-]{36}$/.test(record.id)) {
      throw new ValidationError(CURSOR_MESSAGE);
    }
    if (sort === 'date') {
      if (typeof record.day !== 'string' || typeof record.position !== 'number') {
        throw new ValidationError(CURSOR_MESSAGE);
      }
      return { sort, day: record.day, position: record.position, id: record.id };
    }
    if (sort === 'name') {
      if (typeof record.name !== 'string') {
        throw new ValidationError(CURSOR_MESSAGE);
      }
      return { sort, name: record.name, id: record.id };
    }
    if (typeof record.createdAt !== 'number') {
      throw new ValidationError(CURSOR_MESSAGE);
    }
    return { sort: 'created', createdAt: record.createdAt, id: record.id };
  }

  function cursorCondition(cursor: TripCursor): SQL {
    if (cursor.sort === 'date') {
      return sql`(${effectiveStart} > ${cursor.day}
        or (${effectiveStart} = ${cursor.day} and ${travelTrips.position} > ${cursor.position})
        or (${effectiveStart} = ${cursor.day} and ${travelTrips.position} = ${cursor.position} and ${travelTrips.id} > ${cursor.id}))`;
    }
    if (cursor.sort === 'name') {
      return sql`(${travelTrips.name} > ${cursor.name}
        or (${travelTrips.name} = ${cursor.name} and ${travelTrips.id} > ${cursor.id}))`;
    }
    return sql`(${travelTrips.createdAt} < ${cursor.createdAt}
      or (${travelTrips.createdAt} = ${cursor.createdAt} and ${travelTrips.id} > ${cursor.id}))`;
  }

  function tripCursorOf(
    sort: string,
    row: TravelTripRow,
    stops: readonly TravelStopRow[],
  ): TripCursor {
    if (sort === 'name') {
      return { sort: 'name', name: row.name, id: row.id };
    }
    if (sort === 'created') {
      return { sort: 'created', createdAt: row.createdAt, id: row.id };
    }
    return {
      sort: 'date',
      day: effectiveRange(row, stops)?.startDay ?? '9999-12-31',
      position: row.position,
      id: row.id,
    };
  }

  function checklistOverview(
    tripId: string,
  ): { name: string; checkedCount: number; itemCount: number } | null {
    const rows = db
      .select()
      .from(travelChecklists)
      .where(and(eq(travelChecklists.tripId, tripId), isNull(travelChecklists.deletedAt)))
      .orderBy(asc(travelChecklists.position), asc(travelChecklists.id))
      .all();
    if (rows.length === 0) {
      return null;
    }
    const normal = (value: string): string =>
      value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const chosen = rows.find((row) => normal(row.name) === 'mala') ?? rows[0];
    if (chosen === undefined) {
      return null;
    }
    return {
      name: chosen.name,
      checkedCount: chosen.checkedCount,
      itemCount: chosen.itemCount,
    };
  }

  function todayItemsOf(tripId: string, day: string): { time: string | null; title: string }[] {
    const items = db
      .select()
      .from(travelItineraryItems)
      .where(
        and(
          eq(travelItineraryItems.tripId, tripId),
          eq(travelItineraryItems.day, day),
          isNull(travelItineraryItems.deletedAt),
        ),
      )
      .all()
      .filter((row) => row.time !== null)
      .map((row) => ({ time: row.time, title: row.title }));
    const derived = reservationsOf(tripId)
      .filter((row) => row.status !== 'cancelled')
      .map((row) => derivedReservationItem(row))
      .filter((item) => item.day === day)
      .map((item) => ({ time: item.time, title: item.title }));
    return [...items, ...derived]
      .sort((left, right) => {
        const leftTime = left.time ?? '99:99';
        const rightTime = right.time ?? '99:99';
        return leftTime === rightTime ? 0 : leftTime < rightTime ? -1 : 1;
      })
      .slice(0, 4);
  }

  function overviewTripOf(
    ctx: Ctx,
    row: TravelTripRow,
    bag: TripBag,
    today: string,
    current: boolean,
  ): TravelOverviewTrip {
    const range = effectiveRange(row, bag.stops);
    const status = statusOf({
      stored: row.status,
      range,
      hasConfirmedReservation: bag.confirmed,
      today,
    });
    const firstStop = bag.stops[0];
    const flights = reservationsOf(row.id)
      .filter((reservation) => reservation.type === 'flight' && reservation.status !== 'cancelled')
      .sort((left, right) => left.startAt - right.startAt);
    const origin = flights.find((reservation) => reservation.origin !== null)?.origin ?? null;
    return {
      tripId: row.id,
      name: row.name,
      coverFileId: row.coverFileId,
      startDay: range?.startDay ?? null,
      endDay: range?.endDay ?? null,
      status,
      daysUntil: daysUntilRange(range, today),
      dayNumber: current && range !== null ? daysBetween(range.startDay, today) + 1 : null,
      totalDays: tripDurationDays(range),
      destinationCode: codeFromPlace(firstStop?.city ?? null),
      originCode: codeFromPlace(origin),
      todayItems: current ? todayItemsOf(row.id, today) : [],
      nextReservation: (() => {
        const upcoming = reservationsOf(row.id).find(
          (reservation) => reservation.status !== 'cancelled' && reservation.startAt >= ctx.now(),
        );
        return upcoming === undefined
          ? null
          : {
              type: upcoming.type,
              title: upcoming.title,
              startAt: upcoming.startAt,
              timeZone: upcoming.timeZone,
            };
      })(),
      checklist: checklistOverview(row.id),
    };
  }

  function pickWish(ctx: Ctx, today: string): TravelPlace | null {
    const rows = db
      .select()
      .from(travelPlaces)
      .where(
        and(
          eq(travelPlaces.userId, ctx.userId),
          eq(travelPlaces.kind, 'wish'),
          isNull(travelPlaces.deletedAt),
        ),
      )
      .orderBy(asc(travelPlaces.name), asc(travelPlaces.id))
      .all();
    if (rows.length === 0) {
      return null;
    }
    const seed = `${ctx.userId}:${today}`;
    let hash = 0;
    for (const char of seed) {
      hash = (hash * 31 + char.charCodeAt(0)) % 2_147_483_647;
    }
    const chosen = rows[hash % rows.length];
    return chosen === undefined ? null : toPlaceRow(chosen);
  }

  function assertEditor(ctx: Ctx, id: string): TravelTripRow {
    return requireTrip(db, ctx, id, 'editor').row;
  }

  function updateRow(
    ctx: Ctx,
    id: string,
    values: Partial<typeof travelTrips.$inferInsert>,
    summary: string,
  ): TravelTripDetail {
    core.mutate(
      ctx,
      {
        action: 'update',
        entityType: TRAVEL_TRIP_EDIT_TYPE,
        entityId: id,
        summary,
        snapshot: () => tripEditSnapshot(db, id),
      },
      () => {
        db.update(travelTrips)
          .set({ ...values, ...touch(ctx.now()) })
          .where(eq(travelTrips.id, id))
          .run();
      },
    );
    return detailOf(ctx, requireTrip(db, ctx, id, 'viewer').row);
  }

  return {
    list(ctx, query) {
      if (query.cupolaId !== undefined && cupolaRoleOf(db, ctx.userId, query.cupolaId) === null) {
        throw new NotFoundError('Cúpula não encontrada.');
      }
      const today = todayOf(ctx);
      const queryText = query.q?.trim().toLocaleLowerCase('pt-BR');
      const conditions: SQL[] = [isNull(travelTrips.deletedAt), visibleCondition(ctx)];
      if (query.cupolaId !== undefined) {
        conditions.push(sql`${travelTrips.cupolaId} = ${query.cupolaId}`);
      }
      if (query.areaId !== undefined) {
        conditions.push(sql`${travelTrips.lifeAreaId} = ${query.areaId}`);
      }
      if (query.status !== undefined) {
        conditions.push(sql`${statusExpression(today)} = ${query.status}`);
      }
      if (query.year !== undefined) {
        const yearStart = `${String(query.year)}-01-01`;
        const yearEnd = `${String(query.year)}-12-31`;
        conditions.push(
          sql`${hasDates} and ${effectiveStart} <= ${yearEnd} and ${effectiveEnd} >= ${yearStart}`,
        );
      }
      if (query.tagId !== undefined) {
        conditions.push(
          sql`exists(select 1 from taggings g where g.entity_type = 'travel_trip' and g.entity_id = ${travelTrips.id} and g.tag_id = ${query.tagId} and g.deleted_at is null)`,
        );
      }
      if (queryText !== undefined && queryText.length > 0) {
        conditions.push(
          sql`(instr(lower(${travelTrips.name}), ${queryText}) > 0
            or exists(select 1 from travel_stops s where s.trip_id = ${travelTrips.id} and s.deleted_at is null
              and (instr(lower(s.city), ${queryText}) > 0 or instr(lower(s.country), ${queryText}) > 0)))`,
        );
      }
      if (query.cursor !== undefined) {
        conditions.push(cursorCondition(decodeTripCursor(query.cursor, query.sort)));
      }
      const order =
        query.sort === 'name'
          ? [sql`${travelTrips.name} asc`, sql`${travelTrips.id} asc`]
          : query.sort === 'created'
            ? [sql`${travelTrips.createdAt} desc`, sql`${travelTrips.id} asc`]
            : [
                sql`${effectiveStart} asc`,
                sql`${travelTrips.position} asc`,
                sql`${travelTrips.id} asc`,
              ];
      const rows = db
        .select()
        .from(travelTrips)
        .where(and(...conditions))
        .orderBy(...order)
        .limit(query.limit + 1)
        .all();
      const page = rows.slice(0, query.limit);
      const pageIds = page.map((row) => row.id);
      const stops = groupStops(liveStopsOf(db, pageIds));
      const confirmed = confirmedTrips(db, pageIds);
      const pageCounts = readCounts(db, pageIds);
      const tagMap = new Map<string, string[]>();
      const idsByOwner = new Map<string, string[]>();
      for (const row of page) {
        const bucket = idsByOwner.get(row.userId);
        if (bucket === undefined) {
          idsByOwner.set(row.userId, [row.id]);
        } else {
          bucket.push(row.id);
        }
      }
      for (const [ownerId, ownerIds] of idsByOwner) {
        for (const [tripId, tagIds] of readTagIds(db, ownerId, ownerIds)) {
          tagMap.set(tripId, tagIds);
        }
      }
      const pageRefs = pageRefsOf(page.flatMap((row) => (row.pageId === null ? [] : [row.pageId])));
      const nextReservations = nextReservationSummaries(pageIds, ctx.now());
      const checklists = checklistSummaries(pageIds);
      const roles = new Map<string, string>();
      if (page.some((row) => row.cupolaId !== null)) {
        const memberships = db
          .select({ cupolaId: cupolaMembers.cupolaId, role: cupolaMembers.role })
          .from(cupolaMembers)
          .where(and(eq(cupolaMembers.userId, ctx.userId), isNull(cupolaMembers.deletedAt)))
          .all();
        for (const row of memberships) {
          roles.set(row.cupolaId, row.role);
        }
      }
      const last = page.at(-1);
      return {
        items: page.map((row) => {
          const ownStops = stops.get(row.id) ?? [];
          return toTrip(
            row,
            {
              stops: ownStops,
              tagIds: tagMap.get(row.id) ?? [],
              counts: pageCounts.get(row.id) ?? emptyCounts(),
              confirmed: confirmed.has(row.id),
              page: row.pageId === null ? null : (pageRefs.get(row.pageId) ?? null),
              destination:
                ownStops[0] === undefined
                  ? null
                  : { city: ownStops[0].city, country: ownStops[0].country },
              nextReservation: nextReservations.get(row.id) ?? null,
              checklist: checklists.get(row.id) ?? null,
            },
            row.cupolaId === null ? null : (roles.get(row.cupolaId) ?? null),
            today,
          );
        }),
        nextCursor:
          rows.length > query.limit && last !== undefined
            ? encodeTripCursor(tripCursorOf(query.sort, last, stops.get(last.id) ?? []))
            : null,
      };
    },

    get(ctx, id) {
      const row = requireTrip(db, ctx, id, 'viewer').row;
      return detailOf(ctx, row);
    },

    overview(ctx) {
      const today = todayOf(ctx);
      const rows = visibleTrips(ctx);
      const ids = rows.map((row) => row.id);
      const stops = groupStops(liveStopsOf(db, ids));
      const confirmed = confirmedTrips(db, ids);
      const entries = rows.map((row) => {
        const ownStops = stops.get(row.id) ?? [];
        const bag: TripBag = {
          stops: ownStops,
          tagIds: [],
          counts: emptyCounts(),
          confirmed: confirmed.has(row.id),
          page: null,
          destination:
            ownStops[0] === undefined
              ? null
              : { city: ownStops[0].city, country: ownStops[0].country },
          nextReservation: null,
          checklist: null,
        };
        const range = effectiveRange(row, bag.stops);
        const status = statusOf({
          stored: row.status,
          range,
          hasConfirmedReservation: bag.confirmed,
          today,
        });
        return { row, bag, range, status };
      });
      const currentEntry = entries.find((entry) => entry.status === 'ongoing') ?? null;
      const nextEntry =
        entries
          .filter(
            (entry) =>
              entry.range !== null &&
              entry.range.startDay > today &&
              entry.status !== 'cancelled' &&
              entry.status !== 'done' &&
              entry.status !== 'dream',
          )
          .sort((left, right) => {
            const leftDay = left.range?.startDay ?? '';
            const rightDay = right.range?.startDay ?? '';
            return leftDay < rightDay ? -1 : leftDay > rightDay ? 1 : 0;
          })[0] ?? null;
      return {
        next:
          nextEntry === null
            ? null
            : overviewTripOf(ctx, nextEntry.row, nextEntry.bag, today, false),
        current:
          currentEntry === null
            ? null
            : overviewTripOf(ctx, currentEntry.row, currentEntry.bag, today, true),
        wish: nextEntry === null && currentEntry === null ? pickWish(ctx, today) : null,
      };
    },

    create(ctx, input) {
      if (input.status !== undefined && !TRAVEL_STORED_STATUSES.includes(input.status)) {
        throw new ValidationError('Status da viagem inválido.');
      }
      const name = requireName(input.name);
      let cupolaId: string | null = null;
      if (input.cupolaId !== undefined && input.cupolaId !== null) {
        const access = cupolaRoleOf(db, ctx.userId, input.cupolaId);
        if (access === null) {
          throw new NotFoundError('Cúpula não encontrada.');
        }
        if (access === 'viewer') {
          throw new ForbiddenError();
        }
        cupolaId = input.cupolaId;
      }
      const stops = validateStops(inputStops(input.stops));
      const startDay = input.startDay ?? null;
      const endDay = input.endDay ?? null;
      assertDayPair(startDay, endDay);
      const range = effectiveRange({ startDay, endDay }, stops ?? []);
      const stored =
        input.status === 'cancelled' ? 'cancelled' : range === null ? 'dream' : 'planning';
      const timeZone = input.timeZone ?? userTimeZone(db, ctx.userId);
      assertSupportedTimeZone(timeZone);
      if (input.lifeAreaId !== undefined && input.lifeAreaId !== null) {
        assertOwnArea(ctx.userId, input.lifeAreaId);
      }
      if (input.goalId !== undefined && input.goalId !== null) {
        assertOwnGoal(ctx.userId, input.goalId);
      }
      if (input.wishPlaceId !== undefined && input.wishPlaceId !== null) {
        assertOwnPlace(ctx.userId, input.wishPlaceId);
      }
      const tagIds = input.tagIds === undefined ? [] : assertOwnTags(ctx.userId, input.tagIds);
      if (input.defaultAccountId !== undefined && input.defaultAccountId !== null) {
        assertAccount(ctx.userId, input.defaultAccountId);
      }
      const defaultAccountId =
        input.defaultAccountId === undefined
          ? defaultAccountFor(ctx.userId)
          : input.defaultAccountId;
      const budgetTotalCents = input.budgetTotalCents ?? 0;
      if (budgetTotalCents < 0 || budgetTotalCents > MONEY_MAX_CENTS) {
        throw new ValidationError('Orçamento da viagem inválido.');
      }
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'travel_trip', entityId: id, summary: 'Viagem criada' },
        () => {
          assertBelowLimit(db, travelTrips, ctx.userId, LIMITS.travelTrips, TOO_MANY_TRIPS_MESSAGE);
          const now = ctx.now();
          const position = db
            .select({ n: sql<number>`count(*)` })
            .from(travelTrips)
            .where(and(eq(travelTrips.userId, ctx.userId), isNull(travelTrips.deletedAt)))
            .get();
          try {
            db.insert(travelTrips)
              .values({
                id,
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                cupolaId,
                name,
                status: stored,
                startDay,
                endDay,
                timeZone,
                defaultAccountId,
                budgetTotalCents,
                remindEnabled: input.remindEnabled ?? true,
                goalId: input.goalId ?? null,
                wishPlaceId: input.wishPlaceId ?? null,
                lifeAreaId: input.lifeAreaId ?? null,
                position: position?.n ?? 0,
                revision: 1,
              })
              .run();
          } catch (error) {
            if (isUniqueViolation(error)) {
              throw new ConflictError('A meta escolhida já está ligada a outra viagem.');
            }
            throw error;
          }
          const trip = {
            id,
            userId: ctx.userId,
            cupolaId,
          };
          if (stops !== undefined && stops.length > 0) {
            insertStops(trip, stops, now);
          }
          writeTags(ctx.userId, id, tagIds, now);
          seedBudgets(trip, now);
          seedChecklists(trip, now);
          const pageId = createNote(ctx, { id, cupolaId, name }, tripDays(range, timeZone));
          db.update(travelTrips)
            .set({ pageId, ...touch(now) })
            .where(eq(travelTrips.id, id))
            .run();
          return detailOf(ctx, requireTrip(db, ctx, id, 'viewer').row);
        },
      );
    },

    update(ctx, id, baseRevision, patch) {
      const access = requireTrip(db, ctx, id, 'editor');
      const row = access.row;
      if (Object.keys(patch).length === 0) {
        throw new ValidationError('Informe ao menos um campo.');
      }
      if (row.revision !== baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      if (patch.cupolaId !== undefined && patch.cupolaId !== row.cupolaId) {
        throw new ConflictError(CUPOLA_MOVE_MESSAGE);
      }
      if (
        patch.defaultAccountId !== undefined &&
        patch.defaultAccountId !== row.defaultAccountId &&
        !canOwn(access.role)
      ) {
        throw new ForbiddenError(ACCOUNT_OWNER_MESSAGE);
      }
      if (patch.status !== undefined && !TRAVEL_STORED_STATUSES.includes(patch.status)) {
        throw new ValidationError('Status da viagem inválido.');
      }
      const startDay = patch.startDay === undefined ? row.startDay : patch.startDay;
      const endDay = patch.endDay === undefined ? row.endDay : patch.endDay;
      assertDayPair(startDay, endDay);
      const timeZone = patch.timeZone ?? row.timeZone;
      assertSupportedTimeZone(timeZone);
      if (patch.lifeAreaId !== undefined && patch.lifeAreaId !== null) {
        assertOwnArea(row.userId, patch.lifeAreaId);
      }
      if (patch.goalId !== undefined && patch.goalId !== null) {
        assertOwnGoal(row.userId, patch.goalId);
      }
      if (patch.wishPlaceId !== undefined && patch.wishPlaceId !== null) {
        assertOwnPlace(row.userId, patch.wishPlaceId);
      }
      if (patch.defaultAccountId !== undefined && patch.defaultAccountId !== null) {
        assertAccount(row.userId, patch.defaultAccountId);
      }
      if (patch.pageId !== undefined && patch.pageId !== null && patch.pageId !== row.pageId) {
        assertLinkablePage(row, patch.pageId);
      }
      const stops = validateStops(inputStops(patch.stops));
      const tagIds = patch.tagIds === undefined ? null : assertOwnTags(row.userId, patch.tagIds);
      const existingStops = liveStopsOf(db, [id]);
      const range = effectiveRange(
        { startDay, endDay },
        stops === undefined ? existingStops : stops,
      );
      const stored =
        patch.status === 'cancelled'
          ? 'cancelled'
          : row.status === 'cancelled' && patch.status === undefined
            ? 'cancelled'
            : range === null
              ? 'dream'
              : 'planning';
      const budgetTotalCents = patch.budgetTotalCents ?? row.budgetTotalCents;
      if (budgetTotalCents < 0 || budgetTotalCents > MONEY_MAX_CENTS) {
        throw new ValidationError('Orçamento da viagem inválido.');
      }
      const items = db
        .select()
        .from(travelItineraryItems)
        .where(and(eq(travelItineraryItems.tripId, id), isNull(travelItineraryItems.deletedAt)))
        .all();
      const outside = daysOutside(range, items);
      const spec = {
        action: 'update' as const,
        entityType: TRAVEL_TRIP_EDIT_TYPE,
        entityId: id,
        summary: 'Viagem alterada',
        snapshot: () => tripEditSnapshot(db, id),
      };
      return core.mutate(ctx, spec, () => {
        const now = ctx.now();
        if (stops !== undefined) {
          db.update(travelStops)
            .set(softDelete(now))
            .where(and(eq(travelStops.tripId, id), isNull(travelStops.deletedAt)))
            .run();
          insertStops({ id, userId: row.userId }, stops, now);
        }
        if (tagIds !== null) {
          writeTags(row.userId, id, tagIds, now);
        }
        try {
          db.update(travelTrips)
            .set({
              name: patch.name === undefined ? row.name : requireName(patch.name),
              status: stored,
              startDay,
              endDay,
              timeZone,
              lifeAreaId: patch.lifeAreaId === undefined ? row.lifeAreaId : patch.lifeAreaId,
              defaultAccountId:
                patch.defaultAccountId === undefined
                  ? row.defaultAccountId
                  : patch.defaultAccountId,
              budgetTotalCents,
              remindEnabled: patch.remindEnabled ?? row.remindEnabled,
              goalId: patch.goalId === undefined ? row.goalId : patch.goalId,
              wishPlaceId: patch.wishPlaceId === undefined ? row.wishPlaceId : patch.wishPlaceId,
              pageId: patch.pageId === undefined ? row.pageId : patch.pageId,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(eq(travelTrips.id, id))
            .run();
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new ConflictError('A meta escolhida já está ligada a outra viagem.');
          }
          throw error;
        }
        if (row.pageId !== null) {
          appendDiaryDays(ctx, row.pageId, tripDays(range, timeZone));
        }
        for (const item of outside) {
          db.update(travelItineraryItems)
            .set({
              day: null,
              revision: item.revision + 1,
              ...touch(now),
            })
            .where(eq(travelItineraryItems.id, item.id))
            .run();
        }
        const updated = requireTrip(db, ctx, id, 'viewer').row;
        core.syncSearch(updated.userId, 'travel_trip', id, toJsonObject(updated));
        return detailOf(ctx, updated);
      });
    },

    remove(ctx, id) {
      const access = requireTrip(db, ctx, id, 'owner');
      const row = access.row;
      const impact = impactOf(id);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'travel_trip_delete',
          entityId: id,
          summary: 'Viagem excluída',
          snapshot: () => travelTripDeleteSnapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          const reservations = db
            .select({ id: travelReservations.id })
            .from(travelReservations)
            .where(and(eq(travelReservations.tripId, id), isNull(travelReservations.deletedAt)))
            .all();
          const expenses = db
            .select({ transactionId: travelExpenses.transactionId })
            .from(travelExpenses)
            .where(and(eq(travelExpenses.tripId, id), isNull(travelExpenses.deletedAt)))
            .all();
          for (const expense of expenses) {
            if (expense.transactionId !== null) {
              db.update(financeTransactions)
                .set(softDelete(now))
                .where(eq(financeTransactions.id, expense.transactionId))
                .run();
            }
          }
          const photos = db
            .select({ fileId: travelPhotos.fileId })
            .from(travelPhotos)
            .where(and(eq(travelPhotos.tripId, id), isNull(travelPhotos.deletedAt)))
            .all();
          for (const photo of photos) {
            db.update(files)
              .set(softDelete(now))
              .where(and(eq(files.id, photo.fileId), isNull(files.deletedAt)))
              .run();
          }
          const checklists = db
            .select({ id: travelChecklists.id })
            .from(travelChecklists)
            .where(and(eq(travelChecklists.tripId, id), isNull(travelChecklists.deletedAt)))
            .all();
          for (const checklist of checklists) {
            db.update(travelChecklistItems)
              .set(softDelete(now))
              .where(
                and(
                  eq(travelChecklistItems.checklistId, checklist.id),
                  isNull(travelChecklistItems.deletedAt),
                ),
              )
              .run();
          }
          db.update(travelChecklists)
            .set(softDelete(now))
            .where(eq(travelChecklists.tripId, id))
            .run();
          db.update(travelPhotos).set(softDelete(now)).where(eq(travelPhotos.tripId, id)).run();
          db.update(travelExpenses).set(softDelete(now)).where(eq(travelExpenses.tripId, id)).run();
          for (const reservation of reservations) {
            reminders.clearPendingForItemEverywhere('travel_reservation', reservation.id);
            db.update(attachments)
              .set(softDelete(now))
              .where(
                and(
                  eq(attachments.entityType, 'travel_reservation'),
                  eq(attachments.entityId, reservation.id),
                  isNull(attachments.deletedAt),
                ),
              )
              .run();
          }
          db.update(travelPlaces)
            .set({ tripId: null, itineraryItemId: null, ...touch(now) })
            .where(eq(travelPlaces.tripId, id))
            .run();
          db.update(travelReservations)
            .set(softDelete(now))
            .where(eq(travelReservations.tripId, id))
            .run();
          db.update(travelItineraryItems)
            .set(softDelete(now))
            .where(eq(travelItineraryItems.tripId, id))
            .run();
          db.update(travelStops).set(softDelete(now)).where(eq(travelStops.tripId, id)).run();
          db.update(travelBudgets).set(softDelete(now)).where(eq(travelBudgets.tripId, id)).run();
          db.update(travelCompanions)
            .set(softDelete(now))
            .where(eq(travelCompanions.tripId, id))
            .run();
          db.update(taggings)
            .set(softDelete(now))
            .where(and(eq(taggings.entityType, 'travel_trip'), eq(taggings.entityId, id)))
            .run();
          db.update(dreamLinks)
            .set(softDelete(now))
            .where(
              and(
                eq(dreamLinks.targetType, 'travel_trip'),
                eq(dreamLinks.targetId, id),
                isNull(dreamLinks.deletedAt),
              ),
            )
            .run();
          if (row.pageId !== null) {
            db.update(pages)
              .set({ cupolaId: null, parentId: null, ...touch(now) })
              .where(eq(pages.id, row.pageId))
              .run();
          }
          db.update(travelTrips).set(softDelete(now)).where(eq(travelTrips.id, id)).run();
          core.syncSearch(row.userId, 'travel_trip', id, null);
          for (const reservation of reservations) {
            core.syncSearch(row.userId, 'travel_reservation', reservation.id, null);
          }
        },
      );
      return impact;
    },

    reorder(ctx, ids) {
      const rows = ids.map((id) => requireTrip(db, ctx, id, 'editor').row);
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: TRAVEL_TRIP_EDIT_TYPE,
          entityId: ctx.userId,
          summary: 'Ordem das viagens alterada',
          snapshot: () => tripOrderSnapshot(db, ctx.userId),
        },
        () => {
          const now = ctx.now();
          rows.forEach((row, position) => {
            if (row.position === position) {
              return;
            }
            db.update(travelTrips)
              .set({ position, revision: row.revision + 1, ...touch(now) })
              .where(eq(travelTrips.id, row.id))
              .run();
          });
        },
      );
    },

    setCover(ctx, id, photoId, baseRevision) {
      const row = assertEditor(ctx, id);
      if (row.revision !== baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const photo = db
        .select({ id: travelPhotos.id })
        .from(travelPhotos)
        .where(
          and(
            eq(travelPhotos.id, photoId),
            eq(travelPhotos.tripId, id),
            isNull(travelPhotos.deletedAt),
          ),
        )
        .get();
      if (photo === undefined) {
        throw new NotFoundError(MISSING_PHOTO_MESSAGE);
      }
      const file = db
        .select({ fileId: travelPhotos.fileId })
        .from(travelPhotos)
        .where(eq(travelPhotos.id, photoId))
        .get();
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: TRAVEL_COVER_TYPE,
          entityId: id,
          summary: 'Capa da viagem alterada',
          snapshot: () => coverSnapshotOf(db, id),
        },
        () => {
          db.update(travelTrips)
            .set({
              coverFileId: file?.fileId ?? null,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(travelTrips.id, id))
            .run();
        },
      );
      return detailOf(ctx, requireTrip(db, ctx, id, 'viewer').row);
    },

    setArea(ctx, id, lifeAreaId) {
      const row = assertEditor(ctx, id);
      if (lifeAreaId !== null) {
        assertOwnArea(row.userId, lifeAreaId);
      }
      return updateRow(
        ctx,
        id,
        { lifeAreaId, revision: row.revision + 1 },
        'Área da viagem alterada',
      );
    },

    setGoal(ctx, id, goalId) {
      const row = assertEditor(ctx, id);
      if (goalId !== null) {
        assertOwnGoal(row.userId, goalId);
      }
      try {
        return updateRow(
          ctx,
          id,
          { goalId, revision: row.revision + 1 },
          'Meta da viagem alterada',
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictError('A meta escolhida já está ligada a outra viagem.');
        }
        throw error;
      }
    },

    setDefaultAccount(ctx, id, accountId) {
      const access = requireTrip(db, ctx, id, 'owner');
      const row = access.row;
      if (accountId !== null) {
        assertAccount(row.userId, accountId);
      }
      return updateRow(
        ctx,
        id,
        { defaultAccountId: accountId, revision: row.revision + 1 },
        'Conta padrão da viagem alterada',
      );
    },
    setPage(ctx, id, pageId) {
      const row = assertEditor(ctx, id);
      if (pageId !== null && pageId !== row.pageId) {
        assertLinkablePage(row, pageId);
      }
      return updateRow(ctx, id, { pageId, revision: row.revision + 1 }, 'Nota da viagem alterada');
    },

    impact(ctx, id) {
      requireTrip(db, ctx, id, 'viewer');
      return impactOf(id);
    },
  };
}
