import type { CupolaRole } from '@cupula/contracts';
import { ForbiddenError } from '../errors.ts';

export const ROLE_RANK: Readonly<Record<CupolaRole, number>> = {
  viewer: 1,
  editor: 2,
  owner: 3,
};

function rankOf(role: CupolaRole): number {
  const ranks: Readonly<Record<string, number | undefined>> = ROLE_RANK;
  return ranks[role] ?? 0;
}

export function canRead(role: CupolaRole): boolean {
  return rankOf(role) >= ROLE_RANK.viewer;
}

export function canEdit(role: CupolaRole): boolean {
  return rankOf(role) >= ROLE_RANK.editor;
}

export function canOwn(role: CupolaRole): boolean {
  return rankOf(role) >= ROLE_RANK.owner;
}

export function assertRole(role: CupolaRole, minimum: CupolaRole): void {
  if (rankOf(role) < ROLE_RANK[minimum]) {
    throw new ForbiddenError();
  }
}
