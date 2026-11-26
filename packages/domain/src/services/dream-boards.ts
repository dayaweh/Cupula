import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  DreamBoard,
  DreamBoardBackgroundInput,
  DreamBoardCreateInput,
  DreamBoardDetail,
  DreamBoardItem,
  DreamBoardItemCreateInput,
  DreamBoardItemUpdateInput,
  DreamBoardList,
  DreamBoardListQuery,
  DreamBoardUpdateInput,
  DreamFilePair,
  DreamMosaicMoveInput,
  DreamTextStyle,
} from '@cupula/contracts';
import {
  activityLog,
  cupolaMembers,
  cupolas,
  dreamBoardItems,
  dreamBoards,
  dreams,
  files,
  newId,
  settings,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  CupolaRole,
  DreamBoard as DreamBoardRow,
  DreamBoardItem as DreamBoardItemRow,
  JsonObject,
} from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError, isUniqueViolation } from '../errors.ts';
import {
  DREAM_BOARD_DELETE_TYPE,
  DREAM_BOARD_LAYOUT_TYPE,
  dreamBoardDeleteSnapshot,
  dreamBoardEntity,
  dreamBoardItemEntity,
  dreamBoardLayoutSnapshot,
} from '../entities.ts';
import { clampGeometry } from '../dreams/layout.ts';
import type { DreamGeometry } from '@cupula/contracts';
import {
  MISSING_BOARD_MESSAGE,
  MISSING_CUPOLA_MESSAGE,
  MISSING_ITEM_MESSAGE,
  cupolaScopeRole,
  requireBoard,
  requireItem,
} from '../dreams/access.ts';
import { toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { assertRole } from '../projects/roles.ts';
import { createRemindersService } from './reminders.ts';
import { userTimeZone } from './settings.ts';
import {
  buildDreams,
  creditOf,
  dreamRelationColumns,
  dreamRelationsOf,
  filePairOf,
  imageRefOf,
} from './dreams.ts';

const CONFLICT_MESSAGE = 'O quadro mudou em outra aba. Recarregue antes de salvar.';
const LAYOUT_CONFLICT_MESSAGE =
  'O layout do quadro mudou em outra aba. Recarregue antes de salvar.';
const MISSING_FILE_MESSAGE = 'Arquivo não encontrado.';
const TOO_MANY_BOARDS_MESSAGE = `Um escopo tem no máximo ${String(LIMITS.dreamBoards)} quadros.`;
const TOO_MANY_ITEMS_MESSAGE = `Um quadro tem no máximo ${String(LIMITS.dreamBoardItems)} itens.`;
const DUPLICATE_ITEM_MESSAGE = 'O sonho já está nesse quadro.';
const MAIN_CONFLICT_MESSAGE =
  'Outro quadro virou principal nesse escopo. Recarregue antes de tentar.';
const CROSS_SCOPE_MESSAGE = 'Use Copiar para… para levar o sonho a outro escopo.';
const LAST_VISIT_KEY = 'dreams.lastVisitAt';
const MAIN_BOARD_NAME = 'Meu quadro';
const BOARD_EDIT_TYPE = 'dream_board_edit';
const BOARD_MAIN_TYPE = 'dream_board_main';
const BOARD_MOSAIC_TYPE = 'dream_board_mosaic';
const ITEM_DELETE_TYPE = 'dream_board_item_delete';
const LAYOUT_GROUP_MS = 60_000;

interface BoardCounts {
  readonly dreams: number;
  readonly items: number;
}

function emptyCounts(): BoardCounts {
  return { dreams: 0, items: 0 };
}

function toBoard(row: DreamBoardRow, role: CupolaRole | null, counts: BoardCounts): DreamBoard {
  return {
    id: row.id,
    name: row.name,
    cupolaId: row.cupolaId,
    myRole: row.cupolaId === null ? null : role,
    isMain: row.isMain,
    background: row.background,
    backgroundImage: filePairOf(row.backgroundFileId, row.backgroundThumbFileId),
    layoutRevision: row.layoutRevision,
    position: row.position,
    counts,
    revision: row.revision,
  };
}

function toItem(row: DreamBoardItemRow): DreamBoardItem {
  const base = {
    id: row.id,
    x: row.x,
    y: row.y,
    width: row.width,
    height: row.height,
    rotation: row.rotation,
    z: row.z,
    mosaicPosition: row.mosaicPosition,
    revision: row.revision,
  };
  if (row.kind === 'dream') {
    return { ...base, kind: 'dream', dreamId: row.dreamId ?? '' };
  }
  if (row.kind === 'text') {
    return {
      ...base,
      kind: 'text',
      text: row.text ?? '',
      textStyle: row.textStyle ?? 'phrase',
    };
  }
  const image = imageRefOf(row);
  if (image === null) {
    throw new NotFoundError(MISSING_FILE_MESSAGE);
  }
  return { ...base, kind: 'image', image, credit: creditOf(row) };
}

function scopeWhere(ownerId: string, cupolaId: string | null): SQL {
  const scope =
    cupolaId === null
      ? and(eq(dreamBoards.userId, ownerId), isNull(dreamBoards.cupolaId))
      : eq(dreamBoards.cupolaId, cupolaId);
  return and(scope, isNull(dreamBoards.deletedAt)) as SQL;
}

function mainBoard(
  db: CupulaDatabase,
  ownerId: string,
  cupolaId: string | null,
): DreamBoardRow | undefined {
  return db
    .select()
    .from(dreamBoards)
    .where(and(scopeWhere(ownerId, cupolaId), eq(dreamBoards.isMain, true)))
    .orderBy(asc(dreamBoards.position), asc(dreamBoards.id))
    .get();
}

function readSnapshotObjects(value: unknown): JsonObject[] {
  return Array.isArray(value)
    ? value.filter(
        (entry): entry is JsonObject =>
          entry !== null && typeof entry === 'object' && !Array.isArray(entry),
      )
    : [];
}

export interface DreamBoardRemoval {
  readonly mainBoardId: string | null;
}

export interface DreamBoardsService {
  list(ctx: Ctx, query: DreamBoardListQuery): DreamBoardList;
  get(ctx: Ctx, id: string): DreamBoardDetail;
  ensureMain(ctx: Ctx): DreamBoard;
  create(ctx: Ctx, input: DreamBoardCreateInput): DreamBoardDetail;
  update(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    patch: Omit<DreamBoardUpdateInput, 'baseRevision'>,
  ): DreamBoardDetail;
  reorder(ctx: Ctx, ids: readonly string[]): void;
  remove(ctx: Ctx, id: string): DreamBoardRemoval;
  setMain(ctx: Ctx, id: string): DreamBoardDetail;
  setBackground(ctx: Ctx, id: string, input: DreamBoardBackgroundInput): DreamBoardDetail;
  addItem(ctx: Ctx, id: string, input: DreamBoardItemCreateInput): DreamBoardItem;
  updateItem(
    ctx: Ctx,
    id: string,
    itemId: string,
    baseRevision: number,
    patch: Omit<DreamBoardItemUpdateInput, 'baseRevision'>,
  ): DreamBoardItem;
  removeItem(ctx: Ctx, id: string, itemId: string): void;
  saveLayout(
    ctx: Ctx,
    id: string,
    layoutRevision: number,
    items: readonly (DreamGeometry & { readonly id: string })[],
  ): DreamBoardDetail;
  moveMosaic(ctx: Ctx, id: string, itemId: string, input: DreamMosaicMoveInput): DreamBoardDetail;
  visit(ctx: Ctx): void;
}

export function createDreamBoardsService(core: Core): DreamBoardsService {
  const { db } = core;
  const reminders = createRemindersService(core);

  if (core.registry.findUndoHandler(BOARD_EDIT_TYPE) === undefined) {
    core.registry.registerUndoHandler(boardEditUndo(core));
  }
  if (core.registry.findUndoHandler(BOARD_MAIN_TYPE) === undefined) {
    core.registry.registerUndoHandler(boardMainUndo());
  }
  if (core.registry.findUndoHandler(BOARD_MOSAIC_TYPE) === undefined) {
    core.registry.registerUndoHandler(boardMosaicUndo());
  }
  if (core.registry.findUndoHandler(ITEM_DELETE_TYPE) === undefined) {
    core.registry.registerUndoHandler(itemDeleteUndo(core));
  }

  function liveBoard(id: string): DreamBoardRow {
    const row = db
      .select()
      .from(dreamBoards)
      .where(and(eq(dreamBoards.id, id), isNull(dreamBoards.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_BOARD_MESSAGE);
    }
    return row;
  }

  function rolesOf(ctx: Ctx): Map<string, CupolaRole> {
    const roles = new Map<string, CupolaRole>();
    const rows = db
      .select({ cupolaId: cupolaMembers.cupolaId, role: cupolaMembers.role })
      .from(cupolaMembers)
      .where(and(eq(cupolaMembers.userId, ctx.userId), isNull(cupolaMembers.deletedAt)))
      .all();
    for (const row of rows) {
      roles.set(row.cupolaId, row.role);
    }
    return roles;
  }

  function visibleBoards(ctx: Ctx): SQL {
    return (
      or(
        and(isNull(dreamBoards.cupolaId), eq(dreamBoards.userId, ctx.userId)),
        and(
          isNotNull(dreamBoards.cupolaId),
          exists(
            db
              .select({ one: sql`1` })
              .from(cupolaMembers)
              .where(
                and(
                  eq(cupolaMembers.cupolaId, dreamBoards.cupolaId),
                  eq(cupolaMembers.userId, ctx.userId),
                  isNull(cupolaMembers.deletedAt),
                ),
              ),
          ),
        ),
      ) ?? sql`1 = 0`
    );
  }

  function readCounts(boardIds: readonly string[]): Map<string, BoardCounts> {
    const map = new Map<string, BoardCounts>();
    if (boardIds.length === 0) {
      return map;
    }
    const rows = db
      .select({
        boardId: dreamBoardItems.boardId,
        items: sql<number>`count(*)`,
        dreams: sql<number>`sum(case when ${dreamBoardItems.kind} = 'dream' then 1 else 0 end)`,
      })
      .from(dreamBoardItems)
      .leftJoin(dreams, and(eq(dreams.id, dreamBoardItems.dreamId), isNull(dreams.deletedAt)))
      .where(
        and(
          inArray(dreamBoardItems.boardId, [...boardIds]),
          isNull(dreamBoardItems.deletedAt),
          or(
            isNull(dreamBoardItems.dreamId),
            and(isNotNull(dreams.id), ne(dreams.status, 'realized')),
          ),
        ),
      )
      .groupBy(dreamBoardItems.boardId)
      .all();
    for (const row of rows) {
      map.set(row.boardId, { dreams: row.dreams, items: row.items });
    }
    return map;
  }

  function boardOf(ctx: Ctx, row: DreamBoardRow): DreamBoard {
    const role = row.cupolaId === null ? null : cupolaScopeRole(db, ctx.userId, row.cupolaId);
    return toBoard(row, role, readCounts([row.id]).get(row.id) ?? emptyCounts());
  }

  function detailOf(ctx: Ctx, row: DreamBoardRow): DreamBoardDetail {
    const itemRows = visibleItems(row.id);
    const dreamIds = itemRows.flatMap((item) => (item.dreamId === null ? [] : [item.dreamId]));
    const dreamRows =
      dreamIds.length === 0
        ? []
        : db
            .select({ dream: dreams, ...dreamRelationColumns() })
            .from(dreams)
            .where(
              and(
                inArray(dreams.id, dreamIds),
                isNull(dreams.deletedAt),
                ne(dreams.status, 'realized'),
              ),
            )
            .all();
    const built = buildDreams(
      core,
      ctx,
      dreamRows.map((entry) => entry.dream),
      dreamRelationsOf(dreamRows),
    );
    const counts: BoardCounts = {
      dreams: itemRows.filter((item) => item.kind === 'dream').length,
      items: itemRows.length,
    };
    const role = row.cupolaId === null ? null : cupolaScopeRole(db, ctx.userId, row.cupolaId);
    return {
      ...toBoard(row, role, counts),
      items: itemRows.map(toItem),
      dreams: built,
    };
  }

  function visibleItems(boardId: string): DreamBoardItemRow[] {
    return db
      .select({ item: dreamBoardItems })
      .from(dreamBoardItems)
      .leftJoin(dreams, and(eq(dreams.id, dreamBoardItems.dreamId), isNull(dreams.deletedAt)))
      .where(
        and(
          eq(dreamBoardItems.boardId, boardId),
          isNull(dreamBoardItems.deletedAt),
          or(
            isNull(dreamBoardItems.dreamId),
            and(isNotNull(dreams.id), ne(dreams.status, 'realized')),
          ),
        ),
      )
      .orderBy(asc(dreamBoardItems.z), asc(dreamBoardItems.id))
      .all()
      .map((row) => row.item);
  }

  function assertItemText(text: string): string {
    if (text.length < 1 || text.length > LIMITS.dreamItemText) {
      throw new ValidationError(`A frase vai de 1 a ${String(LIMITS.dreamItemText)} caracteres.`);
    }
    return text;
  }

  function assertFilePair(ownerId: string, cupolaId: string | null, pair: DreamFilePair): void {
    const rows = db
      .select({ id: files.id })
      .from(files)
      .where(and(inArray(files.id, [pair.fileId, pair.thumbFileId]), isNull(files.deletedAt)))
      .all();
    const found = new Set(rows.map((row) => row.id));
    if (!found.has(pair.fileId) || !found.has(pair.thumbFileId)) {
      throw new NotFoundError(MISSING_FILE_MESSAGE);
    }
    const owners = db
      .select({ id: files.id, userId: files.userId })
      .from(files)
      .where(inArray(files.id, [pair.fileId, pair.thumbFileId]))
      .all();
    for (const file of owners) {
      const inScope =
        file.userId === ownerId ||
        (cupolaId !== null && cupolaScopeRole(db, file.userId, cupolaId) !== null);
      if (!inScope) {
        throw new NotFoundError(MISSING_FILE_MESSAGE);
      }
    }
  }

  function nextItemZ(boardId: string): number {
    const row = db
      .select({ value: sql<number>`coalesce(max(${dreamBoardItems.z}), -1)` })
      .from(dreamBoardItems)
      .where(and(eq(dreamBoardItems.boardId, boardId), isNull(dreamBoardItems.deletedAt)))
      .get();
    return (row?.value ?? -1) + 1;
  }

  function nextMosaic(boardId: string): number {
    const row = db
      .select({ value: sql<number>`coalesce(max(${dreamBoardItems.mosaicPosition}), -1)` })
      .from(dreamBoardItems)
      .where(and(eq(dreamBoardItems.boardId, boardId), isNull(dreamBoardItems.deletedAt)))
      .get();
    return (row?.value ?? -1) + 1;
  }

  function assertItemCount(boardId: string): void {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(dreamBoardItems)
      .where(and(eq(dreamBoardItems.boardId, boardId), isNull(dreamBoardItems.deletedAt)))
      .get();
    if ((row?.n ?? 0) >= LIMITS.dreamBoardItems) {
      throw new ConflictError(TOO_MANY_ITEMS_MESSAGE);
    }
  }

  function assertBoardCount(ownerId: string, cupolaId: string | null): void {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(dreamBoards)
      .where(scopeWhere(ownerId, cupolaId))
      .get();
    if ((row?.n ?? 0) >= LIMITS.dreamBoards) {
      throw new ConflictError(TOO_MANY_BOARDS_MESSAGE);
    }
  }

  function recordLayout(
    ctx: Ctx,
    boardId: string,
    before: JsonObject,
    after: JsonObject,
    now: number,
  ): void {
    const recent = db
      .select()
      .from(activityLog)
      .where(
        and(
          eq(activityLog.userId, ctx.userId),
          eq(activityLog.entityType, DREAM_BOARD_LAYOUT_TYPE),
          eq(activityLog.entityId, boardId),
          isNull(activityLog.undoneAt),
          isNull(activityLog.undoOfId),
          gte(activityLog.createdAt, now - LAYOUT_GROUP_MS),
        ),
      )
      .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
      .get();
    if (recent !== undefined) {
      db.update(activityLog)
        .set({
          createdAt: now,
          updatedAt: now,
          afterJson: after,
          requestId: ctx.requestId,
        })
        .where(eq(activityLog.id, recent.id))
        .run();
      return;
    }
    db.insert(activityLog)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        actorType: ctx.actor.type,
        actorId: ctx.actor.id ?? null,
        action: 'update',
        entityType: DREAM_BOARD_LAYOUT_TYPE,
        entityId: boardId,
        summary: 'Layout do quadro alterado',
        beforeJson: before,
        afterJson: after,
        requestId: ctx.requestId,
        undoOfId: null,
        undoable: true,
      })
      .run();
  }

  function ensureMainRow(ctx: Ctx): DreamBoardRow {
    const existing = mainBoard(db, ctx.userId, null);
    if (existing !== undefined) {
      return existing;
    }
    const id = newId();
    const now = ctx.now();
    try {
      db.run(
        sql`insert into dream_boards (id, user_id, cupola_id, name, is_main, background, background_file_id, background_thumb_file_id, layout_revision, position, revision, created_at, updated_at, deleted_at)
          select ${id}, ${ctx.userId}, null, ${MAIN_BOARD_NAME}, 1, 'paper', null, null, 1, 0, 1, ${now}, ${now}, null
          where not exists (select 1 from dream_boards where user_id = ${ctx.userId} and cupola_id is null and is_main = 1 and deleted_at is null)`,
      );
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
    }
    const created = mainBoard(db, ctx.userId, null);
    if (created === undefined) {
      throw new ConflictError(MISSING_BOARD_MESSAGE);
    }
    return created;
  }

  const service: DreamBoardsService = {
    list(ctx, query) {
      if (
        query.cupolaId !== undefined &&
        cupolaScopeRole(db, ctx.userId, query.cupolaId) === null
      ) {
        throw new NotFoundError(MISSING_CUPOLA_MESSAGE);
      }
      if (query.cupolaId === undefined) {
        ensureMainRow(ctx);
      }
      const conditions: SQL[] = [isNull(dreamBoards.deletedAt), visibleBoards(ctx)];
      if (query.cupolaId !== undefined) {
        conditions.push(eq(dreamBoards.cupolaId, query.cupolaId));
      }
      const rows = db
        .select()
        .from(dreamBoards)
        .where(and(...conditions))
        .orderBy(asc(dreamBoards.position), asc(dreamBoards.id))
        .all();
      const counts = readCounts(rows.map((row) => row.id));
      const roles = rolesOf(ctx);
      return {
        items: rows.map((row) =>
          toBoard(
            row,
            row.cupolaId === null ? null : (roles.get(row.cupolaId) ?? null),
            counts.get(row.id) ?? emptyCounts(),
          ),
        ),
      };
    },

    get(ctx, id) {
      const access = requireBoard(db, ctx, id, 'viewer');
      return detailOf(ctx, access.row);
    },

    ensureMain(ctx) {
      return boardOf(ctx, ensureMainRow(ctx));
    },

    create(ctx, input) {
      const cupolaId = input.cupolaId ?? null;
      const ownerId = ctx.userId;
      if (cupolaId !== null) {
        const role = cupolaScopeRole(db, ctx.userId, cupolaId);
        if (role === null) {
          throw new NotFoundError(MISSING_CUPOLA_MESSAGE);
        }
        assertRole(role, 'editor');
      }
      if (input.background === 'image' && input.upload !== undefined && input.upload !== null) {
        assertFilePair(ownerId, cupolaId, input.upload);
      }
      if (input.background === 'image' && (input.upload === undefined || input.upload === null)) {
        throw new ValidationError('Fundo com imagem exige o par de arquivos.');
      }
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'dream_board', entityId: id, summary: 'Quadro criado' },
        () => {
          assertBoardCount(ownerId, cupolaId);
          const now = ctx.now();
          const isMain = mainBoard(db, ownerId, cupolaId) === undefined;
          const position = db
            .select({ value: sql<number>`coalesce(max(${dreamBoards.position}), -1)` })
            .from(dreamBoards)
            .where(scopeWhere(ownerId, cupolaId))
            .get();
          const insert = (main: boolean): void => {
            db.insert(dreamBoards)
              .values({
                id,
                userId: ownerId,
                createdAt: now,
                updatedAt: now,
                cupolaId,
                name: input.name,
                isMain: main,
                background: input.background,
                backgroundFileId:
                  input.background === 'image' ? (input.upload?.fileId ?? null) : null,
                backgroundThumbFileId:
                  input.background === 'image' ? (input.upload?.thumbFileId ?? null) : null,
                layoutRevision: 1,
                position: (position?.value ?? -1) + 1,
                revision: 1,
              })
              .run();
          };
          try {
            insert(isMain);
          } catch (error) {
            if (!isUniqueViolation(error) || !isMain) {
              throw error;
            }
            insert(false);
          }
          return detailOf(ctx, liveBoard(id));
        },
      );
    },

    reorder(ctx, ids) {
      const rows = ids.map((id) => requireBoard(db, ctx, id, 'editor').row);
      const first = rows[0];
      if (first === undefined) {
        return;
      }
      for (const row of rows) {
        if (
          row.cupolaId !== first.cupolaId ||
          (first.cupolaId === null && row.userId !== first.userId)
        ) {
          throw new ValidationError('A ordem mistura escopos.');
        }
      }
      const scopeId = first.cupolaId ?? ctx.userId;
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: BOARD_EDIT_TYPE,
          entityId: scopeId,
          summary: 'Ordem dos quadros alterada',
          snapshot: () => boardEditSnapshot(db, scopeId),
        },
        () => {
          const now = ctx.now();
          rows.forEach((row, position) => {
            if (row.position !== position) {
              db.update(dreamBoards)
                .set({ position, revision: row.revision + 1, ...touch(now) })
                .where(eq(dreamBoards.id, row.id))
                .run();
            }
          });
        },
      );
    },

    update(ctx, id, baseRevision, patch) {
      const access = requireBoard(db, ctx, id, 'editor');
      const row = access.row;
      if (row.revision !== baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: BOARD_EDIT_TYPE,
          entityId: id,
          summary: 'Quadro alterado',
          snapshot: () => boardEditSnapshot(db, id),
        },
        () => {
          db.update(dreamBoards)
            .set({ name: patch.name, revision: row.revision + 1, ...touch(ctx.now()) })
            .where(eq(dreamBoards.id, id))
            .run();
        },
      );
      return detailOf(ctx, liveBoard(id));
    },

    remove(ctx, id) {
      const access = requireBoard(db, ctx, id, 'owner');
      const row = access.row;
      const mainBoardId = core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: DREAM_BOARD_DELETE_TYPE,
          entityId: id,
          summary: 'Quadro excluído',
          snapshot: () => dreamBoardDeleteSnapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          db.update(dreamBoardItems)
            .set(softDelete(now))
            .where(and(eq(dreamBoardItems.boardId, id), isNull(dreamBoardItems.deletedAt)))
            .run();
          db.update(dreamBoards).set(softDelete(now)).where(eq(dreamBoards.id, id)).run();
          if (!row.isMain) {
            return null;
          }
          const candidate = db
            .select()
            .from(dreamBoards)
            .where(scopeWhere(row.userId, row.cupolaId))
            .orderBy(asc(dreamBoards.position), asc(dreamBoards.id))
            .get();
          if (candidate === undefined) {
            return null;
          }
          db.update(dreamBoards)
            .set({ isMain: true, revision: candidate.revision + 1, ...touch(now) })
            .where(eq(dreamBoards.id, candidate.id))
            .run();
          return candidate.id;
        },
      );
      return { mainBoardId };
    },

    setMain(ctx, id) {
      const access = requireBoard(db, ctx, id, 'owner');
      const row = access.row;
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: BOARD_MAIN_TYPE,
          entityId: id,
          summary: 'Quadro principal alterado',
          snapshot: () => boardMainSnapshot(db, id),
        },
        () => {
          const now = ctx.now();
          try {
            db.update(dreamBoards)
              .set({ isMain: false, ...touch(now) })
              .where(
                and(
                  scopeWhere(row.userId, row.cupolaId),
                  eq(dreamBoards.isMain, true),
                  ne(dreamBoards.id, id),
                ),
              )
              .run();
            db.update(dreamBoards)
              .set({ isMain: true, revision: row.revision + 1, ...touch(now) })
              .where(eq(dreamBoards.id, id))
              .run();
          } catch (error) {
            if (isUniqueViolation(error)) {
              throw new ConflictError(MAIN_CONFLICT_MESSAGE);
            }
            throw error;
          }
        },
      );
      return detailOf(ctx, liveBoard(id));
    },

    setBackground(ctx, id, input) {
      const access = requireBoard(db, ctx, id, 'editor');
      const row = access.row;
      if (input.background === 'image' && input.upload !== undefined && input.upload !== null) {
        assertFilePair(row.userId, row.cupolaId, input.upload);
      }
      if (input.background === 'image' && (input.upload === undefined || input.upload === null)) {
        throw new ValidationError('Fundo com imagem exige o par de arquivos.');
      }
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: BOARD_EDIT_TYPE,
          entityId: id,
          summary: 'Fundo do quadro alterado',
          snapshot: () => boardEditSnapshot(db, id),
        },
        () => {
          const image = input.background === 'image';
          const next = image ? [input.upload?.fileId, input.upload?.thumbFileId] : [];
          softDeleteFiles(
            db,
            [row.backgroundFileId, row.backgroundThumbFileId],
            next.filter((id): id is string => id !== undefined),
            ctx.now(),
          );
          db.update(dreamBoards)
            .set({
              background: input.background,
              backgroundFileId: image ? (input.upload?.fileId ?? null) : null,
              backgroundThumbFileId: image ? (input.upload?.thumbFileId ?? null) : null,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(dreamBoards.id, id))
            .run();
        },
      );
      return detailOf(ctx, liveBoard(id));
    },

    addItem(ctx, id, input) {
      const access = requireBoard(db, ctx, id, 'editor');
      const row = access.row;
      assertItemCount(id);
      let dreamId: string | null = null;
      let text: string | null = null;
      let textStyle: DreamTextStyle | null = null;
      let upload: {
        readonly fileId: string;
        readonly thumbFileId: string;
        readonly source: 'upload' | 'app' | 'openverse';
        readonly credit: unknown;
      } | null = null;
      if (input.kind === 'dream') {
        const dream = db
          .select()
          .from(dreams)
          .where(and(eq(dreams.id, input.dreamId), isNull(dreams.deletedAt)))
          .get();
        if (dream === undefined) {
          throw new NotFoundError('Sonho não encontrado.');
        }
        const sameScope =
          dream.cupolaId === row.cupolaId && (row.cupolaId !== null || dream.userId === row.userId);
        if (!sameScope) {
          throw new ValidationError(CROSS_SCOPE_MESSAGE);
        }
        const duplicate = db
          .select({ id: dreamBoardItems.id })
          .from(dreamBoardItems)
          .where(
            and(
              eq(dreamBoardItems.boardId, id),
              eq(dreamBoardItems.dreamId, input.dreamId),
              isNull(dreamBoardItems.deletedAt),
            ),
          )
          .get();
        if (duplicate !== undefined) {
          throw new ConflictError(DUPLICATE_ITEM_MESSAGE);
        }
        dreamId = input.dreamId;
      } else if (input.kind === 'text') {
        text = assertItemText(input.text);
        textStyle = input.textStyle ?? 'phrase';
      } else {
        assertFilePair(row.userId, row.cupolaId, input.upload);
        upload = {
          fileId: input.upload.fileId,
          thumbFileId: input.upload.thumbFileId,
          source: input.upload.source,
          credit: input.upload.credit ?? null,
        };
      }
      const geometry = input.geometry === undefined ? null : clampGeometry(input.geometry);
      const itemId = newId();
      core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'dream_board_item',
          entityId: itemId,
          summary: 'Item adicionado ao quadro',
        },
        () => {
          const now = ctx.now();
          try {
            db.insert(dreamBoardItems)
              .values({
                id: itemId,
                userId: row.userId,
                createdAt: now,
                updatedAt: now,
                boardId: id,
                kind: input.kind,
                dreamId,
                text,
                textStyle,
                imageFileId: upload?.fileId ?? null,
                imageThumbFileId: upload?.thumbFileId ?? null,
                imageSource: upload === null ? null : upload.source,
                creditCreator: extractCredit(upload?.credit, 'creator'),
                creditCreatorUrl: extractCredit(upload?.credit, 'creatorUrl'),
                creditLicense: extractCredit(
                  upload?.credit,
                  'license',
                ) as DreamBoardItemRow['creditLicense'],
                creditLicenseVersion: extractCredit(upload?.credit, 'licenseVersion'),
                creditLicenseUrl: extractCredit(upload?.credit, 'licenseUrl'),
                creditLandingUrl: extractCredit(upload?.credit, 'landingUrl'),
                creditSourceId: extractCredit(upload?.credit, 'sourceId'),
                x: geometry?.x ?? 0,
                y: geometry?.y ?? 0,
                width: geometry?.width ?? 240,
                height: geometry?.height ?? 180,
                rotation: geometry?.rotation ?? 0,
                z: geometry?.z ?? nextItemZ(id),
                mosaicPosition: nextMosaic(id),
                revision: 1,
              })
              .run();
          } catch (error) {
            if (isUniqueViolation(error)) {
              throw new ConflictError(DUPLICATE_ITEM_MESSAGE);
            }
            throw error;
          }
        },
      );
      return toItem(requireItem(db, ctx, id, itemId, 'editor').row);
    },

    updateItem(ctx, id, itemId, baseRevision, patch) {
      const access = requireItem(db, ctx, id, itemId, 'editor');
      const item = access.row;
      if (item.revision !== baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: item.revision,
          updatedAt: item.updatedAt,
        });
      }
      if (item.kind !== 'text') {
        throw new ValidationError('Só frases mudam de texto.');
      }
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'dream_board_item',
          entityId: itemId,
          summary: 'Item do quadro alterado',
        },
        () => {
          db.update(dreamBoardItems)
            .set({
              text: patch.text === undefined ? item.text : assertItemText(patch.text),
              textStyle: patch.textStyle === undefined ? item.textStyle : patch.textStyle,
              revision: item.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(dreamBoardItems.id, itemId))
            .run();
        },
      );
      return toItem(requireItem(db, ctx, id, itemId, 'editor').row);
    },

    removeItem(ctx, id, itemId) {
      requireItem(db, ctx, id, itemId, 'editor');
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: ITEM_DELETE_TYPE,
          entityId: itemId,
          summary: 'Item retirado do quadro',
          snapshot: () => itemSnapshot(db, itemId),
        },
        () => {
          db.update(dreamBoardItems)
            .set(softDelete(ctx.now()))
            .where(eq(dreamBoardItems.id, itemId))
            .run();
        },
      );
    },

    saveLayout(ctx, id, layoutRevision, items) {
      const access = requireBoard(db, ctx, id, 'editor');
      const row = access.row;
      if (row.layoutRevision !== layoutRevision) {
        throw new ConflictError(LAYOUT_CONFLICT_MESSAGE, {
          currentRevision: row.layoutRevision,
        });
      }
      const wanted = items.map((entry) => entry.id);
      const rows =
        wanted.length === 0
          ? []
          : db
              .select()
              .from(dreamBoardItems)
              .where(
                and(
                  inArray(dreamBoardItems.id, wanted),
                  eq(dreamBoardItems.boardId, id),
                  isNull(dreamBoardItems.deletedAt),
                ),
              )
              .all();
      const byId = new Map(rows.map((item) => [item.id, item]));
      const resolved = items.map((entry) => {
        const item = byId.get(entry.id);
        if (item === undefined) {
          throw new NotFoundError(MISSING_ITEM_MESSAGE);
        }
        return { item, geometry: clampGeometry(entry) };
      });
      const before = dreamBoardLayoutSnapshot(db, ctx.userId, id);
      core.transaction(() => {
        const now = ctx.now();
        if (resolved.length > 0) {
          const payload = JSON.stringify(
            resolved.map(({ item, geometry }) => ({
              id: item.id,
              x: geometry.x,
              y: geometry.y,
              width: geometry.width,
              height: geometry.height,
              rotation: geometry.rotation,
              z: geometry.z,
            })),
          );
          db.run(sql`update dream_board_items
            set x = cast(json_extract(j.value, '$.x') as integer),
                y = cast(json_extract(j.value, '$.y') as integer),
                width = cast(json_extract(j.value, '$.width') as integer),
                height = cast(json_extract(j.value, '$.height') as integer),
                rotation = cast(json_extract(j.value, '$.rotation') as integer),
                z = cast(json_extract(j.value, '$.z') as integer),
                revision = revision + 1,
                updated_at = ${now}
            from json_each(${payload}) as j
            where dream_board_items.id = json_extract(j.value, '$.id')`);
        }
        db.update(dreamBoards)
          .set({ layoutRevision: row.layoutRevision + 1, ...touch(now) })
          .where(eq(dreamBoards.id, id))
          .run();
        const after = dreamBoardLayoutSnapshot(db, ctx.userId, id);
        if (before !== null && after !== null) {
          recordLayout(ctx, id, before, after, now);
        }
      });
      return detailOf(ctx, liveBoard(id));
    },

    moveMosaic(ctx, id, itemId, input) {
      const access = requireBoard(db, ctx, id, 'editor');
      const row = access.row;
      if (row.layoutRevision !== input.layoutRevision) {
        throw new ConflictError(LAYOUT_CONFLICT_MESSAGE, {
          currentRevision: row.layoutRevision,
        });
      }
      requireItem(db, ctx, id, itemId, 'editor');
      if (input.beforeId !== null) {
        requireItem(db, ctx, id, input.beforeId, 'editor');
        if (input.beforeId === itemId) {
          return detailOf(ctx, row);
        }
      }
      const order = db
        .select({ id: dreamBoardItems.id })
        .from(dreamBoardItems)
        .where(and(eq(dreamBoardItems.boardId, id), isNull(dreamBoardItems.deletedAt)))
        .orderBy(asc(dreamBoardItems.mosaicPosition), asc(dreamBoardItems.id))
        .all()
        .map((entry) => entry.id);
      const next = order.filter((entry) => entry !== itemId);
      const index = input.beforeId === null ? next.length : next.indexOf(input.beforeId);
      next.splice(index < 0 ? next.length : index, 0, itemId);
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: BOARD_MOSAIC_TYPE,
          entityId: id,
          summary: 'Ordem do mosaico alterada',
          snapshot: () => boardMosaicSnapshot(db, id),
        },
        () => {
          const now = ctx.now();
          next.forEach((entryId, position) => {
            const current = db
              .select()
              .from(dreamBoardItems)
              .where(eq(dreamBoardItems.id, entryId))
              .get();
            if (current === undefined || current.mosaicPosition === position) {
              return;
            }
            db.update(dreamBoardItems)
              .set({ mosaicPosition: position, revision: current.revision + 1, ...touch(now) })
              .where(eq(dreamBoardItems.id, entryId))
              .run();
          });
          db.update(dreamBoards)
            .set({ layoutRevision: row.layoutRevision + 1, ...touch(now) })
            .where(eq(dreamBoards.id, id))
            .run();
        },
      );
      return detailOf(ctx, liveBoard(id));
    },

    visit(ctx) {
      const now = ctx.now();
      const zone = userTimeZone(db, ctx.userId);
      const today = formatDay(now, zone);
      const stored = db
        .select()
        .from(settings)
        .where(
          and(
            eq(settings.userId, ctx.userId),
            eq(settings.key, LAST_VISIT_KEY),
            isNull(settings.deletedAt),
          ),
        )
        .get();
      const last = stored?.valueJson;
      if (typeof last === 'number' && formatDay(last, zone) === today) {
        return;
      }
      if (stored === undefined) {
        db.insert(settings)
          .values({
            id: newId(),
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            key: LAST_VISIT_KEY,
            valueJson: now,
          })
          .run();
      } else {
        db.update(settings)
          .set({ valueJson: now, ...touch(now) })
          .where(eq(settings.id, stored.id))
          .run();
      }
      reminders.clearPendingForUserItem(ctx.userId, 'dream_revisit', ctx.userId);
    },
  };

  return service;
}

