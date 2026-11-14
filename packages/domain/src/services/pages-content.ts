import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import {
  docToMarkdown,
  EDITOR_NODES,
  editorDocSchema,
  MAX_ATTACHMENTS_PER_PAGE,
  NOTE_LIMITS,
  noteDbSelectOptionSchema,
} from '@cupula/contracts';
import type {
  EditorDoc,
  EditorNode,
  MarkdownDatabaseData,
  PageContentResult,
  PagePurgeResult,
} from '@cupula/contracts';
import {
  activityLog,
  attachments,
  customFieldValues,
  files,
  links,
  newId,
  noteDbFields,
  noteDbRows,
  noteTemplates,
  notifications,
  pageContents,
  pageVersions,
  pages,
  reminders,
  scoped,
  softDelete,
  taggings,
  tags,
  touch,
} from '@cupula/db';
import type {
  Attachment,
  CupulaDatabase,
  FileRecord,
  JsonObject,
  JsonValue,
  NoteDbField as NoteDbFieldRow,
  Page as PageRow,
  PageContent,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  IntegrityError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { toJsonObject } from '../registry.ts';
import { sanitizeFileName } from './file-type.ts';
import { softDeleteMissingBlocks } from './note-databases.ts';
import { reconcilePageLinks } from './page-links.ts';

/**
 * `PagesService`, parte 2 (contrato da fase 1, seções 2.1, 2.5, 2.6, 2.7, 2.8, 2.9, 2.13, 2.14
 * e 4.2): conteúdo da nota, exclusão definitiva e exportação Markdown.
 *
 * O documento do editor é a fonte da verdade e o serviço é a fronteira de confiança: recebe o
 * valor cru do corpo e valida com `editorDocSchema` (seção 2.2). Gravar conteúdo **não** passa
 * por `Core.mutate` (2.8): o retrato do histórico de conteúdo é a tabela de versões, e o
 * `activity_log` recebe uma linha agrupada por janela de 10 minutos, sem o documento.
 *
 * A criação de versão automática é da B3. O gancho é injetado por instância em
 * `PagesContentDeps.autoVersion` (sem estado global de módulo); sem gancho, `versionId` volta
 * nulo.
 *
 * A regra de `[[ ]]` é uma só e vive na B5 (`PageLinksService.reconcile`), chamada aqui dentro
 * da transação do salvamento; `note-databases.ts` (B4) aposenta os campos e linhas dos blocos
 * de banco de dados que saíram do documento.
 */

const PAGE_ENTITY = 'page';

const MISSING_MESSAGE = 'Página não encontrada.';
const CONTENT_MISSING_MESSAGE = 'O conteúdo da nota não foi encontrado.';
const NOT_TRASHED_MESSAGE = 'Mova a nota para a lixeira antes de excluir de vez.';
const CONTENT_CONFLICT_MESSAGE = 'A nota foi alterada em outra aba. Recarregue antes de salvar.';
const FILE_MISSING_MESSAGE = 'Arquivo do anexo não encontrado.';
const TOO_MANY_ATTACHMENTS_MESSAGE = `A nota aceita no máximo ${MAX_ATTACHMENTS_PER_PAGE} anexos.`;
const CONTENT_CORRUPT_MESSAGE = 'O conteúdo da nota está corrompido.';
const INVALID_DOC_MESSAGE = 'Documento da nota inválido.';

/** Janela de agrupamento da atividade e da versão automática (seções 2.6 e 2.8). */
export const CONTENT_ACTIVITY_WINDOW_MS = 10 * 60_000;
/** Diferença mínima de texto para a versão automática (seção 2.6). */
export const AUTO_VERSION_MIN_TEXT_CHARS = 200;
/** Resumo da linha agrupada de atividade (seção 2.8). */
export const CONTENT_ACTIVITY_SUMMARY = 'Nota editada';

const EMPTY_PURGE: PagePurgeResult = { pages: 0, files: 0, blobs: 0, links: 0 };

/* ------------------------------------------------------------------------------------------------
 * Validação do documento (seções 2.1, 2.2, 6.1 e 6.4)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Valida o valor cru do documento e devolve a união discriminada tipada. É a mesma validação
 * usada na criação de nota e na restauração de versão, por isso é exportada.
 *
 * Este é o único ponto que valida o vocabulário por inteiro: só valor vindo do cliente
 * (documento do PATCH, conteúdo da criação e modelos) passa por aqui. O que o próprio domínio
 * acabou de validar segue adiante já tipado (R5, `docs/medicoes/fase-1.md`).
 */
export function validatePageContentDoc(value: unknown): EditorDoc {
  const parsed = editorDocSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? INVALID_DOC_MESSAGE);
  }
  return parsed.data;
}

/**
 * Bytes UTF-8 do JSON do documento; o teto de 512 KiB é conferido antes do Zod (seção 6.4).
 * Exportado para a rota medir o corpo antes da validação do schema e responder `413` de
 * verdade (SEG-1-10).
 */
