import { and, asc, eq, inArray, isNotNull, isNull, max, sql } from 'drizzle-orm';
import { DEFAULT_FINANCE_COLOR, LIMITS, TRAVEL_BUDGET_CATEGORIES } from '@cupula/contracts';
import type { TravelBudgetCategory } from '@cupula/contracts';
import type {
  FinanceCategory,
  FinanceCategoryChild,
  FinanceCategoryCreateInput,
  FinanceCategoryList,
  FinanceCategoryOrderInput,
  FinanceCategoryUpdateInput,
} from '@cupula/contracts';
import {
  financeBudgets,
  financeCategories,
  financeRecurrences,
  financeTransactions,
  newId,
  scoped,
  settings,
  softDelete,
  touch,
} from '@cupula/db';
import type { CupulaDatabase, FinanceCategory as FinanceCategoryRow, JsonObject } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { EntityRegistry, assertBelowLimit, toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';

const MISSING_MESSAGE = 'Categoria não encontrada.';
const TOO_MANY_MESSAGE = `Você já tem ${String(LIMITS.financeCategories)} categorias.`;
const PARENT_KIND_MESSAGE = 'A subcategoria precisa ser do mesmo tipo da categoria mãe.';
const DEPTH_MESSAGE = 'A árvore de categorias tem só um nível: a categoria mãe não pode ter pai.';
const HAS_CHILDREN_MESSAGE =
  'Esta categoria tem subcategorias. Apague ou mova as subcategorias antes.';
const NEEDS_MOVE_MESSAGE = 'Escolha uma categoria do mesmo tipo para receber os lançamentos desta.';
const NEEDS_MOVE_RECURRENCE_MESSAGE =
  'Esta categoria é usada por uma recorrência. Escolha uma categoria do mesmo tipo para receber a recorrência e os lançamentos desta.';
const MOVE_KIND_MESSAGE = 'A categoria de destino precisa ser do mesmo tipo desta.';
const KIND_CHANGE_MESSAGE =
  'Não dá para trocar o tipo de uma categoria que tem lançamentos ou subcategorias.';
export const TRAVEL_CATEGORY_PARENT_NAME = 'Viagem';
export const TRAVEL_CATEGORY_MAP_KEY = 'travel.categoryMap';
export const TRAVEL_CATEGORY_NAMES: Readonly<Record<TravelBudgetCategory, string>> = Object.freeze({
  transport: 'Transporte',
  stay: 'Hospedagem',
  food: 'Alimentação',
  tours: 'Passeios',
  shopping: 'Compras',
  other: 'Outros',
});
export const TRAVEL_CATEGORY_MOVE_MESSAGE =
  'Lançamento de viagem só pode ir para a categoria "Viagem".';

export const FINANCE_CATEGORY_ORDER_TYPE = 'finance_category_order';
export const FINANCE_CATEGORY_DELETE_TYPE = 'finance_category_delete';

interface SeedCategory {
  readonly name: string;
  readonly kind: 'income' | 'expense';
  readonly color: string;
  readonly children?: readonly string[];
}

const DEFAULT_FINANCE_CATEGORIES: readonly SeedCategory[] = [
  { name: 'Moradia', kind: 'expense', color: '#8f9a86' },
  {
    name: 'Alimentação',
    kind: 'expense',
    color: '#b8a172',
    children: ['Mercado', 'Restaurante'],
  },
  { name: 'Transporte', kind: 'expense', color: '#7f94a8' },
  { name: 'Saúde', kind: 'expense', color: '#a88f9e' },
  { name: 'Educação', kind: 'expense', color: '#8f9eb0' },
  { name: 'Lazer', kind: 'expense', color: '#c4956b' },
  { name: 'Assinaturas', kind: 'expense', color: '#9a8fb0' },
  { name: 'Compras', kind: 'expense', color: '#c2a0a0' },
  { name: 'Impostos e taxas', kind: 'expense', color: '#9aa0a6' },
  { name: 'Outros', kind: 'expense', color: '#a0a0a0' },
  { name: 'Salário', kind: 'income', color: '#7fa88f' },
  { name: 'Renda extra', kind: 'income', color: '#8fb0a0' },
  { name: 'Rendimentos', kind: 'income', color: '#a0b08f' },
  { name: 'Outros', kind: 'income', color: '#a0a0a0' },
];

function everHadCategories(db: CupulaDatabase, userId: string): boolean {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(financeCategories)
    .where(eq(financeCategories.userId, userId))
    .get();
  return (row?.n ?? 0) > 0;
}

export function seedFinanceCategories(db: CupulaDatabase, userId: string, now: number): void {
  if (everHadCategories(db, userId)) {
    return;
  }
  let position = 0;
  for (const seed of DEFAULT_FINANCE_CATEGORIES) {
    const parentId = newId();
    db.insert(financeCategories)
      .values({
        id: parentId,
        userId,
        createdAt: now,
        updatedAt: now,
        name: seed.name,
        kind: seed.kind,
        parentId: null,
        color: seed.color,
        icon: null,
        position,
      })
      .run();
    position += 1;
    for (const childName of seed.children ?? []) {
      db.insert(financeCategories)
        .values({
          id: newId(),
          userId,
          createdAt: now,
          updatedAt: now,
          name: childName,
          kind: seed.kind,
          parentId,
          color: seed.color,
          icon: null,
          position,
        })
        .run();
      position += 1;
    }
  }
}

function liveCategories(db: CupulaDatabase, userId: string): FinanceCategoryRow[] {
  return db
    .select()
    .from(financeCategories)
    .where(scoped(financeCategories, userId))
    .orderBy(
      asc(financeCategories.position),
      asc(financeCategories.createdAt),
      asc(financeCategories.id),
    )
    .limit(LIMITS.financeCategories)
    .all();
}

interface TravelCategoryMap {
  readonly parentId: string | null;
  readonly children: ReadonlyMap<TravelBudgetCategory, string>;
}

function readTravelCategoryMap(db: CupulaDatabase, userId: string): TravelCategoryMap {
  const row = db
    .select({ value: settings.valueJson })
    .from(settings)
    .where(
      and(
        eq(settings.userId, userId),
        eq(settings.key, TRAVEL_CATEGORY_MAP_KEY),
        isNull(settings.deletedAt),
      ),
    )
    .get();
  const children = new Map<TravelBudgetCategory, string>();
  const value = row?.value;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { parentId: null, children };
  }
  const parentId = value['parentId'];
  const stored = value['children'];
  if (typeof stored === 'object' && stored !== null && !Array.isArray(stored)) {
    for (const category of TRAVEL_BUDGET_CATEGORIES) {
      const id = stored[category];
      if (typeof id === 'string') {
        children.set(category, id);
      }
    }
  }
  return { parentId: typeof parentId === 'string' ? parentId : null, children };
}

