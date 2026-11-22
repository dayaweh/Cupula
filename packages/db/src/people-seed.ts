import { newId } from './id.ts';
import type { CupulaDatabase, DatabaseHandle } from './open.ts';
import { personNameKey } from './person-keys.ts';
import { circles } from './schema/index.ts';
import type { Palette } from './schema/index.ts';
import { scoped } from './scope.ts';

export const DEFAULT_CIRCLES: readonly {
  readonly name: string;
  readonly palette: Palette;
}[] = [
  { name: 'Família', palette: 'magenta' },
  { name: 'Amigos', palette: 'teal' },
  { name: 'Trabalho', palette: 'blue' },
  { name: 'Conhecidos', palette: 'amber' },
];

export function insertDefaultCircles(db: CupulaDatabase, userId: string, now: number): string[] {
  const existing = db.select({ id: circles.id }).from(circles).where(scoped(circles, userId)).get();
  if (existing !== undefined) {
    return [];
  }
  const ids: string[] = [];
  for (const [position, circle] of DEFAULT_CIRCLES.entries()) {
    const id = newId();
    ids.push(id);
    db.insert(circles)
      .values({
        id,
        userId,
        createdAt: now,
        updatedAt: now,
        name: circle.name,
        nameKey: personNameKey(circle.name),
        palette: circle.palette,
        position,
        revision: 1,
      })
      .run();
  }
  return ids;
}

export function ensureDefaultCircles(
  handle: DatabaseHandle,
  options: { userId: string; now: number },
): string[] {
  return handle.db.transaction((tx) => insertDefaultCircles(tx, options.userId, options.now));
}
