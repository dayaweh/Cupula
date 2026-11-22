import { createHash } from 'node:crypto';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type { TravelPhoto, TravelPhotoList, TravelPhotoUpdateInput } from '@cupula/contracts';
import { encryptBlob } from '@cupula/crypto';
import { files, newId, softDelete, travelPhotos, travelTrips, touch } from '@cupula/db';
import type {
  CupulaDatabase,
  JsonObject,
  TravelPhoto as TravelPhotoRow,
  TravelTrip,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, PayloadTooLargeError, ValidationError } from '../errors.ts';
import { travelPhotoSnapshot } from '../entities.ts';
import { loadTripForEdit, loadTripForOwn, requireTrip } from '../travel/access.ts';
import { detectMime, imageDimensions, sanitizeFileName } from './file-type.ts';

const MISSING_MESSAGE = 'Foto não encontrada.';
const CONFLICT_MESSAGE = 'A foto mudou em outra aba. Recarregue antes de salvar.';
const SIZE_MESSAGE = 'A foto passa de 10 MB.';
const EMPTY_MESSAGE = 'A foto está vazia.';
const TYPE_MESSAGE = 'A foto precisa ser PNG, JPG ou WEBP.';
const READ_MESSAGE = 'Não foi possível ler a imagem.';
const PIXELS_MESSAGE = 'A foto passa de 12 megapixels.';
const SIDE_MESSAGE = 'A foto passa de 4096 px no maior lado.';
const TOO_MANY_MESSAGE = `Uma viagem tem no máximo ${String(LIMITS.travelPhotosPerTrip)} fotos.`;
const CURSOR_MESSAGE = 'A galeria tem fotos repetidas.';
const COVER_TYPE = 'travel_cover';

interface PreparedPhoto {
  readonly bytes: Buffer;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
}

interface CoverState {
  readonly tripId: string;
  readonly coverFileId: string | null;
}

export interface TravelPhotosService {
  list(ctx: Ctx, tripId: string): TravelPhotoList;
  upload(ctx: Ctx, tripId: string, bytes: Uint8Array, fileName: string): Promise<TravelPhoto>;
  update(
    ctx: Ctx,
    tripId: string,
    id: string,
    baseRevision: number,
    patch: Omit<TravelPhotoUpdateInput, 'baseRevision'>,
  ): TravelPhoto;
  remove(ctx: Ctx, tripId: string, id: string): void;
  reorder(ctx: Ctx, tripId: string, ids: readonly string[]): void;
  setCover(ctx: Ctx, tripId: string, photoId: string): void;
}

async function preparePhoto(input: Uint8Array): Promise<PreparedPhoto> {
  if (input.byteLength > LIMITS.travelPhotoUploadMaxBytes) {
    throw new PayloadTooLargeError(SIZE_MESSAGE);
  }
  if (input.byteLength === 0) {
    throw new ValidationError(EMPTY_MESSAGE);
  }
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const mime = await detectMime(bytes);
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') {
    throw new ValidationError(TYPE_MESSAGE);
  }
  const dimensions = imageDimensions(mime, bytes);
  if (dimensions === null) {
    throw new ValidationError(READ_MESSAGE);
  }
  if (dimensions.width * dimensions.height > LIMITS.travelPhotoMaxPixels) {
    throw new ValidationError(PIXELS_MESSAGE);
  }
  if (Math.max(dimensions.width, dimensions.height) > LIMITS.travelPhotoMaxSide) {
    throw new ValidationError(SIDE_MESSAGE);
  }
  return { bytes, mime, width: dimensions.width, height: dimensions.height };
}

function toPhoto(row: TravelPhotoRow): TravelPhoto {
  return {
    id: row.id,
    fileId: row.fileId,
    caption: row.caption,
    takenDay: row.takenDay,
    position: row.position,
    revision: row.revision,
  };
}

function coverState(db: CupulaDatabase, tripId: string): JsonObject {
  const row = db
    .select({ coverFileId: travelTrips.coverFileId })
    .from(travelTrips)
    .where(eq(travelTrips.id, tripId))
    .get();
  return { kind: 'cover', tripId, coverFileId: row?.coverFileId ?? null };
}

function photoOrderState(db: CupulaDatabase, tripId: string): JsonObject {
  const rows = db
    .select({
      id: travelPhotos.id,
      position: travelPhotos.position,
      revision: travelPhotos.revision,
    })
    .from(travelPhotos)
    .where(and(eq(travelPhotos.tripId, tripId), isNull(travelPhotos.deletedAt)))
    .orderBy(asc(travelPhotos.position), asc(travelPhotos.id))
    .all();
  return {
    kind: 'order',
    tripId,
    coverFileId: null,
    positions: rows.map((row) => ({
      id: row.id,
      position: row.position,
      revision: row.revision,
    })),
  };
}

