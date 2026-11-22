import { eq } from 'drizzle-orm';
import { newId } from './id.ts';
import type { CupulaDatabase, DatabaseHandle } from './open.ts';
import { travelChecklistTemplateItems, travelChecklistTemplates } from './schema/index.ts';

export const DEFAULT_TRAVEL_CHECKLISTS: readonly {
  readonly name: string;
  readonly items: readonly string[];
}[] = [
  { name: 'Mala', items: ['Documentos', 'Remédios', 'Carregadores', 'Roupas', 'Necessaire'] },
  {
    name: 'Antes de sair',
    items: ['Reservas conferidas', 'Check-in feito', 'Documentos à mão', 'Casa fechada'],
  },
];

export function insertDefaultTravelChecklistTemplates(
  db: CupulaDatabase,
  userId: string,
  now: number,
): string[] {
  const existing = db
    .select({ id: travelChecklistTemplates.id })
    .from(travelChecklistTemplates)
    .where(eq(travelChecklistTemplates.userId, userId))
    .get();
  if (existing !== undefined) {
    return [];
  }
  const ids: string[] = [];
  for (const [position, template] of DEFAULT_TRAVEL_CHECKLISTS.entries()) {
    const id = newId();
    ids.push(id);
    db.insert(travelChecklistTemplates)
      .values({
        id,
        userId,
        createdAt: now,
        updatedAt: now,
        name: template.name,
        position,
        revision: 1,
      })
      .run();
    for (const [itemPosition, title] of template.items.entries()) {
      db.insert(travelChecklistTemplateItems)
        .values({
          id: newId(),
          userId,
          createdAt: now,
          updatedAt: now,
          templateId: id,
          title,
          position: itemPosition,
          revision: 1,
        })
        .run();
    }
  }
  return ids;
}

export function ensureTravelChecklistTemplates(
  handle: DatabaseHandle,
  options: { userId: string; now: number },
): string[] {
  return handle.db.transaction((tx) =>
    insertDefaultTravelChecklistTemplates(tx, options.userId, options.now),
  );
}
