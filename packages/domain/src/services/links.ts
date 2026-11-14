import { and, asc, eq, isNotNull, or } from 'drizzle-orm';
import type { Link, LinkCreateInput, LinkList, LinkListQuery } from '@cupula/contracts';
import { links, newId, scoped, softDelete } from '@cupula/db';
import type { Link as LinkRow } from '@cupula/db';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, isUniqueViolation, NotFoundError, ValidationError } from '../errors.ts';

const DUPLICATE_MESSAGE = 'Esse vínculo já existe.';

/**
 * Linha de vínculo com destino resolvido. A coluna `target_id` do esquema aceita nulo desde
 * a migração 0004 (`[[ ]]` pendente); o suporte completo a essas linhas — listá-las como
 * origem e resolver `target_title_key` — é da tarefa A4. Até lá, só linhas resolvidas
 * circulam por este serviço, como antes.
 */
type ResolvedLinkRow = LinkRow & { targetId: string };

function resolveTarget(row: LinkRow): ResolvedLinkRow {
  if (row.targetId === null) {
    throw new NotFoundError('Vínculo não encontrado.');
  }
  return { ...row, targetId: row.targetId };
}

function toLink(row: ResolvedLinkRow): Link {
  return {
    id: row.id,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    targetType: row.targetType,
    targetId: row.targetId,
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

  function find(ctx: Ctx, id: string): ResolvedLinkRow {
    const row = db
      .select()
      .from(links)
      .where(and(scoped(links, ctx.userId), eq(links.id, id), isNotNull(links.targetId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Vínculo não encontrado.');
    }
    return resolveTarget(row);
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
            // Pendentes (sem alvo) ficam de fora até a A4.
            isNotNull(links.targetId),
            or(
              and(eq(links.sourceType, query.entityType), eq(links.sourceId, query.entityId)),
              and(eq(links.targetType, query.entityType), eq(links.targetId, query.entityId)),
            ),
            afterKeyCursor(links.createdAt, links.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(links.createdAt), asc(links.id))
        .limit(query.limit + 1)
        .all();
      return toKeyPage(
        rows,
        query.limit,
        (row) => row.createdAt,
        (row) => toLink(resolveTarget(row)),
      );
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
