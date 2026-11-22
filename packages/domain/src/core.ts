import { and, eq, gt, lt, or } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { activityLog, newId, searchIndex } from '@cupula/db';
import type { ActivityAction, CupulaDatabase, DatabaseHandle, JsonObject } from '@cupula/db';
import type { FileStore } from '@cupula/storage';
import type { Clock, Ctx, Logger } from './ctx.ts';
import { ValidationError } from './errors.ts';
import type { EntityRegistry } from './registry.ts';

export interface MutationSpec {
  readonly action: ActivityAction;
  readonly entityType: string;
  readonly entityId: string;
  readonly summary: string;
  readonly snapshot?: () => JsonObject | null;
  readonly undoOfId?: string;
  readonly undoable?: boolean;
}

export interface CoreOptions {
  readonly handle: DatabaseHandle;
  readonly registry: EntityRegistry;
  readonly dataDir: string;
  readonly fileStore: FileStore;
  readonly filesKey: Buffer;
  readonly dbKey: Buffer;
  readonly logger: Logger;
  readonly now: Clock;
}

export interface MutationOutcome<T> {
  readonly result: T;
  readonly activityId: string;
}

export class Core {
  readonly handle: DatabaseHandle;
  readonly db: CupulaDatabase;
  readonly registry: EntityRegistry;
  readonly dataDir: string;
  readonly fileStore: FileStore;
  readonly filesKey: Buffer;
  readonly dbKey: Buffer;
  readonly logger: Logger;
  readonly now: Clock;

  constructor(options: CoreOptions) {
    this.handle = options.handle;
    this.db = options.handle.db;
    this.registry = options.registry;
    this.dataDir = options.dataDir;
    this.fileStore = options.fileStore;
    this.filesKey = options.filesKey;
    this.dbKey = options.dbKey;
    this.logger = options.logger;
    this.now = options.now;
  }

  transaction<T>(run: () => T): T {
    return this.handle.sqlite.transaction(run)();
  }

  mutate<T>(ctx: Ctx, spec: MutationSpec, run: () => T): T {
    return this.mutateWithActivity(ctx, spec, run).result;
  }

  mutateWithActivity<T>(ctx: Ctx, spec: MutationSpec, run: () => T): MutationOutcome<T> {
    return this.transaction(() => {
      const definition = this.registry.find(spec.entityType);
      const take =
        spec.snapshot ??
        ((): JsonObject | null => {
          if (definition === undefined) {
            throw new Error('Alteração de tipo não registrado precisa informar o retrato.');
          }
          return this.registry.snapshot(this.db, definition, ctx.userId, spec.entityId);
        });

      const before = take();
      const result = run();
      const after = take();

      const now = ctx.now();
      const activityId = newId();
      this.db
        .insert(activityLog)
        .values({
          id: activityId,
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          actorType: ctx.actor.type,
          actorId: ctx.actor.id ?? null,
          action: spec.action,
          entityType: spec.entityType,
          entityId: spec.entityId,
          summary: spec.summary,
          beforeJson: before,
          afterJson: after,
          requestId: ctx.requestId,
          undoOfId: spec.undoOfId ?? null,
          undoable: spec.undoable ?? true,
        })
        .run();

      if (definition?.searchDoc !== undefined) {
        const row =
          spec.snapshot === undefined
            ? after
            : this.registry.rawRow(this.db, definition, spec.entityId);
        const ownerId =
          row !== null && typeof row['userId'] === 'string' ? row['userId'] : ctx.userId;
        this.syncSearch(ownerId, spec.entityType, spec.entityId, row);
      }
      return { result, activityId };
    });
  }

  record(ctx: Ctx, spec: Omit<MutationSpec, 'snapshot' | 'action'>): void {
    this.mutate(ctx, { ...spec, action: 'custom', snapshot: () => null }, () => undefined);
  }

  syncSearch(userId: string, entityType: string, entityId: string, row: JsonObject | null): void {
    const definition = this.registry.find(entityType);
    if (definition?.searchDoc === undefined) {
      return;
    }
    const doc = row !== null && row.deletedAt === null ? definition.searchDoc(row, this.db) : null;
    if (doc === null) {
      searchIndex.remove(this.handle, { userId, entityType, entityId });
    } else {
      searchIndex.upsert(this.handle, { userId, entityType, entityId, ...doc }, this.now());
    }
  }
}

interface CursorPosition {
  createdAt: number;
  id: string;
}

export function encodeCursor(position: CursorPosition): string {
  return Buffer.from(`${position.createdAt}.${position.id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): CursorPosition {
  const text = Buffer.from(cursor, 'base64url').toString('utf8');
  const match = /^(\d{1,16})\.([0-9a-f-]{36})$/.exec(text);
  const createdAt = Number(match?.[1]);
  const id = match?.[2];
  if (id === undefined || !Number.isSafeInteger(createdAt)) {
    throw new ValidationError('Cursor de paginação inválido.');
  }
  return { createdAt, id };
}

export function afterCursor(
  table: { createdAt: AnySQLiteColumn; id: AnySQLiteColumn },
  cursor: string | undefined,
): SQL | undefined {
  return afterKeyCursor(table.createdAt, table.id, cursor, 'desc');
}

export function afterKeyCursor(
  key: AnySQLiteColumn,
  id: AnySQLiteColumn,
  cursor: string | undefined,
  direction: 'asc' | 'desc',
): SQL | undefined {
  if (cursor === undefined) {
    return undefined;
  }
  const position = decodeCursor(cursor);
  const past = direction === 'desc' ? lt : gt;
  return or(past(key, position.createdAt), and(eq(key, position.createdAt), past(id, position.id)));
}

export function toPage<Row extends CursorPosition, Item>(
  rows: readonly Row[],
  limit: number,
  map: (row: Row) => Item,
): { items: Item[]; nextCursor: string | null } {
  return toKeyPage(rows, limit, (row) => row.createdAt, map);
}

export function toKeyPage<Row extends { id: string }, Item>(
  rows: readonly Row[],
  limit: number,
  keyOf: (row: Row) => number,
  map: (row: Row) => Item,
): { items: Item[]; nextCursor: string | null } {
  const pageRows = rows.slice(0, limit);
  const last = pageRows.at(-1);
  return {
    items: pageRows.map(map),
    nextCursor:
      rows.length > limit && last !== undefined
        ? encodeCursor({ createdAt: keyOf(last), id: last.id })
        : null,
  };
}
