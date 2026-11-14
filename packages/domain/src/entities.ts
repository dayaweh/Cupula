import { files, lifeAreas, links, notifications, reminders, tags } from '@cupula/db';
import { EntityRegistry } from './registry.ts';
import { lifeAreaOrderUndo } from './services/life-areas.ts';

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Entidades da fase 0. Módulos novos registram as suas aqui para ganhar vínculos, tags, busca e desfazer. */
export function createRegistry(): EntityRegistry {
  const registry = new EntityRegistry();
  registry.register({ type: 'tag', table: tags, linkable: true, undoable: true });
  registry.register({ type: 'life_area', table: lifeAreas, linkable: true, undoable: true });
  registry.register({
    type: 'reminder',
    table: reminders,
    linkable: true,
    undoable: true,
    searchDoc: (row) => ({ title: text(row.title), body: '' }),
  });
  registry.register({ type: 'link', table: links, linkable: false, undoable: true });
  registry.register({
    type: 'file',
    table: files,
    linkable: true,
    undoable: true,
    searchDoc: (row) => ({ title: text(row.originalName), body: text(row.extractedText) }),
  });
  registry.register({
    type: 'notification',
    table: notifications,
    linkable: false,
    undoable: false,
  });
  registry.registerUndoHandler(lifeAreaOrderUndo);
  return registry;
}