function writeTravelCategoryMap(
  db: CupulaDatabase,
  userId: string,
  map: TravelCategoryMap,
  now: number,
): void {
  const value: JsonObject = {
    parentId: map.parentId,
    children: Object.fromEntries(map.children),
  };
  const existing = db
    .select({ id: settings.id })
    .from(settings)
    .where(
      and(
        eq(settings.userId, userId),
        eq(settings.key, TRAVEL_CATEGORY_MAP_KEY),
        isNull(settings.deletedAt),
      ),
    )
    .get();
  if (existing === undefined) {
    db.insert(settings)
      .values({
        id: newId(),
        userId,
        createdAt: now,
        updatedAt: now,
        key: TRAVEL_CATEGORY_MAP_KEY,
        valueJson: value,
      })
      .run();
    return;
  }
  db.update(settings)
    .set({ valueJson: value, ...touch(now) })
    .where(and(eq(settings.id, existing.id), eq(settings.userId, userId)))
    .run();
}

function travelParentOf(db: CupulaDatabase, userId: string): FinanceCategoryRow | undefined {
  return findTravelParent(db, userId, readTravelCategoryMap(db, userId));
}

function findTravelParent(
  db: CupulaDatabase,
  userId: string,
  map: TravelCategoryMap,
): FinanceCategoryRow | undefined {
  if (map.parentId !== null) {
    const mapped = db
      .select()
      .from(financeCategories)
      .where(
        and(
          scoped(financeCategories, userId),
          eq(financeCategories.id, map.parentId),
          eq(financeCategories.kind, 'expense'),
          isNull(financeCategories.parentId),
        ),
      )
      .get();
    if (mapped !== undefined) {
      return mapped;
    }
  }
  return db
    .select()
    .from(financeCategories)
    .where(
      and(
        scoped(financeCategories, userId),
        eq(financeCategories.kind, 'expense'),
        eq(financeCategories.name, TRAVEL_CATEGORY_PARENT_NAME),
        isNull(financeCategories.parentId),
      ),
    )
    .orderBy(asc(financeCategories.position), asc(financeCategories.id))
    .get();
}

