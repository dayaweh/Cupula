import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  TravelChecklist,
  TravelChecklistCreateInput,
  TravelChecklistItem,
  TravelChecklistItemCreateInput,
  TravelChecklistItemUpdateInput,
  TravelChecklistList,
  TravelChecklistTemplate,
  TravelChecklistTemplateCreateInput,
  TravelChecklistTemplateList,
  TravelChecklistTemplateUpdateInput,
  TravelChecklistUpdateInput,
} from '@cupula/contracts';
import {
  newId,
  pages,
  softDelete,
  travelChecklistItems,
  travelChecklists,
  travelChecklistTemplateItems,
  travelChecklistTemplates,
  touch,
} from '@cupula/db';
import type {
  TravelChecklist as TravelChecklistRow,
  TravelChecklistItem as TravelChecklistItemRow,
  TravelChecklistTemplate as TravelChecklistTemplateRow,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { travelChecklistApplySnapshot } from '../entities.ts';
import { loadTripForEdit, requireTrip } from '../travel/access.ts';
import { createTasksService } from './tasks.ts';

const MISSING_CHECKLIST_MESSAGE = 'Checklist não encontrada.';
const MISSING_ITEM_MESSAGE = 'Item da checklist não encontrado.';
const MISSING_TEMPLATE_MESSAGE = 'Modelo não encontrado.';
const CONFLICT_MESSAGE = 'Mudou em outra aba. Recarregue antes de salvar.';
const NAME_MESSAGE = 'Nome da checklist inválido.';
const ITEM_TITLE_MESSAGE = 'Título do item inválido.';
const DUPLICATE_ITEM_MESSAGE = 'Item repetido no modelo.';
const TOO_MANY_CHECKLISTS_MESSAGE = `Uma viagem tem no máximo ${String(LIMITS.travelChecklistsPerTrip)} checklists.`;
const TOO_MANY_ITEMS_MESSAGE = `Uma checklist tem no máximo ${String(LIMITS.travelChecklistItems)} itens.`;
const TOO_MANY_TEMPLATES_MESSAGE = `Você já tem ${String(LIMITS.travelChecklistTemplates)} modelos.`;
const TOO_MANY_TEMPLATE_ITEMS_MESSAGE = `Um modelo tem no máximo ${String(LIMITS.travelTemplateItems)} itens.`;
const ALREADY_TASK_MESSAGE = 'O item já virou tarefa.';

const DEFAULT_TEMPLATES = [
  {
    name: 'Mala',
    items: ['Documentos', 'Remédios', 'Carregadores', 'Roupas', 'Necessaire'],
  },
  {
    name: 'Antes de sair',
    items: ['Reservas conferidas', 'Check-in feito', 'Documentos à mão', 'Casa fechada'],
  },
] as const;

const CHECKLIST_APPLY_TYPE = 'travel_checklist_apply';
const TEMPLATE_TYPE = 'travel_checklist_template';

export interface TravelChecklistsService {
  templates(ctx: Ctx): TravelChecklistTemplateList;
  createTemplate(ctx: Ctx, input: TravelChecklistTemplateCreateInput): TravelChecklistTemplate;
  updateTemplate(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    patch: Omit<TravelChecklistTemplateUpdateInput, 'baseRevision'>,
  ): TravelChecklistTemplate;
  removeTemplate(ctx: Ctx, id: string): void;
  list(ctx: Ctx, tripId: string): TravelChecklistList;
  applyTemplate(ctx: Ctx, tripId: string, templateId: string): TravelChecklist;
  create(ctx: Ctx, tripId: string, input: TravelChecklistCreateInput): TravelChecklist;
  update(
    ctx: Ctx,
    tripId: string,
    id: string,
    baseRevision: number,
    patch: Omit<TravelChecklistUpdateInput, 'baseRevision'>,
  ): TravelChecklist;
  remove(ctx: Ctx, tripId: string, id: string): void;
  addItem(
    ctx: Ctx,
    tripId: string,
    checklistId: string,
    input: TravelChecklistItemCreateInput,
  ): TravelChecklistItem;
  updateItem(
    ctx: Ctx,
    tripId: string,
    checklistId: string,
    itemId: string,
    baseRevision: number,
    patch: Omit<TravelChecklistItemUpdateInput, 'baseRevision'>,
  ): TravelChecklistItem;
  removeItem(ctx: Ctx, tripId: string, checklistId: string, itemId: string): void;
  setChecked(
    ctx: Ctx,
    tripId: string,
    checklistId: string,
    itemId: string,
    checked: boolean,
  ): TravelChecklistItem;
  toTask(
    ctx: Ctx,
    tripId: string,
    checklistId: string,
    itemId: string,
  ): { readonly taskId: string };
}

function requiredText(value: string, max: number, message: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max || /\p{Cc}/u.test(trimmed)) {
    throw new ValidationError(message);
  }
  return trimmed;
}

