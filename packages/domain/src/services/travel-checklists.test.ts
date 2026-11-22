import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import {
  DEFAULT_TRAVEL_CHECKLISTS,
  newId,
  travelChecklistItems,
  travelChecklists,
  travelChecklistTemplateItems,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';
import { createTravelChecklistsService } from './travel-checklists.ts';
import type { TravelChecklistsService } from './travel-checklists.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly trips: TravelTripsService;
  readonly checklists: TravelChecklistsService;
  readonly tasks: TasksService;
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
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-travel-checklists-teste')),
    filesKey: Buffer.alloc(32, 107),
    dbKey: Buffer.alloc(32, 108),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    trips: createTravelTripsService(core),
    checklists: createTravelChecklistsService(core),
    tasks: createTasksService(core),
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

function undoBySummary(summary: string): void {
  const entry = fixture.activity
    .list(fixture.ctx, { limit: 30 })
    .items.find((item) => item.summary === summary && item.undoable);
  fixture.activity.undo(fixture.ctx, entry?.id ?? '');
}

describe('checklists: modelos pessoais', () => {
  it('semeia Mala e Antes de sair uma vez e não ressuscita modelo apagado', () => {
    const first = fixture.checklists.templates(fixture.ctx);
    expect(first.items.map((item) => item.name)).toEqual(['Mala', 'Antes de sair']);
    expect(first.items[0]?.items.map((item) => item.title)).toEqual([
      'Documentos',
      'Remédios',
      'Carregadores',
      'Roupas',
      'Necessaire',
    ]);
    expect(first.items[1]?.items.map((item) => item.title)).toEqual([
      'Reservas conferidas',
      'Check-in feito',
      'Documentos à mão',
      'Casa fechada',
    ]);

    expect(fixture.checklists.templates(fixture.ctx).items).toHaveLength(2);

    const mala = first.items[0];
    fixture.checklists.removeTemplate(fixture.ctx, mala?.id ?? '');
    expect(() => {
      fixture.checklists.removeTemplate(fixture.ctx, mala?.id ?? '');
    }).toThrow(NotFoundError);
    expect(fixture.checklists.templates(fixture.ctx).items.map((item) => item.name)).toEqual([
      'Antes de sair',
    ]);

    const antes = fixture.checklists.templates(fixture.ctx).items[0];
    fixture.checklists.removeTemplate(fixture.ctx, antes?.id ?? '');
    expect(fixture.checklists.templates(fixture.ctx).items).toEqual([]);
  });

  it('cria, edita e apaga modelo com desfazer', () => {
    fixture.checklists.templates(fixture.ctx);
    const created = fixture.checklists.createTemplate(fixture.ctx, {
      name: 'Praia',
      items: [{ title: 'Protetor solar' }, { title: 'Canga' }],
    });
    expect(created.name).toBe('Praia');
    expect(created.items.map((item) => item.title)).toEqual(['Protetor solar', 'Canga']);

    const updated = fixture.checklists.updateTemplate(fixture.ctx, created.id, 1, {
      name: 'Praia e mar',
      items: [{ title: 'Óculos' }],
    });
    expect(updated.name).toBe('Praia e mar');
    expect(updated.revision).toBe(2);
    expect(updated.items.map((item) => item.title)).toEqual(['Óculos']);
    expect(() =>
      fixture.checklists.updateTemplate(fixture.ctx, created.id, 1, { name: 'Outra' }),
    ).toThrow(ConflictError);

    fixture.checklists.removeTemplate(fixture.ctx, created.id);
    expect(
      fixture.checklists.templates(fixture.ctx).items.some((item) => item.id === created.id),
    ).toBe(false);
    undoBySummary('Modelo de checklist excluído');
    expect(
      fixture.checklists.templates(fixture.ctx).items.find((item) => item.id === created.id)?.items,
    ).toEqual([expect.objectContaining({ title: 'Óculos' })]);
  });

  it('desfazer a troca de itens de um modelo devolve os itens antigos', () => {
    const created = fixture.checklists.createTemplate(fixture.ctx, {
      name: 'Modelo',
      items: [{ title: 'A' }, { title: 'B' }],
    });
    fixture.checklists.updateTemplate(fixture.ctx, created.id, 1, {
      name: 'Modelo novo',
      items: [{ title: 'C' }],
    });

    undoBySummary('Modelo de checklist alterado');

    const restored = fixture.checklists
      .templates(fixture.ctx)
      .items.find((item) => item.id === created.id);
    expect(restored?.name).toBe('Modelo');
    expect(restored?.revision).toBe(1);
    expect(restored?.items.map((item) => item.title)).toEqual(['A', 'B']);
  });

  it('desfazer a criação do modelo apaga o modelo e os itens', () => {
    const created = fixture.checklists.createTemplate(fixture.ctx, {
      name: 'Praia',
      items: [{ title: 'Protetor solar' }, { title: 'Canga' }],
    });

    undoBySummary('Modelo de checklist criado');

    expect(
      fixture.checklists.templates(fixture.ctx).items.some((item) => item.id === created.id),
    ).toBe(false);
    const live = fixture.handle.db
      .select()
      .from(travelChecklistTemplateItems)
      .where(eq(travelChecklistTemplateItems.templateId, created.id))
      .all();
    expect(live.every((item) => item.deletedAt !== null)).toBe(true);
  });

  it('a semente preguiçosa usa a fonte única dos modelos padrão', () => {
    const stranger = syntheticUser('Sem semente');
    const seeded = fixture.checklists.templates(stranger);
    expect(seeded.items.map((item) => [item.name, item.items.map((value) => value.title)])).toEqual(
      DEFAULT_TRAVEL_CHECKLISTS.map((template) => [template.name, [...template.items]]),
    );
  });

  it('isola os modelos por dono', () => {
    const stranger = syntheticUser('Estranho');
    const mine = fixture.checklists.templates(fixture.ctx).items[0];
    expect(() =>
      fixture.checklists.updateTemplate(stranger, mine?.id ?? '', 1, { name: 'X' }),
    ).toThrow(NotFoundError);
    expect(fixture.checklists.templates(stranger).items.map((item) => item.name)).toEqual([
      'Mala',
      'Antes de sair',
    ]);
  });
});

describe('checklists: da viagem', () => {
  it('aplica um modelo copiando os itens na ordem, sem marcar', () => {
    const tripId = trip();
    const template = fixture.checklists.createTemplate(fixture.ctx, {
      name: 'Praia',
      items: [{ title: 'Protetor solar' }, { title: 'Canga' }],
    });

    const applied = fixture.checklists.applyTemplate(fixture.ctx, tripId, template.id);

    expect(applied.name).toBe('Praia');
    expect(applied.templateId).toBe(template.id);
    expect(applied.itemCount).toBe(2);
    expect(applied.checkedCount).toBe(0);
    expect(applied.items.map((item) => item.title)).toEqual(['Protetor solar', 'Canga']);
    expect(applied.items.every((item) => !item.checked)).toBe(true);
    expect(fixture.checklists.list(fixture.ctx, tripId).items.map((item) => item.name)).toEqual([
      'Mala',
      'Antes de sair',
      'Praia',
    ]);
  });

  it('cria do zero, renomeia, reordena e apaga checklist com desfazer', () => {
    const tripId = trip();
    const created = fixture.checklists.create(fixture.ctx, tripId, { name: 'Farmácia' });
    expect(created.itemCount).toBe(0);
    expect(created.revision).toBe(1);

    const renamed = fixture.checklists.update(fixture.ctx, tripId, created.id, 1, {
      name: 'Farmácia e remédios',
      position: 0,
    });
    expect(renamed.name).toBe('Farmácia e remédios');
    expect(renamed.position).toBe(0);
    expect(renamed.revision).toBe(2);
    expect(() =>
      fixture.checklists.update(fixture.ctx, tripId, created.id, 1, { name: 'Outra' }),
    ).toThrow(ConflictError);

    fixture.checklists.remove(fixture.ctx, tripId, created.id);
    expect(
      fixture.checklists.list(fixture.ctx, tripId).items.some((item) => item.id === created.id),
    ).toBe(false);
    undoBySummary('Checklist excluída');
    expect(
      fixture.checklists.list(fixture.ctx, tripId).items.find((item) => item.id === created.id)
        ?.name,
    ).toBe('Farmácia e remédios');
  });

  it('marca um item e o desfazer devolve o item e o contador', () => {
    const tripId = trip();
    const mala = fixture.checklists.list(fixture.ctx, tripId).items[0];
    const item = mala?.items[0];
    expect(mala?.checkedCount).toBe(0);

    const marked = fixture.checklists.updateItem(
      fixture.ctx,
      tripId,
      mala?.id ?? '',
      item?.id ?? '',
      item?.revision ?? 1,
      { checked: true },
    );
    expect(marked.checked).toBe(true);
    expect(marked.revision).toBe(2);
    const after = fixture.checklists.list(fixture.ctx, tripId).items[0];
    expect(after?.checkedCount).toBe(1);
    expect(after?.itemCount).toBe(5);

    undoBySummary('Item da checklist marcado');

    const undone = fixture.checklists.list(fixture.ctx, tripId).items[0];
    expect(undone?.checkedCount).toBe(0);
    expect(undone?.items.find((value) => value.id === item?.id)?.checked).toBe(false);
  });

  it('cria, edita e apaga item, sempre atualizando os contadores', () => {
    const tripId = trip();
    const mala = fixture.checklists.list(fixture.ctx, tripId).items[0];
    const checklistId = mala?.id ?? '';

    const added = fixture.checklists.addItem(fixture.ctx, tripId, checklistId, {
      title: 'Chinelo',
    });
    expect(added.position).toBe(5);
    expect(fixture.checklists.list(fixture.ctx, tripId).items[0]?.itemCount).toBe(6);

    const edited = fixture.checklists.updateItem(fixture.ctx, tripId, checklistId, added.id, 1, {
      title: 'Chinelos',
      checked: true,
    });
    expect(edited.title).toBe('Chinelos');
    expect(edited.checked).toBe(true);
    expect(fixture.checklists.list(fixture.ctx, tripId).items[0]?.checkedCount).toBe(1);

    fixture.checklists.removeItem(fixture.ctx, tripId, checklistId, added.id);
    expect(fixture.checklists.list(fixture.ctx, tripId).items[0]?.itemCount).toBe(5);
    expect(fixture.checklists.list(fixture.ctx, tripId).items[0]?.checkedCount).toBe(0);
    undoBySummary('Item da checklist excluído');
    expect(fixture.checklists.list(fixture.ctx, tripId).items[0]?.itemCount).toBe(6);
    expect(fixture.checklists.list(fixture.ctx, tripId).items[0]?.checkedCount).toBe(1);
  });

  it('transforma item em tarefa uma vez e guarda o vínculo', () => {
    const tripId = trip();
    const mala = fixture.checklists.list(fixture.ctx, tripId).items[0];
    const item = mala?.items[0];

    const result = fixture.checklists.toTask(fixture.ctx, tripId, mala?.id ?? '', item?.id ?? '');

    expect(result.taskId).not.toBe('');
    expect(fixture.tasks.get(fixture.ctx, result.taskId).title).toBe(item?.title);
    const refreshed = fixture.checklists.list(fixture.ctx, tripId).items[0];
    expect(refreshed?.items.find((value) => value.id === item?.id)?.taskId).toBe(result.taskId);
    expect(refreshed?.itemCount).toBe(5);
    expect(() =>
      fixture.checklists.toTask(fixture.ctx, tripId, mala?.id ?? '', item?.id ?? ''),
    ).toThrow(ConflictError);
  });

  it('checklist e itens criados por editor nascem com o dono dos dados da viagem', () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const editor = syntheticUser('Editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');
    const shared = fixture.trips.create(fixture.ctx, {
      name: 'Da casa',
      cupolaId,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });

    const created = fixture.checklists.create(editor, shared.id, { name: 'Do editor' });
    fixture.checklists.addItem(editor, shared.id, created.id, { title: 'Escova' });

    const rows = fixture.handle.db
      .select()
      .from(travelChecklists)
      .where(eq(travelChecklists.id, created.id))
      .all();
    expect(rows[0]?.userId).toBe(fixture.ctx.userId);
    const items = fixture.handle.db
      .select()
      .from(travelChecklistItems)
      .where(eq(travelChecklistItems.checklistId, created.id))
      .all();
    expect(items).toEqual([expect.objectContaining({ userId: fixture.ctx.userId })]);
  });

  it('apagar a viagem e desfazer devolve a checklist criada pelo editor', () => {
    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const editor = syntheticUser('Editor');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, editor.userId, 'editor');
    const shared = fixture.trips.create(fixture.ctx, {
      name: 'Da casa',
      cupolaId,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const created = fixture.checklists.create(editor, shared.id, { name: 'Do editor' });
    fixture.checklists.addItem(editor, shared.id, created.id, { title: 'Escova' });

    fixture.trips.remove(fixture.ctx, shared.id);
    undoBySummary('Viagem excluída');

    const restored = fixture.checklists
      .list(fixture.ctx, shared.id)
      .items.find((item) => item.id === created.id);
    expect(restored).toMatchObject({ name: 'Do editor' });
    expect(restored?.items.map((item) => item.title)).toEqual(['Escova']);
  });

  it('respeita o teto de checklists e o papel da cúpula', () => {
    const tripId = trip();
    for (let index = 2; index < LIMITS.travelChecklistsPerTrip; index += 1) {
      fixture.checklists.create(fixture.ctx, tripId, { name: `Lista ${String(index)}` });
    }
    expect(fixture.checklists.list(fixture.ctx, tripId).items).toHaveLength(
      LIMITS.travelChecklistsPerTrip,
    );
    expect(() => fixture.checklists.create(fixture.ctx, tripId, { name: 'Demais' })).toThrow(
      ConflictError,
    );

    const cupolaId = fixture.cupolas.create(fixture.ctx, { name: 'Casa' }).id;
    const viewer = syntheticUser('Vera Viewer');
    fixture.cupolas.addMember(fixture.ctx, cupolaId, viewer.userId, 'viewer');
    const shared = fixture.trips.create(fixture.ctx, {
      name: 'Da casa',
      cupolaId,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    }).id;
    expect(fixture.checklists.list(viewer, shared).items).toHaveLength(2);
    expect(() => fixture.checklists.create(viewer, shared, { name: 'Do viewer' })).toThrow(
      ForbiddenError,
    );
    const sharedChecklist = fixture.checklists.list(fixture.ctx, shared).items[0];
    expect(() =>
      fixture.checklists.updateItem(
        viewer,
        shared,
        sharedChecklist?.id ?? '',
        sharedChecklist?.items[0]?.id ?? '',
        sharedChecklist?.items[0]?.revision ?? 1,
        { checked: true },
      ),
    ).toThrow(ForbiddenError);
    expect(() => fixture.checklists.list(syntheticUser('Estranho'), shared)).toThrow(NotFoundError);
  });
});
