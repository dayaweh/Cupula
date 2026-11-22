import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachments,
  files,
  newId,
  travelExpenses,
  travelItineraryItems,
  travelPhotos,
  travelPlaces,
  travelReservations,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { DEFAULT_TIME_ZONE, addDays, formatDay } from '../calendar-time.ts';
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
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';
import { createLifeAreasService } from './life-areas.ts';
import type { LifeAreasService } from './life-areas.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createPeopleService } from './people.ts';
import type { PeopleService } from './people.ts';
import { createTravelPlacesService } from './travel-places.ts';
import type { TravelPlacesService } from './travel-places.ts';
import { refreshReminderHorizon } from './reminder-horizon.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createTagsService } from './tags.ts';
import type { TagsService } from './tags.ts';
import { createTravelChecklistsService } from './travel-checklists.ts';
import type { TravelChecklistsService } from './travel-checklists.ts';
import { createTravelCompanionsService } from './travel-companions.ts';
import type { TravelCompanionsService } from './travel-companions.ts';
import { createTravelItineraryService } from './travel-itinerary.ts';
import type { TravelItineraryService } from './travel-itinerary.ts';
import { createTravelMoneyService } from './travel-money.ts';
import type { TravelMoneyService } from './travel-money.ts';
import { createTravelReservationsService } from './travel-reservations.ts';
import type { TravelReservationsService } from './travel-reservations.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';
import { fileHasLiveReference } from './file-refs.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly trips: TravelTripsService;
  readonly pages: PagesService;
  readonly cupolas: CupolasService;
  readonly accounts: FinanceAccountsService;
  readonly areas: LifeAreasService;
  readonly tags: TagsService;
  readonly activity: ActivityService;
  readonly goals: GoalsService;
  readonly people: PeopleService;
  readonly companions: TravelCompanionsService;
  readonly checklists: TravelChecklistsService;
  readonly reservations: TravelReservationsService;
  readonly reminders: RemindersService;
  readonly places: TravelPlacesService;
  readonly money: TravelMoneyService;
  readonly itinerary: TravelItineraryService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-travel-teste')),
    filesKey: Buffer.alloc(32, 91),
    dbKey: Buffer.alloc(32, 92),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    trips: createTravelTripsService(core),
    pages: createPagesService(core),
    cupolas: createCupolasService(core),
    accounts: createFinanceAccountsService(core),
    areas: createLifeAreasService(core),
    tags: createTagsService(core),
    activity: createActivityService(core),
    goals: createGoalsService(core),
    people: createPeopleService(core),
    companions: createTravelCompanionsService(core),
    checklists: createTravelChecklistsService(core),
    reservations: createTravelReservationsService(core),
    reminders: createRemindersService(core),
    places: createTravelPlacesService(core),
    money: createTravelMoneyService(core),
    itinerary: createTravelItineraryService(core),
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function today(): string {
  return formatDay(fixture.env.clock.now(), DEFAULT_TIME_ZONE);
}

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra', fixture.env.clock.now);
}

