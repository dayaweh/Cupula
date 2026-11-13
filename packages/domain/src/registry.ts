import { and, eq, getTableColumns, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnySQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { CupulaDatabase, JsonObject, JsonValue } from '@cupula/db';
import { NotFoundError, ValidationError } from './errors.ts';

/** Tabela com as colunas padrão do contrato. */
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
  /** Pode ser origem ou destino de vínculos, tags e lembretes. */
  readonly linkable: boolean;
  /** As entradas de log deste tipo podem ser desfeitas pelo desfazer genérico. */
  readonly undoable: boolean;
  /** Como montar o documento de busca; ausente quando o tipo não é indexado. */
  readonly searchDoc?: (row: JsonObject) => SearchDoc | null;
}

// Nunca voltam atrás no desfazer: identidade e dono do registro não mudam.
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

/** Registro central `entityType → tabela`. Tipo desconhecido é erro de validação. */
export class EntityRegistry {
  readonly #definitions = new Map<string, EntityDefinition>();

  register(definition: EntityDefinition): void {
    if (this.#definitions.has(definition.type)) {
      throw new Error(`Tipo de entidade registrado duas vezes: ${definition.type}`);
    }
    this.#definitions.set(definition.type, definition);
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

  /** Linha inteira, inclusive se excluída logicamente; nulo se não existir para o usuário. */
  snapshot(
    db: CupulaDatabase,
    definition: EntityDefinition,
    userId: string,
    id: string,
  ): JsonObject | null {
    const { table } = definition;
    const row = db
      .select()
      .from(table)
      .where(and(eq(table.id, id), eq(table.userId, userId)))
      .get();
    return row === undefined ? null : toJsonObject(row);
  }

  /** Todas as linhas vivas do usuário (para reconstruir o índice de busca). */
  liveRows(db: CupulaDatabase, definition: EntityDefinition, userId: string): JsonObject[] {
    const { table } = definition;
    return db
      .select()
      .from(table)
      .where(and(eq(table.userId, userId), isNull(table.deletedAt)))
      .all()
      .map(toJsonObject);
  }

  /** Confere que o alvo de um vínculo, tag ou lembrete existe, é do usuário e está vivo. */
  assertLinkable(db: CupulaDatabase, userId: string, type: string, id: string): void {
    const definition = this.get(type);
    if (!definition.linkable) {
      throw new ValidationError('Este tipo de entidade não aceita vínculos.');
    }
    const row = this.snapshot(db, definition, userId, id);
    if (row === null || row.deletedAt !== null) {
      throw new NotFoundError('O registro referenciado não existe.');
    }
  }

  /** Muda só `deleted_at` (exclusão lógica ou restauração). */
  setDeleted(
    db: CupulaDatabase,
    definition: EntityDefinition,
    userId: string,
    id: string,
    deletedAt: number | null,
    now: number,
  ): void {
    const { table } = definition;
    db.run(
      sql`update ${table} set ${sql.identifier(table.deletedAt.name)} = ${deletedAt}, ${sql.identifier(table.updatedAt.name)} = ${now} where ${eq(table.id, id)} and ${eq(table.userId, userId)}`,
    );
  }

  /** Regrava as colunas mutáveis com os valores de um retrato anterior. */
  applySnapshot(
    db: CupulaDatabase,
    definition: EntityDefinition,
    userId: string,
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
      // Nulo não passa pelo mapeador: uma coluna JSON o transformaria no texto "null".
      const driverValue: unknown = value === null ? null : column.mapToDriverValue(value);
      assignments.push(sql`${sql.identifier(column.name)} = ${driverValue}`);
    }
    if (assignments.length === 0) {
      return;
    }
    db.run(
      sql`update ${table} set ${sql.join(assignments, sql`, `)} where ${eq(table.id, id)} and ${eq(table.userId, userId)}`,
    );
  }
}
