import { and, asc, eq, or } from 'drizzle-orm';
import type { Link, LinkCreateInput, LinkList, LinkListQuery, LinkRead } from '@cupula/contracts';
import { links, newId, scoped, softDelete, tagNameKey } from '@cupula/db';
import type { Link as LinkRow } from '@cupula/db';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, isUniqueViolation, NotFoundError, ValidationError } from '../errors.ts';

const DUPLICATE_MESSAGE = 'Esse vínculo já existe.';

/**
 * Chave normalizada do título de uma página em `[[ ]]`, a mesma de `tags.name_key`
 * (contrato da fase 1, seção 2.5): sem acento, sem diferença de caixa. Quem grava vínculo
 * pendente usa esta função para que `target_title_key` case com `pages.title_key`.
 */
export function linkTitleKey(title: string): string {
  return tagNameKey(title);
}

function toLink(row: LinkRow): LinkRead {
  return {
    id: row.id,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    targetType: row.targetType,
    // Nulo em referência `[[ ]]` ainda não resolvida.
    targetId: row.targetId,
    targetTitleKey: row.targetTitleKey,
    relation: row.relation,
    meta: row.metaJson,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export interface LinksService {
  /** Vínculos em que a entidade é origem ou destino. */
  list(ctx: Ctx, query: LinkListQuery): LinkList;
  create(ctx: Ctx, input: LinkCreateInput): Link;
  delete(ctx: Ctx, id: string): void;
}

export function createLinksService(core: Core): LinksService {
  const { db, registry } = core;

  function find(ctx: Ctx, id: string): LinkRow {
    const row = db
      .select()
      .from(links)
      .where(and(scoped(links, ctx.userId), eq(links.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Vínculo não encontrado.');
    }
    return row;
  }

  return {
    list(ctx, query) {
      // Tipo desconhecido é erro de validação, não lista vazia.
      registry.get(query.entityType);
      const rows = db
        .select()
        .from(links)
        .where(
          and(
            scoped(links, ctx.userId),
            or(
              // Como origem, a entidade enxerga também as referências pendentes que escreveu.
              and(eq(links.sourceType, query.entityType), eq(links.sourceId, query.entityId)),
              // Como destino, só vínculos resolvidos: `NULL` nunca casa com um id, então a
              // pendência fica de fora (seção 4.7).
              and(eq(links.targetType, query.entityType), eq(links.targetId, query.entityId)),
            ),
            afterKeyCursor(links.createdAt, links.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(links.createdAt), asc(links.id))
        .limit(query.limit + 1)
        .all();
      return toKeyPage(rows, query.limit, (row) => row.createdAt, toLink);
    },

    create(ctx, input) {
      if (input.sourceType === input.targetType && input.sourceId === input.targetId) {
        throw new ValidationError('Um registro não pode ser vinculado a ele mesmo.');
      }
      const id = newId();
      const now = ctx.now();
      try {
        return core.mutate(
          ctx,
          { action: 'create', entityType: 'link', entityId: id, summary: 'Vínculo criado' },
          () => {
            registry.assertLinkable(db, ctx.userId, input.sourceType, input.sourceId);
            registry.assertLinkable(db, ctx.userId, input.targetType, input.targetId);
            const clash = db
              .select({ id: links.id })
              .from(links)
              .where(
                and(
                  scoped(links, ctx.userId),
                  eq(links.sourceType, input.sourceType),
                  eq(links.sourceId, input.sourceId),
                  eq(links.targetType, input.targetType),
                  eq(links.targetId, input.targetId),
                  eq(links.relation, input.relation),
                ),
              )
              .get();
            if (clash !== undefined) {
              throw new ConflictError(DUPLICATE_MESSAGE);
            }
            db.insert(links)
              .values({
                id,
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                sourceType: input.sourceType,
                sourceId: input.sourceId,
                targetType: input.targetType,
                // O vínculo criado por aqui sempre tem alvo resolvido: a pendência só nasce
                // da reconciliação de `[[ ]]` no serviço de páginas (seção 2.5).
                targetId: input.targetId,
                relation: input.relation,
                metaJson: input.meta ?? null,
              })
              .run();
            return toLink(find(ctx, id));
          },
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictError(DUPLICATE_MESSAGE);
        }
        throw error;
      }
    },

    delete(ctx, id) {
      core.mutate(
        ctx,
        { action: 'delete', entityType: 'link', entityId: id, summary: 'Vínculo excluído' },
        () => {
          // Vale também para a pendência: apagar a nota que menciona leva o vínculo junto.
          find(ctx, id);
          db.update(links)
            .set(softDelete(ctx.now()))
            .where(and(scoped(links, ctx.userId), eq(links.id, id)))
            .run();
        },
      );
    },
  };
}
