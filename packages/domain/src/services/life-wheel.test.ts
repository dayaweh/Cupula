import path from 'node:path';
import { and, asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ActivityEntry } from '@cupula/contracts';
import { lifeAreas, newId, softDelete, users } from '@cupula/db';
import type { DatabaseHandle, LifeArea as LifeAreaRow, NewUser } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createLifeWheelService } from './life-wheel.ts';
import type { LifeWheelService } from './life-wheel.ts';

/**
 * `LifeWheelService` (contrato da fase 4, seções 2.7 e 4.4): salvar e substituir o mês,
 * desfazer devolvendo a avaliação anterior, mês futuro recusado, limite de 24 meses,
 * isolamento por usuário e área apagada que continua no histórico com o nome que tinha.
 */

const TIME_ZONE = 'America/Sao_Paulo';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let service: LifeWheelService;
let activity: ActivityService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-roda-teste')),
    filesKey: Buffer.alloc(32, 41),
    dbKey: Buffer.alloc(32, 42),
    logger: silentLogger,
    now: env.clock.now,
  });
  service = createLifeWheelService(core);
  activity = createActivityService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function today(): string {
  return formatDay(env.clock.now(), TIME_ZONE);
}

function currentMonth(): string {
  return today().slice(0, 7);
}

/** Mês deslocado em relação ao atual, sem `Date` (mesma conta do serviço). */
function monthOffset(offset: number): string {
  const year = Number(currentMonth().slice(0, 4));
  const month = Number(currentMonth().slice(5, 7));
  const index = year * 12 + month - 1 + offset;
  const shiftedYear = Math.floor(index / 12);
  const shiftedMonth = index - shiftedYear * 12 + 1;
  return `${String(shiftedYear).padStart(4, '0')}-${String(shiftedMonth).padStart(2, '0')}`;
}

function areas(): LifeAreaRow[] {
  return handle.db
    .select()
    .from(lifeAreas)
    .where(eq(lifeAreas.userId, ctx.userId))
    .orderBy(asc(lifeAreas.position))
    .all();
}

function areaAt(index: number): LifeAreaRow {
  const found = areas()[index];
  if (found === undefined) {
    throw new Error('as áreas padrão não foram semeadas');
  }
  return found;
}

function seedUser(displayName: string): string {
  const now = env.clock.now();
  const id = newId();
  const row: NewUser = { id, createdAt: now, updatedAt: now, displayName };
  handle.db.insert(users).values(row).run();
  return id;
}

function seedArea(userId: string, name: string, position: number): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(lifeAreas)
    .values({ id, userId, createdAt: now, updatedAt: now, name, position })
    .run();
  return id;
}

function entries(): ActivityEntry[] {
  return activity.list(ctx, { limit: 100 }).items;
}

function entryOf(entityType: string): ActivityEntry {
  const found = entries().find((entry) => entry.entityType === entityType);
  if (found === undefined) {
    throw new Error(`nenhuma entrada de atividade ${entityType}`);
  }
  return found;
}

describe('leitura e escrita do mês (2.7 e 4.4)', () => {
  it('mês sem avaliação volta vazio', () => {
    expect(service.get(ctx, currentMonth())).toEqual({ month: currentMonth(), scores: [] });
  });

  it('salva as notas na ordem das áreas e devolve o nome atual', () => {
    const first = areaAt(0);
    const second = areaAt(1);
    const saved = service.save(ctx, currentMonth(), {
      scores: [
        { lifeAreaId: second.id, score: 7, note: 'Boa' },
        { lifeAreaId: first.id, score: 9 },
      ],
    });
    expect(saved.scores).toEqual([
      { lifeAreaId: first.id, lifeAreaName: first.name, score: 9, note: null },
      { lifeAreaId: second.id, lifeAreaName: second.name, score: 7, note: 'Boa' },
    ]);
    expect(service.get(ctx, currentMonth())).toEqual(saved);
  });

  it('substitui o mês inteiro e apaga com lista vazia', () => {
    const first = areaAt(0);
    const second = areaAt(1);
    service.save(ctx, currentMonth(), {
      scores: [
        { lifeAreaId: first.id, score: 4 },
        { lifeAreaId: second.id, score: 5 },
      ],
    });
    const replaced = service.save(ctx, currentMonth(), {
      scores: [{ lifeAreaId: first.id, score: 8 }],
    });
    expect(replaced.scores).toHaveLength(1);
    expect(replaced.scores[0]?.score).toBe(8);

    const cleared = service.save(ctx, currentMonth(), { scores: [] });
    expect(cleared.scores).toEqual([]);
    expect(service.get(ctx, currentMonth()).scores).toEqual([]);
  });

  it('desfazer devolve a avaliação anterior do mês', () => {
    const first = areaAt(0);
    service.save(ctx, currentMonth(), { scores: [{ lifeAreaId: first.id, score: 3 }] });
    const previous = service.get(ctx, currentMonth());
    env.clock.advance(1_000);
    service.save(ctx, currentMonth(), { scores: [{ lifeAreaId: first.id, score: 9 }] });
    expect(service.get(ctx, currentMonth()).scores[0]?.score).toBe(9);

    activity.undo(ctx, entryOf('life_wheel_month').id);
    expect(service.get(ctx, currentMonth())).toEqual(previous);
  });

  it('apagar a avaliação inteira com lista vazia e desfazer devolve o mês (REV-4-11)', () => {
    const first = areaAt(0);
    const second = areaAt(1);
    service.save(ctx, currentMonth(), {
      scores: [
        { lifeAreaId: first.id, score: 8, note: 'Bom mês' },
        { lifeAreaId: second.id, score: 5 },
      ],
    });
    const previous = service.get(ctx, currentMonth());
    env.clock.advance(1_000);

    const cleared = service.save(ctx, currentMonth(), { scores: [] });
    expect(cleared.scores).toEqual([]);
    expect(service.get(ctx, currentMonth()).scores).toEqual([]);

    activity.undo(ctx, entryOf('life_wheel_month').id);
    expect(service.get(ctx, currentMonth())).toEqual(previous);
  });
});

