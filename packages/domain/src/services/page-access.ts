import { and, eq, isNull } from 'drizzle-orm';
import { cupolaMembers, pages } from '@cupula/db';
import type { CupulaDatabase, CupolaRole, Page as PageRow } from '@cupula/db';
import type { CupolaRole as ContractCupolaRole } from '@cupula/contracts';
import { NotFoundError } from '../errors.ts';
import { assertRole } from '../projects/roles.ts';

export type PageAccessMinimum = 'read' | 'write' | 'own';

const MINIMUM_ROLE: Readonly<Record<PageAccessMinimum, ContractCupolaRole>> = {
  read: 'viewer',
  write: 'editor',
  own: 'owner',
};

const PAGE_MISSING_MESSAGE = 'Página não encontrada.';

export interface PageAccess {
  readonly page: PageRow;
  readonly dataOwnerId: string;
  readonly cupolaId: string | null;
  readonly role: CupolaRole | null;
}

export function cupolaRoleOf(
  db: CupulaDatabase,
  cupolaId: string,
  userId: string,
): CupolaRole | null {
  const row = db
    .select({ role: cupolaMembers.role })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  return row === undefined ? null : row.role;
}

export function resolvePageAccess(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  minimum: PageAccessMinimum = 'read',
): PageAccess {
  const page = db.select().from(pages).where(eq(pages.id, pageId)).get();
  if (page === undefined) {
    throw new NotFoundError(PAGE_MISSING_MESSAGE);
  }

  if (page.cupolaId === null) {
    if (page.userId !== userId) {
      throw new NotFoundError(PAGE_MISSING_MESSAGE);
    }
    return { page, dataOwnerId: page.userId, cupolaId: null, role: null };
  }

  const role = cupolaRoleOf(db, page.cupolaId, userId);
  if (role === null) {
    throw new NotFoundError(PAGE_MISSING_MESSAGE);
  }
  assertRole(role, MINIMUM_ROLE[minimum]);
  return { page, dataOwnerId: page.userId, cupolaId: page.cupolaId, role };
}

export function resolveLivePageAccess(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  minimum: PageAccessMinimum = 'read',
): PageAccess {
  const access = resolvePageAccess(db, userId, pageId, minimum);
  if (access.page.deletedAt !== null) {
    throw new NotFoundError(PAGE_MISSING_MESSAGE);
  }
  return access;
}
