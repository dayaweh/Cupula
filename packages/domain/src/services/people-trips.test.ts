import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createPeopleService } from './people.ts';
import type { PeopleService } from './people.ts';
import { createTravelCompanionsService } from './travel-companions.ts';
import type { TravelCompanionsService } from './travel-companions.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly trips: TravelTripsService;
  readonly companions: TravelCompanionsService;
  readonly people: PeopleService;
  readonly cupolas: CupolasService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-people-viagens-teste')),
    filesKey: Buffer.alloc(32, 109),
    dbKey: Buffer.alloc(32, 110),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    trips: createTravelTripsService(core),
    companions: createTravelCompanionsService(core),
    people: createPeopleService(core),
    cupolas: createCupolasService(core),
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

describe('pessoa: viagens do dono', () => {
  it('lista no detalhe as viagens em que a pessoa é companheira, sem contar interação', () => {
    const tripId = trip();
    const helena = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const before = fixture.people.get(fixture.ctx, helena.id);

    fixture.companions.add(fixture.ctx, tripId, helena.id);

    const detail = fixture.people.get(fixture.ctx, helena.id);
    expect(detail.trips).toEqual([
      {
        id: tripId,
        name: 'Lisboa 2027',
        startDay: '2027-03-03',
        endDay: '2027-03-09',
        status: 'planning',
        coverFileId: null,
      },
    ]);
    expect(detail.counters.interactions).toBe(before.counters.interactions);
    expect(detail.recentTasks).toEqual(before.recentTasks);
    expect(detail.recentEvents).toEqual(before.recentEvents);
  });

  it('o membro não vê a viagem do companheiro de outro membro', () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const member = syntheticUser('Membro da Casa');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, member.userId, 'editor');
    const tripId = fixture.trips.create(fixture.ctx, {
      name: 'Da casa',
      cupolaId,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    }).id;
    const helena = fixture.people.create(fixture.ctx, { name: 'Helena' });
    fixture.companions.add(fixture.ctx, tripId, helena.id);

    expect(() => fixture.people.get(member, helena.id)).toThrow(NotFoundError);

    const paulo = fixture.people.create(member, { name: 'Paulo' });
    fixture.companions.add(member, tripId, paulo.id);
    expect((fixture.people.get(member, paulo.id).trips ?? []).map((item) => item.id)).toEqual([
      tripId,
    ]);
    expect((fixture.people.get(fixture.ctx, helena.id).trips ?? []).map((item) => item.id)).toEqual(
      [tripId],
    );
  });

  it('o endpoint de viagens da pessoa responde a lista e isola por dono', () => {
    const tripId = trip();
    const helena = fixture.people.create(fixture.ctx, { name: 'Helena' });
    fixture.companions.add(fixture.ctx, tripId, helena.id);

    expect(fixture.people.trips(fixture.ctx, helena.id).items.map((item) => item.id)).toEqual([
      tripId,
    ]);
    const stranger = syntheticUser('Estranho');
    expect(() => fixture.people.trips(stranger, helena.id)).toThrow(NotFoundError);
  });

  it('some da pessoa quando a viagem é apagada', () => {
    const tripId = trip();
    const helena = fixture.people.create(fixture.ctx, { name: 'Helena' });
    fixture.companions.add(fixture.ctx, tripId, helena.id);

    fixture.trips.remove(fixture.ctx, tripId);

    expect(fixture.people.get(fixture.ctx, helena.id).trips).toEqual([]);
  });
});