function templateTitle(value: string): string {
  return requiredText(value, LIMITS.travelChecklistItemTitle, ITEM_TITLE_MESSAGE);
}

function validateTemplateItems(items: readonly { readonly title: string }[]): string[] {
  if (items.length > LIMITS.travelTemplateItems) {
    throw new ConflictError(TOO_MANY_TEMPLATE_ITEMS_MESSAGE);
  }
  const titles = items.map((item) => templateTitle(item.title));
  const normalized = titles.map((title) => title.toLocaleLowerCase('pt-BR'));
  if (new Set(normalized).size !== normalized.length) {
    throw new ValidationError(DUPLICATE_ITEM_MESSAGE);
  }
  return titles;
}

function toItem(row: TravelChecklistItemRow): TravelChecklistItem {
  return {
    id: row.id,
    title: row.title,
    checked: row.checked,
    position: row.position,
    taskId: row.taskId,
    revision: row.revision,
  };
}

function toChecklist(
  row: TravelChecklistRow,
  items: readonly TravelChecklistItemRow[],
): TravelChecklist {
  return {
    id: row.id,
    tripId: row.tripId,
    name: row.name,
    templateId: row.templateId,
    position: row.position,
    checkedCount: row.checkedCount,
    itemCount: row.itemCount,
    items: items.map(toItem),
    revision: row.revision,
  };
}

function toTemplate(
  row: TravelChecklistTemplateRow,
  items: readonly { readonly id: string; readonly title: string; readonly position: number }[],
): TravelChecklistTemplate {
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    items: items.map((item) => ({ id: item.id, title: item.title, position: item.position })),
    revision: row.revision,
  };
}

