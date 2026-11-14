import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { coreColumns } from './columns.ts';

const { id, ...timestamps } = coreColumns();

/**
 * Mapa entidade → `rowid` do documento em `search_fts`. Colunas comuns de uma tabela FTS5
 * não têm índice: sem este mapa, trocar ou remover um documento varre o índice inteiro.
 * É estado derivado (refeito a partir das entidades), por isso fica fora da exportação e
 * não tem chave estrangeira para `users`: o índice de busca também não tem e precisa
 * aceitar documentos durante a reconstrução.
 */
export const searchDocs = sqliteTable(
  'search_docs',
  {
    id,
    userId: text('user_id').notNull(),
    ...timestamps,
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    ftsRowid: integer('fts_rowid').notNull(),
  },
  (t) => [
    // Linhas deste mapa são apagadas de vez, nunca logicamente: o índice não é parcial.
    uniqueIndex('search_docs_entity_uq').on(t.userId, t.entityType, t.entityId),
  ],
);

export type SearchDocRow = typeof searchDocs.$inferSelect;
