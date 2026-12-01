import { createHash } from 'node:crypto';
import { and, eq, getTableColumns, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnySQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { CupulaDatabase, JsonObject, JsonValue } from '@cupula/db';
import type { Core } from './core.ts';
import { ConflictError, NotFoundError, ValidationError } from './errors.ts';

export type EntityTable = SQLiteTable & {
  id: AnySQLiteColumn;
  userId: AnySQLiteColumn;
  createdAt: AnySQLiteColumn;
  updatedAt: AnySQLiteColumn;
  deletedAt: AnySQLiteColumn;
};

export interface SearchDoc {
  title: string;
  body: string;
}

export interface EntityDefinition {
  readonly type: string;
  readonly table: EntityTable;
  readonly linkable: boolean;
  readonly undoable: boolean;
  readonly searchDoc?: (row: JsonObject, db: CupulaDatabase) => SearchDoc | null;
  readonly contentColumns?: readonly string[];
}

function contentMetadata(value: JsonValue | undefined): { bytes: number; sha256: string } | null {
  if (value === null || value === undefined) {
    return null;
  }
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  return {
    bytes: Buffer.byteLength(serialized, 'utf8'),
    sha256: createHash('sha256').update(serialized, 'utf8').digest('hex'),
  };
}

export function redactActivityRow(definition: EntityDefinition, row: JsonObject): JsonObject {
  const columns = definition.contentColumns;
  if (columns === undefined || columns.length === 0) {
    return row;
  }
  const content = new Set(columns);
  const result: JsonObject = {};
  for (const [key, value] of Object.entries(row)) {
    if (!content.has(key)) {
      result[key] = value;
      continue;
    }
    const metadata = contentMetadata(value);
    if (metadata !== null) {
      result[`${key}Bytes`] = metadata.bytes;
      result[`${key}Sha256`] = metadata.sha256;
    }
  }
  return result;
}

export interface UndoHandler {
  readonly type: string;
  snapshot(db: CupulaDatabase, userId: string, entityId: string): JsonObject | null;
  restore(
    db: CupulaDatabase,
    userId: string,
    entityId: string,
    snapshot: JsonObject,
    now: number,
  ): void;
  readonly resync?: (
    db: CupulaDatabase,
    userId: string,
    entityId: string,
    snapshot: JsonObject,
    core: Core,
  ) => void;
}

function sameJson(
  a: JsonValue | undefined,
  b: JsonValue | undefined,
  ignore: ReadonlySet<string>,
): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => sameJson(item, b[index], ignore))
    );
  }
  if (typeof a === 'object' && typeof b === 'object') {
    return sameSnapshot(a, b, ignore);
  }
  return false;
}

export function sameSnapshot(
  a: JsonObject,
  b: JsonObject,
  ignore: ReadonlySet<string> = new Set(['updatedAt']),
): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (!ignore.has(key) && !sameJson(a[key], b[key], ignore)) {
      return false;
    }
  }
  return true;
}

const IMMUTABLE_COLUMNS = new Set(['id', 'userId', 'createdAt']);

function toJsonValue(value: unknown): JsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(toJsonValue);
  }
  if (typeof value === 'object') {
    return toJsonObject(value);
  }
  throw new TypeError('Valor sem representação em JSON no retrato do registro.');
}

export function toJsonObject(value: object): JsonObject {
  const result: JsonObject = {};
  for (const [key, cell] of Object.entries(value)) {
    if (cell !== undefined) {
      result[key] = toJsonValue(cell);
    }
  }
  return result;
}

export function assertBelowLimit(
  db: CupulaDatabase,
  table: EntityTable,
  userId: string,
  limit: number,
  message: string,
): void {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(table)
    .where(and(eq(table.userId, userId), isNull(table.deletedAt)))
    .get();
  if ((row?.n ?? 0) >= limit) {
    throw new ConflictError(message);
  }
}

export class EntityRegistry {
  readonly #definitions = new Map<string, EntityDefinition>();
  readonly #undoHandlers = new Map<string, UndoHandler>();

