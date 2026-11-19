import { and, asc, eq, notInArray, sql } from 'drizzle-orm';
import {
  blockIdSchema,
  daySchema,
  editorDocSchema,
  LIMITS,
  NOTE_DB_LIMITS,
  safeHref,
} from '@cupula/contracts';
import type {
  CursorQuery,
  NoteDbField,
  NoteDbFieldInput,
  NoteDbFieldList,
  NoteDbFieldReplaceInput,
  NoteDbFieldType,
  NoteDbRow,
  NoteDbRowInput,
  NoteDbRowList,
  NoteDbRowUpdateInput,
  NoteDbSelectOption,
  NoteDbValue,
} from '@cupula/contracts';
import {
  files,
  isId,
  newId,
  noteDbFields,
  noteDbRows,
  pageContents,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  JsonObject,
  JsonValue,
  NoteDbField as NoteDbFieldRow,
  NoteDbRow as NoteDbRowRow,
} from '@cupula/db';
import type { Ctx } from '../ctx.ts';
import { ConflictError, IntegrityError, NotFoundError, ValidationError } from '../errors.ts';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import { resolveLivePageAccess, type PageAccessMinimum } from './page-access.ts';

/**
 * `NoteDatabasesService` (contrato da fase 1, seções 2.3, 2.8, 4.5 e 9.2 B4): campos e linhas
 * do bloco `databaseBlock`.
 *
 * O documento da página guarda só a configuração de exibição do bloco; os dados vivem em
 * `note_db_fields` e `note_db_rows`, ligados por `(page_id, block_id)`. Editar célula não
 * regrava o documento (2.3), e nenhuma operação daqui entra no `activity_log` — é dado de
 * alta frequência e a exceção de 2.8 é explícita. Por isso o caminho é `core.transaction`,
 * nunca `core.mutate`.
 *
 * O escopo travado é o da resposta 7 do dono: 7 tipos de campo e 4 visões (as visões são
 * atributo do documento), sem fórmula nem relação entre bases (risco R8).
 */

/** O mínimo que o serviço precisa do `Core`: banco e transação sem log (seção 2.8). */
export interface NoteDatabasesCore {
  readonly db: CupulaDatabase;
  transaction<T>(run: () => T): T;
}

const FIELDS_LIMIT = NOTE_DB_LIMITS.fieldsPerBlock;
const ROWS_LIMIT = NOTE_DB_LIMITS.rowsPerBlock;

const CONTENT_MISSING_MESSAGE = 'O conteúdo da página não foi encontrado.';
const BLOCK_MISSING_MESSAGE = 'Bloco de banco de dados não encontrado nesta página.';
const BLOCK_NOT_DATABASE_MESSAGE = 'O bloco existe na página, mas não é um banco de dados.';
const ROW_MISSING_MESSAGE = 'Linha do banco de dados não encontrada.';
const CORRUPT_DOC_MESSAGE = 'O conteúdo da página está corrompido.';
const CORRUPT_OPTIONS_MESSAGE = 'As opções de um campo do bloco estão corrompidas.';
const CORRUPT_VALUES_MESSAGE = 'Os valores de uma linha do bloco estão corrompidos.';

const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
const SELECT_OPTION_LIMIT = LIMITS.dbSelectOptions;

/* ------------------------------------------------------------------------------------------------
 * Leitura defensiva de JSON (o banco é a fronteira de confiança)
 * ---------------------------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Opções de seleção ficam em `note_db_fields.options_json` no formato do contrato 3.1:
 * `{ options: [{ id, label, color }] }` (REV-1-21). A leitura aceita também um vetor cru
 * (formato anterior à correção do contrato), para não perder dado já gravado.
 */
function readOptions(optionsJson: JsonObject | null): NoteDbSelectOption[] | null {
  if (optionsJson === null) {
    return null;
  }
  const container: unknown = optionsJson;
  if (Array.isArray(container)) {
    return parseOptions(container);
  }
  if (!isRecord(container)) {
    throw new IntegrityError(CORRUPT_OPTIONS_MESSAGE);
  }
  const raw = container['options'];
  if (raw === undefined || raw === null) {
    return null;
  }
  if (!Array.isArray(raw)) {
    throw new IntegrityError(CORRUPT_OPTIONS_MESSAGE);
  }
  return parseOptions(raw);
}