function softDeleteFiles(
  db: CupulaDatabase,
  previous: readonly (string | null)[],
  next: readonly string[],
  now: number,
): void {
  const keep = new Set(next);
  const ids = previous.filter((id): id is string => id !== null && !keep.has(id));
  if (ids.length === 0) {
    return;
  }
  db.update(files).set(softDelete(now)).where(inArray(files.id, ids)).run();
}

function itemSnapshot(db: CupulaDatabase, itemId: string): JsonObject {
  const row = db.select().from(dreamBoardItems).where(eq(dreamBoardItems.id, itemId)).get();
  return { kind: 'item', item: row === undefined ? null : toJsonObject(row) };
}

function itemDeleteUndo(core: Core): UndoHandler {
  return {
    type: ITEM_DELETE_TYPE,
    snapshot(db, _userId, itemId) {
      return itemSnapshot(db, itemId);
    },
    restore(db, userId, itemId, snapshot, now) {
      const row = snapshot.item;
      if (row === null || row === undefined || typeof row !== 'object') {
        return;
      }
      core.registry.applySnapshot(db, dreamBoardItemEntity, userId, itemId, row as JsonObject, now);
    },
  };
}

function extractCredit(credit: unknown, key: string): string | null {
  if (credit === null || credit === undefined || typeof credit !== 'object') {
    return null;
  }
  const value = (credit as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : null;
}

function boardEditSnapshot(db: CupulaDatabase, scopeId: string): JsonObject {
  const row = db.select().from(dreamBoards).where(eq(dreamBoards.id, scopeId)).get();
  if (row === undefined) {
    const cupola = db
      .select({ id: cupolas.id })
      .from(cupolas)
      .where(and(eq(cupolas.id, scopeId), isNull(cupolas.deletedAt)))
      .get();
    const scope =
      cupola === undefined
        ? and(eq(dreamBoards.userId, scopeId), isNull(dreamBoards.cupolaId))
        : eq(dreamBoards.cupolaId, scopeId);
    const positions = db
      .select({
        id: dreamBoards.id,
        position: dreamBoards.position,
        revision: dreamBoards.revision,
      })
      .from(dreamBoards)
      .where(and(scope, isNull(dreamBoards.deletedAt)))
      .orderBy(asc(dreamBoards.position), asc(dreamBoards.id))
      .all();
    return {
      kind: 'order',
      positions: positions.map((entry) => ({
        id: entry.id,
        position: entry.position,
        revision: entry.revision,
      })),
    };
  }
  const fileIds = [row.backgroundFileId, row.backgroundThumbFileId].filter(
    (id): id is string => id !== null,
  );
  return {
    kind: 'board',
    board: toJsonObject(row),
    files:
      fileIds.length === 0
        ? []
        : db.select().from(files).where(inArray(files.id, fileIds)).all().map(toJsonObject),
  };
}

function boardMainSnapshot(db: CupulaDatabase, boardId: string): JsonObject {
  const row = db.select().from(dreamBoards).where(eq(dreamBoards.id, boardId)).get();
  if (row === undefined) {
    return { kind: 'main', boards: [] };
  }
  const rows = db
    .select({
      id: dreamBoards.id,
      isMain: dreamBoards.isMain,
      revision: dreamBoards.revision,
    })
    .from(dreamBoards)
    .where(scopeWhere(row.userId, row.cupolaId))
    .orderBy(asc(dreamBoards.position), asc(dreamBoards.id))
    .all();
  return {
    kind: 'main',
    boards: rows.map((entry) => ({
      id: entry.id,
      isMain: entry.isMain,
      revision: entry.revision,
    })),
  };
}

function boardMosaicSnapshot(db: CupulaDatabase, boardId: string): JsonObject {
  const board = db.select().from(dreamBoards).where(eq(dreamBoards.id, boardId)).get();
  const items = db
    .select({
      id: dreamBoardItems.id,
      mosaicPosition: dreamBoardItems.mosaicPosition,
      revision: dreamBoardItems.revision,
    })
    .from(dreamBoardItems)
    .where(and(eq(dreamBoardItems.boardId, boardId), isNull(dreamBoardItems.deletedAt)))
    .orderBy(asc(dreamBoardItems.mosaicPosition), asc(dreamBoardItems.id))
    .all();
  return {
    kind: 'mosaic',
    boardId,
    layoutRevision: board?.layoutRevision ?? 1,
    items: items.map((entry) => ({
      id: entry.id,
      mosaicPosition: entry.mosaicPosition,
      revision: entry.revision,
    })),
  };
}

function boardEditUndo(core: Core): UndoHandler {
  return {
    type: BOARD_EDIT_TYPE,
    snapshot(db, _userId, boardId) {
      return boardEditSnapshot(db, boardId);
    },
    restore(db, userId, boardId, snapshot, now) {
      if (snapshot.kind === 'order') {
        for (const entry of readSnapshotObjects(snapshot.positions)) {
          if (typeof entry.id !== 'string') {
            continue;
          }
          db.update(dreamBoards)
            .set({
              position: typeof entry.position === 'number' ? entry.position : 0,
              revision: typeof entry.revision === 'number' ? entry.revision : 1,
              updatedAt: now,
            })
            .where(eq(dreamBoards.id, entry.id))
            .run();
        }
        return;
      }
      const row = snapshot.board;
      if (row === null || row === undefined || typeof row !== 'object') {
        return;
      }
      core.registry.applySnapshot(db, dreamBoardEntity, userId, boardId, row as JsonObject, now);
      for (const file of readSnapshotObjects(snapshot.files)) {
        if (typeof file.id !== 'string') {
          continue;
        }
        core.registry.applySnapshot(db, core.registry.get('file'), userId, file.id, file, now);
      }
    },
  };
}

function boardMainUndo(): UndoHandler {
  return {
    type: BOARD_MAIN_TYPE,
    snapshot(db, _userId, boardId) {
      return boardMainSnapshot(db, boardId);
    },
    restore(db, _userId, _boardId, snapshot, now) {
      const boards = readSnapshotObjects(snapshot.boards);
      for (const entry of boards) {
        if (typeof entry.id !== 'string') {
          continue;
        }
        db.update(dreamBoards)
          .set({ isMain: false, updatedAt: now })
          .where(eq(dreamBoards.id, entry.id))
          .run();
      }
      for (const entry of boards) {
        if (typeof entry.id !== 'string' || entry.isMain !== true) {
          continue;
        }
        db.update(dreamBoards)
          .set({
            isMain: true,
            revision: typeof entry.revision === 'number' ? entry.revision : 1,
            updatedAt: now,
          })
          .where(eq(dreamBoards.id, entry.id))
          .run();
      }
    },
  };
}

function boardMosaicUndo(): UndoHandler {
  return {
    type: BOARD_MOSAIC_TYPE,
    snapshot(db, _userId, boardId) {
      return boardMosaicSnapshot(db, boardId);
    },
    restore(db, _userId, boardId, snapshot, now) {
      for (const entry of readSnapshotObjects(snapshot.items)) {
        if (typeof entry.id !== 'string') {
          continue;
        }
        db.update(dreamBoardItems)
          .set({
            mosaicPosition: typeof entry.mosaicPosition === 'number' ? entry.mosaicPosition : 0,
            revision: typeof entry.revision === 'number' ? entry.revision : 1,
            updatedAt: now,
          })
          .where(eq(dreamBoardItems.id, entry.id))
          .run();
      }
      if (typeof snapshot.layoutRevision === 'number') {
        db.update(dreamBoards)
          .set({ layoutRevision: snapshot.layoutRevision, updatedAt: now })
          .where(eq(dreamBoards.id, boardId))
          .run();
      }
    },
  };
}
