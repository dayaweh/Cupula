import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, users } from '@cupula/db';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';

let env: OpenVault;
let ctx: Ctx;
let services: Services;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  services = env.vault.services;
});

afterEach(cleanup);

function queries(): string[] {
  return services.search.recents.list(ctx).items.map((item) => item.query);
}

describe('busca: recentes', () => {
  it('grava e lista a busca mais recente primeiro', () => {
    services.search.recents.add(ctx, 'viagem');
    env.clock.advance(1_000);
    services.search.recents.add(ctx, 'casa');

    expect(queries()).toEqual(['casa', 'viagem']);
  });

  it('normaliza maiúsculas, acentos e espaços sem duplicar', () => {
    services.search.recents.add(ctx, 'São  Paulo');
    const first = services.search.recents.list(ctx).items[0];
    env.clock.advance(1_000);
    services.search.recents.add(ctx, 'sao paulo');

    const items = services.search.recents.list(ctx).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: first?.id, query: 'sao paulo' });
  });

  it('repetir uma busca sobe ao topo e atualiza o uso', () => {
    const first = services.search.recents.add(ctx, 'viagem');
    env.clock.advance(1_000);
    services.search.recents.add(ctx, 'casa');
    env.clock.advance(1_000);
    const again = services.search.recents.add(ctx, 'viagem');

    expect(again.id).toBe(first.id);
    expect(again.usedAt).toBe(first.usedAt + 2_000);
    expect(queries()).toEqual(['viagem', 'casa']);
  });

  it('guarda só as dez últimas', () => {
    for (let index = 1; index <= 12; index += 1) {
      services.search.recents.add(ctx, `busca ${String(index)}`);
      env.clock.advance(1_000);
    }

    const items = services.search.recents.list(ctx).items;
    expect(items).toHaveLength(10);
    expect(items[0]?.query).toBe('busca 12');
    expect(items.at(-1)?.query).toBe('busca 3');
  });

  it('limpar apaga de fato e a mesma busca pode ser gravada de novo', () => {
    services.search.recents.add(ctx, 'viagem');
    services.search.recents.clear(ctx);

    expect(queries()).toEqual([]);
    expect(() => {
      services.search.recents.add(ctx, 'viagem');
    }).not.toThrow();
    expect(queries()).toEqual(['viagem']);
  });

  it('remover tira só aquela busca da lista', () => {
    const trip = services.search.recents.add(ctx, 'viagem');
    env.clock.advance(1_000);
    services.search.recents.add(ctx, 'casa');

    services.search.recents.remove(ctx, trip.id);
    expect(queries()).toEqual(['casa']);
  });

  it('busca recente de outro usuário responde 404', async () => {
    const otherId = newId();
    const now = env.clock.now();
    const handle = await rawHandle(env.dataDir);
    try {
      handle.db
        .insert(users)
        .values({ id: otherId, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
        .run();
    } finally {
      handle.close();
    }
    const otherCtx = userCtx(otherId, 'req-outra', env.clock.now);
    const other = services.search.recents.add(otherCtx, 'segredo');

    expect(() => {
      services.search.recents.remove(ctx, other.id);
    }).toThrow(NotFoundError);
    expect(services.search.recents.list(otherCtx).items.map((item) => item.id)).toEqual([other.id]);
  });

  it('texto vazio é recusado', () => {
    expect(() => {
      services.search.recents.add(ctx, '   ');
    }).toThrow(ValidationError);
  });
});
