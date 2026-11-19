import { and, asc, eq, isNull, or } from 'drizzle-orm';
import type { Link, LinkCreateInput, LinkList, LinkListQuery, LinkRead } from '@cupula/contracts';
import { links, newId, scoped, softDelete, tagNameKey } from '@cupula/db';
import type { Link as LinkRow } from '@cupula/db';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, isUniqueViolation, NotFoundError, ValidationError } from '../errors.ts';
import { resolveLivePageAccess, type PageAccessMinimum } from './page-access.ts';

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

  /**
   * Autoriza uma ponta do vínculo e devolve o dono dos dados que a representa (4.5). Página
   * passa pelo `resolveLivePageAccess` — `viewer` lê, `editor`/`owner` escrevem e não-membro
   * recebe 404; as demais entidades continuam escopadas pelo ator.
   */
  function endOwner(ctx: Ctx, type: string, id: string, minimum: PageAccessMinimum): string {
    if (type === 'page') {
      return resolveLivePageAccess(db, ctx.userId, id, minimum).dataOwnerId;
    }
    registry.assertLinkable(db, ctx.userId, type, id);
    return ctx.userId;
  }

  /** A linha pertence ao dono dos dados da ponta que é página; sem página, pertence ao ator. */
  function linkOwner(ctx: Ctx, input: LinkCreateInput, minimum: PageAccessMinimum): string {
    const source = endOwner(ctx, input.sourceType, input.sourceId, minimum);
    const target = endOwner(ctx, input.targetType, input.targetId, minimum);
    return input.sourceType === 'page' ? source : input.targetType === 'page' ? target : ctx.userId;
  }

  /** Vínculo vivo por id, de qualquer dono: a autorização vem das pontas (4.5). */
  function liveRow(id: string): LinkRow | undefined {
    return db
      .select()
      .from(links)
      .where(and(isNull(links.deletedAt), eq(links.id, id)))
      .get();
  }

  /** Autoriza a linha existente pela ponta de página, como o `create` faz. */
  function authorizeRow(ctx: Ctx, row: LinkRow, minimum: PageAccessMinimum): void {
    if (row.sourceType === 'page') {
      resolveLivePageAccess(db, ctx.userId, row.sourceId, minimum);
      return;
    }
    if (row.targetType === 'page' && row.targetId !== null) {
      resolveLivePageAccess(db, ctx.userId, row.targetId, minimum);
      return;
    }
    if (row.userId !== ctx.userId) {
      throw new NotFoundError('Vínculo não encontrado.');
    }
  }

  function requireRow(ctx: Ctx, id: string, minimum: PageAccessMinimum): LinkRow {
    const row = liveRow(id);
    if (row === undefined) {
      throw new NotFoundError('Vínculo não encontrado.');
    }
    authorizeRow(ctx, row, minimum);
    return row;
  }

  function ownedRow(ownerId: string, id: string): LinkRow {
    const row = db
      .select()
      .from(links)
      .where(and(eq(links.userId, ownerId), eq(links.id, id)))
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
      const ownerId =
        query.entityType === 'page'
          ? resolveLivePageAccess(db, ctx.userId, query.entityId, 'read').dataOwnerId
          : ctx.userId;
      const rows = db
        .select()
        .from(links)
        .where(
          and(
            scoped(links, ownerId),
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
            const ownerId = linkOwner(ctx, input, 'write');
            const clash = db
              .select({ id: links.id })
              .from(links)
              .where(
                and(
                  scoped(links, ownerId),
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
                userId: ownerId,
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
            return toLink(ownedRow(ownerId, id));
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
          const row = requireRow(ctx, id, 'write');
          db.update(links)
            .set(softDelete(ctx.now()))
            .where(and(eq(links.userId, row.userId), eq(links.id, id)))
            .run();
        },
      );
    },
  };
}
