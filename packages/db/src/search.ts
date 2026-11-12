import type { DatabaseHandle } from './open.ts';

export interface SearchDocument {
  userId: string;
  entityType: string;
  entityId: string;
  title: string;
  body: string;
}

export interface SearchRef {
  userId: string;
  entityType: string;
  entityId: string;
}

export interface SearchQuery {
  userId: string;
  q: string;
  limit: number;
  entityTypes?: readonly string[];
}

export interface SearchHit {
  entityType: string;
  entityId: string;
  title: string;
  snippet: string;
  /** bm25 do FTS5: quanto menor, mais relevante. */
  rank: number;
}

const MAX_TERMS = 16;
const MAX_LIMIT = 100;
const SNIPPET_TOKENS = 16;
// Peso por coluna, na ordem da tabela; as três não indexadas são ignoradas pelo bm25.
const TITLE_WEIGHT = 5;
const BODY_WEIGHT = 1;

/**
 * Converte o texto digitado em uma expressão FTS5 segura: cada termo vira uma frase
 * entre aspas com prefixo (`"termo"*`), e aspas internas são duplicadas. Dentro de aspas,
 * operadores (`AND`, `NEAR(`, `:`, `*`, parênteses) viram texto comum, então a entrada
 * não consegue mudar a estrutura da consulta. Devolve `null` quando não sobra termo.
 */
export function buildMatchExpression(input: string): string | null {
  const terms = input
    .replaceAll('\u0000', ' ')
    .split(/\s+/u)
    // Termo sem letra nem número não gera token no `unicode61` e só atrapalharia a consulta.
    .filter((term) => /[\p{L}\p{N}]/u.test(term))
    .slice(0, MAX_TERMS)
    .map((term) => `"${term.replaceAll('"', '""')}"*`);
  return terms.length > 0 ? terms.join(' ') : null;
}

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) {
    return 1;
  }
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(limit)));
}

function toHit(row: unknown): SearchHit {
  if (typeof row !== 'object' || row === null) {
    throw new Error('Linha inesperada no índice de busca');
  }
  const read = (column: string): unknown => Reflect.get(row, column);
  const text = (column: string): string => {
    const value = read(column);
    return typeof value === 'string' ? value : '';
  };
  const rank = read('score');
  return {
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    title: text('title'),
    snippet: text('snippet'),
    rank: typeof rank === 'number' ? rank : 0,
  };
}

function remove(handle: DatabaseHandle, ref: SearchRef): void {
  handle.sqlite
    .prepare('DELETE FROM search_fts WHERE user_id = ? AND entity_type = ? AND entity_id = ?')
    .run(ref.userId, ref.entityType, ref.entityId);
}

function upsert(handle: DatabaseHandle, doc: SearchDocument): void {
  // FTS5 não tem chave única: troca-se o documento apagando e inserindo na mesma transação.
  const replace = handle.sqlite.transaction(() => {
    remove(handle, doc);
    handle.sqlite
      .prepare(
        'INSERT INTO search_fts (entity_type, entity_id, user_id, title, body) VALUES (?, ?, ?, ?, ?)',
      )
      .run(doc.entityType, doc.entityId, doc.userId, doc.title, doc.body);
  });
  replace();
}

function query(handle: DatabaseHandle, input: SearchQuery): SearchHit[] {
  const match = buildMatchExpression(input.q);
  if (match === null) {
    return [];
  }

  const entityTypes = input.entityTypes ?? [];
  // Só a quantidade de marcadores `?` depende da entrada; os valores vão como parâmetros.
  const typeFilter =
    entityTypes.length > 0 ? `AND entity_type IN (${entityTypes.map(() => '?').join(', ')})` : '';

  const rows = handle.sqlite
    .prepare(
      `SELECT entity_type, entity_id, title,
              snippet(search_fts, -1, '', '', '…', ${SNIPPET_TOKENS}) AS snippet,
              bm25(search_fts, 0, 0, 0, ${TITLE_WEIGHT}, ${BODY_WEIGHT}) AS score
         FROM search_fts
        WHERE search_fts MATCH ? AND user_id = ? ${typeFilter}
        ORDER BY score
        LIMIT ?`,
    )
    .all(match, input.userId, ...entityTypes, clampLimit(input.limit));
  return rows.map(toHit);
}

export const searchIndex = { upsert, remove, query };