function seedFile(fileId: string): void {
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(files)
    .values({
      id: fileId,
      userId: fixture.ctx.userId,
      storageKey: `key-${fileId}`,
      sha256: 'a'.repeat(64),
      mime: 'image/jpeg',
      size: 10,
      originalName: 'foto.jpg',
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

function seedPhoto(tripId: string, photoId: string, fileId: string): void {
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(travelPhotos)
    .values({
      id: photoId,
      userId: fixture.ctx.userId,
      tripId,
      fileId,
      position: 0,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

function seedReservation(options: {
  tripId: string;
  startAt: number;
  type?: 'flight' | 'stay' | 'car';
  title?: string;
  status?: 'pending' | 'confirmed' | 'cancelled';
  origin?: string | null;
  destination?: string | null;
  amountMinor?: number | null;
  currency?: string | null;
}): string {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(travelReservations)
    .values({
      id,
      userId: fixture.ctx.userId,
      tripId: options.tripId,
      type: options.type ?? 'flight',
      title: options.title ?? 'Voo Lisboa',
      startAt: options.startAt,
      endAt: options.startAt + 2 * 60 * 60_000,
      timeZone: 'UTC',
      status: options.status ?? 'confirmed',
      paid: false,
      amountMinor: options.amountMinor ?? null,
      currency: options.currency ?? null,
      origin: options.origin ?? null,
      destination: options.destination ?? null,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function seedReservationExpense(tripId: string, reservationId: string, brlCents: number): string {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(travelExpenses)
    .values({
      id,
      userId: fixture.ctx.userId,
      tripId,
      category: 'transport',
      description: 'Voo Lisboa',
      day: today(),
      amountMinor: brlCents,
      currency: 'BRL',
      rateScaled: 100_000_000,
      rateSource: 'api',
      rateDay: today(),
      brlCents,
      reservationId,
      accountId: fixture.accounts.create(fixture.ctx, {
        name: `Conta ${id.slice(0, 4)}`,
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: today(),
      }).id,
      paidByUserId: fixture.ctx.userId,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function seedExpense(tripId: string, brlCents: number): string {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(travelExpenses)
    .values({
      id,
      userId: fixture.ctx.userId,
      tripId,
      category: 'transport',
      description: 'Táxi',
      day: today(),
      amountMinor: brlCents,
      currency: 'BRL',
      rateScaled: 100_000_000,
      rateSource: 'api',
      rateDay: today(),
      brlCents,
      accountId: fixture.accounts.create(fixture.ctx, {
        name: `Conta ${id.slice(0, 4)}`,
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: today(),
      }).id,
      paidByUserId: fixture.ctx.userId,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function seedItineraryItem(
  tripId: string,
  day: string | null,
  title: string,
  time: string | null,
): string {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(travelItineraryItems)
    .values({
      id,
      userId: fixture.ctx.userId,
      tripId,
      day,
      position: 0,
      title,
      time,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function activityOf(entityType: string, entityId: string, who: Ctx = fixture.ctx): string {
  const page = fixture.activity.list(who, { limit: 50, entityType, entityId });
  const entry = page.items.find((item) => item.undoable);
  if (entry === undefined) {
    throw new Error('faltou a atividade');
  }
  return entry.id;
}

function countListQueries(run: () => unknown): number {
  const spy = vi.spyOn(fixture.handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls
      .map(([source]) => source.trimStart().toLowerCase())
      .filter((source) => source.startsWith('select')).length;
  } finally {
    spy.mockRestore();
  }
}

describe('viagem: CRUD, revisão e nota', () => {
  it('cria a viagem pessoal com orçamento, checklists e a nota do modelo Viagem', () => {
    const created = fixture.trips.create(fixture.ctx, { name: 'Lisboa e Porto 2027' });
    expect(created.name).toBe('Lisboa e Porto 2027');
    expect(created.cupolaId).toBeNull();
    expect(created.myRole).toBeNull();
    expect(created.status).toBe('dream');
    expect(created.startDay).toBeNull();
    expect(created.endDay).toBeNull();
    expect(created.days).toBe(0);
    expect(created.revision).toBe(1);
    expect(created.tagIds).toEqual([]);
    expect(created.budget.totalCents).toBe(0);
    expect(created.budget.categories).toHaveLength(6);
    expect(created.budget.categories.every((line) => line.plannedCents === 0)).toBe(true);
    expect(created.checklists.map((item) => item.name)).toEqual(['Mala', 'Antes de sair']);
    expect(created.checklists.map((item) => item.itemCount)).toEqual([5, 4]);
    expect(created.checklists.every((item) => item.checkedCount === 0)).toBe(true);
    expect(created.page?.title).toBe('Lisboa e Porto 2027');
    if (created.page === null) {
      throw new Error('faltou a nota ligada');
    }
    const note = fixture.pages.get(fixture.ctx, created.page.id);
    const headings = note.doc.content
      .filter((block) => block.type === 'heading')
      .map((block) =>
        (block.content ?? []).map((node) => (node.type === 'text' ? node.text : '')).join(''),
      );
    expect(headings).toContain('Destino e datas');
    expect(headings).toContain('Diário');
  });

  it('edita com revisão otimista e recusa revisão vencida', () => {
    const created = fixture.trips.create(fixture.ctx, { name: 'Caminho do vinho' });
    const updated = fixture.trips.update(fixture.ctx, created.id, 1, {
      name: 'Caminho do vinho 2028',
    });
    expect(updated.name).toBe('Caminho do vinho 2028');
    expect(updated.revision).toBe(2);
    expect(() => fixture.trips.update(fixture.ctx, created.id, 1, { name: 'Outra' })).toThrow(
      ConflictError,
    );
    expect(fixture.trips.get(fixture.ctx, created.id).name).toBe('Caminho do vinho 2028');
  });

  it('responde 404 para viagem que não existe', () => {
    expect(() => fixture.trips.get(fixture.ctx, newId())).toThrow(NotFoundError);
    expect(() => fixture.trips.update(fixture.ctx, newId(), 1, { name: 'X' })).toThrow(
      NotFoundError,
    );
    expect(() => fixture.trips.impact(fixture.ctx, newId())).toThrow(NotFoundError);
  });
});

describe('viagem: paradas e datas efetivas', () => {
  const lisbon = {
    city: 'Lisboa',
    country: 'Portugal',
    startDay: '2027-03-03',
    endDay: '2027-03-06',
  };
  const porto = {
    city: 'Porto',
    country: 'Portugal',
    startDay: '2027-03-06',
    endDay: '2027-03-09',
  };

  it('vai da primeira à última parada e sai de sonho ao ganhar datas', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa e Porto 2027',
      stops: [lisbon, porto],
    });
    expect(created.status).toBe('planning');
    expect(created.startDay).toBe('2027-03-03');
    expect(created.endDay).toBe('2027-03-09');
    expect(created.days).toBe(7);
    expect(created.stops.map((stop) => stop.city)).toEqual(['Lisboa', 'Porto']);
    expect(created.stops.map((stop) => stop.position)).toEqual([0, 1]);
  });

  it('substitui as paradas quando elas vêm no patch', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa e Porto 2027',
      stops: [lisbon, porto],
    });
    const updated = fixture.trips.update(fixture.ctx, created.id, 1, {
      stops: [
        { city: 'Coimbra', country: 'Portugal', startDay: '2027-04-01', endDay: '2027-04-03' },
      ],
    });
    expect(updated.stops).toHaveLength(1);
    expect(updated.startDay).toBe('2027-04-01');
    expect(updated.endDay).toBe('2027-04-03');
    expect(updated.days).toBe(3);
  });

  it('volta a sonho quando perde todas as datas e paradas', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa e Porto 2027',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    expect(created.status).toBe('planning');
    const cleared = fixture.trips.update(fixture.ctx, created.id, 1, {
      startDay: null,
      endDay: null,
    });
    expect(cleared.status).toBe('dream');
    expect(cleared.days).toBe(0);
    const again = fixture.trips.update(fixture.ctx, created.id, 2, {
      startDay: '2027-05-01',
      endDay: '2027-05-02',
    });
    expect(again.status).toBe('planning');
    expect(again.startDay).toBe('2027-05-01');
  });

  it('recusa parada com saída antes da chegada e dia invertido', () => {
    expect(() =>
      fixture.trips.create(fixture.ctx, {
        name: 'Invertida',
        stops: [
          { city: 'Lisboa', country: 'Portugal', startDay: '2027-03-06', endDay: '2027-03-03' },
        ],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      fixture.trips.create(fixture.ctx, {
        name: 'Invertida',
        startDay: '2027-03-06',
        endDay: '2027-03-03',
      }),
    ).toThrow(ValidationError);
  });
});

describe('viagem: tags, área, capa, conta e diário', () => {
  it('grava e troca as tags e a área da vida', () => {
    const one = fixture.tags.create(fixture.ctx, { name: 'Família' });
    const two = fixture.tags.create(fixture.ctx, { name: 'Lazer' });
    const area = fixture.areas.create(fixture.ctx, { name: 'Lazer', color: 'teal' });
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa e Porto 2027',
      lifeAreaId: area.id,
      tagIds: [one.id, two.id],
    });
    expect([...created.tagIds].sort()).toEqual([one.id, two.id].sort());
    expect(created.lifeAreaId).toBe(area.id);
    const updated = fixture.trips.update(fixture.ctx, created.id, 1, {
      tagIds: [two.id],
      lifeAreaId: null,
    });
    expect(updated.tagIds).toEqual([two.id]);
    expect(updated.lifeAreaId).toBeNull();
    const cleared = fixture.trips.setArea(fixture.ctx, created.id, null);
    expect(cleared.lifeAreaId).toBeNull();
    const again = fixture.trips.setArea(fixture.ctx, created.id, area.id);
    expect(again.lifeAreaId).toBe(area.id);
  });

  it('desfaz as tags, a área e a cúpula pelo retrato da viagem', () => {
    const tag = fixture.tags.create(fixture.ctx, { name: 'Lazer' });
    const area = fixture.areas.create(fixture.ctx, { name: 'Lazer', color: 'teal' });
    const created = fixture.trips.create(fixture.ctx, { name: 'Tags e área' });

    fixture.trips.update(fixture.ctx, created.id, 1, { tagIds: [tag.id] });
    expect(fixture.trips.get(fixture.ctx, created.id).tagIds).toEqual([tag.id]);
    fixture.activity.undo(fixture.ctx, activityOf('travel_trip_edit', created.id));
    expect(fixture.trips.get(fixture.ctx, created.id).tagIds).toEqual([]);

    fixture.trips.setArea(fixture.ctx, created.id, area.id);
    expect(fixture.trips.get(fixture.ctx, created.id).lifeAreaId).toBe(area.id);
    fixture.activity.undo(fixture.ctx, activityOf('travel_trip_edit', created.id));
    expect(fixture.trips.get(fixture.ctx, created.id).lifeAreaId).toBeNull();
  });

  it('o editor da cúpula desfaz a edição e fica sem o papel depois de removido', () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const editor = syntheticUser('Edu Editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');
    const created = fixture.trips.create(fixture.ctx, { name: 'Casa na praia', cupolaId });

    fixture.trips.update(editor, created.id, 1, { name: 'Casa na praia 2028' });
    expect(fixture.trips.get(fixture.ctx, created.id).name).toBe('Casa na praia 2028');
    fixture.activity.undo(editor, activityOf('travel_trip_edit', created.id, editor));
    expect(fixture.trips.get(fixture.ctx, created.id).name).toBe('Casa na praia');

    fixture.trips.update(editor, created.id, fixture.trips.get(editor, created.id).revision, {
      name: 'Outra vez',
    });
    const entry = activityOf('travel_trip_edit', created.id, editor);
    fixture.cupolas.removeMember(fixture.ctx, cupolaId, editor.userId);
    expect(() => fixture.activity.undo(editor, entry)).toThrow(ConflictError);
  });

  it('usa a primeira conta viva e deixa trocar a conta padrão', () => {
    const first = fixture.accounts.create(fixture.ctx, {
      name: 'Conta corrente',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: today(),
    });
    const created = fixture.trips.create(fixture.ctx, { name: 'Conta padrão' });
    expect(created.defaultAccountId).toBe(first.id);
    const second = fixture.accounts.create(fixture.ctx, {
      name: 'Cartão',
      kind: 'savings',
      openingBalanceCents: 0,
      openingDay: today(),
    });
    const changed = fixture.trips.setDefaultAccount(fixture.ctx, created.id, second.id);
    expect(changed.defaultAccountId).toBe(second.id);
  });

  it('liga e desliga a meta financeira', () => {
    const goal = fixture.goals.create(fixture.ctx, {
      title: 'Viagem dos sonhos',
      kind: 'numeric',
      startValue: 0,
      targetValue: 10_000,
      startDay: '2027-01-01',
    });
    const created = fixture.trips.create(fixture.ctx, { name: 'Com meta' });
    const linked = fixture.trips.setGoal(fixture.ctx, created.id, goal.id);
    expect(linked.goalId).toBe(goal.id);
    expect(linked.budget.goal?.title).toBe('Viagem dos sonhos');
    expect(linked.budget.goal?.targetValue).toBe(10_000);
    const cleared = fixture.trips.setGoal(fixture.ctx, created.id, null);
    expect(cleared.goalId).toBeNull();
    expect(cleared.budget.goal).toBeNull();
  });

  it('escolhe a capa da galeria e a foto conta como referência viva', () => {
    const created = fixture.trips.create(fixture.ctx, { name: 'Com capa' });
    const fileId = newId();
    seedFile(fileId);
    const photoId = newId();
    seedPhoto(created.id, photoId, fileId);
    expect(fileHasLiveReference(fixture.handle.db, fileId)).toBe(true);
    const withCover = fixture.trips.setCover(fixture.ctx, created.id, photoId, 1);
    expect(withCover.coverFileId).toBe(fileId);
    expect(withCover.revision).toBe(2);
    expect(fileHasLiveReference(fixture.handle.db, fileId)).toBe(true);
    fixture.handle.db
      .update(travelPhotos)
      .set({ deletedAt: fixture.env.clock.now() })
      .where(eq(travelPhotos.id, photoId))
      .run();
    expect(fileHasLiveReference(fixture.handle.db, fileId)).toBe(true);
    expect(() => fixture.trips.setCover(fixture.ctx, created.id, newId(), 2)).toThrow(
      NotFoundError,
    );
    expect(() => fixture.trips.setCover(fixture.ctx, created.id, photoId, 1)).toThrow(
      ConflictError,
    );
  });

  it('troca a capa e desfaz', () => {
    const created = fixture.trips.create(fixture.ctx, { name: 'Capa' });
    const fileId = newId();
    seedFile(fileId);
    const photoId = newId();
    seedPhoto(created.id, photoId, fileId);
    fixture.trips.setCover(fixture.ctx, created.id, photoId, 1);
    expect(fixture.trips.get(fixture.ctx, created.id).coverFileId).toBe(fileId);
    fixture.activity.undo(fixture.ctx, activityOf('travel_cover', created.id));
    expect(fixture.trips.get(fixture.ctx, created.id).coverFileId).toBeNull();
    expect(fixture.trips.get(fixture.ctx, created.id).revision).toBe(2);
  });

  it('acrescenta os dias no fim da seção Diário, antes da próxima seção', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Diário com notas',
      startDay: '2027-03-03',
      endDay: '2027-03-04',
    });
    if (created.page === null) {
      throw new Error('faltou a nota ligada');
    }
    const note = fixture.pages.get(fixture.ctx, created.page.id);
    fixture.pages.saveContent(fixture.ctx, created.page.id, {
      baseRevision: note.revision,
      doc: {
        ...note.doc,
        content: [
          ...note.doc.content,
          {
            type: 'heading',
            attrs: { blockId: newId(), level: 1 },
            content: [{ type: 'text', text: 'Notas' }],
          },
          {
            type: 'paragraph',
            attrs: { blockId: newId() },
            content: [{ type: 'text', text: 'Texto do dono' }],
          },
        ],
      },
    });
    fixture.trips.update(fixture.ctx, created.id, 1, { endDay: '2027-03-05' });
    const after = fixture.pages.get(fixture.ctx, created.page.id);
    const texts = after.doc.content.map((block) =>
      block.type === 'heading' || block.type === 'paragraph'
        ? (block.content ?? []).map((node) => (node.type === 'text' ? node.text : '')).join('')
        : '',
    );
    expect(texts.indexOf('Dia 3 — 2027-03-05')).toBeGreaterThan(
      texts.indexOf('Dia 2 — 2027-03-04'),
    );
    expect(texts.indexOf('Dia 3 — 2027-03-05')).toBeLessThan(texts.indexOf('Notas'));
    expect(texts.indexOf('Texto do dono')).toBeGreaterThan(texts.indexOf('Notas'));
  });

  it('acrescenta um cabeçalho por dia e nunca reescreve o texto do dono', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Diário',
      startDay: '2027-03-03',
      endDay: '2027-03-04',
    });
    if (created.page === null) {
      throw new Error('faltou a nota ligada');
    }
    const note = fixture.pages.get(fixture.ctx, created.page.id);
    const textOf = (block: (typeof note.doc.content)[number]): string =>
      block.type === 'heading' || block.type === 'paragraph'
        ? (block.content ?? []).map((node) => (node.type === 'text' ? node.text : '')).join('')
        : '';
    expect(note.doc.content.map(textOf)).toContain('Dia 1 — 2027-03-03');
    expect(note.doc.content.map(textOf)).toContain('Dia 2 — 2027-03-04');
    const ownerText = {
      type: 'paragraph' as const,
      attrs: { blockId: newId() },
      content: [{ type: 'text' as const, text: 'Texto do dono' }],
    };
    fixture.pages.saveContent(fixture.ctx, created.page.id, {
      baseRevision: note.revision,
      doc: { ...note.doc, content: [...note.doc.content, ownerText] },
    });
    const updated = fixture.trips.update(fixture.ctx, created.id, 1, { endDay: '2027-03-05' });
    if (updated.page === null) {
      throw new Error('a nota sumiu');
    }
    const after = fixture.pages.get(fixture.ctx, updated.page.id);
    const texts = after.doc.content.map(textOf);
    expect(texts).toContain('Texto do dono');
    expect(texts).toContain('Dia 3 — 2027-03-05');
    expect(texts.filter((text) => text === 'Dia 1 — 2027-03-03')).toHaveLength(1);
    fixture.trips.update(fixture.ctx, created.id, 2, { endDay: '2027-03-06' });
    const finalNote = fixture.pages.get(fixture.ctx, updated.page.id);
    expect(
      finalNote.doc.content.map(textOf).filter((text) => text === 'Dia 3 — 2027-03-05'),
    ).toHaveLength(1);
    expect(finalNote.doc.content.map(textOf)).toContain('Dia 4 — 2027-03-06');
  });
});

describe('viagem: nota do diário', () => {
  it('desvincula sem apagar a nota, desfaz o religar e recusa página de outro dono', () => {
    const created = fixture.trips.create(fixture.ctx, { name: 'Diário' });
    if (created.page === null) {
      throw new Error('faltou a nota ligada');
    }
    const pageId = created.page.id;

    const unlinked = fixture.trips.setPage(fixture.ctx, created.id, null);
    expect(unlinked.page).toBeNull();
    expect(fixture.pages.get(fixture.ctx, pageId).title).toBe('Diário');

    fixture.activity.undo(fixture.ctx, activityOf('travel_trip_edit', created.id));
    expect(fixture.trips.get(fixture.ctx, created.id).page?.id).toBe(pageId);

    const other = syntheticUser('Outra pessoa');
    const foreign = fixture.pages.create(other, { title: 'Do outro' });
    expect(() => fixture.trips.setPage(fixture.ctx, created.id, foreign.id)).toThrow(NotFoundError);

    const second = fixture.trips.create(fixture.ctx, { name: 'Outra viagem' });
    if (second.page === null) {
      throw new Error('faltou a segunda nota');
    }
    expect(() => fixture.trips.setPage(fixture.ctx, created.id, second.page?.id ?? '')).toThrow(
      ConflictError,
    );

    const fresh = fixture.pages.create(fixture.ctx, { title: 'Diário novo' });
    const linked = fixture.trips.setPage(fixture.ctx, created.id, fresh.id);
    expect(linked.page).toEqual({ id: fresh.id, title: 'Diário novo' });
  });
});

describe('viagem: orçamento vem do serviço de dinheiro', () => {
  it('o detalhe e a aba Orçamento devolvem o mesmo realizado e a mesma meta', () => {
    const goal = fixture.goals.create(fixture.ctx, {
      title: 'Viagem',
      kind: 'numeric',
      startValue: 0,
      targetValue: 100_000,
      startDay: '2027-01-01',
    });
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Com orçamento',
      goalId: goal.id,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    seedExpense(created.id, 27_540);

    const detail = fixture.trips.get(fixture.ctx, created.id);
    const budget = fixture.money.budget(fixture.ctx, created.id);
    expect(detail.budget).toEqual(budget);
    expect(detail.budget.realizedCents).toBe(27_540);
    expect(detail.budget.goal?.id).toBe(goal.id);
  });
});

describe('viagem: próxima reserva no detalhe', () => {
  it('converte a reserva em reais e lê o valor do gasto quando a reserva está paga', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const reservationId = seedReservation({
      tripId: created.id,
      startAt: fixture.env.clock.now() + 60 * 60_000,
      amountMinor: 80_000,
      currency: 'BRL',
    });

    const before = fixture.trips.get(fixture.ctx, created.id);
    expect(before.nextReservation).toMatchObject({
      id: reservationId,
      amountMinor: 80_000,
      amountBrlCents: 80_000,
      paid: false,
      paidExpenseId: null,
    });

    const expenseId = seedReservationExpense(created.id, reservationId, 9_500);
    const after = fixture.trips.get(fixture.ctx, created.id);
    expect(after.nextReservation).toMatchObject({
      id: reservationId,
      amountMinor: 9_500,
      amountBrlCents: 9_500,
      paid: true,
      paidExpenseId: expenseId,
    });
    const listed = fixture.reservations
      .list(fixture.ctx, created.id, {})
      .items.find((item) => item.id === reservationId);
    expect(after.nextReservation).toEqual(listed);
  });
});

describe('viagem: overview e impacto da exclusão', () => {
  it('mostra a próxima viagem com destino, origem, contagem e checklist', () => {
    const start = addDays(today(), 20);
    const end = addDays(today(), 26);
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa e Porto 2027',
      stops: [{ city: 'Lisboa', country: 'Portugal', startDay: start, endDay: end }],
    });
    seedReservation({
      tripId: created.id,
      startAt: fixture.env.clock.now() + 20 * 24 * 60 * 60_000,
      origin: 'GRU',
      destination: 'LIS',
    });
    const overview = fixture.trips.overview(fixture.ctx);
    expect(overview.current).toBeNull();
    expect(overview.wish).toBeNull();
    expect(overview.next?.tripId).toBe(created.id);
    expect(overview.next?.status).toBe('booked');
    expect(overview.next?.daysUntil).toBe(20);
    expect(overview.next?.dayNumber).toBeNull();
    expect(overview.next?.totalDays).toBe(7);
    expect(overview.next?.destinationCode).toBe('LIS');
    expect(overview.next?.originCode).toBe('GRU');
    expect(overview.next?.checklist).toEqual({ name: 'Mala', checkedCount: 0, itemCount: 5 });
    expect(overview.next?.nextReservation?.type).toBe('flight');
    expect(overview.next?.todayItems).toEqual([]);
  });

  it('usa a primeira parada como destino do cartão da Início', () => {
    const start = addDays(today(), 20);
    const middle = addDays(today(), 23);
    const end = addDays(today(), 26);
    fixture.trips.create(fixture.ctx, {
      name: 'Lisboa e Porto 2027',
      stops: [
        { city: 'Lisboa', country: 'Portugal', startDay: start, endDay: middle },
        { city: 'Porto', country: 'Portugal', startDay: middle, endDay: end },
      ],
    });
    expect(fixture.trips.overview(fixture.ctx).next?.destinationCode).toBe('LIS');
  });

  it('mostra a viagem em andamento com o dia e o roteiro de hoje', () => {
    const start = addDays(today(), -1);
    const end = addDays(today(), 2);
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Em andamento',
      startDay: start,
      endDay: end,
    });
    seedItineraryItem(created.id, today(), 'Café da manhã', '09:00');
    seedItineraryItem(created.id, today(), 'Sem hora', null);
    seedReservation({ tripId: created.id, startAt: fixture.env.clock.now() + 3 * 60 * 60_000 });
    const overview = fixture.trips.overview(fixture.ctx);
    expect(overview.next).toBeNull();
    expect(overview.current?.tripId).toBe(created.id);
    expect(overview.current?.status).toBe('ongoing');
    expect(overview.current?.dayNumber).toBe(2);
    expect(overview.current?.totalDays).toBe(4);
    const titles = overview.current?.todayItems.map((item) => item.title) ?? [];
    expect(titles).toContain('Café da manhã');
    expect(titles).toContain('Voo Lisboa');
    expect(titles).not.toContain('Sem hora');
  });

  it('sorteia um lugar de Quero conhecer quando não há viagem marcada', () => {
    const now = fixture.env.clock.now();
    const placeId = newId();
    fixture.handle.db
      .insert(travelPlaces)
      .values({
        id: placeId,
        userId: fixture.ctx.userId,
        name: 'Sintra',
        city: 'Sintra',
        country: 'Portugal',
        kind: 'wish',
        revision: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const overview = fixture.trips.overview(fixture.ctx);
    expect(overview.next).toBeNull();
    expect(overview.current).toBeNull();
    expect(overview.wish?.id).toBe(placeId);
  });

  it('conta o que a exclusão vai apagar, com o total dos gastos', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Com filhos',
      stops: [
        { city: 'Lisboa', country: 'Portugal', startDay: '2027-03-03', endDay: '2027-03-06' },
        { city: 'Porto', country: 'Portugal', startDay: '2027-03-06', endDay: '2027-03-09' },
      ],
    });
    seedReservation({ tripId: created.id, startAt: fixture.env.clock.now() + 60 * 60_000 });
    seedExpense(created.id, 27_540);
    seedItineraryItem(created.id, '2027-03-04', 'Torre de Belém', null);
    const fileId = newId();
    seedFile(fileId);
    seedPhoto(created.id, newId(), fileId);
    expect(fixture.trips.impact(fixture.ctx, created.id)).toEqual({
      stops: 2,
      reservations: 1,
      expenses: 1,
      expensesCents: 27_540,
      photos: 1,
      itineraryItems: 1,
      checklists: 2,
    });
  });
});

