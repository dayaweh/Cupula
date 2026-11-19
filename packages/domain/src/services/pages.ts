import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { docToPlainText, editorDocSchema, MAX_PAGE_DEPTH, NOTE_LIMITS } from '@cupula/contracts';
import type {
  EditorDoc,
  EventSummary,
  PageAncestor,
  PageAttachedLink,
  PageAttachedProject,
  PageContentResult,
  PageCreateInput,
  PageDetail,
  PageList,
  PageListQuery,
  PageMoveInput,
  PagePurgeResult,
  PageSummary,
  PageTrashQuery,
  PageUpdateInput,
  Reminder,
  TaskSummary,
} from '@cupula/contracts';
import {
  events,
  files,
  financeAccounts,
  financeRecurrences,
  financeTransactions,
  goals,
  habits,
  newId,
  noteTemplates,
  pageContents,
  pages,
  projects,
  reminders,
  routines,
  scoped,
  softDelete,
  restore as restoreRow,
  tagNameKey,
  tasks,
  touch,
} from '@cupula/db';
import type {
  CalendarEvent,
  CupulaDatabase,
  CupolaRole,
  JsonObject,
  JsonValue,
  Page as PageRow,
} from '@cupula/db';
import type { Core } from '../core.ts';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, IntegrityError, NotFoundError, ValidationError } from '../errors.ts';
import { assertBelowLimit, toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { toEventSummary } from './events-occurrences.ts';
import { resolveLivePageAccess, resolvePageAccess } from './page-access.ts';
import { createPageLinksService } from './page-links.ts';
import { assertDocumentFileRefs, createPagesContentService } from './pages-content.ts';
import type { AutoVersionFn, PageContentSaveInput, PageExport } from './pages-content.ts';
import { findAny, findLive, pageRowById, subtreeRows } from './pages-tree.ts';
import { toReminder } from './reminders.ts';
import { toTaskSummary } from './tasks.ts';

/**
 * `PagesService`, parte 1 (contrato da fase 1, seções 2.4, 2.7, 2.8, 2.9, 2.16 e 4.2): árvore
 * de páginas, metadados, movimentação e lixeira.
 *
 * A hierarquia é a "pasta" (2.4): não existe tabela de pastas, e mover para uma pasta é mover
 * para dentro de uma página. Conteúdo (`page_contents`) é assunto de `pages-content.ts` (B2);
 * aqui a página nasce com um documento válido e ganha a linha de conteúdo na mesma transação.
 */

/** Teto de páginas vivas por usuário (seção 6.4). */
const MAX_PAGES_PER_USER = 20_000;

/** Tipos de atividade sem tabela própria (seção 3.4). */
export const PAGE_MOVE_TYPE = 'page_move';
export const PAGE_TRASH_TYPE = 'page_trash';

const DEPTH_MESSAGE = `A árvore de páginas vai até ${MAX_PAGE_DEPTH} níveis.`;
/** Fase 6 (4.5): nota de cúpula é plana e não entra na árvore pessoal de ninguém. */
const CUPOLA_NOTE_PARENT_MESSAGE = 'Uma nota de projeto não recebe subpáginas e não é plana.';
const CUPOLA_NOTE_MOVE_MESSAGE = 'A nota de projeto não se move: ela acompanha o projeto.';
const CUPOLA_NOTE_PERSONAL_MESSAGE =
  'Favorito, fixado e caixa de entrada são pessoais e não valem para nota de projeto.';
const ALREADY_TRASHED_MESSAGE = 'Esta página já está na lixeira.';
const ALREADY_ACTIVE_MESSAGE = 'Esta página já está ativa.';
const PARENT_TRASHED_MESSAGE = 'A página-mãe continua na lixeira.';
const MISSING_MESSAGE = 'Página não encontrada.';

/** Capa de página: só imagem raster (seção 6.3). SVG fica de fora mesmo com `fileId` válido. */
const COVER_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif']);

/* ------------------------------------------------------------------------------------------------
 * Documento inicial e conteúdo derivado
 * ---------------------------------------------------------------------------------------------- */

/** Documento vazio válido: um parágrafo sem texto (o schema exige ao menos um bloco). */
export function emptyPageDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [{ type: 'paragraph', attrs: { blockId: newId() } }],
  };
}

/** JSON canônico (chaves ordenadas) para o `content_hash` ser estável (seção 2.1). */
function canonicalJson(value: JsonValue): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key] ?? null)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** SHA-256 do JSON canônico do documento (seção 2.1). */
export function pageContentHash(doc: EditorDoc): string {
  return createHash('sha256')
    .update(canonicalJson(toJsonObject(doc)), 'utf8')
    .digest('hex');
}

export interface StoredPageContent {
  readonly json: JsonObject;
  readonly text: string;
  readonly bytes: number;
  readonly hash: string;
}

/**
 * O que vai para `page_contents` a partir do documento: JSON, texto derivado truncado em
 * 100 000 caracteres, tamanho em bytes e hash (seção 2.1). Exportado para a parte 2 do
 * serviço reusar a mesma conversão.
 */
export function storedPageContent(doc: EditorDoc): StoredPageContent {
  const json = toJsonObject(doc);
  const text = docToPlainText(doc).slice(0, NOTE_LIMITS.storedTextLength);
  const bytes = Buffer.byteLength(JSON.stringify(json), 'utf8');
  return { json, text, bytes, hash: pageContentHash(doc) };
}

function parseDoc(value: unknown): EditorDoc {
  const parsed = editorDocSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Documento da nota inválido.');
  }
  return parsed.data;
}

/* ------------------------------------------------------------------------------------------------
 * Modelos (o catálogo embutido é instalado pela tarefa de modelos, B5)
 * ---------------------------------------------------------------------------------------------- */

export type BuiltinNoteTemplateDoc = (ref: string) => EditorDoc | null;

let builtinNoteTemplates: BuiltinNoteTemplateDoc | null = null;

/**
 * Instala o catálogo de modelos embutidos (seção 2.12). A tarefa de modelos (B5) chama esta
 * função ao carregar o catálogo; até lá, `b.<slug>` não resolve e a criação recusa com 404.
 * Modelos próprios já funcionam sem catálogo, porque vivem em `note_templates`.
 */
export function registerBuiltinNoteTemplates(source: BuiltinNoteTemplateDoc): void {
  builtinNoteTemplates = source;
}

/* ------------------------------------------------------------------------------------------------
 * Leitura de linhas
 * ---------------------------------------------------------------------------------------------- */

// `pageRowById`, `findLive`, `findAny` e `subtreeRows` vivem em `pages-tree.ts` (REV-1-15): a
// mesma travessia vale para a parte 1 e para a parte 2 do serviço.

function isAlive(db: CupulaDatabase, userId: string, id: string): boolean {
  const row = db
    .select({ deletedAt: pages.deletedAt })
    .from(pages)
    .where(and(eq(pages.userId, userId), eq(pages.id, id)))
    .get();
  return row !== undefined && row.deletedAt === null;
}

