import { and, asc, eq, inArray } from 'drizzle-orm';
import type {
  SetTaggingsInput,
  Tag,
  TagCreateInput,
  Taggings,
  TaggingsQuery,
  TagList,
  TagUpdateInput,
} from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { newId, scoped, softDelete, taggings, tagNameKey, tags, touch } from '@cupula/db';
import type { Tag as TagRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, isUniqueViolation, NotFoundError } from '../errors.ts';
import { assertBelowLimit } from '../registry.ts';
import { resolvePageAccess } from './page-access.ts';

const DUPLICATE_MESSAGE = 'Já existe uma tag com esse nome.';

function toTag(row: TagRow): Tag {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export interface TagsService {
  list(ctx: Ctx): TagList;
  create(ctx: Ctx, input: TagCreateInput): Tag;
  update(ctx: Ctx, id: string, input: TagUpdateInput): Tag;
  delete(ctx: Ctx, id: string): void;
  /** Ids das tags (vivas) de uma entidade. */
  listTaggings(ctx: Ctx, query: TaggingsQuery): Taggings;
  /** Substitui o conjunto de tags da entidade. Idempotente. */
  setTaggings(ctx: Ctx, input: SetTaggingsInput): Taggings;
}

export function createTagsService(core: Core): TagsService {
  const { db, registry } = core;

  function find(ctx: Ctx, id: string): TagRow {
    const row = db
      .select()
      .from(tags)
      .where(and(scoped(tags, ctx.userId), eq(tags.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Tag não encontrada.');
    }
    return row;
  }

  function assertNameFree(ctx: Ctx, nameKey: string, exceptId?: string): void {
    const clash = db
      .select({ id: tags.id })
      .from(tags)
      .where(and(scoped(tags, ctx.userId), eq(tags.nameKey, nameKey)))
      .get();
    if (clash !== undefined && clash.id !== exceptId) {
      throw new ConflictError(DUPLICATE_MESSAGE);
    }
  }

  function currentTagIds(ownerId: string, entityType: string, entityId: string): string[] {
    return db
      .select({ tagId: taggings.tagId })
      .from(taggings)
      .innerJoin(tags, and(eq(tags.id, taggings.tagId), scoped(tags, ownerId)))
      .where(
        and(
          scoped(taggings, ownerId),
          eq(taggings.entityType, entityType),
          eq(taggings.entityId, entityId),
        ),
      )
      .orderBy(asc(taggings.tagId))
      .all()
      .map((row) => row.tagId);
  }

  /**
   * Dono das linhas de marcação (fase 6, 4.5): na página é `pages.user_id`; na nota de cúpula
   * a leitura exige qualquer papel e a escrita `editor`/`owner` (o `viewer` recebe 403). Nas
   * demais entidades o vínculo continua na fase 1, escopado pelo próprio ator.
   */
  function taggingOwner(
    ctx: Ctx,
    entityType: string,
    entityId: string,
    minimum: 'read' | 'write',
  ): string {
    if (entityType === 'page') {
      return resolvePageAccess(db, ctx.userId, entityId, minimum).dataOwnerId;
    }
    registry.assertLinkable(db, ctx.userId, entityType, entityId);
    return ctx.userId;
  }

  /** O índice único é a garantia final; a conferência antes só dá a mensagem certa. */
  function guardDuplicate<T>(run: () => T): T {
    try {
      return run();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(DUPLICATE_MESSAGE);
      }
      throw error;
    }
  }

  return {
    list(ctx) {
      const rows = db
        .select()
        .from(tags)
        .where(scoped(tags, ctx.userId))
        .orderBy(asc(tags.nameKey))
        .limit(LIMITS.tags)
        .all();
      return { items: rows.map(toTag) };
    },

    create(ctx, input) {
      const id = newId();
      const now = ctx.now();
      const nameKey = tagNameKey(input.name);
      return guardDuplicate(() =>
        core.mutate(
          ctx,
          { action: 'create', entityType: 'tag', entityId: id, summary: 'Tag criada' },
          () => {
            assertNameFree(ctx, nameKey);
            assertBelowLimit(db, tags, ctx.userId, LIMITS.tags, 'Limite de tags atingido.');
            db.insert(tags)
              .values({
                id,
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                name: input.name,
                nameKey,
                color: input.color ?? null,
              })
              .run();
            return toTag(find(ctx, id));
          },
        ),
      );
    },

    update(ctx, id, input) {
      return guardDuplicate(() =>
        core.mutate(
          ctx,
          { action: 'update', entityType: 'tag', entityId: id, summary: 'Tag alterada' },
          () => {
            const row = find(ctx, id);
            const name = input.name ?? row.name;
            const nameKey = tagNameKey(name);
            assertNameFree(ctx, nameKey, id);
            db.update(tags)
              .set({
                name,
                nameKey,
                color: input.color === undefined ? row.color : input.color,
                ...touch(ctx.now()),
              })
              .where(and(scoped(tags, ctx.userId), eq(tags.id, id)))
              .run();
            return toTag(find(ctx, id));
          },
        ),
      );
    },

    delete(ctx, id) {
      core.mutate(
        ctx,
        { action: 'delete', entityType: 'tag', entityId: id, summary: 'Tag excluída' },
        () => {
          find(ctx, id);
          // As marcações ficam: somem das listas porque a tag sumiu e voltam se ela for restaurada.
          db.update(tags)
            .set(softDelete(ctx.now()))
            .where(and(scoped(tags, ctx.userId), eq(tags.id, id)))
            .run();
        },
      );
    },

    listTaggings(ctx, query) {
      const ownerId = taggingOwner(ctx, query.entityType, query.entityId, 'read');
      return {
        entityType: query.entityType,
        entityId: query.entityId,
        tagIds: currentTagIds(ownerId, query.entityType, query.entityId),
      };
    },

    setTaggings(ctx, input) {
      const { entityType, entityId } = input;
      const wanted = [...new Set(input.tagIds)].sort();

      return core.transaction(() => {
        const ownerId = taggingOwner(ctx, entityType, entityId, 'write');
        const snapshot = () => ({
          entityType,
          entityId,
          tagIds: currentTagIds(ownerId, entityType, entityId),
        });
        if (wanted.length > 0) {
          const found = db
            .select({ id: tags.id })
            .from(tags)
            .where(and(scoped(tags, ownerId), inArray(tags.id, wanted)))
            .all();
          if (found.length !== wanted.length) {
            throw new NotFoundError('Tag não encontrada.');
          }
        }

        const current = currentTagIds(ownerId, entityType, entityId);
        const toAdd = wanted.filter((id) => !current.includes(id));
        const toRemove = current.filter((id) => !wanted.includes(id));
        if (toAdd.length === 0 && toRemove.length === 0) {
          // Nada mudou: repetir a chamada não suja o histórico.
          return snapshot();
        }

        return core.mutate(
          ctx,
          {
            action: 'update',
            entityType: 'tagging',
            entityId,
            summary: 'Tags da entidade alteradas',
            snapshot,
          },
          () => {
            const now = ctx.now();
            if (toRemove.length > 0) {
              db.update(taggings)
                .set(softDelete(now))
                .where(
                  and(
                    scoped(taggings, ownerId),
                    eq(taggings.entityType, entityType),
                    eq(taggings.entityId, entityId),
                    inArray(taggings.tagId, toRemove),
                  ),
                )
                .run();
            }
            for (const tagId of toAdd) {
              db.insert(taggings)
                .values({
                  userId: ownerId,
                  createdAt: now,
                  updatedAt: now,
                  tagId,
                  entityType,
                  entityId,
                })
                .run();
            }
            return snapshot();
          },
        );
      });
    },
  };
}