export function pageDocumentBytes(value: unknown): number {
  let serialized: unknown;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new ValidationError(INVALID_DOC_MESSAGE);
  }
  if (typeof serialized !== 'string') {
    throw new ValidationError(INVALID_DOC_MESSAGE);
  }
  return Buffer.byteLength(serialized, 'utf8');
}

const EDITOR_NODE_NAMES: ReadonlySet<string> = new Set(EDITOR_NODES);

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Forma de topo de um documento já gravado (R5). Não é validação do vocabulário: `page_contents`
 * e `page_versions` só recebem documento que passou por `editorDocSchema` nesta fronteira, e o
 * custo de revalidar o mesmo documento quatro vezes por gravação era a causa do p95 de 110 ms.
 *
 * A checagem continua barata e tipada, mas não cega: JSON que não é objeto, `type` de topo
 * diferente de `doc`, `attrs.version` diferente de 1, documento sem bloco ou bloco de topo sem
 * `type` do vocabulário viram erro controlado (`IntegrityError`), não exceção com pilha.
 */
function isStoredEditorDoc(value: unknown): value is EditorDoc {
  if (!isJsonRecord(value)) return false;
  if (value['type'] !== 'doc') return false;
  const attrs = value['attrs'];
  if (!isJsonRecord(attrs) || attrs['version'] !== 1) return false;
  const content = value['content'];
  if (!Array.isArray(content) || content.length === 0) return false;
  for (const block of content) {
    if (!isJsonRecord(block)) return false;
    const type = block['type'];
    if (typeof type !== 'string' || !EDITOR_NODE_NAMES.has(type)) return false;
  }
  return true;
}

/** Leitura barata de documento já gravado; corrupção de topo vira `IntegrityError`. */
export function readStoredPageDoc(value: unknown, message: string): EditorDoc {
  if (!isStoredEditorDoc(value)) {
    throw new IntegrityError(message);
  }
  return value;
}

/** Leitura tolerante para quem só quer varrer o documento guardado (purga). */
export function storedPageDocOrNull(value: unknown): EditorDoc | null {
  return isStoredEditorDoc(value) ? value : null;
}

/* ------------------------------------------------------------------------------------------------
 * Percurso do documento
 * ---------------------------------------------------------------------------------------------- */

function childNodes(node: EditorNode): readonly EditorNode[] {
  switch (node.type) {
    case 'doc':
      return node.content;
    case 'text':
    case 'hardBreak':
    case 'wikilink':
    case 'horizontalRule':
    case 'imageBlock':
    case 'fileBlock':
    case 'databaseBlock':
      return [];
    case 'paragraph':
    case 'heading':
    case 'detailsSummary':
    case 'codeBlock':
      return node.content ?? [];
    default:
      return node.content;
  }
}

/** Percurso em profundidade, na ordem do documento; a profundidade já foi validada (≤ 8). */
function walkDoc(doc: EditorDoc, visit: (node: EditorNode) => void): void {
  const walk = (node: EditorNode): void => {
    visit(node);
    for (const child of childNodes(node)) {
      walk(child);
    }
  };
  for (const block of doc.content) {
    walk(block);
  }
}

/** `fileId` dos blocos de imagem/arquivo, únicos e na ordem do documento (seção 2.10). */
function collectFileIds(doc: EditorDoc): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  walkDoc(doc, (node) => {
    if (node.type !== 'imageBlock' && node.type !== 'fileBlock') {
      return;
    }
    if (seen.has(node.attrs.fileId)) {
      return;
    }
    seen.add(node.attrs.fileId);
    result.push(node.attrs.fileId);
  });
  return result;
}

/** `blockId` dos blocos de banco de dados vivos no documento (seção 2.3). */
function collectDatabaseBlockIds(doc: EditorDoc): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  walkDoc(doc, (node) => {
    if (node.type !== 'databaseBlock' || seen.has(node.attrs.blockId)) {
      return;
    }
    seen.add(node.attrs.blockId);
    result.push(node.attrs.blockId);
  });
  return result;
}

/* ------------------------------------------------------------------------------------------------
 * Leitura de linhas
 * ---------------------------------------------------------------------------------------------- */

function pageRowById(db: CupulaDatabase, userId: string, id: string): PageRow | undefined {
  return db
    .select()
    .from(pages)
    .where(and(eq(pages.userId, userId), eq(pages.id, id)))
    .get();
}

/**
 * Linha de conteúdo da página. JSON ilegível no banco (registro corrompido) vira
 * `IntegrityError` em vez de `SyntaxError` com pilha: a coluna é `mode: 'json'`, então o
 * `JSON.parse` acontece na leitura da linha.
 */
function contentRow(db: CupulaDatabase, userId: string, pageId: string): PageContent | undefined {
  try {
    return db
      .select()
      .from(pageContents)
      .where(and(scoped(pageContents, userId), eq(pageContents.pageId, pageId)))
      .get();
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new IntegrityError(CONTENT_CORRUPT_MESSAGE);
    }
    throw error;
  }
}

