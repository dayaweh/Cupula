import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, users } from '@cupula/db';
import { LIMITS } from '@cupula/contracts';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createTravelItineraryService } from './travel-itinerary.ts';
import type { TravelItineraryService } from './travel-itinerary.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly trips: TravelTripsService;
  readonly itinerary: TravelItineraryService;
  readonly cupolas: CupolasService;
  readonly activity: ActivityService;
  readonly tasks: TasksService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-travel-roteiro-teste')),
    filesKey: Buffer.alloc(32, 93),
    dbKey: Buffer.alloc(32, 94),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    trips: createTravelTripsService(core),
    itinerary: createTravelItineraryService(core),
    cupolas: createCupolasService(core),
    activity: createActivityService(core),
    tasks: createTasksService(core),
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
    name: 'Lisboa e Porto 2027',
    startDay: '2027-03-03',
    endDay: '2027-03-09',
  }).id;
}

function daysOf(tripId: string): { day: string | null; titles: string[] }[] {
  const itinerary = fixture.itinerary.days(fixture.ctx, tripId);
  return [...itinerary.days, itinerary.undated].map((group) => ({
    day: group.day,
    titles: group.items.map((item) => item.title),
  }));
}

function activityOf(entityType: string, entityId: string): string {
  const page = fixture.activity.list(fixture.ctx, {
    limit: 50,
    entityType,
    entityId,
  });
  const entry = page.items.find((item) => item.undoable);
  if (entry === undefined) {
    throw new Error('faltou a atividade');
  }
  return entry.id;
}

