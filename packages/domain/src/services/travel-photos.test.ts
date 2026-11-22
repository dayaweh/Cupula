import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import { files, newId, travelPhotos, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createFilesService } from './files.ts';
import type { FilesService } from './files.ts';
import { fileHasLiveReference } from './file-refs.ts';
import { createTravelPhotosService } from './travel-photos.ts';
import type { TravelPhotosService } from './travel-photos.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngWithSize(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(24);
  PNG_SIGNATURE.copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'latin1');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly trips: TravelTripsService;
  readonly photos: TravelPhotosService;
  readonly files: FilesService;
  readonly cupolas: CupolasService;
  readonly activity: ActivityService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-travel-fotos-teste')),
    filesKey: Buffer.alloc(32, 105),
    dbKey: Buffer.alloc(32, 106),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    trips: createTravelTripsService(core),
    photos: createTravelPhotosService(core),
    files: createFilesService(core),
    cupolas: createCupolasService(core),
    activity: createActivityService(core),
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra', fixture.env.clock.now);
}

function trip(): string {
  return fixture.trips.create(fixture.ctx, {
    name: 'Lisboa 2027',
    startDay: '2027-03-03',
    endDay: '2027-03-09',
  }).id;
}

function seedPhoto(tripId: string): void {
  const now = fixture.env.clock.now();
  const fileId = newId();
  fixture.handle.db
    .insert(files)
    .values({
      id: fileId,
      userId: fixture.ctx.userId,
      storageKey: fileId,
      sha256: 'a'.repeat(64),
      mime: 'image/png',
      size: 1,
      originalName: 'foto.png',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  fixture.handle.db
    .insert(travelPhotos)
    .values({
      id: newId(),
      userId: fixture.ctx.userId,
      tripId,
      fileId,
      position: 0,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

describe('galeria: foto cifrada e capa', () => {
  it('sobe a primeira foto, ela vira capa e a imagem sai cifrada e legível', async () => {
    const tripId = trip();

    const photo = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'praça.png');

    expect(photo.position).toBe(0);
    expect(photo.revision).toBe(1);
    expect(photo.fileId).not.toBe('');
    expect(fixture.trips.get(fixture.ctx, tripId).coverFileId).toBe(photo.fileId);
    expect(fileHasLiveReference(fixture.core.db, photo.fileId)).toBe(true);
    const content = await fixture.files.getContent(fixture.ctx, photo.fileId);
    expect(content.mime).toBe('image/png');
    expect(content.bytes.equals(PNG)).toBe(true);
    expect(fixture.photos.list(fixture.ctx, tripId).items).toEqual([photo]);
  });

  it('a segunda foto não troca a capa e a capa escolhida pode ser desfeita ao apagar', async () => {
    const tripId = trip();
    const first = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'a.png');
    const second = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'b.png');

    expect(second.position).toBe(1);
    expect(fixture.trips.get(fixture.ctx, tripId).coverFileId).toBe(first.fileId);

    fixture.photos.setCover(fixture.ctx, tripId, second.id);
    expect(fixture.trips.get(fixture.ctx, tripId).coverFileId).toBe(second.fileId);

    fixture.photos.remove(fixture.ctx, tripId, second.id);
    expect(fixture.trips.get(fixture.ctx, tripId).coverFileId).toBeNull();
    expect(fixture.photos.list(fixture.ctx, tripId).items.map((item) => item.id)).toEqual([
      first.id,
    ]);

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'travel_photo' })
      .items.find((item) => item.action === 'delete' && item.entityId === second.id);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    expect(fixture.photos.list(fixture.ctx, tripId).items.map((item) => item.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(fixture.trips.get(fixture.ctx, tripId).coverFileId).toBe(second.fileId);
  });

  it('edita legenda e dia com revisão e reordena a galeria', async () => {
    const tripId = trip();
    const first = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'a.png');
    const second = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'b.png');

    const updated = fixture.photos.update(fixture.ctx, tripId, first.id, 1, {
      caption: 'Praça do Comércio',
      takenDay: '2027-03-04',
    });
    expect(updated.caption).toBe('Praça do Comércio');
    expect(updated.takenDay).toBe('2027-03-04');
    expect(updated.revision).toBe(2);
    expect(() =>
      fixture.photos.update(fixture.ctx, tripId, first.id, 1, { caption: 'Outra' }),
    ).toThrow(ConflictError);

    fixture.photos.reorder(fixture.ctx, tripId, [second.id, first.id]);
    expect(fixture.photos.list(fixture.ctx, tripId).items.map((item) => item.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(() => {
      fixture.photos.reorder(fixture.ctx, tripId, [first.id, newId()]);
    }).toThrow(NotFoundError);
  });

  it('reordena a galeria com uma atividade e desfaz tudo de uma vez', async () => {
    const tripId = trip();
    const first = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'a.png');
    const second = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'b.png');
    const third = await fixture.photos.upload(fixture.ctx, tripId, PNG, 'c.png');

    fixture.photos.reorder(fixture.ctx, tripId, [third.id, first.id, second.id]);
    expect(fixture.photos.list(fixture.ctx, tripId).items.map((item) => item.id)).toEqual([
      third.id,
      first.id,
      second.id,
    ]);
    const entries = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'travel_cover' })
      .items.filter((item) => item.summary === 'Ordem das fotos alterada');
    expect(entries).toHaveLength(1);
    fixture.activity.undo(fixture.ctx, entries[0]?.id ?? '');
    expect(fixture.photos.list(fixture.ctx, tripId).items.map((item) => item.id)).toEqual([
      first.id,
      second.id,
      third.id,
    ]);
  });

  it('recusa arquivo grande, raster acima do teto, SVG e HTML', async () => {
    const tripId = trip();
    const tooLarge = Buffer.alloc(LIMITS.travelPhotoUploadMaxBytes + 1, 0x41);
    PNG_SIGNATURE.copy(tooLarge);

    await expect(fixture.photos.upload(fixture.ctx, tripId, tooLarge, 'bomba.png')).rejects.toThrow(
      PayloadTooLargeError,
    );
    await expect(
      fixture.photos.upload(fixture.ctx, tripId, pngWithSize(5_000, 2_000), 'larga.png'),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.photos.upload(fixture.ctx, tripId, pngWithSize(4_000, 4_000), 'grande.png'),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.photos.upload(
        fixture.ctx,
        tripId,
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
        'a.svg',
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.photos.upload(
        fixture.ctx,
        tripId,
        Buffer.from('<!doctype html><html></html>'),
        'a.png',
      ),
    ).rejects.toThrow(ValidationError);
    expect(fixture.photos.list(fixture.ctx, tripId).items).toEqual([]);
  });

  it('recusa PNG poliglota e MIME mentiroso', async () => {
    const tripId = trip();
    const polyglot = Buffer.concat([
      PNG,
      Buffer.from('<!doctype html><html><script>alert(1)</script></html>'),
    ]);
    await expect(
      fixture.photos.upload(fixture.ctx, tripId, polyglot, 'poliglota.png'),
    ).rejects.toThrow(ValidationError);
    await expect(
      fixture.photos.upload(
        fixture.ctx,
        tripId,
        Buffer.from('<!doctype html><html><body>foto</body></html>'),
        'foto.png',
      ),
    ).rejects.toThrow(ValidationError);
    expect(fixture.photos.list(fixture.ctx, tripId).items).toEqual([]);
  });

  it('recusa a 201ª foto e o papel abaixo de editor', async () => {
    const tripId = trip();
    for (let index = 0; index < LIMITS.travelPhotosPerTrip; index += 1) {
      seedPhoto(tripId);
    }
    await expect(fixture.photos.upload(fixture.ctx, tripId, PNG, 'a.png')).rejects.toThrow(
      ConflictError,
    );

    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const viewer = syntheticUser('Vera Viewer');
    const editor = syntheticUser('Edu Editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, viewer.userId, 'viewer');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');
    const shared = fixture.trips.create(fixture.ctx, {
      name: 'Da casa',
      cupolaId,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    }).id;
    const photo = await fixture.photos.upload(fixture.ctx, shared, PNG, 'a.png');

    await expect(fixture.photos.upload(viewer, shared, PNG, 'b.png')).rejects.toThrow(
      ForbiddenError,
    );
    expect(() => {
      fixture.photos.remove(viewer, shared, photo.id);
    }).toThrow(ForbiddenError);
    expect(() => {
      fixture.photos.remove(editor, shared, photo.id);
    }).toThrow(ForbiddenError);
    expect(() => fixture.photos.list(syntheticUser('Estranho'), shared)).toThrow(NotFoundError);
  });
});
