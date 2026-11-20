import { and, asc, eq } from 'drizzle-orm';
import { pages, scoped } from '@cupula/db';
import type { CupulaDatabase, Page as PageRow } from '@cupula/db';
import { NotFoundError } from '../errors.ts';

export const PAGE_MISSING_MESSAGE = 'Página não encontrada.';

export function pageRowById(db: CupulaDatabase, userId: string, id: string): PageRow | undefined {
  return db
    .select()
    .from(pages)
    .where(and(eq(pages.userId, userId), eq(pages.id, id)))
    .get();
}

export function findLive(db: CupulaDatabase, userId: string, id: string): PageRow {
  const row = db
    .select()
    .from(pages)
    .where(and(scoped(pages, userId), eq(pages.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(PAGE_MISSING_MESSAGE);
  }
  return row;
}

export function findAny(db: CupulaDatabase, userId: string, id: string): PageRow {
  const row = pageRowById(db, userId, id);
  if (row === undefined) {
    throw new NotFoundError(PAGE_MISSING_MESSAGE);
  }
  return row;
}

export function subtreeRows(db: CupulaDatabase, userId: string, rootId: string): PageRow[] {
  const root = findAny(db, userId, rootId);
  const rows: PageRow[] = [root];
  const seen = new Set<string>([root.id]);
  for (let index = 0; index < rows.length; index += 1) {
    const parent = rows[index];
    if (parent === undefined) {
      break;
    }
    const children = db
      .select()
      .from(pages)
      .where(and(eq(pages.userId, userId), eq(pages.parentId, parent.id)))
      .orderBy(asc(pages.position), asc(pages.id))
      .all();
    for (const child of children) {
      if (!seen.has(child.id)) {
        seen.add(child.id);
        rows.push(child);
      }
    }
  }
  return rows;
}