function parseOptions(raw: readonly unknown[]): NoteDbSelectOption[] {
  const options: NoteDbSelectOption[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      throw new IntegrityError(CORRUPT_OPTIONS_MESSAGE);
    }
    const id = entry['id'];
    const label = entry['label'];
    const color = entry['color'];
    if (
      typeof id !== 'string' ||
      typeof label !== 'string' ||
      (color !== undefined && color !== null && typeof color !== 'string')
    ) {
      throw new IntegrityError(CORRUPT_OPTIONS_MESSAGE);
    }
    options.push(color === undefined || color === null ? { id, label } : { id, label, color });
  }
  return options;
}

function storeOptions(options: readonly NoteDbSelectOption[] | null): JsonObject | null {
  if (options === null) {
    return null;
  }
  const list: JsonValue[] = options.map((option) => ({
    id: option.id,
    label: option.label,
    color: option.color ?? null,
  }));
  return { options: list };
}

/** Converte `values_json` para o contrato, recusando JSON fora do formato de célula. */
function readStoredValues(valuesJson: JsonObject): Record<string, NoteDbValue> {
  const values: Record<string, NoteDbValue> = {};
  for (const [key, cell] of Object.entries(valuesJson)) {
    if (
      cell === null ||
      typeof cell === 'string' ||
      typeof cell === 'boolean' ||
      (typeof cell === 'number' && Number.isFinite(cell))
    ) {
      values[key] = cell;
      continue;
    }
    throw new IntegrityError(CORRUPT_VALUES_MESSAGE);
  }
  return values;
}

/* ------------------------------------------------------------------------------------------------
 * Tradução de linhas para o contrato
 * ---------------------------------------------------------------------------------------------- */