  register(definition: EntityDefinition): void {
    if (this.#definitions.has(definition.type) || this.#undoHandlers.has(definition.type)) {
      throw new Error(`Tipo de entidade registrado duas vezes: ${definition.type}`);
    }
    this.#definitions.set(definition.type, definition);
  }

  registerUndoHandler(handler: UndoHandler): void {
    if (this.#definitions.has(handler.type) || this.#undoHandlers.has(handler.type)) {
      throw new Error(`Tipo de entidade registrado duas vezes: ${handler.type}`);
    }
    this.#undoHandlers.set(handler.type, handler);
  }

  findUndoHandler(type: string): UndoHandler | undefined {
    return this.#undoHandlers.get(type);
  }

  find(type: string): EntityDefinition | undefined {
    return this.#definitions.get(type);
  }

  get(type: string): EntityDefinition {
    const definition = this.#definitions.get(type);
    if (definition === undefined) {
      throw new ValidationError('Tipo de entidade desconhecido.');
    }
    return definition;
  }

  types(): string[] {
    return [...this.#definitions.keys()];
  }

  searchableTypes(): string[] {
    return [...this.#definitions.values()]
      .filter((definition) => definition.searchDoc !== undefined)
      .map((definition) => definition.type);
  }

  snapshot(
    db: CupulaDatabase,
    definition: EntityDefinition,
    _userId: string,
    id: string,
  ): JsonObject | null {
    const row = this.rawRow(db, definition, id);
    return row === null ? null : redactActivityRow(definition, row);
  }

  rawRow(db: CupulaDatabase, definition: EntityDefinition, id: string): JsonObject | null {
    const { table } = definition;
    const row = db.select().from(table).where(eq(table.id, id)).get();
    return row === undefined ? null : toJsonObject(row);
  }

  liveRows(db: CupulaDatabase, definition: EntityDefinition, userId: string): JsonObject[] {
    const { table } = definition;
    return db
      .select()
      .from(table)
      .where(and(eq(table.userId, userId), isNull(table.deletedAt)))
      .all()
      .map(toJsonObject);
  }

  assertLinkable(db: CupulaDatabase, userId: string, type: string, id: string): void {
    const definition = this.get(type);
    if (!definition.linkable) {
      throw new ValidationError('Este tipo de entidade não aceita vínculos.');
    }
    const { table } = definition;
    const row = db
      .select({ id: table.id, deletedAt: table.deletedAt })
      .from(table)
      .where(and(eq(table.id, id), eq(table.userId, userId)))
      .get();
    if (row === undefined || row.deletedAt !== null) {
      throw new NotFoundError('O registro referenciado não existe.');
    }
  }

  setDeleted(
    db: CupulaDatabase,
    definition: EntityDefinition,
    _userId: string,
    id: string,
    deletedAt: number | null,
    now: number,
  ): void {
    const { table } = definition;
    db.run(
      sql`update ${table} set ${sql.identifier(table.deletedAt.name)} = ${deletedAt}, ${sql.identifier(table.updatedAt.name)} = ${now} where ${eq(table.id, id)}`,
    );
  }

  applySnapshot(
    db: CupulaDatabase,
    definition: EntityDefinition,
    _userId: string,
    id: string,
    snapshot: JsonObject,
    now: number,
  ): void {
    const { table } = definition;
    const assignments: SQL[] = [];
    for (const [key, column] of Object.entries(getTableColumns(table))) {
      if (IMMUTABLE_COLUMNS.has(key) || !Object.hasOwn(snapshot, key)) {
        continue;
      }
      const value: unknown = key === 'updatedAt' ? now : snapshot[key];
      const driverValue: unknown = value === null ? null : column.mapToDriverValue(value);
      assignments.push(sql`${sql.identifier(column.name)} = ${driverValue}`);
    }
    if (assignments.length === 0) {
      return;
    }
    db.run(sql`update ${table} set ${sql.join(assignments, sql`, `)} where ${eq(table.id, id)}`);
  }
}
