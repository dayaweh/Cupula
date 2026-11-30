import { and, eq } from 'drizzle-orm';
import { newId, pages as pagesTable, scoped, specialPages, touch } from '@cupula/db';
import type { SpecialPageKind } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { isUniqueViolation } from '../errors.ts';
import type { PagesService } from './pages.ts';

const TITLES: Readonly<Record<SpecialPageKind, string>> = {
  journal: 'Diário',
  reviews: 'Revisões',
};

export interface SpecialPagesService {
  ensure(ctx: Ctx, kind: SpecialPageKind): { pageId: string };
}

export interface SpecialPagesDeps {
  readonly pages: PagesService;
}

export function createSpecialPagesService(core: Core, deps: SpecialPagesDeps): SpecialPagesService {
  const { db } = core;

  function liveRow(ctx: Ctx, kind: SpecialPageKind) {
    return db
      .select()
      .from(specialPages)
      .where(and(scoped(specialPages, ctx.userId), eq(specialPages.kind, kind)))
      .get();
  }

  function alivePage(ctx: Ctx, pageId: string): boolean {
    const row = db
      .select({ userId: pagesTable.userId, deletedAt: pagesTable.deletedAt })
      .from(pagesTable)
      .where(eq(pagesTable.id, pageId))
      .get();
    return row !== undefined && row.userId === ctx.userId && row.deletedAt === null;
  }

  return {
    ensure(ctx, kind) {
      const existing = liveRow(ctx, kind);
      if (existing !== undefined && alivePage(ctx, existing.pageId)) {
        return { pageId: existing.pageId };
      }
      const page = deps.pages.create(ctx, { title: TITLES[kind] });
      const now = ctx.now();
      if (existing === undefined) {
        try {
          db.insert(specialPages)
            .values({
              id: newId(),
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              kind,
              pageId: page.id,
            })
            .run();
          return { pageId: page.id };
        } catch (error) {
          if (!isUniqueViolation(error)) {
            throw error;
          }
          const winner = liveRow(ctx, kind);
          if (winner === undefined) {
            throw error;
          }
          deps.pages.trash(ctx, page.id);
          return { pageId: winner.pageId };
        }
      }
      db.update(specialPages)
        .set({ pageId: page.id, ...touch(now) })
        .where(and(eq(specialPages.userId, ctx.userId), eq(specialPages.id, existing.id)))
        .run();
      return { pageId: page.id };
    },
  };
}