describe('viagem: lista, cursor, filtros e 404', () => {
  it('o item da lista traz destino, próxima reserva e o anel da checklist', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa e Porto 2027',
      stops: [
        { city: 'Lisboa', country: 'Portugal', startDay: '2027-03-03', endDay: '2027-03-06' },
        { city: 'Porto', country: 'Portugal', startDay: '2027-03-06', endDay: '2027-03-09' },
      ],
    });
    const reservationId = seedReservation({
      tripId: created.id,
      startAt: fixture.env.clock.now() + 20 * 24 * 60 * 60_000,
      title: 'Voo TP123',
    });
    const mala = created.checklists[0];
    if (mala === undefined) {
      throw new Error('faltou a checklist Mala');
    }
    for (const item of mala.items.slice(0, 3)) {
      fixture.checklists.updateItem(fixture.ctx, created.id, mala.id, item.id, item.revision, {
        checked: true,
      });
    }

    const [listed] = fixture.trips.list(fixture.ctx, { limit: 10, sort: 'date' }).items;
    expect(listed).toMatchObject({
      id: created.id,
      remindEnabled: true,
      destination: { city: 'Lisboa', country: 'Portugal' },
      nextReservation: { type: 'flight', title: 'Voo TP123' },
      checklist: { name: 'Mala', checkedCount: 3, itemCount: 5 },
    });
    expect(listed?.nextReservation?.startAt).toBe(fixture.env.clock.now() + 20 * 24 * 60 * 60_000);
    expect(listed?.nextReservation?.timeZone).toBe('UTC');
    expect(fixture.trips.get(fixture.ctx, created.id).nextReservation?.id).toBe(reservationId);
  });

  it('o cursor continua depois da viagem apagada e não faz N+1 por linha', () => {
    const first = fixture.trips.create(fixture.ctx, {
      name: 'Março',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const second = fixture.trips.create(fixture.ctx, {
      name: 'Junho',
      startDay: '2027-06-01',
      endDay: '2027-06-04',
    });
    fixture.trips.create(fixture.ctx, {
      name: 'Dezembro',
      startDay: '2027-12-20',
      endDay: '2027-12-27',
    });
    const page = fixture.trips.list(fixture.ctx, { limit: 2, sort: 'date' });
    expect(page.items.map((item) => item.id)).toEqual([first.id, second.id]);
    fixture.trips.remove(fixture.ctx, second.id);
    const next = fixture.trips.list(fixture.ctx, {
      limit: 2,
      sort: 'date',
      ...(page.nextCursor === null ? {} : { cursor: page.nextCursor }),
    });
    expect(next.items.map((item) => item.name)).toEqual(['Dezembro']);
  });

  it('lê a página, as paradas, as tags, a checklist e as reservas em lote', () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    for (let index = 0; index < 4; index += 1) {
      fixture.trips.create(fixture.ctx, {
        name: `Viagem ${String(index)}`,
        cupolaId,
        startDay: '2027-03-03',
        endDay: '2027-03-05',
      });
    }
    const small = countListQueries(() =>
      fixture.trips.list(fixture.ctx, { limit: 50, sort: 'date' }),
    );
    fixture.trips.create(fixture.ctx, {
      name: 'Viagem 5',
      cupolaId,
      startDay: '2027-04-01',
      endDay: '2027-04-03',
    });
    const large = countListQueries(() =>
      fixture.trips.list(fixture.ctx, { limit: 50, sort: 'date' }),
    );
    expect(large).toBe(small);
    expect(large).toBeLessThanOrEqual(14);
  });

  it('pagina por cursor na ordem das datas', () => {
    fixture.trips.create(fixture.ctx, {
      name: 'Março',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    fixture.trips.create(fixture.ctx, {
      name: 'Junho',
      startDay: '2027-06-01',
      endDay: '2027-06-04',
    });
    fixture.trips.create(fixture.ctx, {
      name: 'Dezembro',
      startDay: '2027-12-20',
      endDay: '2027-12-27',
    });
    const first = fixture.trips.list(fixture.ctx, { limit: 2, sort: 'date' });
    expect(first.items.map((item) => item.name)).toEqual(['Março', 'Junho']);
    expect(first.nextCursor).not.toBeNull();
    const second = fixture.trips.list(fixture.ctx, {
      limit: 2,
      sort: 'date',
      ...(first.nextCursor === null ? {} : { cursor: first.nextCursor }),
    });
    expect(second.items.map((item) => item.name)).toEqual(['Dezembro']);
    expect(second.nextCursor).toBeNull();
    expect(() =>
      fixture.trips.list(fixture.ctx, { limit: 2, sort: 'date', cursor: 'nao-existe' }),
    ).toThrow(ValidationError);
  });

  it('filtra por status derivado, nome, parada e ano', () => {
    const dream = fixture.trips.create(fixture.ctx, { name: 'Sonho de Noronha' });
    const planning = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa e Porto 2027',
      stops: [
        { city: 'Lisboa', country: 'Portugal', startDay: '2027-03-03', endDay: '2027-03-09' },
      ],
    });
    fixture.trips.create(fixture.ctx, {
      name: 'Tóquio 2028',
      stops: [{ city: 'Tóquio', country: 'Japão', startDay: '2028-04-01', endDay: '2028-04-08' }],
    });
    const dreams = fixture.trips.list(fixture.ctx, { limit: 10, sort: 'date', status: 'dream' });
    expect(dreams.items.map((item) => item.id)).toEqual([dream.id]);
    const byStop = fixture.trips.list(fixture.ctx, { limit: 10, sort: 'date', q: 'lisboa' });
    expect(byStop.items.map((item) => item.id)).toEqual([planning.id]);
    const byName = fixture.trips.list(fixture.ctx, { limit: 10, sort: 'name', q: 'tóquio' });
    expect(byName.items.map((item) => item.name)).toEqual(['Tóquio 2028']);
    const byYear = fixture.trips.list(fixture.ctx, { limit: 10, sort: 'date', year: 2028 });
    expect(byYear.items.map((item) => item.name)).toEqual(['Tóquio 2028']);
  });

  it('não deixa outro dono ver nem tocar uma viagem pessoal', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Minha',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const other = syntheticUser('Outra pessoa');
    expect(() => fixture.trips.get(other, created.id)).toThrow(NotFoundError);
    expect(() => fixture.trips.update(other, created.id, 1, { name: 'Invadida' })).toThrow(
      NotFoundError,
    );
    expect(() => fixture.trips.setCover(other, created.id, newId(), 1)).toThrow(NotFoundError);
    expect(() => fixture.trips.setArea(other, created.id, null)).toThrow(NotFoundError);
    expect(() => fixture.trips.setGoal(other, created.id, null)).toThrow(NotFoundError);
    expect(() => fixture.trips.setDefaultAccount(other, created.id, null)).toThrow(NotFoundError);
    expect(() => fixture.trips.remove(other, created.id)).toThrow(NotFoundError);
    expect(fixture.trips.list(other, { limit: 10, sort: 'date' }).items).toEqual([]);
  });
});