/** Irmãos vivos em ordem de `position` (o id desempata posições repetidas). */
function siblingRows(
  db: CupulaDatabase,
  userId: string,
  parentId: string | null,
  excludeId?: string,
): PageRow[] {
  return db
    .select()
    .from(pages)
    .where(
      and(
        scoped(pages, userId),
        parentId === null ? isNull(pages.parentId) : eq(pages.parentId, parentId),
        excludeId === undefined ? undefined : ne(pages.id, excludeId),
      ),
    )
    .orderBy(asc(pages.position), asc(pages.id))
    .all();
}

/** Reordena os irmãos vivos de um pai para `position = índice`. */
function reindexSiblings(
  db: CupulaDatabase,
  userId: string,
  parentId: string | null,
  now: number,
): void {
  siblingRows(db, userId, parentId).forEach((row, index) => {
    if (row.position !== index) {
      db.update(pages)
        .set({ position: index, ...touch(now) })
        .where(and(eq(pages.userId, userId), eq(pages.id, row.id)))
        .run();
    }
  });
}

/**
 * Profundidade da página (raiz = 1), com guarda contra ciclo em dado corrompido.
 */
function depthOf(db: CupulaDatabase, userId: string, pageId: string): number {
  let depth = 0;
  let current: string | null = pageId;
  const seen = new Set<string>();
  while (current !== null) {
    if (seen.has(current)) {
      throw new ConflictError('A árvore de páginas tem um ciclo.');
    }
    seen.add(current);
    depth += 1;
    if (depth > MAX_PAGE_DEPTH) {
      throw new ConflictError(DEPTH_MESSAGE);
    }
    const row = db
      .select({ parentId: pages.parentId })
      .from(pages)
      .where(and(eq(pages.userId, userId), eq(pages.id, current)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    current = row.parentId;
  }
  return depth;
}

/** Número de níveis abaixo da página, contando ela (folha = 1). Inclui a lixeira. */
function subtreeHeight(db: CupulaDatabase, userId: string, pageId: string): number {
  let height = 0;
  let level: string[] = [pageId];
  const seen = new Set<string>();
  while (level.length > 0) {
    height += 1;
    if (height > MAX_PAGE_DEPTH) {
      throw new ConflictError(DEPTH_MESSAGE);
    }
    const next: string[] = [];
    for (const current of level) {
      if (seen.has(current)) {
        continue;
      }
      seen.add(current);
      const children = db
        .select({ id: pages.id })
        .from(pages)
        .where(and(eq(pages.userId, userId), eq(pages.parentId, current)))
        .all();
      for (const child of children) {
        if (!seen.has(child.id)) {
          next.push(child.id);
        }
      }
    }
    level = next;
  }
  return height;
}

/** `position` fica entre 0 e o fim da lista; a interface manda o índice de destino. */
function clampPosition(position: number, length: number): number {
  return position > length ? length : position;
}

/** Contagem de filhas vivas por página-mãe, para `hasChildren`/`childCount`. */
function childCounts(
  db: CupulaDatabase,
  userId: string,
  ids: readonly string[],
): Map<string, number> {
  const result = new Map<string, number>();
  if (ids.length === 0) {
    return result;
  }
  const rows = db
    .select({ parentId: pages.parentId, total: sql<number>`count(*)` })
    .from(pages)
    .where(and(scoped(pages, userId), inArray(pages.parentId, [...ids])))
    .groupBy(pages.parentId)
    .all();
  for (const row of rows) {
    if (row.parentId !== null) {
      result.set(row.parentId, row.total);
    }
  }
  return result;
}

function toSummary(row: PageRow, childCount: number): PageSummary {
  return {
    id: row.id,
    parentId: row.parentId,
    title: row.title,
    icon: row.icon,
    coverFileId: row.coverFileId,
    coverColor: row.coverColor,
    position: row.position,
    isFavorite: row.isFavorite,
    isPinned: row.isPinned,
    inboxedAt: row.inboxedAt,
    contentUpdatedAt: row.contentUpdatedAt,
    hasChildren: childCount > 0,
    childCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

/** Trilha da interface: raiz primeiro, pai imediato por último (até 32). */
function ancestorsOf(db: CupulaDatabase, userId: string, row: PageRow): PageAncestor[] {
  const ancestors: PageAncestor[] = [];
  const seen = new Set<string>([row.id]);
  let parentId = row.parentId;
  while (parentId !== null && ancestors.length < MAX_PAGE_DEPTH) {
    if (seen.has(parentId)) {
      break;
    }
    seen.add(parentId);
    const parent = db
      .select({
        id: pages.id,
        title: pages.title,
        icon: pages.icon,
        parentId: pages.parentId,
      })
      .from(pages)
      .where(and(eq(pages.userId, userId), eq(pages.id, parentId)))
      .get();
    if (parent === undefined) {
      break;
    }
    ancestors.push({ id: parent.id, title: parent.title, icon: parent.icon });
    parentId = parent.parentId;
  }
  return ancestors.reverse();
}

function detailOf(
  db: CupulaDatabase,
  dataOwnerId: string,
  row: PageRow,
  role: CupolaRole | null,
): PageDetail {
  const content = db
    .select()
    .from(pageContents)
    .where(and(scoped(pageContents, dataOwnerId), eq(pageContents.pageId, row.id)))
    .get();
  if (content === undefined) {
    throw new NotFoundError('O conteúdo da página não foi encontrado.');
  }
  const doc = editorDocSchema.safeParse(content.contentJson);
  if (!doc.success) {
    throw new IntegrityError('O conteúdo da página está corrompido.');
  }
  const counts = childCounts(db, dataOwnerId, [row.id]);
  return {
    ...toSummary(row, counts.get(row.id) ?? 0),
    doc: doc.data,
    revision: content.revision,
    ancestors: ancestorsOf(db, dataOwnerId, row),
    // Fase 6 (4.5): a página pessoal continua só do dono dos dados (`myRole` nulo); a nota de
    // cúpula devolve a cúpula e o papel real de quem pediu, resolvido por `resolvePageAccess`.
    cupolaId: row.cupolaId,
    myRole: role,
  };
}

/** Linha da página pelo id, de qualquer dono: o id é único e o desfazer chega só por ele. */
function pageRowAnyOwner(db: CupulaDatabase, id: string): PageRow | undefined {
  return db.select().from(pages).where(eq(pages.id, id)).get();
}

/* ------------------------------------------------------------------------------------------------
 * Retratos e desfazer (seção 3.4)
 * ---------------------------------------------------------------------------------------------- */

export interface PageMoveSnapshot {
  readonly pageId: string;
  readonly parentId: string | null;
  readonly position: number;
  readonly siblings: readonly { readonly id: string; readonly position: number }[];
}

function pageMoveSnapshot(db: CupulaDatabase, userId: string, pageId: string): JsonObject | null {
  const row = pageRowById(db, userId, pageId);
  // Página na lixeira não se move: o retrato nulo transforma o desfazer em conflito.
  if (row === undefined || row.deletedAt !== null) {
    return null;
  }
  return {
    pageId: row.id,
    parentId: row.parentId,
    position: row.position,
    siblings: siblingRows(db, userId, row.parentId).map((sibling) => ({
      id: sibling.id,
      position: sibling.position,
    })),
  };
}

/**
 * Retrato da lixeira: guarda o `deletedAt` de cada página da subárvore, não só a lista.
 *
 * O retrato antigo (só ids) fazia o desfazer ressuscitar filhas que já estavam na lixeira
 * antes da operação (REV-1-02). Campo a campo, desfazer devolve exatamente o estado anterior;
 * `trashed` continua ordenando o sentido para o formato antigo que o restaurador ainda aceita.
 */
function pageTrashSnapshot(db: CupulaDatabase, userId: string, pageId: string): JsonObject | null {
  const row = pageRowAnyOwner(db, pageId) ?? pageRowById(db, userId, pageId);
  if (row === undefined) {
    return null;
  }
  return {
    pageId: row.id,
    trashed: row.deletedAt !== null,
    ids: subtreeRows(db, row.userId, row.id).map((child) => ({
      id: child.id,
      deletedAt: child.deletedAt,
    })),
  };
}

function readNullableString(snapshot: JsonObject, key: string): string | null {
  const value = snapshot[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new ValidationError('Retrato da página inválido.');
  }
  return value;
}

function readPosition(snapshot: JsonObject, key: string): number {
  const value = snapshot[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError('Retrato da página inválido.');
  }
  return value;
}

function readBoolean(snapshot: JsonObject, key: string): boolean {
  const value = snapshot[key];
  if (typeof value !== 'boolean') {
    throw new ValidationError('Retrato da página inválido.');
  }
  return value;
}

function readSiblings(
  snapshot: JsonObject,
): readonly { readonly id: string; readonly position: number }[] {
  const { siblings } = snapshot;
  if (!Array.isArray(siblings)) {
    throw new ValidationError('Retrato da página inválido.');
  }
  return siblings.map((entry) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new ValidationError('Retrato da página inválido.');
    }
    const id = entry['id'];
    const position = entry['position'];
    if (
      typeof id !== 'string' ||
      typeof position !== 'number' ||
      !Number.isSafeInteger(position) ||
      position < 0
    ) {
      throw new ValidationError('Retrato da página inválido.');
    }
    return { id, position };
  });
}

interface IdSnapshotState {
  readonly id: string;
  readonly deletedAt: number | null;
}

/**
 * Lê o retrato da lixeira. O restaurador aceita o formato antigo (`ids: string[]`) com a regra
 * anterior (`trashed` decide o sentido), mas o desfazer genérico só compara entradas novas:
 * o `after_json` antigo não tem o `deletedAt` por página. Não há dado de produção nesta fase.
 */
function readIdStates(snapshot: JsonObject): {
  states: IdSnapshotState[];
  legacy: boolean;
} {
  const { ids } = snapshot;
  if (!Array.isArray(ids)) {
    throw new ValidationError('Retrato da página inválido.');
  }
  const legacy = ids.length > 0 && ids.every((value) => typeof value === 'string');
  const states: IdSnapshotState[] = [];
  for (const value of ids) {
    if (typeof value === 'string') {
      if (value.length === 0) {
        throw new ValidationError('Retrato da página inválido.');
      }
      states.push({ id: value, deletedAt: null });
      continue;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new ValidationError('Retrato da página inválido.');
    }
    const id = value['id'];
    const deletedAt = value['deletedAt'];
    if (typeof id !== 'string' || id.length === 0) {
      throw new ValidationError('Retrato da página inválido.');
    }
    if (
      deletedAt !== null &&
      (typeof deletedAt !== 'number' || !Number.isSafeInteger(deletedAt) || deletedAt < 0)
    ) {
      throw new ValidationError('Retrato da página inválido.');
    }
    states.push({ id, deletedAt });
  }
  return { states, legacy };
}

/**
 * Desfazer de mover: volta o nó ao pai anterior e devolve a posição dos irmãos antigos. O
 * pai que o nó deixa agora é compactado para não ficar com buraco na ordem.
 */
export const pageMoveUndo: UndoHandler = {
  type: PAGE_MOVE_TYPE,
  snapshot(db, userId, entityId) {
    return pageMoveSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    const parentId = readNullableString(snapshot, 'parentId');
    const position = readPosition(snapshot, 'position');
    const siblings = readSiblings(snapshot);
    const row = pageRowById(db, userId, entityId);
    if (row === undefined) {
      throw new ValidationError('Retrato da página inválido.');
    }
    const currentParentId = row.parentId;
    db.update(pages)
      .set({ parentId, position, ...touch(now) })
      .where(and(eq(pages.userId, userId), eq(pages.id, entityId)))
      .run();
    if (currentParentId !== parentId) {
      reindexSiblings(db, userId, currentParentId, now);
    }
    for (const sibling of siblings) {
      db.update(pages)
        .set({ position: sibling.position, ...touch(now) })
        .where(and(eq(pages.userId, userId), eq(pages.id, sibling.id), isNull(pages.deletedAt)))
        .run();
    }
  },
};

/**
 * Desfazer de mover para a lixeira — e também de restaurar, já que os dois são o mesmo tipo
 * de estado. `snapshot.trashed` ordena o alvo para retratos antigos; os retratos novos trazem
 * o `deletedAt` de cada página e restauram campo a campo, sem ressuscitar quem já estava na
 * lixeira antes da operação desfeita (REV-1-02).
 */
export const pageTrashUndo: UndoHandler = {
  type: PAGE_TRASH_TYPE,
  snapshot(db, userId, entityId) {
    return pageTrashSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const trashed = readBoolean(snapshot, 'trashed');
    const { states, legacy } = readIdStates(snapshot);
    for (const state of states) {
      // O desfazer age pelo id: a nota de cúpula é do dono dos dados, que pode não ser o ator.
      db.update(pages)
        .set({
          deletedAt: legacy ? (trashed ? now : null) : state.deletedAt,
          updatedAt: now,
        })
        .where(eq(pages.id, state.id))
        .run();
    }
  },
};

/* ------------------------------------------------------------------------------------------------
 * Itens da nota: painel "itens desta nota" e purga (contrato da fase 2, 2.13, 4.7, I5 e S11)
 * ---------------------------------------------------------------------------------------------- */

/** Teto de cada lista do painel da nota (2.13). */
const ATTACHED_LIMIT = 50;

/**
 * `GET /pages/:id/attached`: o que está ligado à nota, por `page_id` (2.13 e I5 da fase 4).
 * Hábito e meta aparecem com o título e o estado de arquivamento; apagados não aparecem.
 * Fase 6 (4.5): a nota de projeto devolve também o projeto ligado (`projects.page_id`).
 */
export interface PageAttached {
  readonly tasks: TaskSummary[];
  readonly events: EventSummary[];
  readonly reminders: Reminder[];
  readonly habits: PageAttachedLink[];
  readonly goals: PageAttachedLink[];
  readonly financeAccounts: PageAttachedLink[];
  readonly financeTransactions: PageAttachedLink[];
  readonly financeRecurrences: PageAttachedLink[];
  readonly project: PageAttachedProject | null;
}

/**
 * Purga de nota **desliga** a ligação e mantém o item (2.13): apagar uma nota não pode
 * apagar compromisso de agenda nem tarefa. A revisão sobe: é alteração real e o cliente com
 * a revisão antiga recebe `409` em vez de sobrescrever.
 *
 * Cada item desligado passa por `Core.mutate` (entrada própria no histórico, não desfazível
 * porque `page_id` apontaria para uma nota que não existe mais) e a função roda **dentro**
 * da transação da purga (REV-2-10): se a exclusão da nota falhar, o vínculo continua lá.
 */
function unlinkPageItems(
  core: Core,
  ctx: Ctx,
  pageIds: readonly string[],
  crossOwner: boolean,
): void {
  if (pageIds.length === 0) {
    return;
  }
  const ids = [...pageIds];
  const now = ctx.now();
  /** Escopo do item: a página pessoal desliga só o que é do ator; a nota de cúpula, todos. */
  const scope = (column: AnySQLiteColumn): SQL | undefined =>
    crossOwner ? undefined : eq(column, ctx.userId);
  const detach = (
    entityType:
      | 'task'
      | 'event'
      | 'routine'
      | 'habit'
      | 'goal'
      | 'finance_account'
      | 'finance_transaction'
      | 'finance_recurrence'
      | 'project',
    entityIds: readonly string[],
    update: (id: string) => void,
  ): void => {
    for (const id of entityIds) {
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType,
          entityId: id,
          summary: 'Item desligado da nota excluída',
          undoable: false,
        },
        () => {
          update(id);
        },
      );
    }
  };

  // Fase 6 (4.5): a purga da nota desliga `projects.page_id` na mesma transação, inclusive nas
  // linhas de projeto excluídas logicamente, para um desfazer antigo não apontar para página
  // morta. É o único item que não é conteúdo pessoal: o projeto é da cúpula.
  const projectIds = core.db
    .select({ id: projects.id })
    .from(projects)
    .where(inArray(projects.pageId, ids))
    .all()
    .map((row) => row.id);
  detach('project', projectIds, (id) => {
    core.db
      .update(projects)
      .set({ pageId: null, revision: sql`${projects.revision} + 1`, ...touch(now) })
      .where(eq(projects.id, id))
      .run();
  });

  // Os itens presos à nota pertencem a quem os criou, que na nota de cúpula pode não ser o
  // dono dos dados nem o ator da purga. A chave estrangeira exige que todos percam o vínculo.
  const taskIds = core.db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(scope(tasks.userId), inArray(tasks.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('task', taskIds, (id) => {
    core.db
      .update(tasks)
      .set({ pageId: null, revision: sql`${tasks.revision} + 1`, ...touch(now) })
      .where(and(scope(tasks.userId), eq(tasks.id, id)))
      .run();
  });

  const eventIds = core.db
    .select({ id: events.id })
    .from(events)
    .where(and(scope(events.userId), inArray(events.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('event', eventIds, (id) => {
    core.db
      .update(events)
      .set({ pageId: null, revision: sql`${events.revision} + 1`, ...touch(now) })
      .where(and(scope(events.userId), eq(events.id, id)))
      .run();
  });

  const routineIds = core.db
    .select({ id: routines.id })
    .from(routines)
    .where(and(scope(routines.userId), inArray(routines.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('routine', routineIds, (id) => {
    core.db
      .update(routines)
      .set({ pageId: null, revision: sql`${routines.revision} + 1`, ...touch(now) })
      .where(and(scope(routines.userId), eq(routines.id, id)))
      .run();
  });

  // Fase 4 (I5): hábito e meta também apontam para a nota e precisam ser desligados antes da
  // exclusão definitiva — a chave estrangeira recusaria apagar `pages` com vínculo vivo.
  const habitIds = core.db
    .select({ id: habits.id })
    .from(habits)
    .where(and(scope(habits.userId), inArray(habits.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('habit', habitIds, (id) => {
    core.db
      .update(habits)
      .set({ pageId: null, revision: sql`${habits.revision} + 1`, ...touch(now) })
      .where(and(scope(habits.userId), eq(habits.id, id)))
      .run();
  });

  const goalIds = core.db
    .select({ id: goals.id })
    .from(goals)
    .where(and(scope(goals.userId), inArray(goals.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('goal', goalIds, (id) => {
    core.db
      .update(goals)
      .set({ pageId: null, revision: sql`${goals.revision} + 1`, ...touch(now) })
      .where(and(scope(goals.userId), eq(goals.id, id)))
      .run();
  });

  // Fase 5 (I4): conta, lançamento e recorrência também apontam para a nota; desligar antes
  // da exclusão evita que a chave estrangeira recuse apagar `pages` com vínculo vivo.
  const accountIds = core.db
    .select({ id: financeAccounts.id })
    .from(financeAccounts)
    .where(and(scope(financeAccounts.userId), inArray(financeAccounts.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('finance_account', accountIds, (id) => {
    core.db
      .update(financeAccounts)
      .set({ pageId: null, revision: sql`${financeAccounts.revision} + 1`, ...touch(now) })
      .where(and(scope(financeAccounts.userId), eq(financeAccounts.id, id)))
      .run();
  });

  const transactionIds = core.db
    .select({ id: financeTransactions.id })
    .from(financeTransactions)
    .where(and(scope(financeTransactions.userId), inArray(financeTransactions.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('finance_transaction', transactionIds, (id) => {
    core.db
      .update(financeTransactions)
      .set({ pageId: null, revision: sql`${financeTransactions.revision} + 1`, ...touch(now) })
      .where(and(scope(financeTransactions.userId), eq(financeTransactions.id, id)))
      .run();
  });

  const recurrenceIds = core.db
    .select({ id: financeRecurrences.id })
    .from(financeRecurrences)
    .where(and(scope(financeRecurrences.userId), inArray(financeRecurrences.pageId, ids)))
    .all()
    .map((row) => row.id);
  detach('finance_recurrence', recurrenceIds, (id) => {
    core.db
      .update(financeRecurrences)
      .set({ pageId: null, revision: sql`${financeRecurrences.revision} + 1`, ...touch(now) })
      .where(and(scope(financeRecurrences.userId), eq(financeRecurrences.id, id)))
      .run();
  });
}

function attachedOf(db: CupulaDatabase, userId: string, pageId: string): PageAttached {
  const taskRows = db
    .select()
    .from(tasks)
    .where(and(scoped(tasks, userId), eq(tasks.pageId, pageId)))
    .orderBy(asc(tasks.position), asc(tasks.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const eventRows: CalendarEvent[] = db
    .select()
    .from(events)
    .where(and(scoped(events, userId), eq(events.pageId, pageId)))
    .orderBy(asc(events.startAt), asc(events.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const reminderRows = db
    .select()
    .from(reminders)
    .where(
      and(
        scoped(reminders, userId),
        eq(reminders.entityType, 'page'),
        eq(reminders.entityId, pageId),
      ),
    )
    .orderBy(asc(reminders.dueAt), asc(reminders.id))
    .limit(ATTACHED_LIMIT)
    .all();
  // Fase 4 (I5): hábito e meta presos pelo `page_id`. O arquivado continua na lista, marcado;
  // o excluído logicamente já sai pelo `scoped`.
  const habitRows = db
    .select()
    .from(habits)
    .where(and(scoped(habits, userId), eq(habits.pageId, pageId)))
    .orderBy(asc(habits.position), asc(habits.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const goalRows = db
    .select()
    .from(goals)
    .where(and(scoped(goals, userId), eq(goals.pageId, pageId)))
    .orderBy(asc(goals.position), asc(goals.id))
    .limit(ATTACHED_LIMIT)
    .all();
  // Fase 5 (I4): conta, lançamento e recorrência presos pelo `page_id`. Conta arquivada
  // continua na lista, marcada; os outros dois não têm estado de arquivamento.
  const accountRows = db
    .select()
    .from(financeAccounts)
    .where(and(scoped(financeAccounts, userId), eq(financeAccounts.pageId, pageId)))
    .orderBy(asc(financeAccounts.position), asc(financeAccounts.createdAt), asc(financeAccounts.id))
    .limit(ATTACHED_LIMIT)
    .all();
  const transactionRows = db
    .select()
    .from(financeTransactions)
    .where(and(scoped(financeTransactions, userId), eq(financeTransactions.pageId, pageId)))
    .orderBy(desc(financeTransactions.day), desc(financeTransactions.createdAt))
    .limit(ATTACHED_LIMIT)
    .all();
  const recurrenceRows = db
    .select()
    .from(financeRecurrences)
    .where(and(scoped(financeRecurrences, userId), eq(financeRecurrences.pageId, pageId)))
    .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
    .limit(ATTACHED_LIMIT)
    .all();
  // Fase 6 (4.5): o projeto ligado à nota. Não é escopado pelo requerente: o projeto é da
  // cúpula e todo membro que lê a nota já o vê no detalhe do projeto.
  const projectRow = db
    .select({
      id: projects.id,
      cupolaId: projects.cupolaId,
      name: projects.name,
      palette: projects.palette,
    })
    .from(projects)
    .where(and(eq(projects.pageId, pageId), isNull(projects.deletedAt)))
    .get();
  return {
    tasks: taskRows.map(toTaskSummary),
    events: eventRows.map(toEventSummary),
    reminders: reminderRows.map(toReminder),
    habits: habitRows.map((row) => ({
      id: row.id,
      title: row.title,
      pageId: pageId,
      archived: row.archivedAt !== null,
    })),
    goals: goalRows.map((row) => ({
      id: row.id,
      title: row.title,
      pageId: pageId,
      archived: row.archivedAt !== null,
    })),
    financeAccounts: accountRows.map((row) => ({
      id: row.id,
      title: row.name,
      pageId: pageId,
      archived: row.archivedAt !== null,
    })),
    financeTransactions: transactionRows.map((row) => ({
      id: row.id,
      title: row.description,
      pageId: pageId,
      archived: false,
    })),
    financeRecurrences: recurrenceRows.map((row) => ({
      id: row.id,
      title: row.description,
      pageId: pageId,
      archived: false,
    })),
    project: projectRow ?? null,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

/** `GET /pages/recent`: só o teto, sem cursor (seção 5.1). */
export interface PageRecentQuery {
  readonly limit: number;
}

/** Cursor das listas curtas de páginas (`favoritos`, `Caixa de Entrada`, `lixeira`). */
export type PageCursorQuery = Pick<PageTrashQuery, 'cursor' | 'limit'>;

/**
 * Entrada do `create`. `doc` chega cru do corpo e é validado uma única vez aqui (REV-1-10):
 * a rota entrega o tipo de entrada sem revalidar o vocabulário do documento.
 */
export type PageCreateServiceInput = Omit<PageCreateInput, 'doc'> & {
  readonly doc?: unknown;
};

export interface PagesService {
  /** Filhas de um pai; `parentId` ausente = raízes (seção 2.4). */
  list(ctx: Ctx, query: PageListQuery): PageList;
  /** `GET /pages/favorites`. */
  listFavorites(ctx: Ctx, query: PageCursorQuery): PageList;
  /** `GET /pages/inbox`: captura rápida ainda não organizada (seção 2.16). */
  listInbox(ctx: Ctx, query: PageCursorQuery): PageList;
  /** `GET /pages/recent`: por `content_updated_at` (seção 5.1). */
  listRecent(ctx: Ctx, query: PageRecentQuery): PageList;
  /** `GET /pages/trash`: inclui `deletedAt` e `parentId` (seção 5.1). */
  listTrash(ctx: Ctx, query: PageCursorQuery): PageList;
  /** Metadados + documento + revisão + ancestrais. */
  get(ctx: Ctx, id: string): PageDetail;
  create(ctx: Ctx, input: PageCreateServiceInput): PageDetail;
  update(ctx: Ctx, id: string, input: PageUpdateInput): PageSummary;
  move(ctx: Ctx, id: string, input: PageMoveInput): PageSummary;
  /** Move a página e a subárvore para a lixeira; devolve quantas foram movidas. */
  trash(ctx: Ctx, id: string): { trashed: number };
  /** Restaura a subárvore; recusa quando a página-mãe continua na lixeira. */
  restore(ctx: Ctx, id: string): PageDetail;
  /** Salva o documento com revisão otimista (seções 2.7 e 4.2; implementação em B2). */
  saveContent(ctx: Ctx, id: string, input: PageContentSaveInput): PageContentResult;
  /** Exclusão definitiva de uma página da lixeira e da subárvore (seção 2.9). */
  purge(ctx: Ctx, id: string): Promise<PagePurgeResult>;
  /** Esvazia a lixeira; a confirmação é da tela (seção 2.9). */
  emptyTrash(ctx: Ctx): Promise<PagePurgeResult>;
  /** Tarefas, eventos e lembretes presos à nota (fase 2, 2.13 e I5). */
  attached(ctx: Ctx, id: string): PageAttached;
  /** Markdown de uma nota (`GET /pages/:id/export.md`, seção 2.14). */
  exportMarkdown(ctx: Ctx, id: string): PageExport;
}

/** Dependências injetadas na instância (nunca estado global: dois cofres no mesmo processo). */
export interface PagesServiceDeps {
  /** Versão automática (B3, seção 2.6); roda dentro da transação do `saveContent`. */
  readonly autoVersion?: AutoVersionFn | undefined;
}

export function createPagesService(core: Core, deps: PagesServiceDeps = {}): PagesService {
  const { db } = core;
  // Conteúdo, purga e exportação vivem em `pages-content.ts` (B2); a parte 1 empresta a
  // conversão do documento e os tipos de atividade sem tabela do histórico da página.
  const content = createPagesContentService(core, {
    storedContent: storedPageContent,
    pageHistoryTypes: [PAGE_MOVE_TYPE, PAGE_TRASH_TYPE],
    autoVersion: deps.autoVersion,
  });
  // Os `[[ ]]` são da B5; criar e renomear resolvem as pendências daquele título (seção 4.4).
  const pageLinks = createPageLinksService(core);

  function summaryOf(row: PageRow): PageSummary {
    const counts = childCounts(db, row.userId, [row.id]);
    return toSummary(row, counts.get(row.id) ?? 0);
  }

  function initialDoc(ctx: Ctx, input: PageCreateServiceInput): EditorDoc {
    if (input.doc !== undefined && input.templateRef !== undefined) {
      throw new ValidationError('Informe o documento ou o modelo, não os dois.');
    }
    if (input.doc !== undefined) {
      return parseDoc(input.doc);
    }
    if (input.templateRef !== undefined) {
      if (input.templateRef.startsWith('b.')) {
        const builtin = builtinNoteTemplates?.(input.templateRef) ?? null;
        if (builtin === null) {
          throw new NotFoundError('Modelo não encontrado.');
        }
        return parseDoc(builtin);
      }
      const template = db
        .select({ contentJson: noteTemplates.contentJson })
        .from(noteTemplates)
        .where(and(scoped(noteTemplates, ctx.userId), eq(noteTemplates.id, input.templateRef)))
        .get();
      if (template === undefined) {
        throw new NotFoundError('Modelo não encontrado.');
      }
      return parseDoc(template.contentJson);
    }
    return emptyPageDoc();
  }

  /**
   * Capa: só imagem raster (seção 6.3) e só arquivo do dono dos dados ou do próprio editor —
   * o editor pode trazer um arquivo pessoal, que ganha acesso pela página (4.5).
   */
  function coverFileAllowed(
    db: CupulaDatabase,
    dataOwnerId: string,
    actorId: string,
    fileId: string,
  ): void {
    const file = db
      .select({ mime: files.mime, userId: files.userId })
      .from(files)
      .where(and(eq(files.id, fileId), isNull(files.deletedAt)))
      .get();
    if (file === undefined || (file.userId !== dataOwnerId && file.userId !== actorId)) {
      throw new NotFoundError('Arquivo da capa não encontrado.');
    }
    if (!COVER_MIME_TYPES.has(file.mime)) {
      throw new ValidationError('A capa precisa ser uma imagem PNG, JPEG, WebP ou AVIF.');
    }
  }

  return {
    list(ctx, query) {
      if (query.parentId !== undefined) {
        findLive(db, ctx.userId, query.parentId);
      }
      const parentCondition =
        query.parentId === undefined ? isNull(pages.parentId) : eq(pages.parentId, query.parentId);
      const rows = db
        .select()
        .from(pages)
        .where(
          and(
            scoped(pages, ctx.userId),
            // Fase 6 (4.5): a árvore pessoal nunca mostra nota de cúpula.
            isNull(pages.cupolaId),
            parentCondition,
            // Captura rápida aparece na Caixa de Entrada, não na árvore (seção 2.16).
            isNull(pages.inboxedAt),
            afterKeyCursor(pages.position, pages.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(pages.position), asc(pages.id))
        .limit(query.limit + 1)
        .all();
      const counts = childCounts(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return toKeyPage(
        rows,
        query.limit,
        (row) => row.position,
        (row) => toSummary(row, counts.get(row.id) ?? 0),
      );
    },

    listFavorites(ctx, query) {
      const rows = db
        .select()
        .from(pages)
        .where(
          and(
            scoped(pages, ctx.userId),
            isNull(pages.cupolaId),
            eq(pages.isFavorite, true),
            afterKeyCursor(pages.updatedAt, pages.id, query.cursor, 'desc'),
          ),
        )
        .orderBy(desc(pages.updatedAt), desc(pages.id))
        .limit(query.limit + 1)
        .all();
      const counts = childCounts(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return toKeyPage(
        rows,
        query.limit,
        (row) => row.updatedAt,
        (row) => toSummary(row, counts.get(row.id) ?? 0),
      );
    },

    listInbox(ctx, query) {
      const rows = db
        .select()
        .from(pages)
        .where(
          and(
            scoped(pages, ctx.userId),
            isNull(pages.cupolaId),
            isNotNull(pages.inboxedAt),
            afterKeyCursor(pages.inboxedAt, pages.id, query.cursor, 'desc'),
          ),
        )
        .orderBy(desc(pages.inboxedAt), desc(pages.id))
        .limit(query.limit + 1)
        .all();
      const counts = childCounts(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return toKeyPage(
        rows,
        query.limit,
        (row) => row.inboxedAt ?? 0,
        (row) => toSummary(row, counts.get(row.id) ?? 0),
      );
    },

    listRecent(ctx, query) {
      const rows = db
        .select()
        .from(pages)
        .where(
          and(scoped(pages, ctx.userId), isNull(pages.cupolaId), isNotNull(pages.contentUpdatedAt)),
        )
        .orderBy(desc(pages.contentUpdatedAt), desc(pages.id))
        .limit(query.limit)
        .all();
      const counts = childCounts(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return {
        items: rows.map((row) => toSummary(row, counts.get(row.id) ?? 0)),
        nextCursor: null,
      };
    },

    listTrash(ctx, query) {
      const rows = db
        .select()
        .from(pages)
        .where(
          and(
            eq(pages.userId, ctx.userId),
            // A lixeira pessoal não mostra nem esvazia nota de cúpula (4.5).
            isNull(pages.cupolaId),
            isNotNull(pages.deletedAt),
            afterKeyCursor(pages.deletedAt, pages.id, query.cursor, 'desc'),
          ),
        )
        .orderBy(desc(pages.deletedAt), desc(pages.id))
        .limit(query.limit + 1)
        .all();
      const counts = childCounts(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return toKeyPage(
        rows,
        query.limit,
        (row) => row.deletedAt ?? 0,
        (row) => toSummary(row, counts.get(row.id) ?? 0),
      );
    },

    get(ctx, id) {
      const access = resolveLivePageAccess(db, ctx.userId, id, 'read');
      return detailOf(db, access.dataOwnerId, access.page, access.role);
    },

    create(ctx, input) {
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'page', entityId: id, summary: 'Página criada' },
        () => {
          assertBelowLimit(
            db,
            pages,
            ctx.userId,
            MAX_PAGES_PER_USER,
            'Limite de páginas atingido.',
          );
          // `inbox: true` grava `inboxed_at` e ignora `parentId` (seção 2.16).
          const parentId = input.inbox === true ? null : (input.parentId ?? null);
          let parentDepth = 0;
          if (parentId !== null) {
            // Fase 6 (4.5): nota de cúpula é plana e não recebe filha; o pai é sempre pessoal.
            const parent = resolveLivePageAccess(db, ctx.userId, parentId, 'read');
            if (parent.cupolaId !== null) {
              throw new ConflictError(CUPOLA_NOTE_PARENT_MESSAGE);
            }
            parentDepth = depthOf(db, parent.dataOwnerId, parentId);
          }
          if (parentDepth + 1 > MAX_PAGE_DEPTH) {
            throw new ConflictError(DEPTH_MESSAGE);
          }

          const now = ctx.now();
          const doc = initialDoc(ctx, input);
          // Criação com documento ou modelo passa pela mesma checagem do salvamento:
          // `fileId` existe e é do usuário, e o teto de 200 anexos vale (SEG-1-03).
          assertDocumentFileRefs(db, ctx.userId, doc);
          const stored = storedPageContent(doc);
          const title = input.title ?? '';
          const titleKey = tagNameKey(title);
          const siblings = siblingRows(db, ctx.userId, parentId);
          const insertAt =
            input.position === undefined
              ? siblings.length
              : clampPosition(input.position, siblings.length);

          db.insert(pages)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              parentId,
              title,
              titleKey,
              icon: input.icon ?? null,
              position: insertAt,
              inboxedAt: input.inbox === true ? now : null,
              // A criação já grava conteúdo: é a primeira edição da nota (seção 3.1).
              contentUpdatedAt: now,
            })
            .run();
          db.insert(pageContents)
            .values({
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              pageId: id,
              contentJson: stored.json,
              contentText: stored.text,
              contentBytes: stored.bytes,
              contentHash: stored.hash,
              revision: 1,
            })
            .run();

          // Abrir espaço na posição pedida: os irmãos a partir dela andam um passo.
          siblings.forEach((sibling, index) => {
            const target = index < insertAt ? index : index + 1;
            if (sibling.position !== target) {
              db.update(pages)
                .set({ position: target, ...touch(now) })
                .where(and(eq(pages.userId, ctx.userId), eq(pages.id, sibling.id)))
                .run();
            }
          });

          // Quem já escreveu `[[este título]]` esperando a página ganha o vínculo agora
          // (seções 2.5 e 4.4), na mesma transação da criação.
          pageLinks.resolvePendingLinks(ctx, { id, title, titleKey });

          return detailOf(db, ctx.userId, findLive(db, ctx.userId, id), null);
        },
      );
    },

    update(ctx, id, input) {
      // O papel e o dono dos dados ficam resolvidos antes do retrato: o `activity_log` e o
      // índice de busca precisam do dono dos dados, não do membro que editou (4.5).
      const access = resolveLivePageAccess(db, ctx.userId, id, 'write');
      const dataOwnerId = access.dataOwnerId;
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'page',
          entityId: id,
          summary: 'Página alterada',
          snapshot: () => {
            const row = pageRowById(db, dataOwnerId, id);
            return row === undefined ? null : toJsonObject(row);
          },
          // O desfazer genérico filtra pelo ator; só o dono dos dados pode desfazer a própria
          // edição. Para o editor da cúpula a entrada fica no histórico sem desfazer.
          undoable: dataOwnerId === ctx.userId,
        },
        () => {
          // Favorito, fixado e caixa de entrada são preferências pessoais; a nota acompanha a
          // cúpula e não tem dono pessoal para guardá-las (4.5).
          if (
            access.cupolaId !== null &&
            (input.isFavorite !== undefined || input.isPinned !== undefined)
          ) {
            throw new ConflictError(CUPOLA_NOTE_PERSONAL_MESSAGE);
          }
          const before = access.page;
          if (input.coverFileId !== undefined && input.coverFileId !== null) {
            coverFileAllowed(db, dataOwnerId, ctx.userId, input.coverFileId);
          }
          db.update(pages)
            .set({
              ...(input.title === undefined
                ? {}
                : { title: input.title, titleKey: tagNameKey(input.title) }),
              ...(input.icon === undefined ? {} : { icon: input.icon }),
              ...(input.coverFileId === undefined ? {} : { coverFileId: input.coverFileId }),
              ...(input.coverColor === undefined ? {} : { coverColor: input.coverColor }),
              ...(input.isFavorite === undefined ? {} : { isFavorite: input.isFavorite }),
              ...(input.isPinned === undefined ? {} : { isPinned: input.isPinned }),
              ...touch(ctx.now()),
            })
            .where(eq(pages.id, id))
            .run();

          // Título novo resolve as pendências dele; o anterior pode voltar a apontar para
          // outra página (título que deixou de ser ambíguo). Seção 4.4.
          if (input.title !== undefined) {
            pageLinks.resolvePendingLinks(ctx, {
              id,
              title: input.title,
              titleKey: tagNameKey(input.title),
              previousTitleKey: before.titleKey,
            });
          }

          const after = pageRowById(db, dataOwnerId, id);
          if (after === undefined) {
            throw new NotFoundError(MISSING_MESSAGE);
          }
          // O índice de busca é do dono dos dados (6.3); `core.mutate` pulou o próprio porque
          // há retrato explícito.
          core.syncSearch(dataOwnerId, 'page', id, toJsonObject(after));
          return summaryOf(after);
        },
      );
    },

    move(ctx, id, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: PAGE_MOVE_TYPE,
          entityId: id,
          summary: 'Página movida',
          snapshot: () => pageMoveSnapshot(db, ctx.userId, id),
        },
        () => {
          // Todas as checagens rodam dentro da transação do mutate (risco R12): duas abas
          // movendo ao mesmo tempo não conseguem criar um ciclo.
          const access = resolveLivePageAccess(db, ctx.userId, id, 'write');
          // A nota de cúpula é plana e sai da árvore pessoal: mover é recusado para todos (4.5).
          if (access.cupolaId !== null) {
            throw new ConflictError(CUPOLA_NOTE_MOVE_MESSAGE);
          }
          const dataOwnerId = access.dataOwnerId;
          const row = access.page;
          const parentId = input.parentId;
          if (parentId === id) {
            throw new ConflictError('Não é possível mover a página para dentro dela mesma.');
          }
          let parentDepth = 0;
          if (parentId !== null) {
            const parent = resolveLivePageAccess(db, ctx.userId, parentId, 'read');
            if (parent.cupolaId !== null) {
              throw new ConflictError(CUPOLA_NOTE_PARENT_MESSAGE);
            }
            if (isDescendant(db, dataOwnerId, id, parentId)) {
              throw new ConflictError(
                'Não é possível mover a página para dentro de uma página sua descendente.',
              );
            }
            parentDepth = depthOf(db, parent.dataOwnerId, parentId);
          }
          if (parentDepth + subtreeHeight(db, dataOwnerId, id) > MAX_PAGE_DEPTH) {
            throw new ConflictError(DEPTH_MESSAGE);
          }

          const now = ctx.now();
          const oldParentId = row.parentId;
          const target = siblingRows(db, dataOwnerId, parentId, id);
          const insertAt = clampPosition(input.position, target.length);
          const orderedIds = target.map((sibling) => sibling.id);
          orderedIds.splice(insertAt, 0, id);

          // Organizar a captura rápida tira a página da Caixa de Entrada (seção 2.16).
          db.update(pages)
            .set({ parentId, position: insertAt, inboxedAt: null, ...touch(now) })
            .where(and(eq(pages.userId, ctx.userId), eq(pages.id, id)))
            .run();

          if (oldParentId !== parentId) {
            reindexSiblings(db, ctx.userId, oldParentId, now);
          }
          const previous = new Map(target.map((sibling) => [sibling.id, sibling.position]));
          orderedIds.forEach((siblingId, index) => {
            if (siblingId === id || previous.get(siblingId) === index) {
              return;
            }
            db.update(pages)
              .set({ position: index, ...touch(now) })
              .where(and(eq(pages.userId, dataOwnerId), eq(pages.id, siblingId)))
              .run();
          });

          return summaryOf(findLive(db, dataOwnerId, id));
        },
      );
    },

    trash(ctx, id) {
      return core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: PAGE_TRASH_TYPE,
          entityId: id,
          summary: 'Página movida para a lixeira',
          snapshot: () => pageTrashSnapshot(db, ctx.userId, id),
        },
        () => {
          // Fase 6 (4.5): só o `owner` da cúpula move a nota para a lixeira.
          const access = resolvePageAccess(db, ctx.userId, id, 'own');
          const dataOwnerId = access.dataOwnerId;
          const row = access.page;
          if (row.deletedAt !== null) {
            throw new ConflictError(ALREADY_TRASHED_MESSAGE);
          }
          const now = ctx.now();
          let trashed = 0;
          for (const child of subtreeRows(db, dataOwnerId, id)) {
            if (child.deletedAt !== null) {
              continue;
            }
            db.update(pages)
              .set(softDelete(now))
              .where(
                and(eq(pages.userId, dataOwnerId), eq(pages.id, child.id), isNull(pages.deletedAt)),
              )
              .run();
            // Página na lixeira sai do índice de busca (REV-1-03): o texto não continua
            // pesquisável durante os 30 dias de retenção e o resultado não leva a um 404.
            core.syncSearch(dataOwnerId, 'page', child.id, null);
            trashed += 1;
          }
          return { trashed };
        },
      );
    },

    restore(ctx, id) {
      const access = resolvePageAccess(db, ctx.userId, id, 'own');
      const dataOwnerId = access.dataOwnerId;
      core.mutate(
        ctx,
        {
          action: 'restore',
          entityType: PAGE_TRASH_TYPE,
          entityId: id,
          summary: 'Página restaurada da lixeira',
          snapshot: () => pageTrashSnapshot(db, ctx.userId, id),
        },
        () => {
          const row = access.page;
          if (row.deletedAt === null) {
            throw new ConflictError(ALREADY_ACTIVE_MESSAGE);
          }
          if (row.parentId !== null) {
            const parent = findAny(db, dataOwnerId, row.parentId);
            if (parent.deletedAt !== null) {
              throw new ConflictError(PARENT_TRASHED_MESSAGE);
            }
          }
          const now = ctx.now();
          const restored = new Set<string>();
          // Pai antes dos filhos: uma página só volta se o pai dela já está vivo (seção 2.9).
          for (const child of subtreeRows(db, dataOwnerId, id)) {
            const parentOk =
              child.parentId === null ||
              restored.has(child.parentId) ||
              isAlive(db, dataOwnerId, child.parentId);
            if (!parentOk) {
              continue;
            }
            db.update(pages)
              .set(restoreRow(now))
              .where(and(eq(pages.userId, dataOwnerId), eq(pages.id, child.id)))
              .run();
            // Restaurar devolve a página ao índice com o texto atual (REV-1-03).
            core.syncSearch(
              dataOwnerId,
              'page',
              child.id,
              toJsonObject({ ...child, deletedAt: null, updatedAt: now }),
            );
            restored.add(child.id);
          }
        },
      );
      return detailOf(db, dataOwnerId, findLive(db, dataOwnerId, id), access.role);
    },

    saveContent: (ctx, id, input) => content.saveContent(ctx, id, input),
    async purge(ctx, id) {
      // A purga lê a subárvore uma vez e desliga `page_id` dentro da própria transação
      // (REV-2-10): falha no meio não deixa a nota na lixeira com os itens soltos.
      // O papel é conferido aqui: só o `owner` da cúpula apaga de vez (4.5).
      const access = resolvePageAccess(db, ctx.userId, id, 'own');
      const crossOwner = access.cupolaId !== null;
      return content.purge(ctx, id, {
        dataOwnerId: access.dataOwnerId,
        unlinkItems: (pageIds) => {
          // A nota de cúpula desliga os itens de qualquer membro; a página pessoal, só os do
          // próprio dono (comportamento da fase 1 preservado).
          unlinkPageItems(core, ctx, pageIds, crossOwner);
        },
      });
    },
    async emptyTrash(ctx) {
      // Esvaziar a lixeira pessoal nunca toca em nota de cúpula (4.5).
      return content.emptyTrash(ctx, {
        unlinkItems: (pageIds) => {
          unlinkPageItems(core, ctx, pageIds, false);
        },
      });
    },
    attached(ctx, id) {
      // Painel de itens ligados: na nota de cúpula só aparecem os itens do próprio requerente
      // (as tarefas/eventos/lembretes dele), nunca os de outro membro (4.5 e 6.7).
      resolveLivePageAccess(db, ctx.userId, id, 'read');
      return attachedOf(db, ctx.userId, id);
    },
    exportMarkdown: (ctx, id) => content.exportMarkdown(ctx, id),
  };
}

/**
 * `newParentId` está dentro da subárvore de `pageId`? A checagem sobe do pai proposto até a
 * raiz e é chamada dentro da transação do `move` (risco R12).
 */
function isDescendant(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  newParentId: string,
): boolean {
  let current: string | null = newParentId;
  const seen = new Set<string>();
  let steps = 0;
  while (current !== null && steps <= MAX_PAGE_DEPTH) {
    if (current === pageId) {
      return true;
    }
    if (seen.has(current)) {
      return false;
    }
    seen.add(current);
    steps += 1;
    const row = db
      .select({ parentId: pages.parentId })
      .from(pages)
      .where(and(eq(pages.userId, userId), eq(pages.id, current)))
      .get();
    current = row === undefined ? null : row.parentId;
  }
  return false;
}
