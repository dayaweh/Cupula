import type { SearchQuery, SearchResult } from '@cupula/contracts';
import { searchIndex } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';

export interface SearchService {
  query(ctx: Ctx, input: SearchQuery): SearchResult;
  /** Reconstrói o índice do usuário a partir das tabelas (depois de importar, por exemplo). */
  reindex(ctx: Ctx): { indexed: number };
}

/** Reindexa todas as entidades pesquisáveis de um usuário. Roda dentro de uma transação. */
export function reindexUser(core: Core, userId: string): number {
  // Começa do zero: documento de entidade que não existe mais também sai.
  searchIndex.clearUser(core.handle, userId);
  let indexed = 0;
  for (const type of core.registry.searchableTypes()) {
    const definition = core.registry.get(type);
    for (const row of core.registry.liveRows(core.db, definition, userId)) {
      if (typeof row.id === 'string') {
        core.syncSearch(userId, type, row.id, row);
        indexed += 1;
      }
    }
  }
  return indexed;
}

export function createSearchService(core: Core): SearchService {
  return {
    query(ctx, input) {
      // Tipo desconhecido é erro de validação, e não um filtro que nunca casa.
      input.entityTypes?.forEach((type) => core.registry.get(type));
      const hits = searchIndex.query(core.handle, {
        userId: ctx.userId,
        q: input.q,
        limit: input.limit,
        ...(input.entityTypes === undefined ? {} : { entityTypes: input.entityTypes }),
      });
      return {
        items: hits.map((hit) => ({
          entityType: hit.entityType,
          entityId: hit.entityId,
          title: hit.title,
          snippet: hit.snippet,
        })),
      };
    },

    reindex(ctx) {
      return core.transaction(() => ({ indexed: reindexUser(core, ctx.userId) }));
    },
  };
}