function toField(row: NoteDbFieldRow): NoteDbField {
  return {
    id: row.id,
    pageId: row.pageId,
    blockId: row.blockId,
    key: row.key,
    label: row.label,
    fieldType: row.fieldType,
    options: readOptions(row.optionsJson),
    position: row.position,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toRow(row: NoteDbRowRow): NoteDbRow {
  return {
    id: row.id,
    pageId: row.pageId,
    blockId: row.blockId,
    values: readStoredValues(row.valuesJson),
    position: row.position,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Documento: o bloco precisa existir e ser `databaseBlock`
 * ---------------------------------------------------------------------------------------------- */

interface BlockLookup {
  /** Existe um nó `databaseBlock` com este `blockId`. */
  database: boolean;
  /** Existe um nó de outro tipo com este `blockId`. */
  other: boolean;
}

/** Percorre o documento sem confiar no formato e classifica o `blockId` encontrado. */
function lookupBlock(nodes: unknown, blockId: string, result: BlockLookup): void {
  if (!Array.isArray(nodes)) {
    return;
  }
  for (const node of nodes) {
    if (!isRecord(node)) {
      continue;
    }
    const attrs = node['attrs'];
    if (isRecord(attrs) && attrs['blockId'] === blockId) {
      if (node['type'] === 'databaseBlock') {
        result.database = true;
      } else {
        result.other = true;
      }
    }
    lookupBlock(node['content'], blockId, result);
  }
}

/**
 * Confere que a página está viva, que o `blockId` aparece no documento atual como
 * `databaseBlock` (seções 4.5 e 5.3) e devolve o dono dos dados do bloco. A página passa pelo
 * `resolveLivePageAccess` (4.5): `viewer` lê, `editor`/`owner` escrevem, não-membro e membro
 * removido recebem 404. Bloco inexistente no documento é 404 (`NotFoundError`); bloco que
 * existe com outro tipo é erro de validação. Configuração de exibição não é validada aqui: é
 * do documento.
 */
function requireDatabaseBlock(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  blockId: string,
  minimum: PageAccessMinimum,
): string {
  // `blockId` não é id de entidade: o editor gera UUID v4 e o banco, v7 (SEG-1-05).
  if (!blockIdSchema.safeParse(blockId).success) {
    throw new ValidationError('Identificador de bloco inválido.');
  }
  const dataOwnerId = resolveLivePageAccess(db, userId, pageId, minimum).dataOwnerId;
  const content = db
    .select({ contentJson: pageContents.contentJson })
    .from(pageContents)
    .where(and(scoped(pageContents, dataOwnerId), eq(pageContents.pageId, pageId)))
    .get();
  if (content === undefined) {
    throw new NotFoundError(CONTENT_MISSING_MESSAGE);
  }
  const doc = editorDocSchema.safeParse(content.contentJson);
  if (!doc.success) {
    throw new IntegrityError(CORRUPT_DOC_MESSAGE);
  }
  const lookup: BlockLookup = { database: false, other: false };
  lookupBlock(doc.data.content, blockId, lookup);
  if (!lookup.database) {
    if (lookup.other) {
      throw new ValidationError(BLOCK_NOT_DATABASE_MESSAGE);
    }
    throw new NotFoundError(BLOCK_MISSING_MESSAGE);
  }
  return dataOwnerId;
}

/* ------------------------------------------------------------------------------------------------
 * Leituras auxiliares
 * ---------------------------------------------------------------------------------------------- */

function liveFields(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  blockId: string,
): NoteDbFieldRow[] {
  return db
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
}

function liveRows(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  blockId: string,
): NoteDbRowRow[] {
  return db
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
}

function findRow(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  blockId: string,
  rowId: string,
): NoteDbRowRow | undefined {
  return db
    .select()
    .from(noteDbRows)
    .where(
      and(
        scoped(noteDbRows, userId),
        eq(noteDbRows.pageId, pageId),
        eq(noteDbRows.blockId, blockId),
        eq(noteDbRows.id, rowId),
      ),
    )
    .get();
}

function requireRow(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  blockId: string,
  rowId: string,
): NoteDbRowRow {
  const row = findRow(db, userId, pageId, blockId, rowId);
  if (row === undefined) {
    throw new NotFoundError(ROW_MISSING_MESSAGE);
  }
  return row;
}

/** `position` fica entre 0 e o fim da lista; valores maiores viram "no fim". */
function clampPosition(position: number, length: number): number {
  return position > length ? length : position;
}

/* ------------------------------------------------------------------------------------------------
 * Validação de campos
 * ---------------------------------------------------------------------------------------------- */

interface StoredOptions {
  readonly optionsJson: JsonObject | null;
}

/** Valida a definição de um campo e prepara o JSON de opções para gravar. */
function validateFieldInput(input: NoteDbFieldInput): StoredOptions {
  if (!FIELD_KEY_PATTERN.test(input.key)) {
    throw new ValidationError('Chave de campo inválida: use letras minúsculas, números e _.');
  }
  if (input.label.trim().length === 0) {
    throw new ValidationError('O rótulo do campo é obrigatório.');
  }
  if (input.label.length > LIMITS.dbFieldLabel) {
    throw new ValidationError(`Use no máximo ${LIMITS.dbFieldLabel} caracteres no rótulo.`);
  }

  const options = input.options ?? null;
  if (input.fieldType !== 'select') {
    if (options !== null) {
      throw new ValidationError('Só campo de seleção tem opções.');
    }
    return { optionsJson: null };
  }
  if (options === null) {
    return { optionsJson: null };
  }
  if (options.length > SELECT_OPTION_LIMIT) {
    throw new ValidationError(`Um campo aceita no máximo ${SELECT_OPTION_LIMIT} opções.`);
  }
  const ids = new Set<string>();
  const labels = new Set<string>();
  for (const option of options) {
    if (ids.has(option.id)) {
      throw new ValidationError('Opção repetida no campo.');
    }
    ids.add(option.id);
    const labelKey = option.label.toLowerCase();
    if (labels.has(labelKey)) {
      throw new ValidationError('Rótulo de opção repetido.');
    }
    labels.add(labelKey);
  }
  return { optionsJson: storeOptions(options) };
}

/**
 * Ordem final dos campos. Quando todos trazem `position`, ela manda (empate desempata pelo
 * índice do vetor); quando algum não traz, o vetor inteiro é a ordem, que é como o `PUT`
 * substitui a definição do bloco.
 */
function orderedFieldInputs(fields: readonly NoteDbFieldInput[]): readonly NoteDbFieldInput[] {
  if (fields.length === 0 || fields.some((field) => field.position === undefined)) {
    return fields;
  }
  return [...fields]
    .map((field, index) => ({ field, index }))
    .sort(
      (left, right) =>
        (left.field.position ?? 0) - (right.field.position ?? 0) || left.index - right.index,
    )
    .map((entry) => entry.field);
}

function fieldInputOf(row: NoteDbFieldRow): NoteDbFieldInput {
  const options = readOptions(row.optionsJson);
  const base = {
    key: row.key,
    label: row.label,
    fieldType: row.fieldType,
    position: row.position,
  };
  return options === null ? base : { ...base, options };
}

function requireLiveField(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  blockId: string,
  key: string,
): NoteDbFieldRow {
  const row = liveFields(db, userId, pageId, blockId).find((field) => field.key === key);
  if (row === undefined) {
    throw new NotFoundError('Campo do bloco não encontrado.');
  }
  return row;
}

/* ------------------------------------------------------------------------------------------------
 * Validação de valores por tipo (seção 4.5)
 * ---------------------------------------------------------------------------------------------- */

function assertFileOwned(db: CupulaDatabase, ctx: Ctx, fileId: string): void {
  if (!isId(fileId)) {
    throw new ValidationError('Arquivo inválido.');
  }
  const file = db
    .select({ id: files.id })
    .from(files)
    .where(and(scoped(files, ctx.userId), eq(files.id, fileId)))
    .get();
  if (file === undefined) {
    throw new NotFoundError('Arquivo não encontrado.');
  }
}

/**
 * Um valor só entra se casar com o tipo do campo: número finito, data real no formato
 * `AAAA-MM-DD`, caixa booleana, opção existente, link `http/https/mailto` e arquivo do
 * próprio usuário. `null` limpa qualquer campo.
 */
function assertValue(
  db: CupulaDatabase,
  ctx: Ctx,
  field: NoteDbFieldRow,
  value: NoteDbValue,
): void {
  if (value === null) {
    return;
  }
  switch (field.fieldType) {
    case 'text':
      if (typeof value !== 'string') {
        throw new ValidationError('Este campo aceita texto.');
      }
      return;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new ValidationError('Este campo aceita um número.');
      }
      return;
    case 'date': {
      const date = daySchema.safeParse(value);
      if (!date.success) {
        throw new ValidationError('Data inválida: use AAAA-MM-DD.');
      }
      return;
    }
    case 'checkbox':
      if (typeof value !== 'boolean') {
        throw new ValidationError('Este campo aceita marcar ou desmarcar.');
      }
      return;
    case 'select': {
      const options = readOptions(field.optionsJson) ?? [];
      if (typeof value !== 'string' || !options.some((option) => option.id === value)) {
        throw new ValidationError('Escolha uma opção válida para o campo.');
      }
      return;
    }
    case 'url':
      if (
        typeof value !== 'string' ||
        !safeHref(value) ||
        !/^(?:https?:\/\/|mailto:)/i.test(value)
      ) {
        throw new ValidationError('Link inválido: use http, https ou mailto.');
      }
      return;
    case 'file':
      if (typeof value !== 'string') {
        throw new ValidationError('Este campo aceita um arquivo.');
      }
      assertFileOwned(db, ctx, value);
      return;
    default: {
      // `field_type` é uma lista fechada no banco; tipo novo exige decisão de contrato (R8).
      const exhaustive: never = field.fieldType;
      throw new IntegrityError(`Tipo de campo desconhecido: ${String(exhaustive)}.`);
    }
  }
}

/** Valida um mapa parcial de células; chave fora dos campos do bloco é erro de validação. */
function validateValues(
  db: CupulaDatabase,
  ctx: Ctx,
  fields: readonly NoteDbFieldRow[],
  values: Readonly<Record<string, NoteDbValue>>,
): Record<string, NoteDbValue> {
  const byKey = new Map(fields.map((field) => [field.key, field]));
  const validated: Record<string, NoteDbValue> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = byKey.get(key);
    if (field === undefined) {
      throw new ValidationError('Campo desconhecido neste bloco.');
    }
    assertValue(db, ctx, field, value);
    validated[key] = value;
  }
  return validated;
}

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

/** Ajuste parcial de um campo existente (renomear, trocar o tipo ou as opções). */
export interface NoteDbFieldPatch {
  readonly label?: string;
  readonly fieldType?: NoteDbFieldType;
  readonly options?: NoteDbSelectOption[] | null;
}

/** O que volta de `softDeleteMissingBlocks`: linhas de campo e de dado marcadas. */
export interface SoftDeleteMissingBlocksResult {
  readonly fields: number;
  readonly rows: number;
}

export interface NoteDatabasesService {
  /** `GET /pages/:id/databases/:blockId/fields`; a lista é curta (≤ 30) e vem inteira. */
  listFields(ctx: Ctx, pageId: string, blockId: string): NoteDbFieldList;
  /** `PUT .../fields`: definição e ordem do bloco inteiro, numa transação só. */
  replaceFields(
    ctx: Ctx,
    pageId: string,
    blockId: string,
    input: NoteDbFieldReplaceInput,
  ): NoteDbFieldList;
  createField(ctx: Ctx, pageId: string, blockId: string, input: NoteDbFieldInput): NoteDbFieldList;
  /** Renomear/trocar tipo de um campo sem tocar nos outros. */
  updateField(
    ctx: Ctx,
    pageId: string,
    blockId: string,
    key: string,
    input: NoteDbFieldPatch,
  ): NoteDbFieldList;
  renameField(
    ctx: Ctx,
    pageId: string,
    blockId: string,
    key: string,
    label: string,
  ): NoteDbFieldList;
  deleteField(ctx: Ctx, pageId: string, blockId: string, key: string): NoteDbFieldList;
  reorderFields(
    ctx: Ctx,
    pageId: string,
    blockId: string,
    keys: readonly string[],
  ): NoteDbFieldList;
  /** `GET .../rows`: cursor por `position`, ordem estável por `(position, id)`. */
  listRows(ctx: Ctx, pageId: string, blockId: string, query: CursorQuery): NoteDbRowList;
  createRow(ctx: Ctx, pageId: string, blockId: string, input: NoteDbRowInput): NoteDbRow;
  updateRow(
    ctx: Ctx,
    pageId: string,
    blockId: string,
    rowId: string,
    input: NoteDbRowUpdateInput,
  ): NoteDbRow;
  deleteRow(ctx: Ctx, pageId: string, blockId: string, rowId: string): void;
  /** Chamada pela B2 dentro do `saveContent`; também disponível solta (ver abaixo). */
  softDeleteMissingBlocks(
    ctx: Ctx,
    pageId: string,
    blockIdsPresentes: readonly string[],
  ): SoftDeleteMissingBlocksResult;
}

/**
 * Marca como excluídos campos e linhas dos blocos que sumiram do documento (seções 2.3 e
 * 2.9). Chamar dentro da transação de `saveContent` (B2), com a lista de `blockId`s que o
 * documento novo contém; lista vazia significa que a página não tem mais banco de dados.
 *
 * O 4º parâmetro é o banco porque a função é livre — quem chama já tem `core.db` na
 * transação. Nada aqui passa pelo `activity_log` (2.8).
 */
export function softDeleteMissingBlocks(
  ctx: Ctx,
  pageId: string,
  blockIdsPresentes: readonly string[],
  db: CupulaDatabase,
): SoftDeleteMissingBlocksResult {
  const now = ctx.now();
  const present = [...new Set(blockIdsPresentes)];
  const keepCondition =
    present.length === 0 ? undefined : notInArray(noteDbFields.blockId, present);
  const fields = db
    .update(noteDbFields)
    .set(softDelete(now))
    .where(and(scoped(noteDbFields, ctx.userId), eq(noteDbFields.pageId, pageId), keepCondition))
    .run();
  const rows = db
    .update(noteDbRows)
    .set(softDelete(now))
    .where(
      and(
        scoped(noteDbRows, ctx.userId),
        eq(noteDbRows.pageId, pageId),
        present.length === 0 ? undefined : notInArray(noteDbRows.blockId, present),
      ),
    )
    .run();
  return { fields: fields.changes, rows: rows.changes };
}

export function createNoteDatabasesService(core: NoteDatabasesCore): NoteDatabasesService {
  const { db } = core;

  function listFieldsOf(dataOwnerId: string, pageId: string, blockId: string): NoteDbFieldList {
    return {
      items: liveFields(db, dataOwnerId, pageId, blockId).map(toField),
    };
  }

  function replaceFieldsOf(
    ctx: Ctx,
    dataOwnerId: string,
    pageId: string,
    blockId: string,
    fields: readonly NoteDbFieldInput[],
  ): NoteDbFieldList {
    if (fields.length > FIELDS_LIMIT) {
      throw new ConflictError(`Um bloco aceita no máximo ${FIELDS_LIMIT} campos.`);
    }

    const ordered = orderedFieldInputs(fields);
    const existing = liveFields(db, dataOwnerId, pageId, blockId);

    core.transaction(() => {
      const now = ctx.now();
      const byKey = new Map(existing.map((row) => [row.key, row]));
      const kept = new Set<string>();
      ordered.forEach((input, index) => {
        if (kept.has(input.key)) {
          throw new ValidationError('Campo repetido no bloco.');
        }
        kept.add(input.key);
        const stored = validateFieldInput(input);
        const current = byKey.get(input.key);
        if (current === undefined) {
          db.insert(noteDbFields)
            .values({
              id: newId(),
              userId: dataOwnerId,
              createdAt: now,
              updatedAt: now,
              pageId,
              blockId,
              key: input.key,
              label: input.label,
              fieldType: input.fieldType,
              optionsJson: stored.optionsJson,
              position: index,
            })
            .run();
          return;
        }
        db.update(noteDbFields)
          .set({
            label: input.label,
            fieldType: input.fieldType,
            optionsJson: stored.optionsJson,
            position: index,
            ...touch(now),
          })
          .where(and(eq(noteDbFields.userId, dataOwnerId), eq(noteDbFields.id, current.id)))
          .run();
      });

      // Campo que saiu do `PUT` some da lista, mas continua no banco para o job de 30 dias.
      for (const row of existing) {
        if (kept.has(row.key)) {
          continue;
        }
        db.update(noteDbFields)
          .set(softDelete(now))
          .where(and(eq(noteDbFields.userId, dataOwnerId), eq(noteDbFields.id, row.id)))
          .run();
      }
    });

    return listFieldsOf(dataOwnerId, pageId, blockId);
  }

  function updateFieldOf(
    ctx: Ctx,
    dataOwnerId: string,
    pageId: string,
    blockId: string,
    key: string,
    patch: NoteDbFieldPatch,
  ): NoteDbFieldList {
    const fields = liveFields(db, dataOwnerId, pageId, blockId);
    const current = requireLiveField(db, dataOwnerId, pageId, blockId, key);
    const fieldType = patch.fieldType ?? current.fieldType;
    const options =
      fieldType === 'select'
        ? patch.options === undefined
          ? readOptions(current.optionsJson)
          : patch.options
        : undefined;
    const next: NoteDbFieldInput = {
      key: current.key,
      label: patch.label ?? current.label,
      fieldType,
      position: current.position,
      ...(options === undefined ? {} : { options }),
    };
    return replaceFieldsOf(
      ctx,
      dataOwnerId,
      pageId,
      blockId,
      fields.map((field) => (field.key === current.key ? next : fieldInputOf(field))),
    );
  }

  function deleteFieldOf(
    ctx: Ctx,
    dataOwnerId: string,
    pageId: string,
    blockId: string,
    key: string,
  ): NoteDbFieldList {
    requireLiveField(db, dataOwnerId, pageId, blockId, key);
    const remaining = liveFields(db, dataOwnerId, pageId, blockId)
      .filter((field) => field.key !== key)
      .map(fieldInputOf);
    return replaceFieldsOf(ctx, dataOwnerId, pageId, blockId, remaining);
  }

  function reorderFieldsOf(
    ctx: Ctx,
    dataOwnerId: string,
    pageId: string,
    blockId: string,
    keys: readonly string[],
  ): NoteDbFieldList {
    const fields = liveFields(db, dataOwnerId, pageId, blockId);
    const byKey = new Map(fields.map((field) => [field.key, field]));
    if (keys.length !== fields.length || new Set(keys).size !== keys.length) {
      throw new ValidationError('A nova ordem precisa listar todos os campos do bloco.');
    }
    const ordered = keys.map((key, index) => {
      const field = byKey.get(key);
      if (field === undefined) {
        throw new ValidationError('A nova ordem precisa listar todos os campos do bloco.');
      }
      // A posição explícita acompanha o índice pedido; senão `orderedFieldInputs` manteria
      // a ordem antiga, que é justamente o que este método está mudando.
      return { ...fieldInputOf(field), position: index };
    });
    return replaceFieldsOf(ctx, dataOwnerId, pageId, blockId, ordered);
  }

  function readBlock(ctx: Ctx, pageId: string, blockId: string): string {
    return requireDatabaseBlock(db, ctx.userId, pageId, blockId, 'read');
  }

  function writeBlock(ctx: Ctx, pageId: string, blockId: string): string {
    return requireDatabaseBlock(db, ctx.userId, pageId, blockId, 'write');
  }

  return {
    listFields(ctx, pageId, blockId) {
      return listFieldsOf(readBlock(ctx, pageId, blockId), pageId, blockId);
    },

    replaceFields(ctx, pageId, blockId, input) {
      return replaceFieldsOf(ctx, writeBlock(ctx, pageId, blockId), pageId, blockId, input.fields);
    },

    createField(ctx, pageId, blockId, input) {
      const dataOwnerId = writeBlock(ctx, pageId, blockId);
      const current = listFieldsOf(dataOwnerId, pageId, blockId).items.map((field) => ({
        key: field.key,
        label: field.label,
        fieldType: field.fieldType,
        ...(field.options === null ? {} : { options: field.options }),
        position: field.position,
      }));
      return replaceFieldsOf(ctx, dataOwnerId, pageId, blockId, [
        ...current,
        { ...input, position: current.length },
      ]);
    },

    updateField(ctx, pageId, blockId, key, patch) {
      return updateFieldOf(ctx, writeBlock(ctx, pageId, blockId), pageId, blockId, key, patch);
    },

    renameField(ctx, pageId, blockId, key, label) {
      return updateFieldOf(ctx, writeBlock(ctx, pageId, blockId), pageId, blockId, key, {
        label,
      });
    },

    deleteField(ctx, pageId, blockId, key) {
      return deleteFieldOf(ctx, writeBlock(ctx, pageId, blockId), pageId, blockId, key);
    },

    reorderFields(ctx, pageId, blockId, keys) {
      return reorderFieldsOf(ctx, writeBlock(ctx, pageId, blockId), pageId, blockId, keys);
    },

    listRows(ctx, pageId, blockId, query) {
      const dataOwnerId = readBlock(ctx, pageId, blockId);
      const rows = db
        .select()
        .from(noteDbRows)
        .where(
          and(
            scoped(noteDbRows, dataOwnerId),
            eq(noteDbRows.pageId, pageId),
            eq(noteDbRows.blockId, blockId),
            afterKeyCursor(noteDbRows.position, noteDbRows.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(noteDbRows.position), asc(noteDbRows.id))
        .limit(query.limit + 1)
        .all();
      return toKeyPage(rows, query.limit, (row) => row.position, toRow);
    },

    createRow(ctx, pageId, blockId, input) {
      const dataOwnerId = writeBlock(ctx, pageId, blockId);
      const fields = liveFields(db, dataOwnerId, pageId, blockId);
      const values = validateValues(db, ctx, fields, input.values);

      let rowId = '';
      core.transaction(() => {
        const counted = db
          .select({ n: sql<number>`count(*)` })
          .from(noteDbRows)
          .where(
            and(
              scoped(noteDbRows, dataOwnerId),
              eq(noteDbRows.pageId, pageId),
              eq(noteDbRows.blockId, blockId),
            ),
          )
          .get();
        if ((counted?.n ?? 0) >= ROWS_LIMIT) {
          throw new ConflictError(`Um bloco aceita no máximo ${ROWS_LIMIT} linhas.`);
        }

        const rows = liveRows(db, dataOwnerId, pageId, blockId);
        const now = ctx.now();
        rowId = newId();
        const insertAt =
          input.position === undefined ? rows.length : clampPosition(input.position, rows.length);

        db.insert(noteDbRows)
          .values({
            id: rowId,
            userId: dataOwnerId,
            createdAt: now,
            updatedAt: now,
            pageId,
            blockId,
            valuesJson: values,
            position: insertAt,
          })
          .run();

        // Inserir no meio desloca os demais; no fim, a ordem já está certa.
        if (insertAt < rows.length) {
          const orderedIds = rows.map((row) => row.id);
          orderedIds.splice(insertAt, 0, rowId);
          orderedIds.forEach((id, index) => {
            db.update(noteDbRows)
              .set({ position: index, ...touch(now) })
              .where(and(eq(noteDbRows.userId, dataOwnerId), eq(noteDbRows.id, id)))
              .run();
          });
        }
      });

      return toRow(requireRow(db, dataOwnerId, pageId, blockId, rowId));
    },

    updateRow(ctx, pageId, blockId, rowId, input) {
      const dataOwnerId = writeBlock(ctx, pageId, blockId);
      const row = requireRow(db, dataOwnerId, pageId, blockId, rowId);
      const fields = liveFields(db, dataOwnerId, pageId, blockId);
      const patch = validateValues(db, ctx, fields, input.values ?? {});
      const values: Record<string, NoteDbValue> = {
        ...readStoredValues(row.valuesJson),
        ...patch,
      };

      core.transaction(() => {
        const now = ctx.now();
        db.update(noteDbRows)
          .set({ valuesJson: values, ...touch(now) })
          .where(and(eq(noteDbRows.userId, dataOwnerId), eq(noteDbRows.id, row.id)))
          .run();

        if (input.position === undefined) {
          return;
        }
        const others = liveRows(db, dataOwnerId, pageId, blockId).filter(
          (item) => item.id !== row.id,
        );
        const insertAt = clampPosition(input.position, others.length);
        const orderedIds = others.map((item) => item.id);
        orderedIds.splice(insertAt, 0, row.id);
        orderedIds.forEach((id, index) => {
          db.update(noteDbRows)
            .set({ position: index, ...touch(now) })
            .where(and(eq(noteDbRows.userId, dataOwnerId), eq(noteDbRows.id, id)))
            .run();
        });
      });

      return toRow(requireRow(db, dataOwnerId, pageId, blockId, rowId));
    },

    deleteRow(ctx, pageId, blockId, rowId) {
      const dataOwnerId = writeBlock(ctx, pageId, blockId);
      const row = requireRow(db, dataOwnerId, pageId, blockId, rowId);
      core.transaction(() => {
        const now = ctx.now();
        db.update(noteDbRows)
          .set(softDelete(now))
          .where(and(eq(noteDbRows.userId, dataOwnerId), eq(noteDbRows.id, row.id)))
          .run();
        // A ordem visível fica sem buraco; a linha excluída guarda a posição antiga.
        liveRows(db, dataOwnerId, pageId, blockId).forEach((item, index) => {
          if (item.position === index) {
            return;
          }
          db.update(noteDbRows)
            .set({ position: index, ...touch(now) })
            .where(and(eq(noteDbRows.userId, dataOwnerId), eq(noteDbRows.id, item.id)))
            .run();
        });
      });
    },

    softDeleteMissingBlocks(ctx, pageId, blockIdsPresentes) {
      return softDeleteMissingBlocks(ctx, pageId, blockIdsPresentes, db);
    },
  };
}
