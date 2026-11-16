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
  /** Texto curto e genérico. Nunca leva conteúdo do usuário nem segredo. */
  readonly summary: string;
  /**
   * Retrato do estado, tirado antes e depois da alteração. Sem ele, usa-se a linha da
   * tabela registrada para `entityType`.
   */
  readonly snapshot?: () => JsonObject | null;
  readonly undoOfId?: string;
  /**
   * Falso para efeitos do sistema que não fazem sentido desfazer. Toda ação do agendador
   * (disparo de lembrete, por exemplo) passa `false`: desfazê-la só repetiria o efeito.
   * Padrão: verdadeiro (o tipo da entidade ainda precisa aceitar o desfazer).
   */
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

/** O que `mutateWithActivity` devolve: o resultado da escrita e a entrada do histórico. */
export interface MutationOutcome<T> {
  readonly result: T;
  /** Id da entrada em `activity_log`, para o cliente desfazer pela rota de atividades. */
  readonly activityId: string;
}

/** O que todo serviço recebe: banco, registro de entidades e o único caminho de escrita. */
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

  /**
   * Transação sem entrada no log de atividades. Só para estado interno do servidor
   * (sessões vistas, tarefas do agendador, índice de busca); dado do usuário usa `mutate`.
   */
  transaction<T>(run: () => T): T {
    return this.handle.sqlite.transaction(run)();
  }

  /**
   * Único caminho de alteração de dados do usuário: roda em transação, grava o antes e o
   * depois em `activity_log` e mantém o índice de busca em dia.
   */
  mutate<T>(ctx: Ctx, spec: MutationSpec, run: () => T): T {
    return this.mutateWithActivity(ctx, spec, run).result;
  }

  /**
   * Igual a `mutate`, mas devolve também o id da entrada de histórico. Quem precisa oferecer
   * desfazer a partir do cliente (arrastar na grade, QA-2-15) usa este caminho.
   */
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

      if (definition?.searchDoc !== undefined && spec.snapshot === undefined) {
        this.syncSearch(ctx.userId, spec.entityType, spec.entityId, after);
      }
      return { result, activityId };
    });
  }

  /** Entrada de log sem alteração de linha (login, backup, exportação). */
  record(ctx: Ctx, spec: Omit<MutationSpec, 'snapshot' | 'action'>): void {
    this.mutate(ctx, { ...spec, action: 'custom', snapshot: () => null }, () => undefined);
  }

  /** Põe ou tira do índice de busca conforme o estado atual da linha. */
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

/** Condição "depois do cursor" na ordem `created_at DESC, id DESC`. */
export function afterCursor(
  table: { createdAt: AnySQLiteColumn; id: AnySQLiteColumn },
  cursor: string | undefined,
): SQL | undefined {
  return afterKeyCursor(table.createdAt, table.id, cursor, 'desc');
}

/**
 * Condição "depois do cursor" para a ordem `<key> <direção>, id <direção>`. O id desempata
 * linhas com a mesma chave, então nenhuma se repete nem some entre páginas.
 */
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

/** Recebe `limit + 1` linhas e devolve a página com o cursor da próxima, se houver. */
export function toPage<Row extends CursorPosition, Item>(
  rows: readonly Row[],
  limit: number,
  map: (row: Row) => Item,
): { items: Item[]; nextCursor: string | null } {
  return toKeyPage(rows, limit, (row) => row.createdAt, map);
}

/** Como `toPage`, com a chave de ordenação escolhida por quem chama (`afterKeyCursor`). */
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