function nextCategoryPosition(db: CupulaDatabase, userId: string, parentId: string | null): number {
  const row = db
    .select({ value: max(financeCategories.position) })
    .from(financeCategories)
    .where(
      and(
        scoped(financeCategories, userId),
        parentId === null
          ? isNull(financeCategories.parentId)
          : eq(financeCategories.parentId, parentId),
      ),
    )
    .get();
  return (row?.value ?? -1) + 1;
}

export function ensureTravelCategories(db: CupulaDatabase, userId: string, now: number): string {
  return ensureTravelCategoryMap(db, userId, now).parentId;
}

interface ResolvedTravelCategoryMap {
  readonly parentId: string;
  readonly children: ReadonlyMap<TravelBudgetCategory, string>;
}

function ensureTravelCategoryMap(
  db: CupulaDatabase,
  userId: string,
  now: number,
): ResolvedTravelCategoryMap {
  const stored = readTravelCategoryMap(db, userId);
  let parent = findTravelParent(db, userId, stored);
  if (parent === undefined) {
    const id = newId();
    db.insert(financeCategories)
      .values({
        id,
        userId,
        createdAt: now,
        updatedAt: now,
        name: TRAVEL_CATEGORY_PARENT_NAME,
        kind: 'expense',
        parentId: null,
        color: DEFAULT_FINANCE_COLOR,
        icon: null,
        position: nextCategoryPosition(db, userId, null),
      })
      .run();
    parent = findCategory(db, userId, id);
  }
  const live = db
    .select({ id: financeCategories.id, name: financeCategories.name })
    .from(financeCategories)
    .where(and(scoped(financeCategories, userId), eq(financeCategories.parentId, parent.id)))
    .all();
  const liveIds = new Set(live.map((row) => row.id));
  const liveByName = new Map(live.map((row) => [row.name, row.id]));
  const children = new Map<TravelBudgetCategory, string>();
  const taken = new Set<string>();
  for (const category of TRAVEL_BUDGET_CATEGORIES) {
    const mapped = stored.children.get(category);
    if (mapped !== undefined && liveIds.has(mapped) && !taken.has(mapped)) {
      children.set(category, mapped);
      taken.add(mapped);
      continue;
    }
    const byName = liveByName.get(TRAVEL_CATEGORY_NAMES[category]);
    if (byName !== undefined && !taken.has(byName)) {
      children.set(category, byName);
      taken.add(byName);
      continue;
    }
    const id = newId();
    db.insert(financeCategories)
      .values({
        id,
        userId,
        createdAt: now,
        updatedAt: now,
        name: TRAVEL_CATEGORY_NAMES[category],
        kind: 'expense',
        parentId: parent.id,
        color: parent.color,
        icon: null,
        position: nextCategoryPosition(db, userId, parent.id),
      })
      .run();
    children.set(category, id);
    taken.add(id);
  }
  const unchanged =
    stored.parentId === parent.id &&
    stored.children.size === children.size &&
    [...children.entries()].every(([category, id]) => stored.children.get(category) === id);
  if (!unchanged) {
    writeTravelCategoryMap(db, userId, { parentId: parent.id, children }, now);
  }
  return { parentId: parent.id, children };
}