describe('limites e calendário (2.7 e 6.3)', () => {
  it('recusa mês futuro no fuso do usuário', () => {
    const future = monthOffset(1);
    expect(() => service.save(ctx, future, { scores: [] })).toThrow(ValidationError);
    expect(() => service.get(ctx, future)).toThrow(ValidationError);
    expect(() => service.range(ctx, currentMonth(), future)).toThrow(ValidationError);
  });

  it('aceita 24 meses e recusa 25', () => {
    const list = service.range(ctx, monthOffset(-23), currentMonth());
    expect(list.items).toHaveLength(24);
    expect(list.items[0]?.month).toBe(monthOffset(-23));
    expect(list.items.at(-1)?.month).toBe(currentMonth());

    expect(() => service.range(ctx, monthOffset(-24), currentMonth())).toThrow(ValidationError);
    expect(() => service.range(ctx, currentMonth(), monthOffset(-1))).toThrow(ValidationError);
  });

  it('o intervalo inclui os meses sem avaliação', () => {
    const first = areaAt(0);
    service.save(ctx, currentMonth(), { scores: [{ lifeAreaId: first.id, score: 6 }] });
    const list = service.range(ctx, monthOffset(-2), currentMonth());
    expect(list.items.map((month) => month.month)).toEqual([
      monthOffset(-2),
      monthOffset(-1),
      currentMonth(),
    ]);
    expect(list.items[0]?.scores).toEqual([]);
    expect(list.items[2]?.scores[0]?.score).toBe(6);
  });
});

describe('isolamento e área apagada (2.7 e 6.2)', () => {
  it('não aceita área da vida de outra pessoa', () => {
    const other = seedUser('Outra pessoa');
    const otherArea = seedArea(other, 'Saúde', 0);
    expect(() =>
      service.save(ctx, currentMonth(), { scores: [{ lifeAreaId: otherArea, score: 5 }] }),
    ).toThrow(NotFoundError);
  });

  it('área apagada continua no histórico com o nome que tinha', () => {
    const first = areaAt(0);
    const second = areaAt(1);
    service.save(ctx, currentMonth(), {
      scores: [
        { lifeAreaId: first.id, score: 8 },
        { lifeAreaId: second.id, score: 6 },
      ],
    });
    handle.db
      .update(lifeAreas)
      .set(softDelete(env.clock.now()))
      .where(and(eq(lifeAreas.userId, ctx.userId), eq(lifeAreas.id, first.id)))
      .run();

    const read = service.get(ctx, currentMonth());
    expect(read.scores).toContainEqual({
      lifeAreaId: first.id,
      lifeAreaName: first.name,
      score: 8,
      note: null,
    });

    // Mês novo não aceita mais a área apagada; o passado continua legível.
    expect(() =>
      service.save(ctx, currentMonth(), { scores: [{ lifeAreaId: first.id, score: 9 }] }),
    ).toThrow(NotFoundError);
    service.save(ctx, monthOffset(-1), { scores: [{ lifeAreaId: second.id, score: 4 }] });
    expect(service.get(ctx, monthOffset(-1)).scores[0]?.score).toBe(4);
  });

  it('salvar o mês de novo não apaga a nota da área apagada (REV-4-02)', () => {
    const first = areaAt(0);
    const second = areaAt(1);
    const month = monthOffset(-1);
    service.save(ctx, month, {
      scores: [
        { lifeAreaId: first.id, score: 8, note: 'Saúde em dia' },
        { lifeAreaId: second.id, score: 6 },
      ],
    });
    handle.db
      .update(lifeAreas)
      .set(softDelete(env.clock.now()))
      .where(and(eq(lifeAreas.userId, ctx.userId), eq(lifeAreas.id, first.id)))
      .run();

    // Salvar o mês de novo manda só as áreas vivas: a nota histórica continua no mês (2.7).
    const saved = service.save(ctx, month, { scores: [{ lifeAreaId: second.id, score: 9 }] });
    expect(saved.scores).toEqual([
      { lifeAreaId: first.id, lifeAreaName: first.name, score: 8, note: 'Saúde em dia' },
      { lifeAreaId: second.id, lifeAreaName: second.name, score: 9, note: null },
    ]);
    expect(service.get(ctx, month).scores).toHaveLength(2);

    // A leitura por intervalo (radar e evolução) continua com as duas linhas.
    const range = service.range(ctx, month, month);
    expect(range.items[0]?.scores).toHaveLength(2);

    // Apagar a avaliação do mês limpa as áreas vivas e preserva o histórico da apagada: a
    // lista vazia é a operação inversa do salvamento para quem ainda existe (4.4/REV-4-11).
    expect(service.save(ctx, month, { scores: [] }).scores).toEqual([
      { lifeAreaId: first.id, lifeAreaName: first.name, score: 8, note: 'Saúde em dia' },
    ]);
  });
});