describe('roteiro: dias, criar, editar e apagar', () => {
  it('monta os dias efetivos e põe o item sem hora no fim do dia', () => {
    const tripId = trip();
    const empty = daysOf(tripId);
    expect(empty.map((group) => group.day)).toEqual([
      '2027-03-03',
      '2027-03-04',
      '2027-03-05',
      '2027-03-06',
      '2027-03-07',
      '2027-03-08',
      '2027-03-09',
      null,
    ]);
    expect(empty.every((group) => group.titles.length === 0)).toBe(true);
    fixture.itinerary.create(fixture.ctx, tripId, {
      day: '2027-03-04',
      title: 'Sem hora',
      time: null,
    });
    fixture.itinerary.create(fixture.ctx, tripId, {
      day: '2027-03-04',
      title: 'Café da manhã',
      time: '09:00',
    });
    const groups = daysOf(tripId);
    const day = groups.find((group) => group.day === '2027-03-04');
    expect(day?.titles).toEqual(['Café da manhã', 'Sem hora']);
  });

  it('recusa dia fora da viagem, horário inválido e item de sonho com dia', () => {
    const tripId = trip();
    expect(() =>
      fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-10', title: 'Fora' }),
    ).toThrow(ValidationError);
    expect(() =>
      fixture.itinerary.create(fixture.ctx, tripId, {
        day: '2027-03-04',
        title: 'Hora errada',
        time: '25:00',
      }),
    ).toThrow(ValidationError);
    const dream = fixture.trips.create(fixture.ctx, { name: 'Sonho' });
    expect(() =>
      fixture.itinerary.create(fixture.ctx, dream.id, { day: '2027-03-04', title: 'Com dia' }),
    ).toThrow(ValidationError);
    const item = fixture.itinerary.create(fixture.ctx, dream.id, {
      day: null,
      title: 'Sem dia',
    });
    expect(item.day).toBeNull();
  });

  it('edita com revisão e apaga com desfazer', () => {
    const tripId = trip();
    const item = fixture.itinerary.create(fixture.ctx, tripId, {
      day: '2027-03-04',
      title: 'Torre de Belém',
    });
    const updated = fixture.itinerary.update(fixture.ctx, tripId, item.id, 1, {
      title: 'Mosteiro dos Jerónimos',
      place: 'Belém',
      note: 'Chegar cedo',
      link: 'https://example.com',
    });
    expect(updated.title).toBe('Mosteiro dos Jerónimos');
    expect(updated.revision).toBe(2);
    expect(() =>
      fixture.itinerary.update(fixture.ctx, tripId, item.id, 1, { title: 'Velha revisão' }),
    ).toThrow(ConflictError);
    fixture.itinerary.remove(fixture.ctx, tripId, item.id);
    expect(daysOf(tripId).every((group) => group.titles.length === 0)).toBe(true);
    expect(() => fixture.itinerary.update(fixture.ctx, tripId, item.id, 2, { title: 'X' })).toThrow(
      NotFoundError,
    );
  });

  it('não deixa outro dono nem o viewer da cúpula mexer no roteiro', () => {
    const tripId = trip();
    const item = fixture.itinerary.create(fixture.ctx, tripId, {
      day: '2027-03-04',
      title: 'Item',
    });
    const other = syntheticUser('Outra pessoa');
    expect(() => fixture.itinerary.days(other, tripId)).toThrow(NotFoundError);
    expect(() => fixture.itinerary.create(other, tripId, { day: null, title: 'X' })).toThrow(
      NotFoundError,
    );
    expect(() => fixture.itinerary.update(other, tripId, item.id, 1, { title: 'Y' })).toThrow(
      NotFoundError,
    );
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const shared = fixture.trips.create(fixture.ctx, { name: 'Da casa', cupolaId }).id;
    const viewer = syntheticUser('Vera Viewer');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, viewer.userId, 'viewer');
    expect(() =>
      fixture.itinerary.create(viewer, shared, { day: null, title: 'Do viewer' }),
    ).toThrow(ForbiddenError);
    expect(() => {
      fixture.itinerary.days(viewer, shared);
    }).not.toThrow();
  });

  it('recusa acima do teto global de itens do cofre', () => {
    const tripId = trip();
    const now = fixture.env.clock.now();
    const insert = fixture.handle.sqlite.prepare(
      'insert into travel_itinerary_items (id, user_id, created_at, updated_at, trip_id, day, position, title, revision) values (?, ?, ?, ?, ?, null, ?, ?, 1)',
    );
    fixture.handle.sqlite.transaction(() => {
      for (let index = 0; index < LIMITS.travelItineraryItems; index += 1) {
        insert.run(newId(), fixture.ctx.userId, now, now, tripId, index, `Item ${String(index)}`);
      }
    })();
    expect(() =>
      fixture.itinerary.create(fixture.ctx, tripId, { day: null, title: 'Mais' }),
    ).toThrow(ConflictError);
  });

  it('não deixa o item de uma viagem aparecer em outra', () => {
    const first = trip();
    const second = trip();
    const item = fixture.itinerary.create(fixture.ctx, first, {
      day: '2027-03-04',
      title: 'Só da primeira',
    });
    expect(() => fixture.itinerary.update(fixture.ctx, second, item.id, 1, { title: 'X' })).toThrow(
      NotFoundError,
    );
    expect(() => {
      fixture.itinerary.remove(fixture.ctx, second, item.id);
    }).toThrow(NotFoundError);
  });
});