function findLive(db: CupulaDatabase, userId: string, id: string): PageRow {
  const row = db
    .select()
    .from(pages)
    .where(and(scoped(pages, userId), eq(pages.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

/** Inclui páginas na lixeira: a purga só aceita página que está lá (seção 4.2). */
function findAny(db: CupulaDatabase, userId: string, id: string): PageRow {
  const row = pageRowById(db, userId, id);
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

/**
 * Subárvore inteira em largura, incluindo páginas na lixeira, com a mesma ordem determinística
 * de `pages.ts`. A purga apaga a página e tudo o que está abaixo dela (seção 2.9).
 */
function subtreeRows(db: CupulaDatabase, userId: string, rootId: string): PageRow[] {
  const root = findAny(db, userId, rootId);
  const rows: PageRow[] = [root];
  const seen = new Set<string>([root.id]);
  for (let index = 0; index < rows.length; index += 1) {
    const parent = rows[index];
    if (parent === undefined) {
      break;
    }
    const children = db
      .select()
      .from(pages)
      .where(and(eq(pages.userId, userId), eq(pages.parentId, parent.id)))
      .orderBy(asc(pages.position), asc(pages.id))
      .all();
    for (const child of children) {
      if (!seen.has(child.id)) {
        seen.add(child.id);
        rows.push(child);
      }
    }
  }
  return rows;
}

/* ------------------------------------------------------------------------------------------------
 * Anexos do documento (seções 2.10 e 4.2)
 * ---------------------------------------------------------------------------------------------- */

function allFileIdsOwned(
  db: CupulaDatabase,
  userId: string,
  fileIds: readonly string[],
): Set<string> {
  if (fileIds.length === 0) {
    return new Set();
  }
  return new Set(
    db
      .select({ id: files.id })
      .from(files)
      .where(and(scoped(files, userId), inArray(files.id, [...fileIds])))
      .all()
      .map((row) => row.id),
  );
}

/**
 * Anexos citados pelo documento: teto de 200 e dono de cada `fileId` (seções 2.10 e 6.4).
 * É a mesma validação usada no `saveContent`, na criação de página e nos modelos — criar e
 * editar não podem aceitar um documento que o próximo salvamento recusaria (SEG-1-03).
 * Devolve os ids únicos na ordem do documento para quem vai reconciliar `attachments`.
 */
export function assertDocumentFileRefs(
  db: CupulaDatabase,
  userId: string,
  doc: EditorDoc,
): string[] {
  const fileIds = collectFileIds(doc);
  if (fileIds.length > MAX_ATTACHMENTS_PER_PAGE) {
    throw new ConflictError(TOO_MANY_ATTACHMENTS_MESSAGE);
  }
  // Arquivo de outro usuário ou inexistente é 404, não vínculo silencioso (S3).
  const owned = allFileIdsOwned(db, userId, fileIds);
  for (const fileId of fileIds) {
    if (!owned.has(fileId)) {
      throw new NotFoundError(FILE_MISSING_MESSAGE);
    }
  }
  return fileIds;
}

/**
 * Anexos referenciados pelo documento viram linhas de `attachments` (posição = ordem no
 * documento); o que saiu do documento é marcado como excluído. Reaproveita a linha existente,
 * inclusive uma excluída que voltou, para não duplicar o mesmo arquivo na nota.
 */
function reconcileAttachments(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  fileIds: readonly string[],
  now: number,
): void {
  const rows = db
    .select()
    .from(attachments)
    .where(
      and(
        eq(attachments.userId, userId),
        eq(attachments.entityType, PAGE_ENTITY),
        eq(attachments.entityId, pageId),
      ),
    )
    .orderBy(asc(attachments.position), asc(attachments.id))
    .all();

  const referenced = new Set(fileIds);
  const kept = new Map<string, Attachment>();
  for (const row of rows) {
    if (row.deletedAt !== null) {
      continue;
    }
    if (referenced.has(row.fileId) && !kept.has(row.fileId)) {
      kept.set(row.fileId, row);
      continue;
    }
    db.update(attachments)
      .set(softDelete(now))
      .where(and(eq(attachments.userId, userId), eq(attachments.id, row.id)))
      .run();
  }

  fileIds.forEach((fileId, index) => {
    const live = kept.get(fileId);
    if (live !== undefined) {
      if (live.position !== index) {
        db.update(attachments)
          .set({ position: index, ...touch(now) })
          .where(and(eq(attachments.userId, userId), eq(attachments.id, live.id)))
          .run();
      }
      return;
    }
    const revived = rows.find((row) => row.deletedAt !== null && row.fileId === fileId);
    if (revived !== undefined) {
      db.update(attachments)
        .set({ deletedAt: null, position: index, updatedAt: now })
        .where(and(eq(attachments.userId, userId), eq(attachments.id, revived.id)))
        .run();
      return;
    }
    db.insert(attachments)
      .values({
        id: newId(),
        userId,
        createdAt: now,
        updatedAt: now,
        fileId,
        entityType: PAGE_ENTITY,
        entityId: pageId,
        position: index,
      })
      .run();
  });
}

/* ------------------------------------------------------------------------------------------------
 * Atividade agrupada (seção 2.8)
 * ---------------------------------------------------------------------------------------------- */

/**
 * No máximo uma linha por página a cada 10 minutos, sem retrato e não desfazível. O histórico
 * de conteúdo é a tabela de versões, não o `activity_log`.
 */
function recordContentActivity(db: CupulaDatabase, ctx: Ctx, pageId: string, now: number): void {
  const last = db
    .select({ createdAt: activityLog.createdAt })
    .from(activityLog)
    .where(
      and(
        scoped(activityLog, ctx.userId),
        eq(activityLog.entityType, PAGE_ENTITY),
        eq(activityLog.entityId, pageId),
        eq(activityLog.undoable, false),
        isNull(activityLog.beforeJson),
      ),
    )
    .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
    .get();

  if (
    last !== undefined &&
    now >= last.createdAt &&
    now - last.createdAt < CONTENT_ACTIVITY_WINDOW_MS
  ) {
    return;
  }

  db.insert(activityLog)
    .values({
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      actorType: ctx.actor.type,
      actorId: ctx.actor.id ?? null,
      action: 'update',
      entityType: PAGE_ENTITY,
      entityId: pageId,
      summary: CONTENT_ACTIVITY_SUMMARY,
      // Sem retrato: o documento não entra no log (2.8).
      beforeJson: null,
      afterJson: null,
      requestId: ctx.requestId,
      undoOfId: null,
      undoable: false,
    })
    .run();
}

/* ------------------------------------------------------------------------------------------------
 * Versão automática (seção 2.6) — disparo para a B3
 * ---------------------------------------------------------------------------------------------- */

/** Evento entregue a quem implementa a versão automática, no fim de uma gravação efetiva. */
export interface AutoVersionEvent {
  readonly pageId: string;
  /** Revisão recém-gravada. */
  readonly revision: number;
  readonly at: number;
  readonly doc: EditorDoc;
  /** Documento que acabou de ser substituído, quando havia. */
  readonly previousDoc: EditorDoc | null;
}

/**
 * Gancho da B3, injetado por instância em `PagesContentDeps` (nada de estado global: dois
 * cofres abertos no mesmo processo não podem compartilhar o gancho). Roda dentro da
 * transação do salvamento: não abrir outra transação nem gravar em outro banco. Devolve o id
 * da versão criada (entra em `PageContentResult.versionId`) ou nulo.
 */
export type AutoVersionFn = (ctx: Ctx, event: AutoVersionEvent) => string | null;

/**
 * Regra pura de "chegou a hora de uma automática": pelo menos 10 minutos desde a última versão
 * e pelo menos 200 caracteres de diferença no texto. A B3 usa com os dados de `page_versions`.
 */
export function automaticVersionDue(input: {
  readonly now: number;
  readonly lastVersionAt: number | null;
  readonly lastVersionTextLength: number | null;
  readonly textLength: number;
}): boolean {
  if (input.lastVersionAt === null) {
    return true;
  }
  if (input.now - input.lastVersionAt < CONTENT_ACTIVITY_WINDOW_MS) {
    return false;
  }
  return (
    Math.abs(input.textLength - (input.lastVersionTextLength ?? 0)) >= AUTO_VERSION_MIN_TEXT_CHARS
  );
}

/* ------------------------------------------------------------------------------------------------
 * Purga (seção 2.9)
 * ---------------------------------------------------------------------------------------------- */

/** Coluna JSON consultada sem abrir o documento: só para saber se cita este arquivo. */
function jsonMentions(column: AnySQLiteColumn, fileId: string) {
  return sql`instr(${column}, ${fileId}) > 0`;
}

/**
 * Mesma trava do job de órfãos (seção 2.9): o blob só sai quando nenhuma entidade — anexo,
 * capa, documento, versão, linha de banco, modelo ou campo personalizado — o cita.
 */
function fileStillReferenced(db: CupulaDatabase, fileId: string): boolean {
  const total = sql<number>`count(*)`;
  const checks = [
    db.select({ n: total }).from(attachments).where(eq(attachments.fileId, fileId)).get(),
    db.select({ n: total }).from(pages).where(eq(pages.coverFileId, fileId)).get(),
    db
      .select({ n: total })
      .from(pageContents)
      .where(jsonMentions(pageContents.contentJson, fileId))
      .get(),
    db
      .select({ n: total })
      .from(pageVersions)
      .where(
        or(
          jsonMentions(pageVersions.contentJson, fileId),
          jsonMentions(pageVersions.dataJson, fileId),
        ),
      )
      .get(),
    db
      .select({ n: total })
      .from(noteDbRows)
      .where(jsonMentions(noteDbRows.valuesJson, fileId))
      .get(),
    db
      .select({ n: total })
      .from(noteTemplates)
      .where(jsonMentions(noteTemplates.contentJson, fileId))
      .get(),
    db
      .select({ n: total })
      .from(customFieldValues)
      .where(jsonMentions(customFieldValues.valueJson, fileId))
      .get(),
  ];
  return checks.some((row) => (row?.n ?? 0) > 0);
}

/** `fileId` citados por um documento guardado, tolerando conteúdo corrompido. */
function docFileIds(value: unknown): string[] {
  const doc = storedPageDocOrNull(value);
  return doc === null ? [] : collectFileIds(doc);
}

interface PurgePlan {
  readonly pageRows: readonly PageRow[];
  readonly versionIds: readonly string[];
  readonly fileIds: readonly string[];
  readonly linkIds: readonly string[];
  readonly reminderIds: readonly string[];
}

/** Lê tudo o que a purga precisa antes de apagar, na ordem que o contrato descreve (2.9). */
function readPurgePlan(db: CupulaDatabase, userId: string, ids: readonly string[]): PurgePlan {
  const pageRows = db
    .select()
    .from(pages)
    .where(and(eq(pages.userId, userId), inArray(pages.id, [...ids])))
    .all();

  const contentRows = db
    .select()
    .from(pageContents)
    .where(and(eq(pageContents.userId, userId), inArray(pageContents.pageId, [...ids])))
    .all();

  const versions = db
    .select()
    .from(pageVersions)
    .where(and(eq(pageVersions.userId, userId), inArray(pageVersions.pageId, [...ids])))
    .all();

  const attachmentRows = db
    .select()
    .from(attachments)
    .where(
      and(
        eq(attachments.userId, userId),
        eq(attachments.entityType, PAGE_ENTITY),
        inArray(attachments.entityId, [...ids]),
      ),
    )
    .all();

  // Lembretes da página e dos blocos dela: `entity_type = 'page'` cobre os dois (2.11).
  const reminderIds = db
    .select({ id: reminders.id })
    .from(reminders)
    .where(
      and(
        eq(reminders.userId, userId),
        eq(reminders.entityType, PAGE_ENTITY),
        inArray(reminders.entityId, [...ids]),
      ),
    )
    .all()
    .map((row) => row.id);

  const linkIds = db
    .select({ id: links.id })
    .from(links)
    .where(
      and(
        eq(links.userId, userId),
        or(
          and(eq(links.sourceType, PAGE_ENTITY), inArray(links.sourceId, [...ids])),
          and(eq(links.targetType, PAGE_ENTITY), inArray(links.targetId, [...ids])),
        ),
      ),
    )
    .all()
    .map((row) => row.id);

  // Candidatos a arquivo: anexos (inclusive excluídos), capas e o que os documentos citam.
  const fileIds = new Set<string>();
  for (const row of attachmentRows) {
    fileIds.add(row.fileId);
  }
  for (const row of pageRows) {
    if (row.coverFileId !== null) {
      fileIds.add(row.coverFileId);
    }
  }
  for (const row of contentRows) {
    for (const fileId of docFileIds(row.contentJson)) {
      fileIds.add(fileId);
    }
  }
  for (const row of versions) {
    for (const fileId of docFileIds(row.contentJson)) {
      fileIds.add(fileId);
    }
  }

  return {
    pageRows,
    versionIds: versions.map((row) => row.id),
    fileIds: [...fileIds],
    linkIds,
    reminderIds,
  };
}

/**
 * Exclusão definitiva em transações separadas, na ordem da seção 2.9: conteúdo e versões,
 * banco do bloco, vínculos/tags/anexos, histórico, linhas de `pages` e, por último, os blobs
 * que ficaram sem nenhuma referência. Falha ao apagar blob não desfaz a exclusão: o job
 * `files.orphans` cobre o que sobrar.
 */
async function purgePages(
  core: Core,
  ctx: Ctx,
  ids: readonly string[],
  pageHistoryTypes: readonly string[],
): Promise<PagePurgeResult> {
  const { db } = core;
  const userId = ctx.userId;
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) {
    return EMPTY_PURGE;
  }

  const plan = readPurgePlan(db, userId, uniqueIds);

  // 1. conteúdos e versões (e o índice de busca, que não pode guardar texto apagado).
  core.transaction(() => {
    for (const pageId of uniqueIds) {
      core.syncSearch(userId, PAGE_ENTITY, pageId, null);
    }
    db.delete(pageContents)
      .where(and(eq(pageContents.userId, userId), inArray(pageContents.pageId, uniqueIds)))
      .run();
    db.delete(pageVersions)
      .where(and(eq(pageVersions.userId, userId), inArray(pageVersions.pageId, uniqueIds)))
      .run();
  });

  // 2. linhas e campos de banco de dados dessas páginas.
  core.transaction(() => {
    db.delete(noteDbFields)
      .where(and(eq(noteDbFields.userId, userId), inArray(noteDbFields.pageId, uniqueIds)))
      .run();
    db.delete(noteDbRows)
      .where(and(eq(noteDbRows.userId, userId), inArray(noteDbRows.pageId, uniqueIds)))
      .run();
  });

  // 3. marcações, anexos e vínculos (como origem e como destino).
  core.transaction(() => {
    db.delete(taggings)
      .where(
        and(
          eq(taggings.userId, userId),
          eq(taggings.entityType, PAGE_ENTITY),
          inArray(taggings.entityId, uniqueIds),
        ),
      )
      .run();
    db.delete(attachments)
      .where(
        and(
          eq(attachments.userId, userId),
          eq(attachments.entityType, PAGE_ENTITY),
          inArray(attachments.entityId, uniqueIds),
        ),
      )
      .run();
    if (plan.linkIds.length > 0) {
      db.delete(links)
        .where(and(eq(links.userId, userId), inArray(links.id, [...plan.linkIds])))
        .run();
    }
    // Lembretes da página e dos blocos dela (seção 2.11). As notificações saem antes porque a
    // chave estrangeira não deixa nenhuma delas apontando para lembrete apagado; as não lidas
    // são justamente as pendentes.
    if (plan.reminderIds.length > 0) {
      db.delete(notifications)
        .where(
          and(
            eq(notifications.userId, userId),
            inArray(notifications.reminderId, [...plan.reminderIds]),
          ),
        )
        .run();
      db.delete(reminders)
        .where(and(eq(reminders.userId, userId), inArray(reminders.id, [...plan.reminderIds])))
        .run();
    }
  });

  // 4. histórico dessas entidades: sem isto o `before_json` guardaria o conteúdo apagado.
  core.transaction(() => {
    const historyTypes = [PAGE_ENTITY, 'tagging', ...pageHistoryTypes];
    const conditions = [
      and(inArray(activityLog.entityType, historyTypes), inArray(activityLog.entityId, uniqueIds)),
      plan.versionIds.length > 0
        ? and(
            eq(activityLog.entityType, 'page_version'),
            inArray(activityLog.entityId, [...plan.versionIds]),
          )
        : undefined,
      plan.linkIds.length > 0
        ? and(eq(activityLog.entityType, 'link'), inArray(activityLog.entityId, [...plan.linkIds]))
        : undefined,
      plan.reminderIds.length > 0
        ? and(
            eq(activityLog.entityType, 'reminder'),
            inArray(activityLog.entityId, [...plan.reminderIds]),
          )
        : undefined,
    ];
    db.delete(activityLog)
      .where(and(eq(activityLog.userId, userId), or(...conditions)))
      .run();
  });

  // 5. as linhas de `pages` (uma instrução só: as chaves estrangeiras são conferidas ao fim dela).
  core.transaction(() => {
    db.delete(pages)
      .where(and(eq(pages.userId, userId), inArray(pages.id, uniqueIds)))
      .run();
  });

  // 6. arquivo sem nenhuma referência perde a linha, o histórico e o blob. O conjunto é
  // decidido depois das páginas saírem, para a trava enxergar o banco já sem elas.
  const purgedFiles: FileRecord[] = [];
  for (const fileId of plan.fileIds) {
    if (fileStillReferenced(db, fileId)) {
      continue;
    }
    const row = db
      .select()
      .from(files)
      .where(and(eq(files.userId, userId), eq(files.id, fileId)))
      .get();
    if (row !== undefined) {
      purgedFiles.push(row);
    }
  }

  // 7. o histórico das entidades `file` apagadas sai junto (SEG-1-02): sem isto o
  // `activity_log` continuaria com nome, hash e o texto extraído de um anexo que não existe
  // mais. Arquivo ainda citado por outra nota fica de fora e mantém o histórico.
  let deletedBlobs = 0;
  if (purgedFiles.length > 0) {
    core.transaction(() => {
      const fileIds = purgedFiles.map((row) => row.id);
      db.delete(activityLog)
        .where(
          and(
            eq(activityLog.userId, userId),
            eq(activityLog.entityType, 'file'),
            inArray(activityLog.entityId, fileIds),
          ),
        )
        .run();
      for (const row of purgedFiles) {
        core.syncSearch(userId, 'file', row.id, null);
        db.delete(files)
          .where(and(eq(files.userId, userId), eq(files.id, row.id)))
          .run();
      }
    });
  }

  // O blob sai depois do commit; falha aqui não desfaz a exclusão (o job cobre depois).
  for (const row of purgedFiles) {
    try {
      await core.fileStore.delete(row.storageKey);
      deletedBlobs += 1;
    } catch {
      core.logger.warn(
        'Não foi possível apagar o blob de um arquivo purgado; o job cobre depois.',
        {
          event: 'notes.purge.blob',
        },
      );
    }
  }

  return {
    pages: plan.pageRows.length,
    files: purgedFiles.length,
    blobs: deletedBlobs,
    links: plan.linkIds.length,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Exportação Markdown (seção 2.14)
 * ---------------------------------------------------------------------------------------------- */

export interface PageExport {
  readonly fileName: string;
  readonly markdown: string;
}

const selectOptionsSchema = z.array(noteDbSelectOptionSchema);

/** Rótulo da opção de seleção; valor fora das opções volta como veio (nada de HTML). */
function selectLabel(optionsJson: JsonObject | null, value: string): string {
  const parsed = selectOptionsSchema.safeParse(optionsJson);
  if (!parsed.success) {
    return value;
  }
  return parsed.data.find((option) => option.id === value)?.label ?? value;
}

/** Célula do banco de dados convertida para texto; vazio quando não há valor (2.14). */
function cellText(
  field: NoteDbFieldRow,
  value: JsonValue | undefined,
  fileNames: Readonly<Record<string, string>>,
): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (field.fieldType === 'checkbox') {
    return value === true ? 'sim' : 'não';
  }
  if (field.fieldType === 'number') {
    return typeof value === 'number' ? String(value) : '';
  }
  if (typeof value !== 'string') {
    return '';
  }
  if (field.fieldType === 'select') {
    return selectLabel(field.optionsJson, value);
  }
  if (field.fieldType === 'file') {
    return fileNames[value] ?? value;
  }
  return value;
}

/** Blocos `databaseBlock` do documento viram tabela Markdown (2.14). */
function collectDatabases(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  doc: EditorDoc,
  fileNames: Readonly<Record<string, string>>,
): Record<string, MarkdownDatabaseData> {
  const result: Record<string, MarkdownDatabaseData> = {};
  for (const blockId of collectDatabaseBlockIds(doc)) {
    const fields = db
      .select()
      .from(noteDbFields)
      .where(
        and(
          scoped(noteDbFields, userId),
          eq(noteDbFields.pageId, pageId),
          eq(noteDbFields.blockId, blockId),
        ),
      )
      .orderBy(asc(noteDbFields.position), asc(noteDbFields.id))
      .all();
    if (fields.length === 0) {
      continue;
    }
    const rows = db
      .select()
      .from(noteDbRows)
      .where(
        and(
          scoped(noteDbRows, userId),
          eq(noteDbRows.pageId, pageId),
          eq(noteDbRows.blockId, blockId),
        ),
      )
      .orderBy(asc(noteDbRows.position), asc(noteDbRows.id))
      .all();
    result[blockId] = {
      fields: fields.map((field) => field.label),
      rows: rows.map((row) =>
        fields.map((field) => cellText(field, row.valuesJson[field.key], fileNames)),
      ),
    };
  }
  return result;
}

/** Tags vivas da página, na ordem do nome normalizado. */
function pageTagNames(db: CupulaDatabase, userId: string, pageId: string): string[] {
  return db
    .select({ name: tags.name })
    .from(taggings)
    .innerJoin(tags, and(eq(tags.id, taggings.tagId), scoped(tags, userId)))
    .where(
      and(
        scoped(taggings, userId),
        eq(taggings.entityType, PAGE_ENTITY),
        eq(taggings.entityId, pageId),
      ),
    )
    .orderBy(asc(tags.nameKey))
    .all()
    .map((row) => row.name);
}

/** Nome seguro de cada anexo; o Markdown usa `anexos/<nome seguro>` (2.14). */
function attachmentNames(
  db: CupulaDatabase,
  userId: string,
  doc: EditorDoc,
): Record<string, string> {
  const fileIds = collectFileIds(doc);
  const result: Record<string, string> = {};
  if (fileIds.length === 0) {
    return result;
  }
  const rows = db
    .select({ id: files.id, originalName: files.originalName })
    .from(files)
    .where(and(eq(files.userId, userId), inArray(files.id, fileIds)))
    .all();
  for (const row of rows) {
    result[row.id] = sanitizeFileName(row.originalName);
  }
  return result;
}

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

/**
 * Entrada do salvamento: o documento chega cru e é validado aqui (seções 2.2 e 6.2). O corpo já
 * validado pela rota (`PageContentInput`) entra sem conversão.
 */
export interface PageContentSaveInput {
  readonly baseRevision: number;
  readonly doc: unknown;
}

/** O que a parte 1 do serviço empresta: a mesma conversão de documento para `page_contents`. */
export interface StoredPageContentData {
  readonly json: JsonObject;
  readonly bytes: number;
  readonly text: string;
  readonly hash: string;
}

export interface PagesContentDeps {
  readonly storedContent: (doc: EditorDoc) => StoredPageContentData;
  /** Tipos de atividade sem tabela cujo `entity_id` é a página (seção 3.4): mover e lixeira. */
  readonly pageHistoryTypes: readonly string[];
  /** Gancho de versão automática da instância (B3, seção 2.6); ausente, nada é versionado. */
  readonly autoVersion?: AutoVersionFn | undefined;
}

export interface PagesContentService {
  saveContent(ctx: Ctx, id: string, input: PageContentSaveInput): PageContentResult;
  purge(ctx: Ctx, id: string): Promise<PagePurgeResult>;
  emptyTrash(ctx: Ctx): Promise<PagePurgeResult>;
  exportMarkdown(ctx: Ctx, id: string): PageExport;
}

export function createPagesContentService(core: Core, deps: PagesContentDeps): PagesContentService {
  const { db } = core;

  return {
    saveContent(ctx, id, input) {
      // Teto de bytes antes do Zod: 5 000 nós já custam caro, 512 KiB custa mais (6.4).
      if (pageDocumentBytes(input.doc) > NOTE_LIMITS.contentBytes) {
        throw new PayloadTooLargeError(`O documento passa de ${NOTE_LIMITS.contentBytes} bytes.`);
      }
      const doc = validatePageContentDoc(input.doc);
      const stored = deps.storedContent(doc);
      if (stored.bytes > NOTE_LIMITS.contentBytes) {
        throw new PayloadTooLargeError(`O documento passa de ${NOTE_LIMITS.contentBytes} bytes.`);
      }
      const fileIds = assertDocumentFileRefs(db, ctx.userId, doc);

      return core.transaction(() => {
        findLive(db, ctx.userId, id);
        const current = contentRow(db, ctx.userId, id);
        if (current === undefined) {
          throw new NotFoundError(CONTENT_MISSING_MESSAGE);
        }

        // Revisão otimista primeiro (2.7): baseRevision velha é sempre 409, mesmo que o
        // documento enviado seja igual ao do servidor. A comparação e a gravação ficam na
        // mesma transação (S10).
        if (input.baseRevision !== current.revision) {
          throw new ConflictError(CONTENT_CONFLICT_MESSAGE, {
            currentRevision: current.revision,
            updatedAt: current.updatedAt,
          });
        }

        // Hash igual: nada mudou, então não mexe em revisão, busca, atividade nem versão (2.1).
        if (stored.hash === current.contentHash) {
          return {
            revision: current.revision,
            updatedAt: current.updatedAt,
            versionId: null,
          };
        }

        const previousDoc = readStoredPageDoc(current.contentJson, CONTENT_CORRUPT_MESSAGE);
        const now = ctx.now();
        const revision = current.revision + 1;

        db.update(pageContents)
          .set({
            contentJson: stored.json,
            contentText: stored.text,
            contentBytes: stored.bytes,
            contentHash: stored.hash,
            revision,
            updatedAt: now,
          })
          .where(and(eq(pageContents.userId, ctx.userId), eq(pageContents.id, current.id)))
          .run();
        // Metadados não são tocados: `updated_at` da página fica para as edições de metadado.
        db.update(pages)
          .set({ contentUpdatedAt: now })
          .where(and(eq(pages.userId, ctx.userId), eq(pages.id, id)))
          .run();

        // Uma única regra de `[[ ]]` (B5, seção 4.4): reconcilia dentro desta transação.
        reconcilePageLinks(core, ctx, id, doc);
        reconcileAttachments(db, ctx.userId, id, fileIds, now);
        // Blocos de banco de dados que saíram do documento são aposentados pela B4 (2.3).
        softDeleteMissingBlocks(ctx, id, collectDatabaseBlockIds(doc), db);

        core.syncSearch(ctx.userId, PAGE_ENTITY, id, toJsonObject(findLive(db, ctx.userId, id)));
        recordContentActivity(db, ctx, id, now);

        const versionId =
          deps.autoVersion?.(ctx, { pageId: id, revision, at: now, doc, previousDoc }) ?? null;

        return { revision, updatedAt: now, versionId };
      });
    },

    async purge(ctx, id) {
      const row = findAny(db, ctx.userId, id);
      if (row.deletedAt === null) {
        throw new ConflictError(NOT_TRASHED_MESSAGE);
      }
      return purgePages(
        core,
        ctx,
        subtreeRows(db, ctx.userId, id).map((child) => child.id),
        deps.pageHistoryTypes,
      );
    },

    async emptyTrash(ctx) {
      const rows = db
        .select({ id: pages.id })
        .from(pages)
        .where(and(eq(pages.userId, ctx.userId), isNotNull(pages.deletedAt)))
        .all();
      return purgePages(
        core,
        ctx,
        rows.map((row) => row.id),
        deps.pageHistoryTypes,
      );
    },

    exportMarkdown(ctx, id) {
      const row = findLive(db, ctx.userId, id);
      const content = contentRow(db, ctx.userId, id);
      if (content === undefined) {
        throw new NotFoundError(CONTENT_MISSING_MESSAGE);
      }
      const doc = readStoredPageDoc(content.contentJson, CONTENT_CORRUPT_MESSAGE);
      const fileNames = attachmentNames(db, ctx.userId, doc);
      const markdown = docToMarkdown(doc, {
        title: row.title,
        icon: row.icon,
        tags: pageTagNames(db, ctx.userId, id),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        fileNames,
        databases: collectDatabases(db, ctx.userId, id, doc, fileNames),
      });
      const base = sanitizeFileName(row.title.trim().length > 0 ? row.title : 'nota');
      return { fileName: `${base}.md`, markdown };
    },
  };
}
