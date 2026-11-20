import { and, eq, isNull } from 'drizzle-orm';
import { newId } from './id.ts';
import type { DatabaseHandle } from './open.ts';
import {
  cupolaMembers,
  cupolas,
  DEFAULT_PROJECT_STATUSES,
  projectStatuses,
} from './schema/index.ts';

export const PERSONAL_CUPOLA_NAME = 'Pessoal';

export function seedPersonalCupola(
  handle: DatabaseHandle,
  options: { userId: string; now: number },
): string {
  const { userId, now } = options;
  const existing = handle.db
    .select({ id: cupolas.id })
    .from(cupolas)
    .where(and(eq(cupolas.userId, userId), eq(cupolas.isPersonal, true), isNull(cupolas.deletedAt)))
    .get();
  if (existing !== undefined) {
    return existing.id;
  }

  const cupolaId = newId();
  const stamps = { userId, createdAt: now, updatedAt: now };
  handle.db.transaction((tx) => {
    tx.insert(cupolas)
      .values({
        ...stamps,
        id: cupolaId,
        name: PERSONAL_CUPOLA_NAME,
        isPersonal: true,
        revision: 1,
      })
      .run();
    tx.insert(cupolaMembers)
      .values({ ...stamps, id: newId(), cupolaId, role: 'owner', revision: 1 })
      .run();
    for (const [position, status] of DEFAULT_PROJECT_STATUSES.entries()) {
      tx.insert(projectStatuses)
        .values({
          ...stamps,
          id: newId(),
          cupolaId,
          name: status.name,
          kind: status.kind,
          palette: status.palette,
          position,
          revision: 1,
        })
        .run();
    }
  });
  return cupolaId;
}
