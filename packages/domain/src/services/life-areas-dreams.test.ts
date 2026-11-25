import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cupolaMembers, cupolas, newId, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createLifeAreasService } from './life-areas.ts';
import type { LifeAreasService } from './life-areas.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let areas: LifeAreasService;
let dreams: DreamsService;
let activity: ActivityService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-areas-sonhos')),
    filesKey: Buffer.alloc(32, 75),
    dbKey: Buffer.alloc(32, 76),
    logger: silentLogger,
    now: env.clock.now,
  });
  areas = createLifeAreasService(core);
  dreams = createDreamsService(core);
  activity = createActivityService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function today(): string {
  return formatDay(env.clock.now(), 'UTC');
}

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra-pessoa', env.clock.now);
}

function seedCupola(
  owner: Ctx,
  members: readonly { readonly ctx: Ctx; readonly role: 'owner' | 'editor' | 'viewer' }[],
): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({
      id,
      userId: owner.userId,
      name: 'Casa',
      isPersonal: false,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  for (const member of members) {
    handle.db
      .insert(cupolaMembers)
      .values({
        id: newId(),
        userId: member.ctx.userId,
        cupolaId: id,
        role: member.role,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      })
      .run();
  }
  return id;
}

describe('área da vida do sonho (2.16 e 4.7)', () => {
  it('apagar a área limpa só a ligação do sonho e o desfazer religa', () => {
    const lar = areas.create(ctx, { name: 'Lar' });
    const casa = areas.create(ctx, { name: 'Casa' });
    const doLar = dreams.create(ctx, { title: 'Casa de pedra', lifeAreaId: lar.id });
    const daCasa = dreams.create(ctx, { title: 'Reforma', lifeAreaId: casa.id });

    areas.delete(ctx, lar.id);

    const cleared = dreams.get(ctx, doLar.id);
    expect(cleared.lifeAreaId).toBeNull();
    expect(cleared.revision).toBe(doLar.revision + 1);
    expect(dreams.get(ctx, daCasa.id).lifeAreaId).toBe(casa.id);

    const entry = activity
      .list(ctx, { limit: 20, entityType: 'life_area_delete', entityId: lar.id })
      .items.at(0);
    expect(entry?.before).toMatchObject({ areaId: lar.id, dreamIds: [doLar.id] });
    expect(entry?.after).toMatchObject({ areaId: lar.id, dreamIds: [] });

    activity.undo(ctx, entry?.id ?? '');

    const restored = dreams.get(ctx, doLar.id);
    expect(restored.lifeAreaId).toBe(lar.id);
    expect(restored.revision).toBe(doLar.revision + 2);
    expect(dreams.get(ctx, daCasa.id).lifeAreaId).toBe(casa.id);
  });

  it('o desfazer não sobrescreve a área escolhida depois da exclusão', () => {
    const lar = areas.create(ctx, { name: 'Lar' });
    const casa = areas.create(ctx, { name: 'Casa' });
    const dream = dreams.create(ctx, { title: 'Casa de pedra', lifeAreaId: lar.id });

    areas.delete(ctx, lar.id);
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'life_area_delete', entityId: lar.id })
      .items.at(0);

    dreams.update(ctx, dream.id, dreams.get(ctx, dream.id).revision, { lifeAreaId: casa.id });
    activity.undo(ctx, entry?.id ?? '');

    expect(dreams.get(ctx, dream.id).lifeAreaId).toBe(casa.id);
  });

  it('dreamCounts conta ativos e realizados por área', () => {
    const lar = areas.create(ctx, { name: 'Lar' });
    const carreira = areas.create(ctx, { name: 'Carreira' });
    areas.create(ctx, { name: 'Sem sonhos' });

    dreams.create(ctx, { title: 'Casa de pedra', lifeAreaId: lar.id });
    const aCaminho = dreams.create(ctx, { title: 'Cozinha nova', lifeAreaId: lar.id });
    dreams.update(ctx, aCaminho.id, aCaminho.revision, { status: 'on_the_way' });
    const realizado = dreams.create(ctx, { title: 'Varanda', lifeAreaId: lar.id });
    dreams.realize(ctx, realizado.id, { day: today() });
    dreams.create(ctx, { title: 'Trocar de área', lifeAreaId: carreira.id });

    expect(areas.dreamCounts(ctx)).toEqual([
      { lifeAreaId: lar.id, active: 2, realized: 1 },
      { lifeAreaId: carreira.id, active: 1, realized: 0 },
    ]);
  });

  it('dreamCounts ignora sonho apagado e sem área', () => {
    const lar = areas.create(ctx, { name: 'Lar' });
    const dream = dreams.create(ctx, { title: 'Casa de pedra', lifeAreaId: lar.id });
    dreams.create(ctx, { title: 'Sem área' });
    const apagado = dreams.create(ctx, { title: 'Sonho apagado', lifeAreaId: lar.id });

    dreams.remove(ctx, apagado.id);

    expect(areas.dreamCounts(ctx)).toEqual([{ lifeAreaId: lar.id, active: 1, realized: 0 }]);
    expect(dreams.get(ctx, dream.id).lifeAreaId).toBe(lar.id);
  });

  it('dreamCounts conta o sonho de cúpula só para o dono dos dados', () => {
    const member = syntheticUser('Sócia');
    const cupolaId = seedCupola(ctx, [
      { ctx, role: 'owner' },
      { ctx: member, role: 'editor' },
    ]);
    const lar = areas.create(ctx, { name: 'Lar' });
    dreams.create(ctx, { title: 'Casa da cúpula', cupolaId, lifeAreaId: lar.id });

    expect(areas.dreamCounts(ctx)).toEqual([{ lifeAreaId: lar.id, active: 1, realized: 0 }]);
    expect(areas.dreamCounts(member)).toEqual([]);
  });
});
