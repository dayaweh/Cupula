import { and, eq, isNull } from 'drizzle-orm';
import { NOTE_LIMITS } from '@cupula/contracts';
import {
  files,
  lifeAreas,
  links,
  noteDbRows,
  noteTemplates,
  notifications,
  pageContents,
  pageVersions,
  pages,
  reminders,
  tags,
} from '@cupula/db';
import type { CupulaDatabase, JsonObject } from '@cupula/db';
import { EntityRegistry } from './registry.ts';
import type { EntityDefinition, SearchDoc } from './registry.ts';
import { lifeAreaOrderUndo } from './services/life-areas.ts';

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Documento de busca da página (contrato da fase 1, seções 2.13 e 3.4): título mais o texto
 * plano derivado do documento, que mora em `page_contents`. Por isso o `searchDoc` recebe o
 * banco: a linha de `pages` sozinha não tem o corpo da nota.
 */
function pageSearchDoc(row: JsonObject, db: CupulaDatabase): SearchDoc | null {
  const pageId = row.id;
  const userId = row.userId;
  if (typeof pageId !== 'string' || typeof userId !== 'string') {
    return null;
  }
  // A leitura também é escopada por dono (SEG-1-08): `page_id` sozinho depende de o id ser
  // único no banco inteiro. Numa base mesclada, o filtro impede indexar conteúdo alheio.
  const content = db
    .select({ body: pageContents.contentText })
    .from(pageContents)
    .where(
      and(
        eq(pageContents.userId, userId),
        eq(pageContents.pageId, pageId),
        isNull(pageContents.deletedAt),
      ),
    )
    .get();
  return {
    title: text(row.title),
    body: (content?.body ?? '').slice(0, NOTE_LIMITS.indexedTextLength),
  };
}

/** Metadados da página. O conteúdo não entra no retrato do `activity_log` (seção 2.1). */
export const pageEntity: EntityDefinition = {
  type: 'page',
  table: pages,
  linkable: true,
  undoable: true,
  searchDoc: pageSearchDoc,
};

/** Modelo próprio do usuário. Os sete embutidos vivem em código e não são entidade. */
export const noteTemplateEntity: EntityDefinition = {
  type: 'note_template',
  table: noteTemplates,
  linkable: false,
  undoable: true,
  // O documento do modelo não entra no histórico (SEG-1-01).
  contentColumns: ['contentJson'],
};

/**
 * Retrato de conteúdo de uma página. Nasce sem desfazer nesta fase: o caminho de volta é a
 * própria versão, e o registro existe para que `entity_type` desconhecido continue sendo erro.
 */
export const pageVersionEntity: EntityDefinition = {
  type: 'page_version',
  table: pageVersions,
  linkable: false,
  undoable: false,
};

/** Linha de bloco `databaseBlock`; também sem desfazer nesta fase (seção 3.4). */
export const noteDbRowEntity: EntityDefinition = {
  type: 'note_db_row',
  table: noteDbRows,
  linkable: false,
  undoable: false,
};

/**
 * Entidades da fase 0 e os tipos da fase 1 que já nascem registrados. Módulos novos usam
 * `registry.get(type)` em vez de registrar de novo: o tipo repetido é erro na construção.
 */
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
    searchDoc: (row) => ({
      title: text(row.originalName),
      // O FTS recebe o mesmo teto das outras entidades (contrato 2.1, 2.13 e 6.4; REV-1-05).
      body: text(row.extractedText).slice(0, NOTE_LIMITS.indexedTextLength),
    }),
    // O texto extraído do arquivo não entra no histórico (SEG-1-01).
    contentColumns: ['extractedText'],
  });
  registry.register({
    type: 'notification',
    table: notifications,
    linkable: false,
    undoable: false,
  });
  registry.register(pageEntity);
  registry.register(noteTemplateEntity);
  registry.register(pageVersionEntity);
  registry.register(noteDbRowEntity);
  registry.registerUndoHandler(lifeAreaOrderUndo);
  return registry;
}