function stateFor(db: CupulaDatabase, entityId: string): JsonObject {
  const photo = db
    .select({ tripId: travelPhotos.tripId })
    .from(travelPhotos)
    .where(eq(travelPhotos.id, entityId))
    .get();
  return photo === undefined ? coverState(db, entityId) : photoOrderState(db, photo.tripId);
}

function readCoverState(snapshot: JsonObject): CoverState {
  const tripId = snapshot.tripId;
  const coverFileId = snapshot.coverFileId;
  if (typeof tripId !== 'string' || (coverFileId !== null && typeof coverFileId !== 'string')) {
    throw new ValidationError('Retrato da capa da viagem inválido.');
  }
  return { tripId, coverFileId };
}

interface PhotoOrderEntry {
  readonly id: string;
  readonly position: number;
  readonly revision: number;
}

function readPhotoOrder(snapshot: JsonObject): PhotoOrderEntry[] {
  const raw = snapshot.positions;
  if (!Array.isArray(raw)) {
    throw new ValidationError('Retrato da ordem das fotos inválido.');
  }
  return raw.map((value) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new ValidationError('Retrato da ordem das fotos inválido.');
    }
    const row = value as Record<string, unknown>;
    if (
      typeof row.id !== 'string' ||
      typeof row.position !== 'number' ||
      typeof row.revision !== 'number'
    ) {
      throw new ValidationError('Retrato da ordem das fotos inválido.');
    }
    return { id: row.id, position: row.position, revision: row.revision };
  });
}

function restoreCover(database: CupulaDatabase, snapshot: JsonObject, now: number): void {
  if (snapshot.kind === 'order') {
    for (const entry of readPhotoOrder(snapshot)) {
      database
        .update(travelPhotos)
        .set({ position: entry.position, revision: entry.revision, updatedAt: now })
        .where(eq(travelPhotos.id, entry.id))
        .run();
    }
    return;
  }
  const state = readCoverState(snapshot);
  database
    .update(travelTrips)
    .set({ coverFileId: state.coverFileId, updatedAt: now })
    .where(eq(travelTrips.id, state.tripId))
    .run();
}

