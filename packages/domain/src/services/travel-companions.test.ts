import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import { newId, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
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
  readonly cupolas: CupolasService;
  readonly people: PeopleService;
  readonly companions: TravelCompanionsService;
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
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-travel-companheiros-teste')),
    filesKey: Buffer.alloc(32, 101),
    dbKey: Buffer.alloc(32, 102),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    trips: createTravelTripsService(core),
    cupolas: createCupolasService(core),
    people: createPeopleService(core),
    companions: createTravelCompanionsService(core),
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

describe('companheiros: ligação pessoal', () => {
  it('liga uma pessoa da fase 7 e lista o companheiro de quem ligou', () => {
    const tripId = trip();
    const person = fixture.people.create(fixture.ctx, { name: 'Helena' });

    const added = fixture.companions.add(fixture.ctx, tripId, person.id);

    expect(added.personId).toBe(person.id);
    expect(added.person).toEqual({
      id: person.id,
      name: 'Helena',
      nickname: null,
      photoFileId: null,
    });
    expect(added.revision).toBe(1);
    expect(fixture.companions.list(fixture.ctx, tripId).items).toEqual([added]);
    expect(() => fixture.companions.add(fixture.ctx, tripId, person.id)).toThrow(ConflictError);
  });

  it('recusa o 21º companheiro da viagem', () => {
    const tripId = trip();
    const peopleIds: string[] = [];
    for (let index = 0; index < LIMITS.travelCompanionsPerTrip; index += 1) {
      peopleIds.push(fixture.people.create(fixture.ctx, { name: `Pessoa ${String(index)}` }).id);
    }
    for (const personId of peopleIds) {
      fixture.companions.add(fixture.ctx, tripId, personId);
    }
    const extra = fixture.people.create(fixture.ctx, { name: 'Extra' });
    expect(() => fixture.companions.add(fixture.ctx, tripId, extra.id)).toThrow(ConflictError);
  });

  it('cada membro da cúpula só vê e remove os próprios companheiros', () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const member = syntheticUser('Membro da Casa');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, member.userId, 'viewer');
    const tripId = fixture.trips.create(fixture.ctx, {
      name: 'Casa na praia',
      cupolaId,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    }).id;
    const helena = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const paulo = fixture.people.create(member, { name: 'Paulo' });

    fixture.companions.add(fixture.ctx, tripId, helena.id);
    fixture.companions.add(member, tripId, paulo.id);

    expect(fixture.companions.list(fixture.ctx, tripId).items.map((item) => item.personId)).toEqual(
      [helena.id],
    );
    expect(fixture.companions.list(member, tripId).items.map((item) => item.personId)).toEqual([
      paulo.id,
    ]);
    expect(() => fixture.companions.remove(member, tripId, helena.id)).toThrow(NotFoundError);
    expect(fixture.companions.list(fixture.ctx, tripId).items.map((item) => item.personId)).toEqual(
      [helena.id],
    );
  });

  it('recusa pessoa alheia e viagem de quem não é membro', () => {
    const tripId = trip();
    const stranger = syntheticUser('Estranho');
    const otherPerson = fixture.people.create(stranger, { name: 'Alheia' });

    expect(() => fixture.companions.add(fixture.ctx, tripId, otherPerson.id)).toThrow(
      NotFoundError,
    );
    expect(() => fixture.companions.list(stranger, tripId)).toThrow(NotFoundError);
    expect(() => fixture.companions.add(stranger, tripId, otherPerson.id)).toThrow(NotFoundError);
  });

  it('remove com desfazer e devolve o companheiro', () => {
    const tripId = trip();
    const person = fixture.people.create(fixture.ctx, { name: 'Helena' });
    fixture.companions.add(fixture.ctx, tripId, person.id);

    expect(fixture.companions.remove(fixture.ctx, tripId, person.id)).toEqual({ ok: true });
    expect(fixture.companions.list(fixture.ctx, tripId).items).toEqual([]);

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'travel_companion' })
      .items.find((item) => item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    expect(fixture.companions.list(fixture.ctx, tripId).items.map((item) => item.personId)).toEqual(
      [person.id],
    );
  });

  it('viewer liga o companheiro pessoal e viagem pessoal alheia responde 404', () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const viewer = syntheticUser('Vera Viewer');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, viewer.userId, 'viewer');
    const tripId = fixture.trips.create(fixture.ctx, {
      name: 'Da casa',
      cupolaId,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    }).id;
    const viewerPerson = fixture.people.create(viewer, { name: 'Irmã' });

    expect(fixture.companions.add(viewer, tripId, viewerPerson.id).personId).toBe(viewerPerson.id);

    const personalTrip = fixture.trips.create(fixture.ctx, { name: 'Só minha' }).id;
    expect(() => fixture.companions.list(viewer, personalTrip)).toThrow(NotFoundError);
    expect(() => fixture.companions.add(viewer, personalTrip, viewerPerson.id)).toThrow(
      NotFoundError,
    );
  });
});
