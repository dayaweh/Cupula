import { and, asc, eq } from 'drizzle-orm';
import { pages, scoped } from '@cupula/db';
import type { CupulaDatabase, Page as PageRow } from '@cupula/db';
import { NotFoundError } from '../errors.ts';

/**
 * Leitura da árvore de páginas compartilhada por `pages.ts` (B1) e `pages-content.ts` (B2).
 *
 * A regra de subárvore é uma só (REV-1-15): mover para a lixeira, restaurar, purgar e
 * retratar o desfazer precisam da mesma travessia determinística — pai antes dos filhos,
 * `position`, id, incluindo as páginas que já estão na lixeira.
 */

export const PAGE_MISSING_MESSAGE = 'Página não encontrada.';

/** Linha da página pelo id, inclusive na lixeira; `undefined` quando não existe. */
export function pageRowById(db: CupulaDatabase, userId: string, id: string): PageRow | undefined {
  return db
    .select()
    .from(pages)
    .where(and(eq(pages.userId, userId), eq(pages.id, id)))
    .get();
}

/** Página viva do usuário; 404 quando está na lixeira ou não existe. */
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

/** Inclui páginas na lixeira: necessário para restaurar, purgar e retratar a subárvore. */
export function findAny(db: CupulaDatabase, userId: string, id: string): PageRow {
  const row = pageRowById(db, userId, id);
  if (row === undefined) {
    throw new NotFoundError(PAGE_MISSING_MESSAGE);
  }
  return row;
}

/**
 * Subárvore inteira em largura, **incluindo** páginas na lixeira (seção 2.9). A ordem é
 * determinística (pai antes dos filhos, `position`, id), o que deixa o retrato do desfazer
 * comparável campo a campo.
 */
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
