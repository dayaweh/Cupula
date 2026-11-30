import { and, eq } from 'drizzle-orm';
import { journalDays, scoped, specialPages, weeklyReviews } from '@cupula/db';
import type { CupulaDatabase } from '@cupula/db';
import { DomainError } from '../errors.ts';

export const SPECIAL_PAGE_PERSONAL_MESSAGE = 'Diário e revisões são sempre pessoais.';

export class SpecialPagePersonalError extends DomainError {
  readonly code = 'special_page_personal';
  constructor() {
    super(SPECIAL_PAGE_PERSONAL_MESSAGE);
  }
}

export type SpecialPageKind = 'journal' | 'review';

export function specialPageKindOf(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
): SpecialPageKind | null {
  const day = db
    .select({ id: journalDays.id })
    .from(journalDays)
    .where(and(scoped(journalDays, userId), eq(journalDays.pageId, pageId)))
    .get();
  if (day !== undefined) {
    return 'journal';
  }
  const mother = db
    .select({ kind: specialPages.kind })
    .from(specialPages)
    .where(and(scoped(specialPages, userId), eq(specialPages.pageId, pageId)))
    .get();
  if (mother !== undefined) {
    return mother.kind === 'journal' ? 'journal' : 'review';
  }
  const review = db
    .select({ id: weeklyReviews.id })
    .from(weeklyReviews)
    .where(and(scoped(weeklyReviews, userId), eq(weeklyReviews.pageId, pageId)))
    .get();
  return review === undefined ? null : 'review';
}

export function assertPageIsNotSpecial(db: CupulaDatabase, userId: string, pageId: string): void {
  if (specialPageKindOf(db, userId, pageId) !== null) {
    throw new SpecialPagePersonalError();
  }
}
