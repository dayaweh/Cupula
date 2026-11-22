import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createLifeAreasService } from './life-areas.ts';
import type { LifeAreasService } from './life-areas.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let trips: TravelTripsService;
let areas: LifeAreasService;
let activity: ActivityService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-areas-viagem')),
    filesKey: Buffer.alloc(32, 61),
    dbKey: Buffer.alloc(32, 62),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    now: env.clock.now,
  });
  trips = createTravelTripsService(core);
  areas = createLifeAreasService(core);
  activity = createActivityService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('área da vida da viagem (4.10 e I9)', () => {
  it('apagar a área limpa só a ligação da viagem e o desfazer religa', () => {
    const lazer = areas.create(ctx, { name: 'Lazer' });
    const casa = areas.create(ctx, { name: 'Casa' });
    const lisboa = trips.create(ctx, {
      name: 'Lisboa e Porto 2027',
      lifeAreaId: lazer.id,
    });
    const outro = trips.create(ctx, { name: 'Serra', lifeAreaId: casa.id });

    expect(lisboa.lifeAreaId).toBe(lazer.id);

    areas.delete(ctx, lazer.id);

    const cleared = trips.get(ctx, lisboa.id);
    expect(cleared.lifeAreaId).toBeNull();
    expect(cleared.revision).toBe(lisboa.revision + 1);
    expect(trips.get(ctx, outro.id).lifeAreaId).toBe(casa.id);

    const entry = activity
      .list(ctx, { limit: 20, entityType: 'life_area_delete', entityId: lazer.id })
      .items.at(0);
    expect(entry?.before).toMatchObject({ areaId: lazer.id, tripIds: [lisboa.id] });
    expect(entry?.after).toMatchObject({ areaId: lazer.id, tripIds: [] });

    activity.undo(ctx, entry?.id ?? '');

    const restored = trips.get(ctx, lisboa.id);
    expect(restored.lifeAreaId).toBe(lazer.id);
    expect(restored.revision).toBe(lisboa.revision + 2);
    expect(trips.get(ctx, outro.id).lifeAreaId).toBe(casa.id);
  });

  it('o desfazer não sobrescreve a área escolhida depois da exclusão', () => {
    const lazer = areas.create(ctx, { name: 'Lazer' });
    const casa = areas.create(ctx, { name: 'Casa' });
    const trip = trips.create(ctx, { name: 'Lisboa', lifeAreaId: lazer.id });

    areas.delete(ctx, lazer.id);
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'life_area_delete', entityId: lazer.id })
      .items.at(0);

    trips.setArea(ctx, trip.id, casa.id);
    activity.undo(ctx, entry?.id ?? '');

    expect(trips.get(ctx, trip.id).lifeAreaId).toBe(casa.id);
  });
});