export function travelCategoryId(
  db: CupulaDatabase,
  userId: string,
  category: TravelBudgetCategory,
  now: number,
): string {
  const map = ensureTravelCategoryMap(db, userId, now);
  const id = map.children.get(category);
  if (id === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return id;
}

function findCategory(db: CupulaDatabase, userId: string, id: string): FinanceCategoryRow {
  const row = db
    .select()
    .from(financeCategories)
    .where(and(scoped(financeCategories, userId), eq(financeCategories.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

function toChild(row: FinanceCategoryRow): FinanceCategoryChild {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    parentId: row.parentId,
    color: row.color,
    icon: row.icon,
    position: row.position,
  };
}

function toTree(rows: readonly FinanceCategoryRow[]): FinanceCategory[] {
  const childrenByParent = new Map<string, FinanceCategoryChild[]>();
  for (const row of rows) {
    if (row.parentId === null) {
      continue;
    }
    const list = childrenByParent.get(row.parentId) ?? [];
    list.push(toChild(row));
    childrenByParent.set(row.parentId, list);
  }
  return rows
    .filter((row) => row.parentId === null)
    .map((row) => ({ ...toChild(row), children: childrenByParent.get(row.id) ?? [] }));
}

function childrenOf(db: CupulaDatabase, userId: string, id: string): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(financeCategories)
    .where(and(scoped(financeCategories, userId), eq(financeCategories.parentId, id)))
    .get();
  return row?.n ?? 0;
}

function transactionCountOf(db: CupulaDatabase, userId: string, id: string): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(financeTransactions)
    .where(and(scoped(financeTransactions, userId), eq(financeTransactions.categoryId, id)))
    .get();
  return row?.n ?? 0;
}

function recurrenceCountOf(db: CupulaDatabase, userId: string, id: string): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(financeRecurrences)
    .where(and(scoped(financeRecurrences, userId), eq(financeRecurrences.categoryId, id)))
    .get();
  return row?.n ?? 0;
}

function readIds(snapshot: JsonObject): string[] {
  const { ids } = snapshot;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    throw new ValidationError('Retrato da ordem das categorias inválido.');
  }
  return ids.filter((id) => typeof id === 'string');
}

function applyOrder(db: CupulaDatabase, userId: string, ids: readonly string[], now: number): void {
  const positions = new Map(liveCategories(db, userId).map((row) => [row.id, row.position]));
  ids.forEach((id, position) => {
    if (positions.get(id) !== position) {
      db.update(financeCategories)
        .set({ position, ...touch(now) })
        .where(and(scoped(financeCategories, userId), eq(financeCategories.id, id)))
        .run();
    }
  });
}

export const financeCategoryOrderUndo: UndoHandler = {
  type: FINANCE_CATEGORY_ORDER_TYPE,
  snapshot(db, userId) {
    return { ids: liveCategories(db, userId).map((row) => row.id) };
  },
  restore(db, userId, _entityId, snapshot, now) {
    applyOrder(db, userId, readIds(snapshot), now);
  },
};

const deleteRegistry = new EntityRegistry();
deleteRegistry.register({
  type: 'finance_category_delete',
  table: financeCategories,
  linkable: false,
  undoable: true,
});
deleteRegistry.register({
  type: 'finance_category_transaction',
  table: financeTransactions,
  linkable: false,
  undoable: true,
});
deleteRegistry.register({
  type: 'finance_category_budget',
  table: financeBudgets,
  linkable: false,
  undoable: true,
});
deleteRegistry.register({
  type: 'finance_category_recurrence',
  table: financeRecurrences,
  linkable: false,
  undoable: true,
});

function deleteEntityId(categoryId: string, moveTo: string | null): string {
  return `${categoryId}|${moveTo ?? ''}`;
}

function parseDeleteEntityId(entityId: string): { categoryId: string; moveTo: string | null } {
  const separator = entityId.indexOf('|');
  if (separator <= 0) {
    throw new ValidationError('Retrato da categoria inválido.');
  }
  const categoryId = entityId.slice(0, separator);
  const moveTo = entityId.slice(separator + 1);
  return { categoryId, moveTo: moveTo.length === 0 ? null : moveTo };
}

interface CategoryDeleteState {
  readonly categoryId: string;
  readonly moveTo: string | null;
  readonly category: JsonObject | null;
  readonly transactions: readonly { readonly id: string; readonly row: JsonObject }[];
  readonly budgets: readonly { readonly id: string; readonly row: JsonObject }[];
  readonly recurrences: readonly { readonly id: string; readonly row: JsonObject }[];
}