describe('viagem: cúpula com papel', () => {
  function casa(): string {
    return fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
  }

  it('dá leitura ao viewer, escrita ao editor e a exclusão só ao owner', () => {
    const cupolaId = casa();
    const viewer = syntheticUser('Vera Viewer');
    const editor = syntheticUser('Edu Editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, viewer.userId, 'viewer');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Casa na praia',
      cupolaId,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    expect(created.cupolaId).toBe(cupolaId);
    expect(created.myRole).toBe('owner');
    const seen = fixture.trips.get(viewer, created.id);
    expect(seen.myRole).toBe('viewer');
    expect(seen.name).toBe('Casa na praia');
    expect(() => fixture.trips.update(viewer, created.id, 1, { name: 'Não' })).toThrow(
      ForbiddenError,
    );
    expect(() => fixture.trips.create(viewer, { name: 'Do viewer', cupolaId })).toThrow(
      ForbiddenError,
    );
    const edited = fixture.trips.update(editor, created.id, 1, { name: 'Casa na praia 2028' });
    expect(edited.name).toBe('Casa na praia 2028');
    expect(edited.myRole).toBe('editor');
    expect(() => fixture.trips.setDefaultAccount(editor, created.id, null)).toThrow(ForbiddenError);
    expect(() => fixture.trips.remove(editor, created.id)).toThrow(ForbiddenError);
    expect(
      fixture.trips
        .list(viewer, { limit: 10, sort: 'date', cupolaId })
        .items.map((item) => item.id),
    ).toEqual([created.id]);
  });

  it('devolve 404 para quem não é membro e para o membro removido', () => {
    const cupolaId = casa();
    const viewer = syntheticUser('Vera Viewer');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, viewer.userId, 'viewer');
    const created = fixture.trips.create(fixture.ctx, { name: 'Da casa', cupolaId });
    const stranger = syntheticUser('Estranho');
    expect(() => fixture.trips.get(stranger, created.id)).toThrow(NotFoundError);
    expect(() => fixture.trips.list(stranger, { limit: 10, sort: 'date', cupolaId })).toThrow(
      NotFoundError,
    );
    fixture.cupolas.removeMember(fixture.ctx, cupolaId, viewer.userId);
    expect(() => fixture.trips.get(viewer, created.id)).toThrow(NotFoundError);
  });

  it('apaga a viagem da cúpula e mantém a nota viva', () => {
    const cupolaId = casa();
    const created = fixture.trips.create(fixture.ctx, { name: 'Nota fica', cupolaId });
    if (created.page === null) {
      throw new Error('faltou a nota');
    }
    const impact = fixture.trips.remove(fixture.ctx, created.id);
    expect(impact.checklists).toBe(2);
    expect(() => fixture.trips.get(fixture.ctx, created.id)).toThrow(NotFoundError);
    const note = fixture.pages.get(fixture.ctx, created.page.id);
    expect(note.title).toBe('Nota fica');
  });
});

