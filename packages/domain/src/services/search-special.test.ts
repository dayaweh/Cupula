import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { journalDays, newId, searchIndex, specialPages, users, weeklyReviews } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';

const TZ = 'America/Sao_Paulo';

let env: OpenVault;
let ctx: Ctx;
let services: Services;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  services = env.vault.services;
});

afterEach(cleanup);

async function link(
  mutate: (db: Awaited<ReturnType<typeof rawHandle>>['db']) => void,
): Promise<void> {
  const handle = await rawHandle(env.dataDir);
  try {
    mutate(handle.db);
  } finally {
    handle.close();
  }
}

function specialOf(term: string, requester: Ctx = ctx): string | null {
  const hit = services.search
    .query(requester, { q: term, limit: 20 })
    .items.find((item) => item.entityType === 'page');
  return hit?.special ?? null;
}
describe('busca: marca special das páginas', () => {
  it('a nota do dia de diário ganha a marca journal', async () => {
    const page = services.pages.create(ctx, { title: 'Diário de ontem' });
    const now = env.clock.now();
    await link((db) => {
      db.insert(journalDays)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          day: formatDay(now, TZ),
          pageId: page.id,
          starred: false,
        })
        .run();
    });

    expect(specialOf('Diário de ontem')).toBe('journal');
  });

  it('a página-mãe do diário ganha a marca journal', async () => {
    const page = services.pages.create(ctx, { title: 'Coleção Diário' });
    const now = env.clock.now();
    await link((db) => {
      db.insert(specialPages)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          kind: 'journal',
          pageId: page.id,
        })
        .run();
    });

    expect(specialOf('Coleção Diário')).toBe('journal');
  });

  it('a nota da revisão semanal ganha a marca review', async () => {
    const page = services.pages.create(ctx, { title: 'Revisão da semana 48' });
    const now = env.clock.now();
    await link((db) => {
      db.insert(weeklyReviews)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          weekStart: '2027-01-11',
          status: 'done',
          pageId: page.id,
        })
        .run();
    });

    expect(specialOf('Revisão da semana 48')).toBe('review');
  });

  it('a página-mãe das revisões ganha a marca review', async () => {
    const page = services.pages.create(ctx, { title: 'Coleção Revisões' });
    const now = env.clock.now();
    await link((db) => {
      db.insert(specialPages)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          kind: 'reviews',
          pageId: page.id,
        })
        .run();
    });

    expect(specialOf('Coleção Revisões')).toBe('review');
  });

  it('a nota comum não ganha marca', () => {
    services.pages.create(ctx, { title: 'Nota comum da semana' });

    expect(specialOf('Nota comum da semana')).toBeNull();
  });

  it('quem está na cúpula não encontra a nota de diário de outra pessoa', async () => {
    const now = env.clock.now();
    const memberId = newId();
    await link((db) => {
      db.insert(users)
        .values({ id: memberId, displayName: 'Marta', createdAt: now, updatedAt: now })
        .run();
    });
    const cupola = services.cupolas.create(ctx, { name: 'Casa' });
    services.cupolas.addMember(ctx, cupola.id, memberId, 'viewer');
    const page = services.pages.create(ctx, { title: 'Diário secreto' });
    await link((db) => {
      db.insert(journalDays)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          day: formatDay(now, TZ),
          pageId: page.id,
          starred: false,
        })
        .run();
    });
    const handle = await rawHandle(env.dataDir);
    try {
      searchIndex.upsert(handle, {
        userId: memberId,
        entityType: 'page',
        entityId: page.id,
        title: 'Diário secreto',
        body: '',
      });
    } finally {
      handle.close();
    }

    const memberCtx = userCtx(memberId, 'req-marta', env.clock.now);
    expect(services.search.query(memberCtx, { q: 'Diário secreto', limit: 20 }).items).toEqual([]);
    expect(services.search.query(ctx, { q: 'Diário secreto', limit: 20 }).items).toHaveLength(1);
  });
});