export function createTravelPhotosService(core: Core): TravelPhotosService {
  const { db } = core;

  if (core.registry.findUndoHandler(COVER_TYPE) === undefined) {
    core.registry.registerUndoHandler({
      type: COVER_TYPE,
      snapshot(database, _userId, entityId) {
        return stateFor(database, entityId);
      },
      restore(database, _userId, _entityId, snapshot, now) {
        restoreCover(database, snapshot, now);
      },
    });
  }

  function livePhoto(tripId: string, photoId: string): TravelPhotoRow {
    const row = db
      .select()
      .from(travelPhotos)
      .where(
        and(
          eq(travelPhotos.id, photoId),
          eq(travelPhotos.tripId, tripId),
          isNull(travelPhotos.deletedAt),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    return row;
  }

  function assertRevision(row: TravelPhotoRow, baseRevision: number): void {
    if (row.revision !== baseRevision) {
      throw new ConflictError(CONFLICT_MESSAGE, {
        currentRevision: row.revision,
        updatedAt: row.updatedAt,
      });
    }
  }

  function capture(photoId: string): () => JsonObject {
    return () => travelPhotoSnapshot(db, '', photoId);
  }

  return {
    list(ctx, tripId) {
      requireTrip(db, ctx, tripId, 'viewer');
      const items = db
        .select()
        .from(travelPhotos)
        .where(and(eq(travelPhotos.tripId, tripId), isNull(travelPhotos.deletedAt)))
        .orderBy(asc(travelPhotos.position), asc(travelPhotos.id))
        .all()
        .map(toPhoto);
      return { items };
    },

    async upload(ctx, tripId, bytes, fileName) {
      const trip = loadTripForEdit(db, ctx, tripId);
      const photo = await preparePhoto(bytes);
      const alive = db
        .select({ total: sql<number>`count(*)` })
        .from(travelPhotos)
        .where(and(eq(travelPhotos.tripId, tripId), isNull(travelPhotos.deletedAt)))
        .get();
      if ((alive?.total ?? 0) >= LIMITS.travelPhotosPerTrip) {
        throw new ConflictError(TOO_MANY_MESSAGE);
      }
      const last = db
        .select({ position: sql<number>`coalesce(max(${travelPhotos.position}), -1)` })
        .from(travelPhotos)
        .where(eq(travelPhotos.tripId, tripId))
        .get();
      const fileId = newId();
      const photoId = newId();
      const blob = encryptBlob(core.filesKey, photo.bytes, fileId);
      await core.fileStore.put(fileId, blob);
      try {
        core.mutate(
          ctx,
          {
            action: 'create',
            entityType: 'travel_photo',
            entityId: photoId,
            summary: 'Foto adicionada',
            snapshot: () => travelPhotoSnapshot(db, ctx.userId, photoId),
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
                sha256: createHash('sha256').update(photo.bytes).digest('hex'),
                mime: photo.mime,
                size: photo.bytes.length,
                originalName: sanitizeFileName(fileName),
                width: photo.width,
                height: photo.height,
                extractedText: null,
              })
              .run();
            db.insert(travelPhotos)
              .values({
                id: photoId,
                userId: trip.userId,
                createdAt: now,
                updatedAt: now,
                tripId,
                fileId,
                position: (last?.position ?? -1) + 1,
                revision: 1,
              })
              .run();
            if (trip.coverFileId === null) {
              db.update(travelTrips)
                .set({ coverFileId: fileId, ...touch(now) })
                .where(eq(travelTrips.id, tripId))
                .run();
            }
          },
        );
      } catch (error) {
        await core.fileStore.delete(fileId).catch(() => undefined);
        throw error;
      }
      return toPhoto(livePhoto(tripId, photoId));
    },

    update(ctx, tripId, id, baseRevision, patch) {
      loadTripForEdit(db, ctx, tripId);
      const row = livePhoto(tripId, id);
      assertRevision(row, baseRevision);
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'travel_photo',
          entityId: id,
          summary: 'Foto alterada',
          snapshot: capture(id),
        },
        () => {
          db.update(travelPhotos)
            .set({
              caption: patch.caption === undefined ? row.caption : patch.caption,
              takenDay: patch.takenDay === undefined ? row.takenDay : patch.takenDay,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(travelPhotos.id, id))
            .run();
        },
      );
      return toPhoto(livePhoto(tripId, id));
    },

    remove(ctx, tripId, id) {
      const trip = loadTripForOwn(db, ctx, tripId);
      const row = livePhoto(tripId, id);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'travel_photo',
          entityId: id,
          summary: 'Foto excluída',
          snapshot: capture(id),
        },
        () => {
          const now = ctx.now();
          db.update(travelPhotos)
            .set({ ...softDelete(now), ...touch(now) })
            .where(eq(travelPhotos.id, id))
            .run();
          db.update(files)
            .set({ ...softDelete(now), ...touch(now) })
            .where(and(eq(files.id, row.fileId), isNull(files.deletedAt)))
            .run();
          if (trip.coverFileId === row.fileId) {
            db.update(travelTrips)
              .set({
                coverFileId: null,
                revision: trip.revision + 1,
                ...touch(now),
              })
              .where(eq(travelTrips.id, tripId))
              .run();
          }
        },
      );
    },

    reorder(ctx, tripId, ids) {
      loadTripForEdit(db, ctx, tripId);
      if (new Set(ids).size !== ids.length) {
        throw new ValidationError(CURSOR_MESSAGE);
      }
      const rows = ids.map((id) => livePhoto(tripId, id));
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: COVER_TYPE,
          entityId: rows[0]?.id ?? tripId,
          summary: 'Ordem das fotos alterada',
          snapshot: () => photoOrderState(db, tripId),
        },
        () => {
          const now = ctx.now();
          rows.forEach((row, position) => {
            if (row.position === position) {
              return;
            }
            db.update(travelPhotos)
              .set({ position, revision: row.revision + 1, ...touch(now) })
              .where(eq(travelPhotos.id, row.id))
              .run();
          });
        },
      );
    },

    setCover(ctx, tripId, photoId) {
      const trip: TravelTrip = loadTripForEdit(db, ctx, tripId);
      const photo = livePhoto(tripId, photoId);
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: COVER_TYPE,
          entityId: tripId,
          summary: 'Capa da viagem alterada',
          snapshot: () => coverState(db, tripId),
        },
        () => {
          db.update(travelTrips)
            .set({
              coverFileId: photo.fileId,
              revision: trip.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(travelTrips.id, tripId))
            .run();
        },
      );
    },
  };
}