describe('viagem: ordem numa escrita só', () => {
  it('reordena as viagens com uma atividade e desfaz as três de uma vez', () => {
    const first = fixture.trips.create(fixture.ctx, { name: 'A' });
    const second = fixture.trips.create(fixture.ctx, { name: 'B' });
    const third = fixture.trips.create(fixture.ctx, { name: 'C' });

    fixture.trips.reorder(fixture.ctx, [third.id, second.id, first.id]);
    expect(
      fixture.trips.list(fixture.ctx, { limit: 10, sort: 'date' }).items.map((item) => item.name),
    ).toEqual(['C', 'B', 'A']);
    const entries = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'travel_trip_edit' })
      .items.filter((item) => item.summary === 'Ordem das viagens alterada');
    expect(entries).toHaveLength(1);
    fixture.activity.undo(fixture.ctx, entries[0]?.id ?? '');
    expect(
      fixture.trips.list(fixture.ctx, { limit: 10, sort: 'date' }).items.map((item) => item.name),
    ).toEqual(['A', 'B', 'C']);
  });
});

describe('viagem: exclusão com desfazer', () => {
  it('o item criado pelo editor volta no desfazer da exclusão do dono', () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const editor = syntheticUser('Edu Editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');
    const created = fixture.trips.create(fixture.ctx, { name: 'Da casa', cupolaId });
    fixture.itinerary.create(editor, created.id, { day: null, title: 'Jantar' });

    fixture.trips.remove(fixture.ctx, created.id);
    fixture.activity.undo(fixture.ctx, activityOf('travel_trip_delete', created.id));

    const undated = fixture.itinerary.days(fixture.ctx, created.id).undated.items;
    expect(undated.map((item) => ('title' in item ? item.title : ''))).toContain('Jantar');
  });

  it('apaga os filhos e restaura tudo pelos ids originais', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Para apagar',
      stops: [
        { city: 'Lisboa', country: 'Portugal', startDay: '2027-03-03', endDay: '2027-03-06' },
        { city: 'Porto', country: 'Portugal', startDay: '2027-03-06', endDay: '2027-03-09' },
      ],
    });
    seedReservation({ tripId: created.id, startAt: fixture.env.clock.now() + 60 * 60_000 });
    seedExpense(created.id, 27_540);
    seedItineraryItem(created.id, '2027-03-04', 'Torre de Belém', null);
    const fileId = newId();
    seedFile(fileId);
    seedPhoto(created.id, newId(), fileId);
    fixture.trips.remove(fixture.ctx, created.id);
    expect(() => fixture.trips.get(fixture.ctx, created.id)).toThrow(NotFoundError);
    fixture.activity.undo(fixture.ctx, activityOf('travel_trip_delete', created.id));
    const restored = fixture.trips.get(fixture.ctx, created.id);
    expect(restored.name).toBe('Para apagar');
    expect(restored.stops).toHaveLength(2);
    expect(restored.checklists.map((item) => item.name)).toEqual(['Mala', 'Antes de sair']);
    expect(restored.counts).toEqual({ stops: 2, reservations: 1, expenses: 1, photos: 1 });
    expect(fixture.trips.impact(fixture.ctx, created.id)).toMatchObject({
      itineraryItems: 1,
      expensesCents: 27_540,
    });
    expect(fileHasLiveReference(fixture.handle.db, fileId)).toBe(true);
  });
});

