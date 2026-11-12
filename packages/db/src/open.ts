import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema/index.ts';

// `better-sqlite3` aqui é um alias de `better-sqlite3-multiple-ciphers` (ver `package.json`):
// mesma API, com suporte a cifra. Os tipos vêm de `@types/better-sqlite3`.
export type SqliteDatabase = Database.Database;
export type CupulaDatabase = BetterSQLite3Database<typeof schema>;

export interface DatabaseHandle {
  /** Acesso tipado pelo Drizzle. */
  db: CupulaDatabase;
  /** Conexão bruta, para FTS5, pragmas e backup. */
  sqlite: SqliteDatabase;
  close(): void;
}

export interface OpenDatabaseOptions {
  /** Caminho do arquivo. `':memory:'` só com `allowUnencryptedMemory: true`. */
  path: string;
  /** Chave bruta de 32 bytes (subchave `cupula/db/v1`). */
  key: Buffer;
  /**
   * Banco em memória não é cifrado. Só é aceito com esta opção explícita, para que
   * `':memory:'` não vire caminho de produção por engano. Uso previsto: testes.
   */
  allowUnencryptedMemory?: boolean;
}

/** `':memory:'` pedido sem a opção explícita `allowUnencryptedMemory: true`. */
export class UnencryptedMemoryDatabaseError extends Error {
  constructor() {
    super(
      "Banco em memória não é criptografado: ':memory:' só é aceito com allowUnencryptedMemory: true.",
    );
    this.name = 'UnencryptedMemoryDatabaseError';
  }
}

export type DatabaseKeyErrorReason = 'format' | 'mismatch';

/** Chave recusada. A mensagem nunca contém a chave. */
export class DatabaseKeyError extends Error {
  readonly reason: DatabaseKeyErrorReason;

  constructor(reason: DatabaseKeyErrorReason) {
    super(
      reason === 'format'
        ? 'A chave do banco precisa ser um Buffer de exatamente 32 bytes.'
        : 'Não foi possível abrir o banco: chave incorreta ou arquivo que não é um banco válido.',
    );
    this.name = 'DatabaseKeyError';
    this.reason = reason;
  }
}

const KEY_BYTES = 32;
const KEY_HEX_PATTERN = /^[0-9a-f]{64}$/;
const BUSY_TIMEOUT_MS = 5000;
const MEMORY_PATH = ':memory:';

function keyToHex(key: Buffer): string {
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
    throw new DatabaseKeyError('format');
  }
  const hex = key.toString('hex');
  // Segunda barreira: o hexadecimal é interpolado no pragma logo abaixo, então só
  // seguem adiante exatamente 64 dígitos hexadecimais.
  if (!KEY_HEX_PATTERN.test(hex)) {
    throw new DatabaseKeyError('format');
  }
  return hex;
}

function hasErrorCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

/**
 * Abre a conexão bruta, aplica a chave e confere com uma leitura.
 * Usada tanto pela abertura normal quanto pela verificação de cópias.
 */
export function openRawDatabase(
  path: string,
  key: Buffer,
  options: { readonly?: boolean; allowUnencryptedMemory?: boolean } = {},
): SqliteDatabase {
  const hex = keyToHex(key);
  if (path === MEMORY_PATH && options.allowUnencryptedMemory !== true) {
    throw new UnencryptedMemoryDatabaseError();
  }
  const sqlite = new Database(path, {
    readonly: options.readonly === true,
    fileMustExist: options.readonly === true,
  });
  try {
    // Banco em memória (só com a opção explícita, conferida acima) nunca chega ao disco,
    // e o SQLite3MC recusa chave nele. A chave continua sendo validada para o chamador
    // ter o mesmo contrato.
    if (path !== MEMORY_PATH) {
      sqlite.pragma("cipher='sqlcipher'");
      // PRAGMA não aceita parâmetro vinculado, por isso a chave entra interpolada. Isso só é
      // seguro porque `keyToHex` garante exatamente 64 dígitos hexadecimais: nenhum outro
      // caractere chega a este texto. A instrução não é registrada em log nem em erro.
      sqlite.pragma(`key="x'${hex}'"`);
    }
    // O SQLCipher só usa a chave na primeira leitura de página; sem esta consulta,
    // uma chave errada passaria despercebida até o primeiro uso real.
    sqlite.prepare('SELECT count(*) FROM sqlite_master').get();
  } catch (error) {
    sqlite.close();
    if (hasErrorCode(error, 'SQLITE_NOTADB')) {
      // Erro novo, sem `cause`, para não carregar nada da tentativa adiante.
      throw new DatabaseKeyError('mismatch');
    }
    throw error;
  }
  return sqlite;
}

export function openDatabase(options: OpenDatabaseOptions): DatabaseHandle {
  const sqlite = openRawDatabase(options.path, options.key, {
    allowUnencryptedMemory: options.allowUnencryptedMemory === true,
  });
  try {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
    sqlite.pragma('synchronous = NORMAL');
  } catch (error) {
    sqlite.close();
    throw error;
  }

  const db = drizzle(sqlite, { schema });

  return {
    db,
    sqlite,
    close() {
      if (sqlite.open) {
        sqlite.close();
      }
    },
  };
}