export function createTravelChecklistsService(core: Core): TravelChecklistsService {
  const { db } = core;
  const tasks = createTasksService(core);

  function ensureTemplates(userId: string): void {
    const any = db
      .select({ id: travelChecklistTemplates.id })
      .from(travelChecklistTemplates)
      .where(eq(travelChecklistTemplates.userId, userId))
      .limit(1)
      .get();
    if (any !== undefined) {
      return;
    }
    const now = core.now();
    DEFAULT_TEMPLATES.forEach((template, position) => {
      const templateId = newId();
      db.insert(travelChecklistTemplates)
        .values({
          id: templateId,
          userId,
          createdAt: now,
          updatedAt: now,
          name: template.name,
          position,
          revision: 1,
        })
        .run();
      template.items.forEach((title, itemPosition) => {
        db.insert(travelChecklistTemplateItems)
          .values({
            id: newId(),
            userId,
            createdAt: now,
            updatedAt: now,
            templateId,
            title,
            position: itemPosition,
            revision: 1,
          })
          .run();
      });
    });
  }

  function ownTemplate(ctx: Ctx, id: string): TravelChecklistTemplateRow {
    const row = db
      .select()
      .from(travelChecklistTemplates)
      .where(
        and(
          eq(travelChecklistTemplates.id, id),
          eq(travelChecklistTemplates.userId, ctx.userId),
          isNull(travelChecklistTemplates.deletedAt),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_TEMPLATE_MESSAGE);
    }
    return row;
  }

  function templateById(ctx: Ctx, id: string): TravelChecklistTemplate {
    const row = ownTemplate(ctx, id);
    const items = db
      .select()
      .from(travelChecklistTemplateItems)
      .where(
        and(
          eq(travelChecklistTemplateItems.templateId, id),
          isNull(travelChecklistTemplateItems.deletedAt),
        ),
      )
      .orderBy(asc(travelChecklistTemplateItems.position), asc(travelChecklistTemplateItems.id))
      .all();
    return toTemplate(row, items);
  }

  function liveChecklist(tripId: string, id: string): TravelChecklistRow {
    const row = db
      .select()
      .from(travelChecklists)
      .where(
        and(
          eq(travelChecklists.id, id),
          eq(travelChecklists.tripId, tripId),
          isNull(travelChecklists.deletedAt),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_CHECKLIST_MESSAGE);
    }
    return row;
  }

  function liveItem(checklistId: string, id: string): TravelChecklistItemRow {
    const row = db
      .select()
      .from(travelChecklistItems)
      .where(
        and(
          eq(travelChecklistItems.id, id),
          eq(travelChecklistItems.checklistId, checklistId),
          isNull(travelChecklistItems.deletedAt),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_ITEM_MESSAGE);
    }
    return row;
  }

  function itemsOf(checklistId: string): TravelChecklistItemRow[] {
    return db
      .select()
      .from(travelChecklistItems)
      .where(
        and(
          eq(travelChecklistItems.checklistId, checklistId),
          isNull(travelChecklistItems.deletedAt),
        ),
      )
      .orderBy(asc(travelChecklistItems.position), asc(travelChecklistItems.id))
      .all();
  }

  function recompute(checklistId: string): void {
    const items = itemsOf(checklistId);
    db.update(travelChecklists)
      .set({
        checkedCount: items.filter((item) => item.checked).length,
        itemCount: items.length,
      })
      .where(eq(travelChecklists.id, checklistId))
      .run();
  }

  function checklistSnapshot(checklistId: string) {
    return () => travelChecklistApplySnapshot(db, '', checklistId);
  }

  function checklistById(tripId: string, id: string): TravelChecklist {
    return toChecklist(liveChecklist(tripId, id), itemsOf(id));
  }

  function insertChecklist(
    ctx: Ctx,
    checklistId: string,
    tripId: string,
    name: string,
    templateId: string | null,
    titles: readonly string[],
    position: number,
  ): void {
    const now = ctx.now();
    db.insert(travelChecklists)
      .values({
        id: checklistId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        tripId,
        templateId,
        name,
        position,
        checkedCount: 0,
        itemCount: titles.length,
        revision: 1,
      })
      .run();
    titles.forEach((title, itemPosition) => {
      db.insert(travelChecklistItems)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          checklistId,
          title,
          checked: false,
          position: itemPosition,
          revision: 1,
        })
        .run();
    });
  }

  function assertChecklistRevision(row: TravelChecklistRow, baseRevision: number): void {
    if (row.revision !== baseRevision) {
      throw new ConflictError(CONFLICT_MESSAGE, {
        currentRevision: row.revision,
        updatedAt: row.updatedAt,
      });
    }
  }

  function assertItemRevision(row: TravelChecklistItemRow, baseRevision: number): void {
    if (row.revision !== baseRevision) {
      throw new ConflictError(CONFLICT_MESSAGE, {
        currentRevision: row.revision,
        updatedAt: row.updatedAt,
      });
    }
  }

  return {
    templates(ctx) {
      ensureTemplates(ctx.userId);
      const rows = db
        .select()
        .from(travelChecklistTemplates)
        .where(
          and(
            eq(travelChecklistTemplates.userId, ctx.userId),
            isNull(travelChecklistTemplates.deletedAt),
          ),
        )
        .orderBy(asc(travelChecklistTemplates.position), asc(travelChecklistTemplates.id))
        .all();
      return { items: rows.map((row) => templateById(ctx, row.id)) };
    },

    createTemplate(ctx, input) {
      const name = requiredText(input.name, LIMITS.travelChecklistName, NAME_MESSAGE);
      const titles = validateTemplateItems(input.items);
      const alive = db
        .select({ total: sql<number>`count(*)` })
        .from(travelChecklistTemplates)
        .where(
          and(
            eq(travelChecklistTemplates.userId, ctx.userId),
            isNull(travelChecklistTemplates.deletedAt),
          ),
        )
        .get();
      if ((alive?.total ?? 0) >= LIMITS.travelChecklistTemplates) {
        throw new ConflictError(TOO_MANY_TEMPLATES_MESSAGE);
      }
      const id = newId();
      core.mutate(
        ctx,
        {
          action: 'create',
          entityType: TEMPLATE_TYPE,
          entityId: id,
          summary: 'Modelo de checklist criado',
        },
        () => {
          const now = ctx.now();
          const last = db
            .select({
              position: sql<number>`coalesce(max(${travelChecklistTemplates.position}), -1)`,
            })
            .from(travelChecklistTemplates)
            .where(eq(travelChecklistTemplates.userId, ctx.userId))
            .get();
          db.insert(travelChecklistTemplates)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              name,
              position: (last?.position ?? -1) + 1,
              revision: 1,
            })
            .run();
          titles.forEach((title, position) => {
            db.insert(travelChecklistTemplateItems)
              .values({
                id: newId(),
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                templateId: id,
                title,
                position,
                revision: 1,
              })
              .run();
          });
        },
      );
      return templateById(ctx, id);
    },

    updateTemplate(ctx, id, baseRevision, patch) {
      const row = ownTemplate(ctx, id);
      if (row.revision !== baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const name =
        patch.name === undefined
          ? row.name
          : requiredText(patch.name, LIMITS.travelChecklistName, NAME_MESSAGE);
      const titles = patch.items === undefined ? undefined : validateTemplateItems(patch.items);
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: TEMPLATE_TYPE,
          entityId: id,
          summary: 'Modelo de checklist alterado',
        },
        () => {
          const now = ctx.now();
          db.update(travelChecklistTemplates)
            .set({
              name,
              position: patch.position === undefined ? row.position : patch.position,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(eq(travelChecklistTemplates.id, id))
            .run();
          if (titles === undefined) {
            return;
          }
          db.update(travelChecklistTemplateItems)
            .set({ ...softDelete(now), ...touch(now) })
            .where(
              and(
                eq(travelChecklistTemplateItems.templateId, id),
                isNull(travelChecklistTemplateItems.deletedAt),
              ),
            )
            .run();
          titles.forEach((title, position) => {
            db.insert(travelChecklistTemplateItems)
              .values({
                id: newId(),
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                templateId: id,
                title,
                position,
                revision: 1,
              })
              .run();
          });
        },
      );
      return templateById(ctx, id);
    },

    removeTemplate(ctx, id) {
      ownTemplate(ctx, id);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: TEMPLATE_TYPE,
          entityId: id,
          summary: 'Modelo de checklist excluído',
        },
        () => {
          const now = ctx.now();
          db.update(travelChecklistTemplates)
            .set({ ...softDelete(now), ...touch(now) })
            .where(eq(travelChecklistTemplates.id, id))
            .run();
        },
      );
    },

    list(ctx, tripId) {
      requireTrip(db, ctx, tripId, 'viewer');
      const rows = db
        .select()
        .from(travelChecklists)
        .where(and(eq(travelChecklists.tripId, tripId), isNull(travelChecklists.deletedAt)))
        .orderBy(asc(travelChecklists.position), asc(travelChecklists.id))
        .all();
      return { items: rows.map((row) => toChecklist(row, itemsOf(row.id))) };
    },

    applyTemplate(ctx, tripId, templateId) {
      loadTripForEdit(db, ctx, tripId);
      const template = templateById(ctx, templateId);
      const alive = db
        .select({ total: sql<number>`count(*)` })
        .from(travelChecklists)
        .where(and(eq(travelChecklists.tripId, tripId), isNull(travelChecklists.deletedAt)))
        .get();
      if ((alive?.total ?? 0) >= LIMITS.travelChecklistsPerTrip) {
        throw new ConflictError(TOO_MANY_CHECKLISTS_MESSAGE);
      }
      const last = db
        .select({ position: sql<number>`coalesce(max(${travelChecklists.position}), -1)` })
        .from(travelChecklists)
        .where(eq(travelChecklists.tripId, tripId))
        .get();
      const checklistId = newId();
      core.mutate(
        ctx,
        {
          action: 'create',
          entityType: CHECKLIST_APPLY_TYPE,
          entityId: checklistId,
          summary: 'Modelo aplicado',
          snapshot: checklistSnapshot(checklistId),
        },
        () => {
          insertChecklist(
            ctx,
            checklistId,
            tripId,
            template.name,
            template.id,
            template.items.map((item) => item.title),
            (last?.position ?? -1) + 1,
          );
        },
      );
      return checklistById(tripId, checklistId);
    },

    create(ctx, tripId, input) {
      loadTripForEdit(db, ctx, tripId);
      const name = requiredText(input.name, LIMITS.travelChecklistName, NAME_MESSAGE);
      const template =
        input.templateId === undefined || input.templateId === null
          ? null
          : templateById(ctx, input.templateId);
      const alive = db
        .select({ total: sql<number>`count(*)` })
        .from(travelChecklists)
        .where(and(eq(travelChecklists.tripId, tripId), isNull(travelChecklists.deletedAt)))
        .get();
      if ((alive?.total ?? 0) >= LIMITS.travelChecklistsPerTrip) {
        throw new ConflictError(TOO_MANY_CHECKLISTS_MESSAGE);
      }
      const last = db
        .select({ position: sql<number>`coalesce(max(${travelChecklists.position}), -1)` })
        .from(travelChecklists)
        .where(eq(travelChecklists.tripId, tripId))
        .get();
      const checklistId = newId();
      core.mutate(
        ctx,
        {
          action: 'create',
          entityType: CHECKLIST_APPLY_TYPE,
          entityId: checklistId,
          summary: 'Checklist criada',
          snapshot: checklistSnapshot(checklistId),
        },
        () => {
          insertChecklist(
            ctx,
            checklistId,
            tripId,
            name,
            template?.id ?? null,
            template?.items.map((item) => item.title) ?? [],
            (last?.position ?? -1) + 1,
          );
        },
      );
      return checklistById(tripId, checklistId);
    },

    update(ctx, tripId, id, baseRevision, patch) {
      loadTripForEdit(db, ctx, tripId);
      const row = liveChecklist(tripId, id);
      assertChecklistRevision(row, baseRevision);
      const name =
        patch.name === undefined
          ? row.name
          : requiredText(patch.name, LIMITS.travelChecklistName, NAME_MESSAGE);
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: CHECKLIST_APPLY_TYPE,
          entityId: id,
          summary: 'Checklist alterada',
          snapshot: checklistSnapshot(id),
        },
        () => {
          db.update(travelChecklists)
            .set({
              name,
              position: patch.position === undefined ? row.position : patch.position,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(travelChecklists.id, id))
            .run();
        },
      );
      return checklistById(tripId, id);
    },

    remove(ctx, tripId, id) {
      loadTripForEdit(db, ctx, tripId);
      liveChecklist(tripId, id);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: CHECKLIST_APPLY_TYPE,
          entityId: id,
          summary: 'Checklist excluída',
          snapshot: checklistSnapshot(id),
        },
        () => {
          const now = ctx.now();
          db.update(travelChecklistItems)
            .set({ ...softDelete(now), ...touch(now) })
            .where(
              and(eq(travelChecklistItems.checklistId, id), isNull(travelChecklistItems.deletedAt)),
            )
            .run();
          db.update(travelChecklists)
            .set({ ...softDelete(now), ...touch(now) })
            .where(eq(travelChecklists.id, id))
            .run();
        },
      );
    },

    addItem(ctx, tripId, checklistId, input) {
      loadTripForEdit(db, ctx, tripId);
      liveChecklist(tripId, checklistId);
      const title = requiredText(input.title, LIMITS.travelChecklistItemTitle, ITEM_TITLE_MESSAGE);
      const items = itemsOf(checklistId);
      if (items.length >= LIMITS.travelChecklistItems) {
        throw new ConflictError(TOO_MANY_ITEMS_MESSAGE);
      }
      const id = newId();
      core.mutate(
        ctx,
        {
          action: 'create',
          entityType: CHECKLIST_APPLY_TYPE,
          entityId: checklistId,
          summary: 'Item da checklist criado',
          snapshot: checklistSnapshot(checklistId),
        },
        () => {
          const now = ctx.now();
          const last = db
            .select({ position: sql<number>`coalesce(max(${travelChecklistItems.position}), -1)` })
            .from(travelChecklistItems)
            .where(eq(travelChecklistItems.checklistId, checklistId))
            .get();
          db.insert(travelChecklistItems)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              checklistId,
              title,
              checked: false,
              position: input.position === undefined ? (last?.position ?? -1) + 1 : input.position,
              revision: 1,
            })
            .run();
          recompute(checklistId);
        },
      );
      return toItem(liveItem(checklistId, id));
    },

    updateItem(ctx, tripId, checklistId, itemId, baseRevision, patch) {
      loadTripForEdit(db, ctx, tripId);
      liveChecklist(tripId, checklistId);
      const row = liveItem(checklistId, itemId);
      assertItemRevision(row, baseRevision);
      const title =
        patch.title === undefined
          ? row.title
          : requiredText(patch.title, LIMITS.travelChecklistItemTitle, ITEM_TITLE_MESSAGE);
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: CHECKLIST_APPLY_TYPE,
          entityId: checklistId,
          summary: 'Item da checklist alterado',
          snapshot: checklistSnapshot(checklistId),
        },
        () => {
          db.update(travelChecklistItems)
            .set({
              title,
              checked: patch.checked === undefined ? row.checked : patch.checked,
              position: patch.position === undefined ? row.position : patch.position,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(travelChecklistItems.id, itemId))
            .run();
          recompute(checklistId);
        },
      );
      return toItem(liveItem(checklistId, itemId));
    },

    removeItem(ctx, tripId, checklistId, itemId) {
      loadTripForEdit(db, ctx, tripId);
      liveChecklist(tripId, checklistId);
      liveItem(checklistId, itemId);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: CHECKLIST_APPLY_TYPE,
          entityId: checklistId,
          summary: 'Item da checklist excluído',
          snapshot: checklistSnapshot(checklistId),
        },
        () => {
          const now = ctx.now();
          db.update(travelChecklistItems)
            .set({ ...softDelete(now), ...touch(now) })
            .where(eq(travelChecklistItems.id, itemId))
            .run();
          recompute(checklistId);
        },
      );
    },

    setChecked(ctx, tripId, checklistId, itemId, checked) {
      loadTripForEdit(db, ctx, tripId);
      liveChecklist(tripId, checklistId);
      const row = liveItem(checklistId, itemId);
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: CHECKLIST_APPLY_TYPE,
          entityId: checklistId,
          summary: checked ? 'Item da checklist marcado' : 'Item da checklist desmarcado',
          snapshot: checklistSnapshot(checklistId),
        },
        () => {
          db.update(travelChecklistItems)
            .set({ checked, revision: row.revision + 1, ...touch(ctx.now()) })
            .where(eq(travelChecklistItems.id, itemId))
            .run();
          recompute(checklistId);
        },
      );
      return toItem(liveItem(checklistId, itemId));
    },

    toTask(ctx, tripId, checklistId, itemId) {
      const trip = loadTripForEdit(db, ctx, tripId);
      liveChecklist(tripId, checklistId);
      const row = liveItem(checklistId, itemId);
      if (row.taskId !== null) {
        throw new ConflictError(ALREADY_TASK_MESSAGE);
      }
      const page =
        trip.pageId === null
          ? undefined
          : db
              .select({ id: pages.id, userId: pages.userId })
              .from(pages)
              .where(and(eq(pages.id, trip.pageId), isNull(pages.deletedAt)))
              .get();
      const pageId = page !== undefined && page.userId === ctx.userId ? page.id : null;
      return core.transaction(() => {
        const task = tasks.create(ctx, {
          title: row.title,
          ...(pageId === null ? {} : { pageId }),
        });
        core.mutate(
          ctx,
          {
            action: 'update',
            entityType: CHECKLIST_APPLY_TYPE,
            entityId: checklistId,
            summary: 'Item virou tarefa',
            snapshot: checklistSnapshot(checklistId),
          },
          () => {
            db.update(travelChecklistItems)
              .set({ taskId: task.id, revision: row.revision + 1, ...touch(ctx.now()) })
              .where(eq(travelChecklistItems.id, row.id))
              .run();
          },
        );
        return { taskId: task.id };
      });
    },
  };
}
