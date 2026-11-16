import { createHash } from 'node:crypto';
import { and, eq, getTableColumns, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnySQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { CupulaDatabase, JsonObject, JsonValue } from '@cupula/db';
import type { Core } from './core.ts';
import { ConflictError, NotFoundError, ValidationError } from './errors.ts';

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
  /**
   * Como montar o documento de busca; ausente quando o tipo não é indexado. Recebe o banco
   * porque o texto de uma página mora em `page_contents` e o registro só conhece a linha de
   * `pages` (contrato da fase 1, seção 4.1). Definições que não precisam dele ignoram o
   * parâmetro.
   */
  readonly searchDoc?: (row: JsonObject, db: CupulaDatabase) => SearchDoc | null;
  /**
   * Colunas com conteúdo do usuário que nunca podem entrar no retrato de `activity_log`
   * (SEG-1-01): o histórico guarda metadados — tamanho e hash — no lugar do valor. Continua
   * sendo um retrato comparável, e o desfazer de exclusão/restauração não depende delas.
   */
  readonly contentColumns?: readonly string[];
}

/** Conteúdo serializado de um valor de coluna de conteúdo, só para tamanho e hash. */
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

/**
 * Troca as colunas de conteúdo (`files.extractedText`, `note_templates.contentJson`) por
 * `...Bytes` e `...Sha256`. O valor original nunca é gravado no histórico nem exportado
 * (SEG-1-01); as duas metainformações bastam para detectar mudança.
 */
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

/**
 * Desfazer de um estado que não é uma linha de tabela (por exemplo, a ordem das áreas da
 * vida). O retrato precisa ser determinístico: o desfazer compara o atual com o `after`.
 */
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
  /**
   * Põe o índice de busca em dia com o que a restauração mexeu. O desfazer genérico só
   * sincroniza a linha da entrada (`entity_id`); quem restaura **outras** linhas — as
   * exceções de uma série, as subtarefas de uma tarefa — precisa dizer quais são, senão o
   * índice fica com documento de item apagado ou sem documento de item que voltou (REV-2-03).
   *
   * Recebe o retrato anterior porque é ele que lista os ids restaurados.
   */
  readonly resync?: (
    db: CupulaDatabase,
    userId: string,
    entityId: string,
    snapshot: JsonObject,
    core: Core,
  ) => void;
}

function sameJson(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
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
      a.every((item, index) => sameJson(item, b[index]))
    );
  }
  if (typeof a === 'object' && typeof b === 'object') {
    return sameSnapshot(a, b, new Set());
  }
  return false;
}

/**
 * Compara dois retratos campo a campo, ignorando as chaves de `ignore`. Ausente e nulo
 * contam como diferentes: um retrato é sempre a linha inteira.
 */
export function sameSnapshot(
  a: JsonObject,
  b: JsonObject,
  ignore: ReadonlySet<string> = new Set(['updatedAt']),
): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (!ignore.has(key) && !sameJson(a[key], b[key])) {
      return false;
    }
  }
  return true;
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

/**
 * Recusa criar mais um registro quando o usuário já tem `limit` vivos. Garante o teto das
 * listas que o contrato devolve inteiras, sem paginação (tags, áreas da vida).
 */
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

/** Registro central `entityType → tabela`. Tipo desconhecido é erro de validação. */
export class EntityRegistry {
  readonly #definitions = new Map<string, EntityDefinition>();
  readonly #undoHandlers = new Map<string, UndoHandler>();

  register(definition: EntityDefinition): void {
    if (this.#definitions.has(definition.type) || this.#undoHandlers.has(definition.type)) {
      throw new Error(`Tipo de entidade registrado duas vezes: ${definition.type}`);
    }
    this.#definitions.set(definition.type, definition);
  }

  /** Tipo sem tabela própria que mesmo assim aceita o desfazer genérico. */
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
    return row === undefined ? null : redactActivityRow(definition, toJsonObject(row));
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
