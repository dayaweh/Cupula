import { eq } from 'drizzle-orm';
import { newId } from './id.ts';
import type { DatabaseHandle } from './open.ts';
import { personNameKey } from './person-keys.ts';
import { circles } from './schema/index.ts';
import type { Palette } from './schema/index.ts';

export const DEFAULT_CIRCLES: readonly {
  readonly name: string;
  readonly palette: Palette;
}[] = [
  { name: 'Família', palette: 'magenta' },
  { name: 'Amigos', palette: 'teal' },
  { name: 'Trabalho', palette: 'blue' },
  { name: 'Conhecidos', palette: 'amber' },
];

export function ensureDefaultCircles(
  handle: DatabaseHandle,
  options: { userId: string; now: number },
): string[] {
  const { userId, now } = options;
  const existing = handle.db
    .select({ id: circles.id })
    .from(circles)
    .where(eq(circles.userId, userId))
    .get();
  if (existing !== undefined) {
    return [];
  }

  const ids: string[] = [];
  handle.db.transaction((tx) => {
    for (const [position, circle] of DEFAULT_CIRCLES.entries()) {
      const id = newId();
      ids.push(id);
      tx.insert(circles)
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
  });
  return ids;
}
