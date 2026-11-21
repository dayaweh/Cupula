import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
import { createCirclesService } from './circles.ts';
import type { CirclesService } from './circles.ts';
import { createPeopleService } from './people.ts';
import type { PeopleService } from './people.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly ctx: Ctx;
  readonly circles: CirclesService;
  readonly people: PeopleService;
  readonly activity: ActivityService;
}

let fixture: Fixture;

beforeEach(async () => {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-circles-teste')),
    filesKey: Buffer.alloc(32, 91),
    dbKey: Buffer.alloc(32, 92),
    logger: silentLogger,
    now: env.clock.now,
  });
  fixture = {
    env,
    handle,
    ctx: env.ctx,
    circles: createCirclesService(core),
    people: createPeopleService(core),
    activity: createActivityService(core),
  };
  for (const circle of fixture.circles.list(fixture.ctx).items) {
    fixture.circles.remove(fixture.ctx, circle.id);
  }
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

describe('círculos: semente, CRUD, ordem e vínculos', () => {
  it('semeia Família, Amigos, Trabalho e Conhecidos uma vez só', () => {
    const seeded = fixture.circles.ensureDefaults(fixture.ctx);
    expect(seeded.items.map((circle) => [circle.name, circle.palette, circle.position])).toEqual([
      ['Família', 'magenta', 0],
      ['Amigos', 'teal', 1],
      ['Trabalho', 'blue', 2],
      ['Conhecidos', 'amber', 3],
    ]);
    expect(fixture.circles.ensureDefaults(fixture.ctx).items).toHaveLength(4);

    fixture.circles.remove(fixture.ctx, seeded.items[1]?.id ?? '');
    expect(fixture.circles.ensureDefaults(fixture.ctx).items.map((item) => item.name)).toEqual([
      'Família',
      'Trabalho',
      'Conhecidos',
    ]);
  });

  it('cria, renomeia e recolore com revisão', () => {
    const created = fixture.circles.create(fixture.ctx, {
      name: 'Vizinhança',
      palette: 'violet',
    });
    expect(created).toMatchObject({
      name: 'Vizinhança',
      palette: 'violet',
      position: 0,
      personCount: 0,
      revision: 1,
    });

    const renamed = fixture.circles.update(fixture.ctx, created.id, 1, {
      name: 'Vizinhos',
      palette: 'green',
    });
    expect(renamed).toMatchObject({ name: 'Vizinhos', palette: 'green', revision: 2 });

    expect(() => fixture.circles.update(fixture.ctx, created.id, 1, { name: 'Outro' })).toThrow(
      ConflictError,
    );
  });

  it('recusa nome duplicado sem diferenciar caixa e acento, e o teto de 30', () => {
    fixture.circles.create(fixture.ctx, { name: 'Vizinhança', palette: 'violet' });
    expect(() =>
      fixture.circles.create(fixture.ctx, { name: 'VIZINHANCA', palette: 'blue' }),
    ).toThrow(ConflictError);

    for (let index = 1; index < 30; index += 1) {
      fixture.circles.create(fixture.ctx, { name: `Círculo ${String(index)}`, palette: 'blue' });
    }
    expect(fixture.circles.list(fixture.ctx).items).toHaveLength(30);
    expect(() =>
      fixture.circles.create(fixture.ctx, { name: 'Um a mais', palette: 'blue' }),
    ).toThrow(ConflictError);
  });

  it('apaga só o vínculo, conta as pessoas e o desfazer devolve tudo', () => {
    const circle = fixture.circles.create(fixture.ctx, { name: 'Vizinhança', palette: 'violet' });
    const helena = fixture.people.create(fixture.ctx, { name: 'Helena', circleIds: [circle.id] });
    const tomas = fixture.people.create(fixture.ctx, { name: 'Tomás', circleIds: [circle.id] });
    expect(fixture.circles.list(fixture.ctx).items[0]?.personCount).toBe(2);

    expect(fixture.circles.remove(fixture.ctx, circle.id)).toEqual({ ok: true, personCount: 2 });
    expect(fixture.circles.list(fixture.ctx).items).toEqual([]);
    expect(fixture.people.get(fixture.ctx, helena.id).circles).toEqual([]);
    expect(fixture.people.get(fixture.ctx, tomas.id).circles).toEqual([]);

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'circle_delete' })
      .items.find((item) => item.entityId === circle.id);
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.people.get(fixture.ctx, helena.id).circles).toEqual([
      { id: circle.id, name: 'Vizinhança', palette: 'violet' },
    ]);
    expect(fixture.circles.list(fixture.ctx).items[0]?.personCount).toBe(2);
  });

  it('reordena numa escrita só e o desfazer devolve a ordem inteira', () => {
    const seeded = fixture.circles.ensureDefaults(fixture.ctx);
    const ids = seeded.items.map((circle) => circle.id);
    const reversed = [...ids].reverse();

    const reordered = fixture.circles.reorder(fixture.ctx, reversed);
    expect(reordered.items.map((circle) => circle.id)).toEqual(reversed);
    expect(reordered.items.map((circle) => circle.position)).toEqual([0, 1, 2, 3]);

    const entry = fixture.activity.list(fixture.ctx, { limit: 10, entityType: 'circle_order' })
      .items[0];
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.circles.list(fixture.ctx).items.map((circle) => circle.id)).toEqual(ids);
  });

  it('recusa reordenar com id desconhecido ou repetido', () => {
    const seeded = fixture.circles.ensureDefaults(fixture.ctx);
    const ids = seeded.items.map((circle) => circle.id);
    expect(() => fixture.circles.reorder(fixture.ctx, [newId()])).toThrow(NotFoundError);
    expect(() => fixture.circles.reorder(fixture.ctx, [ids[0] ?? '', ids[0] ?? ''])).toThrow();
  });

  it('setPersonCircles substitui o conjunto e responde 404 para outro dono', () => {
    const first = fixture.circles.create(fixture.ctx, { name: 'Família', palette: 'magenta' });
    const second = fixture.circles.create(fixture.ctx, { name: 'Amigos', palette: 'teal' });
    const person = fixture.people.create(fixture.ctx, { name: 'Helena' });

    fixture.circles.setPersonCircles(fixture.ctx, person.id, [first.id, second.id]);
    expect(fixture.people.get(fixture.ctx, person.id).circles).toHaveLength(2);
    fixture.circles.setPersonCircles(fixture.ctx, person.id, [second.id]);
    expect(fixture.people.get(fixture.ctx, person.id).circles).toEqual([
      { id: second.id, name: 'Amigos', palette: 'teal' },
    ]);

    const other = syntheticUser('Outra Pessoa');
    const otherPerson = fixture.people.create(other, { name: 'Alheia' });
    const otherCircle = fixture.circles.create(other, { name: 'Alheio', palette: 'blue' });
    expect(() => {
      fixture.circles.setPersonCircles(fixture.ctx, otherPerson.id, [second.id]);
    }).toThrow(NotFoundError);
    expect(() => {
      fixture.circles.setPersonCircles(fixture.ctx, person.id, [otherCircle.id]);
    }).toThrow(NotFoundError);
  });

  it('não deixa apagar círculo de outro dono nem ler os dele', () => {
    const other = syntheticUser('Outra Pessoa');
    const otherCircle = fixture.circles.create(other, { name: 'Alheio', palette: 'blue' });
    expect(() => fixture.circles.remove(fixture.ctx, otherCircle.id)).toThrow(NotFoundError);
    expect(() => fixture.circles.update(fixture.ctx, otherCircle.id, 1, { name: 'X' })).toThrow(
      NotFoundError,
    );
    expect(fixture.circles.list(fixture.ctx).items).toEqual([]);
    expect(fixture.circles.list(other).items).toHaveLength(1);
  });
});
