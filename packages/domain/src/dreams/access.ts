import { and, eq, isNull } from 'drizzle-orm';
import { cupolaMembers, cupolas, dreamBoardItems, dreamBoards, dreams } from '@cupula/db';
import type { CupulaDatabase, CupolaRole, Dream, DreamBoard, DreamBoardItem } from '@cupula/db';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { assertRole } from '../projects/roles.ts';

export const MISSING_DREAM_MESSAGE = 'Sonho não encontrado.';
export const MISSING_BOARD_MESSAGE = 'Quadro não encontrado.';
export const MISSING_ITEM_MESSAGE = 'Item não encontrado.';
export const MISSING_CUPOLA_MESSAGE = 'Cúpula não encontrada.';

export interface DreamAccess {
  readonly row: Dream;
  readonly role: CupolaRole;
  readonly cupolaId: string | null;
  readonly ownerId: string;
}

export interface DreamBoardAccess {
  readonly row: DreamBoard;
  readonly role: CupolaRole;
  readonly cupolaId: string | null;
  readonly ownerId: string;
}

export interface DreamItemAccess {
  readonly row: DreamBoardItem;
  readonly board: DreamBoard;
  readonly role: CupolaRole;
  readonly cupolaId: string | null;
  readonly ownerId: string;
}

export function cupolaScopeRole(
  db: CupulaDatabase,
  userId: string,
  cupolaId: string,
): CupolaRole | null {
  const cupola = db
    .select({ id: cupolas.id })
    .from(cupolas)
    .where(and(eq(cupolas.id, cupolaId), isNull(cupolas.deletedAt)))
    .get();
  if (cupola === undefined) {
    return null;
  }
  const membership = db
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
  return membership === undefined ? null : membership.role;
}

export function scopeRoleOf(
  db: CupulaDatabase,
  userId: string,
  ownerId: string,
  cupolaId: string | null,
): CupolaRole | null {
  if (cupolaId === null) {
    return ownerId === userId ? 'owner' : null;
  }
  return cupolaScopeRole(db, userId, cupolaId);
}

export function dreamRoleOf(
  db: CupulaDatabase,
  userId: string,
  dream: Pick<Dream, 'cupolaId' | 'userId'>,
): CupolaRole | null {
  return scopeRoleOf(db, userId, dream.userId, dream.cupolaId);
}

export function boardRoleOf(
  db: CupulaDatabase,
  userId: string,
  board: Pick<DreamBoard, 'cupolaId' | 'userId'>,
): CupolaRole | null {
  return scopeRoleOf(db, userId, board.userId, board.cupolaId);
}

export function requireDream(
  db: CupulaDatabase,
  ctx: Ctx,
  dreamId: string,
  minimum: CupolaRole = 'viewer',
): DreamAccess {
  const row = db
    .select()
    .from(dreams)
    .where(and(eq(dreams.id, dreamId), isNull(dreams.deletedAt)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_DREAM_MESSAGE);
  }
  const role = dreamRoleOf(db, ctx.userId, row);
  if (role === null) {
    throw new NotFoundError(MISSING_DREAM_MESSAGE);
  }
  assertRole(role, minimum);
  return { row, role, cupolaId: row.cupolaId, ownerId: row.userId };
}

export function requireBoard(
  db: CupulaDatabase,
  ctx: Ctx,
  boardId: string,
  minimum: CupolaRole = 'viewer',
): DreamBoardAccess {
  const row = db
    .select()
    .from(dreamBoards)
    .where(and(eq(dreamBoards.id, boardId), isNull(dreamBoards.deletedAt)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_BOARD_MESSAGE);
  }
  const role = boardRoleOf(db, ctx.userId, row);
  if (role === null) {
    throw new NotFoundError(MISSING_BOARD_MESSAGE);
  }
  assertRole(role, minimum);
  return { row, role, cupolaId: row.cupolaId, ownerId: row.userId };
}

export function requireItem(
  db: CupulaDatabase,
  ctx: Ctx,
  boardId: string,
  itemId: string,
  minimum: CupolaRole = 'editor',
): DreamItemAccess {
  const board = requireBoard(db, ctx, boardId, minimum);
  const row = db
    .select()
    .from(dreamBoardItems)
    .where(
      and(
        eq(dreamBoardItems.id, itemId),
        eq(dreamBoardItems.boardId, boardId),
        isNull(dreamBoardItems.deletedAt),
      ),
    )
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_ITEM_MESSAGE);
  }
  return {
    row,
    board: board.row,
    role: board.role,
    cupolaId: board.cupolaId,
    ownerId: board.ownerId,
  };
}

export function assertScopeRead(db: CupulaDatabase, ctx: Ctx, cupolaId: string | null): CupolaRole {
  if (cupolaId === null) {
    return 'owner';
  }
  const role = cupolaScopeRole(db, ctx.userId, cupolaId);
  if (role === null) {
    throw new NotFoundError(MISSING_CUPOLA_MESSAGE);
  }
  return role;
}

export function assertScopeEdit(db: CupulaDatabase, ctx: Ctx, cupolaId: string | null): CupolaRole {
  const role = assertScopeRead(db, ctx, cupolaId);
  assertRole(role, 'editor');
  return role;
}