describe('viagem: exclusão limpa anexos e referências', () => {
  it('apaga os anexos das reservas e desliga os lugares da viagem', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Para limpar',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const reservationId = seedReservation({
      tripId: created.id,
      startAt: fixture.env.clock.now() + 60 * 60_000,
    });
    const fileId = newId();
    seedFile(fileId);
    const now = fixture.env.clock.now();
    fixture.handle.db
      .insert(attachments)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        fileId,
        entityType: 'travel_reservation',
        entityId: reservationId,
        position: 0,
      })
      .run();
    const place = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      kind: 'wish',
    });
    fixture.places.visit(fixture.ctx, place.id, { day: today(), tripId: created.id });
    expect(fileHasLiveReference(fixture.handle.db, fileId)).toBe(true);

    fixture.trips.remove(fixture.ctx, created.id);

    expect(fileHasLiveReference(fixture.handle.db, fileId)).toBe(false);
    const visited = fixture.places.visited(fixture.ctx).items.find((item) => item.id === place.id);
    expect(visited?.tripId).toBeNull();
    expect(visited?.itineraryItemId).toBeNull();
  });
});

describe('viagem: sino de reserva limpo na hora', () => {
  function pendingOf(who: Ctx, reservationId: string) {
    return fixture.reminders
      .list(who, { limit: 50, entityId: reservationId, status: 'pending' })
      .items.filter((item) => item.entityType === 'travel_reservation');
  }

  it('apagar a viagem limpa o aviso sem esperar o horizonte', () => {
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Com aviso',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const reservationId = seedReservation({
      tripId: created.id,
      startAt: fixture.env.clock.now() + 2 * 24 * 60 * 60_000,
    });
    refreshReminderHorizon(fixture.core, fixture.ctx);
    expect(pendingOf(fixture.ctx, reservationId)).toHaveLength(1);

    fixture.trips.remove(fixture.ctx, created.id);
    expect(pendingOf(fixture.ctx, reservationId)).toEqual([]);
  });

  it('remover o membro limpa o aviso de viagem dele na hora', () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const editor = syntheticUser('Edu Editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Da casa',
      cupolaId,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const reservationId = seedReservation({
      tripId: created.id,
      startAt: fixture.env.clock.now() + 2 * 24 * 60 * 60_000,
    });
    refreshReminderHorizon(fixture.core, editor);
    expect(pendingOf(editor, reservationId)).toHaveLength(1);

    fixture.cupolas.removeMember(fixture.ctx, cupolaId, editor.userId);
    expect(pendingOf(editor, reservationId)).toEqual([]);
  });
});