describe('roteiro: mover, desfazer, Sem dia e encurtar', () => {
  function itemsOfDay(tripId: string, day: string): string[] {
    const group = fixture.itinerary.days(fixture.ctx, tripId).days.find((item) => item.day === day);
    return (group?.items ?? []).map((item) => item.title);
  }

  function undatedOf(tripId: string): string[] {
    return fixture.itinerary.days(fixture.ctx, tripId).undated.items.map((item) => item.title);
  }

  it('reordena dentro do dia e desfaz pela ordem antiga', () => {
    const tripId = trip();
    const a = fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-04', title: 'A' });
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-04', title: 'B' });
    const c = fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-04', title: 'C' });
    fixture.itinerary.move(fixture.ctx, tripId, c.id, {
      day: '2027-03-04',
      beforeId: a.id,
      baseRevision: c.revision,
    });
    expect(itemsOfDay(tripId, '2027-03-04')).toEqual(['C', 'A', 'B']);
    fixture.activity.undo(fixture.ctx, activityOf('travel_itinerary_move', c.id));
    expect(itemsOfDay(tripId, '2027-03-04')).toEqual(['A', 'B', 'C']);
  });

  it('move para outro dia e desfaz para o dia de origem', () => {
    const tripId = trip();
    const item = fixture.itinerary.create(fixture.ctx, tripId, {
      day: '2027-03-04',
      title: 'Mudança',
    });
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-05', title: 'Fica' });
    fixture.itinerary.move(fixture.ctx, tripId, item.id, {
      day: '2027-03-05',
      beforeId: null,
      baseRevision: item.revision,
    });
    expect(itemsOfDay(tripId, '2027-03-04')).toEqual([]);
    expect(itemsOfDay(tripId, '2027-03-05')).toEqual(['Fica', 'Mudança']);
    fixture.activity.undo(fixture.ctx, activityOf('travel_itinerary_move', item.id));
    expect(itemsOfDay(tripId, '2027-03-04')).toEqual(['Mudança']);
    expect(itemsOfDay(tripId, '2027-03-05')).toEqual(['Fica']);
  });

  it('move para Sem dia e volta', () => {
    const tripId = trip();
    const item = fixture.itinerary.create(fixture.ctx, tripId, {
      day: '2027-03-04',
      title: 'Sem dia',
    });
    fixture.itinerary.move(fixture.ctx, tripId, item.id, {
      day: null,
      beforeId: null,
      baseRevision: item.revision,
    });
    expect(undatedOf(tripId)).toEqual(['Sem dia']);
    fixture.itinerary.move(fixture.ctx, tripId, item.id, {
      day: '2027-03-05',
      beforeId: null,
      baseRevision: item.revision + 1,
    });
    expect(itemsOfDay(tripId, '2027-03-05')).toEqual(['Sem dia']);
  });

  it('recusa referência de outro dia e revisão vencida ao mover', () => {
    const tripId = trip();
    const item = fixture.itinerary.create(fixture.ctx, tripId, {
      day: '2027-03-04',
      title: 'Item',
    });
    const other = fixture.itinerary.create(fixture.ctx, tripId, {
      day: '2027-03-05',
      title: 'Outro dia',
    });
    expect(() =>
      fixture.itinerary.move(fixture.ctx, tripId, item.id, {
        day: '2027-03-04',
        beforeId: other.id,
        baseRevision: item.revision,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      fixture.itinerary.move(fixture.ctx, tripId, item.id, {
        day: '2027-03-04',
        beforeId: null,
        baseRevision: item.revision + 5,
      }),
    ).toThrow(ConflictError);
  });

  it('manda para Sem dia os itens dos dias que saíram e não apaga nada', () => {
    const tripId = trip();
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-07', title: 'Fica' });
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-08', title: 'Sai 1' });
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-09', title: 'Sai 2' });
    const shortened = fixture.trips.update(fixture.ctx, tripId, 1, { endDay: '2027-03-07' });
    expect(shortened.startDay).toBe('2027-03-03');
    expect(shortened.endDay).toBe('2027-03-07');
    expect(shortened.days).toBe(5);
    expect(itemsOfDay(tripId, '2027-03-07')).toEqual(['Fica']);
    expect(undatedOf(tripId)).toEqual(['Sai 1', 'Sai 2']);
    expect(fixture.trips.impact(fixture.ctx, tripId).itineraryItems).toBe(3);
  });

  it('alargar a viagem não devolve sozinho o que está em Sem dia', () => {
    const tripId = trip();
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-09', title: 'Fora' });
    fixture.trips.update(fixture.ctx, tripId, 1, { endDay: '2027-03-07' });
    expect(undatedOf(tripId)).toEqual(['Fora']);
    fixture.trips.update(fixture.ctx, tripId, 2, { endDay: '2027-03-09' });
    expect(undatedOf(tripId)).toEqual(['Fora']);
    expect(itemsOfDay(tripId, '2027-03-09')).toEqual([]);
  });

  it('desfazer o encurtamento devolve datas, paradas e dias dos itens num passo só', () => {
    const tripId = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa e Porto 2027',
      stops: [
        { city: 'Lisboa', country: 'Portugal', startDay: '2027-03-03', endDay: '2027-03-06' },
        { city: 'Porto', country: 'Portugal', startDay: '2027-03-06', endDay: '2027-03-09' },
      ],
    }).id;
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-08', title: 'Volta' });
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-09', title: 'Último dia' });
    const shortened = fixture.trips.update(fixture.ctx, tripId, 1, {
      stops: [
        { city: 'Lisboa', country: 'Portugal', startDay: '2027-03-03', endDay: '2027-03-06' },
      ],
    });
    expect(shortened.endDay).toBe('2027-03-06');
    expect(shortened.stops).toHaveLength(1);
    expect([...undatedOf(tripId)].sort()).toEqual(['Volta', 'Último dia'].sort());
    fixture.activity.undo(fixture.ctx, activityOf('travel_trip_edit', tripId));
    const restored = fixture.trips.get(fixture.ctx, tripId);
    expect(restored.startDay).toBe('2027-03-03');
    expect(restored.endDay).toBe('2027-03-09');
    expect(restored.days).toBe(7);
    expect(restored.stops.map((stop) => stop.city)).toEqual(['Lisboa', 'Porto']);
    expect(itemsOfDay(tripId, '2027-03-08')).toEqual(['Volta']);
    expect(itemsOfDay(tripId, '2027-03-09')).toEqual(['Último dia']);
    expect(undatedOf(tripId)).toEqual([]);
    expect(restored.revision).toBe(1);
  });

  it('desfaz o encurtamento só das datas', () => {
    const tripId = trip();
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-08', title: 'Volta' });
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-09', title: 'Último dia' });
    fixture.trips.update(fixture.ctx, tripId, 1, { endDay: '2027-03-07' });
    expect(undatedOf(tripId)).toHaveLength(2);
    fixture.activity.undo(fixture.ctx, activityOf('travel_trip_edit', tripId));
    const restored = fixture.trips.get(fixture.ctx, tripId);
    expect(restored.endDay).toBe('2027-03-09');
    expect(restored.days).toBe(7);
    expect(itemsOfDay(tripId, '2027-03-08')).toEqual(['Volta']);
    expect(itemsOfDay(tripId, '2027-03-09')).toEqual(['Último dia']);
    expect(undatedOf(tripId)).toEqual([]);
  });

  it('revisão divergente ao desfazer responde 409 sem restaurar pela metade', () => {
    const tripId = trip();
    fixture.itinerary.create(fixture.ctx, tripId, { day: '2027-03-08', title: 'Volta' });
    fixture.trips.update(fixture.ctx, tripId, 1, { endDay: '2027-03-07' });
    const renamed = fixture.trips.update(fixture.ctx, tripId, 2, { name: 'Renomeada depois' });
    expect(renamed.revision).toBe(3);
    const older = fixture.activity
      .list(fixture.ctx, { limit: 50, entityType: 'travel_trip_edit', entityId: tripId })
      .items.filter((item) => item.undoable)
      .at(-1);
    expect(older).toBeDefined();
    expect(() => fixture.activity.undo(fixture.ctx, older?.id ?? '')).toThrow(ConflictError);
    const current = fixture.trips.get(fixture.ctx, tripId);
    expect(current.name).toBe('Renomeada depois');
    expect(current.endDay).toBe('2027-03-07');
    expect(undatedOf(tripId)).toEqual(['Volta']);
  });

  it('transforma o item em tarefa com o título e a nota da viagem', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Com tarefa',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const item = fixture.itinerary.create(fixture.ctx, created.id, {
      day: '2027-03-04',
      title: 'Reservar restaurante',
    });
    const result = fixture.itinerary.toTask(fixture.ctx, created.id, item.id);
    const task = fixture.tasks.get(fixture.ctx, result.taskId);
    expect(task.title).toBe('Reservar restaurante');
    expect(task.pageId).toBe(created.page?.id ?? null);
    expect(
      fixture.itinerary.days(fixture.ctx, created.id).days.find((day) => day.day === '2027-03-04')
        ?.items,
    ).toHaveLength(1);
  });
});