function categoryDeleteSnapshot(
  db: CupulaDatabase,
  userId: string,
  entityId: string,
): JsonObject | null {
  const { categoryId, moveTo } = parseDeleteEntityId(entityId);
  const category = db
    .select()
    .from(financeCategories)
    .where(and(eq(financeCategories.userId, userId), eq(financeCategories.id, categoryId)))
    .get();
  if (category === undefined) {
    return null;
  }
  const ids = moveTo === null ? [categoryId] : [categoryId, moveTo];
  const transactions = db
    .select()
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.userId, userId),
        isNull(financeTransactions.deletedAt),
        inArray(financeTransactions.categoryId, ids),
      ),
    )
    .orderBy(asc(financeTransactions.id))
    .all();
  const budgets = db
    .select()
    .from(financeBudgets)
    .where(
      and(
        eq(financeBudgets.userId, userId),
        isNull(financeBudgets.deletedAt),
        inArray(financeBudgets.categoryId, ids),
      ),
    )
    .orderBy(asc(financeBudgets.id))
    .all();
  const recurrences = db
    .select()
    .from(financeRecurrences)
    .where(
      and(
        eq(financeRecurrences.userId, userId),
        isNull(financeRecurrences.deletedAt),
        inArray(financeRecurrences.categoryId, ids),
      ),
    )
    .orderBy(asc(financeRecurrences.id))
    .all();
  return {
    categoryId,
    moveTo,
    category: toJsonObject(category),
    transactions: transactions.map((row) => ({ id: row.id, row: toJsonObject(row) })),
    budgets: budgets.map((row) => ({ id: row.id, row: toJsonObject(row) })),
    recurrences: recurrences.map((row) => ({ id: row.id, row: toJsonObject(row) })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRows(value: unknown, label: string): { id: string; row: JsonObject }[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(`Retrato da categoria inválido (${label}).`);
  }
  return value.map((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !isRecord(entry.row)) {
      throw new ValidationError(`Retrato da categoria inválido (${label}).`);
    }
    return { id: entry.id, row: toJsonObject(entry.row) };
  });
}

function readDeleteState(snapshot: JsonObject): CategoryDeleteState {
  const { categoryId, moveTo, category } = snapshot;
  if (
    typeof categoryId !== 'string' ||
    (moveTo !== null && typeof moveTo !== 'string') ||
    (category !== null && !isRecord(category))
  ) {
    throw new ValidationError('Retrato da categoria inválido.');
  }
  return {
    categoryId,
    moveTo,
    category: category === null ? null : toJsonObject(category),
    transactions: readRows(snapshot.transactions, 'lançamentos'),
    budgets: readRows(snapshot.budgets, 'orçamentos'),
    recurrences:
      snapshot.recurrences === undefined ? [] : readRows(snapshot.recurrences, 'recorrências'),
  };
}

function restoreDeleteState(
  db: CupulaDatabase,
  userId: string,
  snapshot: JsonObject,
  now: number,
): void {
  const state = readDeleteState(snapshot);
  if (state.category !== null) {
    deleteRegistry.applySnapshot(
      db,
      deleteRegistry.get('finance_category_delete'),
      userId,
      state.categoryId,
      state.category,
      now,
    );
  }
  for (const item of state.transactions) {
    deleteRegistry.applySnapshot(
      db,
      deleteRegistry.get('finance_category_transaction'),
      userId,
      item.id,
      item.row,
      now,
    );
  }
  for (const item of state.budgets) {
    deleteRegistry.applySnapshot(
      db,
      deleteRegistry.get('finance_category_budget'),
      userId,
      item.id,
      item.row,
      now,
    );
  }
  for (const item of state.recurrences) {
    deleteRegistry.applySnapshot(
      db,
      deleteRegistry.get('finance_category_recurrence'),
      userId,
      item.id,
      item.row,
      now,
    );
  }
}

export const financeCategoryDeleteUndo: UndoHandler = {
  type: FINANCE_CATEGORY_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return categoryDeleteSnapshot(db, userId, entityId);
  },
  restore(db, userId, _entityId, snapshot, now) {
    restoreDeleteState(db, userId, snapshot, now);
  },
  resync(db, userId, _entityId, snapshot, core) {
    const state = readDeleteState(snapshot);
    for (const item of state.transactions) {
      const row = db
        .select()
        .from(financeTransactions)
        .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.id, item.id)))
        .get();
      core.syncSearch(
        userId,
        'finance_transaction',
        item.id,
        row === undefined ? null : toJsonObject(row),
      );
    }
  },
};

export interface FinanceCategoriesService {
  list(ctx: Ctx): FinanceCategoryList;
  create(ctx: Ctx, input: FinanceCategoryCreateInput): FinanceCategory;
  update(ctx: Ctx, id: string, input: FinanceCategoryUpdateInput): FinanceCategory;
  remove(ctx: Ctx, id: string, moveTo: string | null): void;
  reorder(ctx: Ctx, input: FinanceCategoryOrderInput): FinanceCategoryList;
}