describe('viagem: companheiros no detalhe e semente dos modelos', () => {
  it('o detalhe traz só os companheiros de quem lê', () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const member = syntheticUser('Membro da Casa');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, member.userId, 'viewer');
    const created = fixture.trips.create(fixture.ctx, {
      name: 'Casa na praia',
      cupolaId,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const helena = fixture.people.create(fixture.ctx, { name: 'Helena' });
    const paulo = fixture.people.create(member, { name: 'Paulo' });
    fixture.companions.add(fixture.ctx, created.id, helena.id);
    fixture.companions.add(member, created.id, paulo.id);

    expect(fixture.trips.get(fixture.ctx, created.id).companions).toEqual([
      { id: helena.id, name: 'Helena', nickname: null, photoFileId: null },
    ]);
    expect(fixture.trips.get(member, created.id).companions).toEqual([
      { id: paulo.id, name: 'Paulo', nickname: null, photoFileId: null },
    ]);
  });

  it('a viagem sem companheiro traz a lista vazia', () => {
    const created = fixture.trips.create(fixture.ctx, { name: 'Sozinha' });

    expect(created.companions).toEqual([]);
  });

  it('criar viagem não ressuscita modelo de checklist apagado', () => {
    const templates = fixture.checklists.templates(fixture.ctx).items;
    expect(templates.map((item) => item.name)).toEqual(['Mala', 'Antes de sair']);
    for (const template of templates) {
      fixture.checklists.removeTemplate(fixture.ctx, template.id);
    }
    expect(fixture.checklists.templates(fixture.ctx).items).toEqual([]);

    const created = fixture.trips.create(fixture.ctx, { name: 'Sem modelos' });

    expect(created.checklists).toEqual([]);
    expect(fixture.checklists.templates(fixture.ctx).items).toEqual([]);
  });
});
