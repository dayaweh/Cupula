import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, users } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import type { Ctx } from '../ctx.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';

const TZ = 'America/Sao_Paulo';
const DAY = 24 * 60 * 60_000;

let env: OpenVault;
let ctx: Ctx;
let services: Services;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  services = env.vault.services;
});

afterEach(cleanup);

function ids(
  term: string,
  query: { lifeAreaId?: string; from?: string; to?: string; scope?: string } = {},
): string[] {
  return services.search
    .query(ctx, { q: term, limit: 20, ...query })
    .items.map((hit) => hit.entityId);
}

describe('busca: filtros', () => {
  it('filtra pela área e some com os tipos que não têm área', () => {
    const area = services.lifeAreas.list(ctx).items[0];
    if (area === undefined) throw new Error('faltou a área da vida padrão');
    const task = services.tasks.create(ctx, { title: 'Pintar a sala', lifeAreaId: area.id });
    const habit = services.habits.create(ctx, {
      title: 'Pintar todo dia',
      kind: 'check',
      frequency: 'daily',
      lifeAreaId: area.id,
    });
    const page = services.pages.create(ctx, { title: 'Pintar a fachada' });

    expect(ids('pintar')).toEqual(expect.arrayContaining([task.id, habit.id, page.id]));
    expect(ids('pintar', { lifeAreaId: area.id })).toEqual(
      expect.arrayContaining([task.id, habit.id]),
    );
    expect(ids('pintar', { lifeAreaId: area.id })).not.toContain(page.id);
  });

  it('filtra projeto pela área que o próprio usuário associou', () => {
    const area = services.lifeAreas.list(ctx).items[0];
    if (area === undefined) throw new Error('faltou a área da vida padrão');
    const project = services.projects.create(ctx, {
      name: 'Reforma da varanda',
      lifeAreaId: area.id,
    });
    const loose = services.projects.create(ctx, { name: 'Reforma do telhado' });

    expect(ids('reforma')).toEqual(expect.arrayContaining([project.id, loose.id]));
    expect(ids('reforma', { lifeAreaId: area.id })).toEqual([project.id]);
  });

  it('filtra pela data de atualização do item, com o dia final incluído', () => {
    const first = services.tasks.create(ctx, { title: 'Rascunho inicial' });
    const firstDay = formatDay(ctx.now(), TZ);
    env.clock.advance(2 * DAY);
    const second = services.tasks.create(ctx, { title: 'Rascunho final' });
    const secondDay = formatDay(ctx.now(), TZ);

    expect(ids('rascunho', { from: secondDay })).toEqual([second.id]);
    expect(ids('rascunho', { to: firstDay })).toEqual([first.id]);
    expect(ids('rascunho', { from: firstDay, to: secondDay })).toEqual([first.id, second.id]);
  });

  it('escopo pessoal deixa de fora a nota de cúpula', () => {
    const cupola = services.cupolas.create(ctx, { name: 'Casa' });
    const personal = services.pages.create(ctx, { title: 'Caderno pessoal' });
    const shared = services.pages.create(ctx, { title: 'Caderno da casa' });
    services.pages.update(ctx, shared.id, { cupolaId: cupola.id });

    expect(ids('caderno')).toEqual(expect.arrayContaining([personal.id, shared.id]));
    expect(ids('caderno', { scope: 'personal' })).toEqual([personal.id]);
  });

  it('escopo de cúpula devolve só o que é dela, inclusive o que não tem cúpula', () => {
    const cupola = services.cupolas.create(ctx, { name: 'Casa' });
    const personal = services.pages.create(ctx, { title: 'Agenda pessoal' });
    const shared = services.pages.create(ctx, { title: 'Agenda da casa' });
    services.pages.update(ctx, shared.id, { cupolaId: cupola.id });
    const task = services.tasks.create(ctx, { title: 'Agenda do dia' });

    expect(ids('agenda')).toEqual(expect.arrayContaining([personal.id, shared.id, task.id]));
    expect(ids('agenda', { scope: cupola.id })).toEqual([shared.id]);
  });

  it('tarefa de projeto de cúpula segue o escopo do projeto', () => {
    const cupola = services.cupolas.create(ctx, { name: 'Casa' });
    const project = services.projects.create(ctx, {
      cupolaId: cupola.id,
      name: 'Reforma',
    });
    const task = services.tasks.create(ctx, {
      title: 'Comprar tinta',
      projectId: project.id,
    });
    const personal = services.tasks.create(ctx, { title: 'Comprar pão' });

    expect(ids('comprar')).toEqual(expect.arrayContaining([task.id, personal.id]));
    expect(ids('comprar', { scope: 'personal' })).toEqual([personal.id]);
    expect(ids('comprar', { scope: cupola.id })).toEqual([task.id]);
  });

  it('escopo de cúpula alheia devolve resultado vazio', async () => {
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
    const otherCtx: Ctx = {
      ...ctx,
      userId: otherId,
      actor: { type: 'user', id: otherId },
    };
    const foreign = services.cupolas.create(otherCtx, { name: 'Casa alheia' });

    expect(ids('qualquer', { scope: foreign.id })).toEqual([]);
  });
});