export function createFinanceCategoriesService(core: Core): FinanceCategoriesService {
  const { db } = core;

  if (core.registry.findUndoHandler(FINANCE_CATEGORY_ORDER_TYPE) === undefined) {
    core.registry.registerUndoHandler(financeCategoryOrderUndo);
  }
  if (core.registry.findUndoHandler(FINANCE_CATEGORY_DELETE_TYPE) === undefined) {
    core.registry.registerUndoHandler(financeCategoryDeleteUndo);
  }

  function nextPosition(ctx: Ctx, parentId: string | null): number {
    const row = db
      .select({ value: max(financeCategories.position) })
      .from(financeCategories)
      .where(
        and(
          scoped(financeCategories, ctx.userId),
          parentId === null
            ? isNull(financeCategories.parentId)
            : eq(financeCategories.parentId, parentId),
        ),
      )
      .get();
    return (row?.value ?? -1) + 1;
  }

  function assertParent(
    ctx: Ctx,
    parentId: string,
    kind: 'income' | 'expense',
    selfId?: string,
  ): void {
    if (parentId === selfId) {
      throw new ValidationError('A categoria não pode ser filha dela mesma.');
    }
    const parent = findCategory(db, ctx.userId, parentId);
    if (parent.parentId !== null) {
      throw new ValidationError(DEPTH_MESSAGE);
    }
    if (parent.kind !== kind) {
      throw new ValidationError(PARENT_KIND_MESSAGE);
    }
  }

  function childTree(ctx: Ctx, id: string): FinanceCategory {
    const row = findCategory(db, ctx.userId, id);
    return { ...toChild(row), children: [] };
  }

  return {
    list(ctx) {
      if (!everHadCategories(db, ctx.userId)) {
        core.transaction(() => {
          seedFinanceCategories(db, ctx.userId, ctx.now());
        });
      }
      return { items: toTree(liveCategories(db, ctx.userId)) };
    },

    create(ctx, input) {
      const id = newId();
      const parentId = input.parentId ?? null;
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'finance_category',
          entityId: id,
          summary: 'Categoria criada',
        },
        () => {
          assertBelowLimit(
            db,
            financeCategories,
            ctx.userId,
            LIMITS.financeCategories,
            TOO_MANY_MESSAGE,
          );
          if (parentId !== null) {
            assertParent(ctx, parentId, input.kind);
          }
          const now = ctx.now();
          db.insert(financeCategories)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              name: input.name,
              kind: input.kind,
              parentId,
              color: input.color ?? DEFAULT_FINANCE_COLOR,
              icon: input.icon ?? null,
              position: input.position ?? nextPosition(ctx, parentId),
            })
            .run();
          return childTree(ctx, id);
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_category',
          entityId: id,
          summary: 'Categoria alterada',
        },
        () => {
          const row = findCategory(db, ctx.userId, id);
          const kind = input.kind ?? row.kind;
          const parentId = input.parentId === undefined ? row.parentId : input.parentId;
          if (parentId !== null) {
            if (parentId !== row.parentId && childrenOf(db, ctx.userId, id) > 0) {
              throw new ValidationError(HAS_CHILDREN_MESSAGE);
            }
            assertParent(ctx, parentId, kind, id);
          }
          if (kind !== row.kind) {
            if (childrenOf(db, ctx.userId, id) > 0) {
              throw new ConflictError(HAS_CHILDREN_MESSAGE);
            }
            if (transactionCountOf(db, ctx.userId, id) > 0) {
              throw new ConflictError(KIND_CHANGE_MESSAGE);
            }
            if (parentId !== null) {
              assertParent(ctx, parentId, kind, id);
            }
          }
          db.update(financeCategories)
            .set({
              name: input.name ?? row.name,
              kind,
              parentId,
              color: input.color ?? row.color,
              icon: input.icon === undefined ? row.icon : input.icon,
              position: input.position ?? row.position,
              ...touch(ctx.now()),
            })
            .where(and(scoped(financeCategories, ctx.userId), eq(financeCategories.id, id)))
            .run();
          return childTree(ctx, id);
        },
      );
    },

    remove(ctx, id, moveTo) {
      const entityId = deleteEntityId(id, moveTo);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: FINANCE_CATEGORY_DELETE_TYPE,
          entityId,
          summary: 'Categoria excluída',
          snapshot: () => categoryDeleteSnapshot(db, ctx.userId, entityId),
        },
        () => {
          const row = findCategory(db, ctx.userId, id);
          if (childrenOf(db, ctx.userId, id) > 0) {
            throw new ConflictError(HAS_CHILDREN_MESSAGE);
          }
          const used = transactionCountOf(db, ctx.userId, id) > 0;
          const usedByRecurrence = recurrenceCountOf(db, ctx.userId, id) > 0;
          let target: FinanceCategoryRow | null = null;
          if (moveTo !== null) {
            target = findCategory(db, ctx.userId, moveTo);
            if (target.id === id) {
              throw new ValidationError('Escolha outra categoria para receber os lançamentos.');
            }
            if (target.kind !== row.kind) {
              throw new ValidationError(MOVE_KIND_MESSAGE);
            }
          } else if (usedByRecurrence) {
            throw new ConflictError(NEEDS_MOVE_RECURRENCE_MESSAGE);
          } else if (used) {
            throw new ConflictError(NEEDS_MOVE_MESSAGE);
          }

          const now = ctx.now();
          if (target !== null) {
            const travelLinked = db
              .select({ id: financeTransactions.id })
              .from(financeTransactions)
              .where(
                and(
                  scoped(financeTransactions, ctx.userId),
                  eq(financeTransactions.categoryId, id),
                  isNotNull(financeTransactions.travelExpenseId),
                  isNull(financeTransactions.deletedAt),
                ),
              )
              .all();
            if (travelLinked.length > 0) {
              const travelParent = travelParentOf(db, ctx.userId);
              const insideTravel =
                travelParent !== undefined &&
                (target.id === travelParent.id || target.parentId === travelParent.id);
              if (!insideTravel) {
                throw new ConflictError(TRAVEL_CATEGORY_MOVE_MESSAGE);
              }
            }
            db.update(financeTransactions)
              .set({ categoryId: target.id, ...touch(now) })
              .where(
                and(
                  scoped(financeTransactions, ctx.userId),
                  eq(financeTransactions.categoryId, id),
                ),
              )
              .run();

            db.update(financeRecurrences)
              .set({ categoryId: target.id, ...touch(now) })
              .where(
                and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.categoryId, id)),
              )
              .run();

            const budgets = db
              .select()
              .from(financeBudgets)
              .where(and(scoped(financeBudgets, ctx.userId), eq(financeBudgets.categoryId, id)))
              .all();
            for (const budget of budgets) {
              const clash = db
                .select({ id: financeBudgets.id })
                .from(financeBudgets)
                .where(
                  and(
                    scoped(financeBudgets, ctx.userId),
                    eq(financeBudgets.categoryId, target.id),
                    budget.month === null
                      ? isNull(financeBudgets.month)
                      : eq(financeBudgets.month, budget.month),
                  ),
                )
                .get();
              if (clash === undefined) {
                db.update(financeBudgets)
                  .set({ categoryId: target.id, ...touch(now) })
                  .where(and(scoped(financeBudgets, ctx.userId), eq(financeBudgets.id, budget.id)))
                  .run();
              } else {
                db.update(financeBudgets)
                  .set(softDelete(now))
                  .where(and(scoped(financeBudgets, ctx.userId), eq(financeBudgets.id, budget.id)))
                  .run();
              }
            }
          } else {
            db.update(financeBudgets)
              .set(softDelete(now))
              .where(and(scoped(financeBudgets, ctx.userId), eq(financeBudgets.categoryId, id)))
              .run();
          }

          db.update(financeCategories)
            .set(softDelete(now))
            .where(and(scoped(financeCategories, ctx.userId), eq(financeCategories.id, id)))
            .run();
        },
      );
    },

    reorder(ctx, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: FINANCE_CATEGORY_ORDER_TYPE,
          entityId: ctx.userId,
          summary: 'Categorias reordenadas',
          snapshot: () => financeCategoryOrderUndo.snapshot(db, ctx.userId, ctx.userId),
        },
        () => {
          const live = liveCategories(db, ctx.userId);
          const liveSet = new Set(live.map((row) => row.id));
          const given = new Set(input.ids);
          if (given.size !== input.ids.length) {
            throw new ValidationError('A lista tem categorias repetidas.');
          }
          for (const id of input.ids) {
            if (!liveSet.has(id)) {
              throw new NotFoundError(MISSING_MESSAGE);
            }
          }
          const ordered = [
            ...input.ids,
            ...live.map((row) => row.id).filter((id) => !given.has(id)),
          ];
          applyOrder(db, ctx.userId, ordered, ctx.now());
          return { items: toTree(liveCategories(db, ctx.userId)) };
        },
      );
    },
  };
}
